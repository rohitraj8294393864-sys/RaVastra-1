
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });

const makeOrderNumber = () =>
  "RV" + Date.now().toString() + Math.random().toString(36).slice(2, 6).toUpperCase();

async function getProducts(db) {
  const result = await db.prepare(`
    SELECT id, name, description, category, materials,
           price, image, stock, active
    FROM products
    WHERE active = 1
    ORDER BY created_at DESC
  `).all();

  return result.results || [];
}

async function createCollection(db, body) {
  const name = String(body.name || "").trim();
  const phone = String(body.phone || "").replace(/\s/g, "");
  const material = String(body.material || "").trim();
  const address = String(body.address || "").trim();
  const quantity = String(body.quantity || "").trim();

  if (!name || !phone || !material || !address) {
    return json({
      success: false,
      message: "Name, phone, material and address are required."
    }, 400);
  }

  if (!/^[6-9]\d{9}$/.test(phone)) {
    return json({
      success: false,
      message: "Please enter a valid 10-digit Indian phone number."
    }, 400);
  }

  const requestNumber = "RC" + Date.now();

  await db.prepare(`
    INSERT INTO collection_requests
    (request_number, customer_name, phone, material, quantity, address)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(
    requestNumber, name, phone, material, quantity, address
  ).run();

  return json({
    success: true,
    requestNumber,
    message: "Your collection request has been received."
  }, 201);
}

async function createOrder(db, body) {
  const customer = body.customer || body;

  const name = String(customer.name || customer.customer_name || "").trim();
  const phone = String(customer.phone || "").replace(/\s/g, "");
  const address = String(customer.address || "").trim();
  const city = String(customer.city || "").trim();
  const state = String(customer.state || "").trim();
  const pincode = String(customer.pincode || "").trim();
  const email = String(customer.email || "").trim();

  if (!name || !phone || !address || !city || !state || !pincode) {
    return json({
      success: false,
      message: "Please provide name, phone, address, city, state and PIN code."
    }, 400);
  }

  if (!/^[6-9]\d{9}$/.test(phone)) {
    return json({
      success: false,
      message: "Please enter a valid 10-digit Indian phone number."
    }, 400);
  }

  if (!/^\d{6}$/.test(pincode)) {
    return json({
      success: false,
      message: "Please enter a valid 6-digit PIN code."
    }, 400);
  }

  if (body.paymentMethod && body.paymentMethod !== "COD") {
    return json({
      success: false,
      message: "Only Cash on Delivery is available."
    }, 400);
  }

  if (!Array.isArray(body.items) || body.items.length === 0) {
    return json({
      success: false,
      message: "Your cart is empty."
    }, 400);
  }

  // Combine duplicate product IDs and validate quantities.
  const quantities = new Map();

  for (const item of body.items) {
    const id = Number(item.id || item.product_id);
    const quantity = Number(item.quantity);

    if (!Number.isInteger(id) || id <= 0 ||
        !Number.isInteger(quantity) || quantity <= 0 ||
        quantity > 100) {
      return json({
        success: false,
        message: "Invalid product or quantity in cart."
      }, 400);
    }

    quantities.set(id, (quantities.get(id) || 0) + quantity);
  }

  const productIds = [...quantities.keys()];
  const placeholders = productIds.map(() => "?").join(",");

  const productResult = await db.prepare(`
    SELECT id, name, price, stock, active
    FROM products
    WHERE id IN (${placeholders})
  `).bind(...productIds).all();

  const products = productResult.results || [];

  if (products.length !== productIds.length) {
    return json({
      success: false,
      message: "One or more products are unavailable."
    }, 400);
  }

  let subtotal = 0;

  const orderItems = [];

  for (const product of products) {
    const quantity = quantities.get(product.id);

    if (product.active !== 1 || product.stock < quantity) {
      return json({
        success: false,
        message: `${product.name} is out of stock or has insufficient stock.`
      }, 409);
    }

    const price = Number(product.price);

    if (!Number.isSafeInteger(price) || price < 0) {
      return json({
        success: false,
        message: "Invalid product price."
      }, 500);
    }

    subtotal += price * quantity;

    orderItems.push({
      id: product.id,
      name: product.name,
      price,
      quantity
    });
  }

  if (!Number.isSafeInteger(subtotal) || subtotal <= 0) {
    return json({
      success: false,
      message: "Invalid order total."
    }, 400);
  }

  const orderNumber = makeOrderNumber();

  // Insert the order only if every requested product
  // still exists and has sufficient stock.
  const stockConditions = productIds
    .map(() => "(id = ? AND (active != 1 OR stock < ?))")
    .join(" OR ");

  const insertOrder = db.prepare(`
    INSERT INTO orders (
      order_number, customer_name, phone, email,
      address, city, state, pincode,
      payment_method, subtotal, total
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'COD', ?, ?
    WHERE
      (SELECT COUNT(*) FROM products
       WHERE id IN (${placeholders})) = ?
      AND NOT EXISTS (
        SELECT 1 FROM products
        WHERE ${stockConditions}
      )
  `).bind(
    orderNumber, name, phone, email,
    address, city, state, pincode,
    subtotal, subtotal,
    ...productIds,
    productIds.length,
    ...productIds.flatMap(id => [id, quantities.get(id)])
  );

  // All statements are submitted as one D1 batch.
  // If an order cannot be inserted, the order-item
  // foreign key prevents a partial order from being saved.
  const statements = [insertOrder];

  for (const item of orderItems) {
    statements.push(
      db.prepare(`
        UPDATE products
        SET stock = stock - ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND active = 1 AND stock >= ?
      `).bind(item.quantity, item.id, item.quantity)
    );
  }

  for (const item of orderItems) {
    statements.push(
      db.prepare(`
        INSERT INTO order_items
        (order_id, product_id, product_name, quantity, unit_price)
        VALUES (
          (SELECT id FROM orders WHERE order_number = ?),
          ?, ?, ?, ?
        )
      `).bind(
        orderNumber, item.id, item.name,
        item.quantity, item.price
      )
    );
  }

  try {
    await db.batch(statements);
  } catch (error) {
    return json({
      success: false,
      message: "Order could not be completed. Please check stock and try again."
    }, 409);
  }

  return json({
    success: true,
    orderNumber,
    paymentMethod: "COD",
    subtotal,
    total: subtotal,
    message: "Your Cash on Delivery order has been placed."
  }, 201);
}

export default {
  async fetch(request, env) {
    try {
      if (!env.DB) {
        return json({
          success: false,
          message: "D1 database binding DB is not configured."
        }, 500);
      }

      const url = new URL(request.url);
      const path = url.pathname;

      if (request.method === "GET" && path === "/api/health") {
        await env.DB.prepare("SELECT 1").first();

        return json({
          success: true,
          database: "connected",
          project: "RaVastra"
        });
      }

      if (request.method === "GET" && path === "/api/products") {
        const products = await getProducts(env.DB);

        return json({
          success: true,
          products
        });
      }

      if (request.method === "POST" && path === "/api/collections") {
        const body = await request.json();
        return await createCollection(env.DB, body);
      }

      if (request.method === "POST" && path === "/api/orders") {
        const body = await request.json();
        return await createOrder(env.DB, body);
      }

      return json({
        success: false,
        message: "API route not found."
      }, 404);

    } catch (error) {
      return json({
        success: false,
        message: "Server error. Please try again later."
      }, 500);
    }
  }
};
