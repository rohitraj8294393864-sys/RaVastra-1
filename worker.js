
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });

const makeOrderNumber = () =>
  "RV" + Date.now().toString() + Math.random().toString(36).slice(2, 6).toUpperCase();

async function ensureReviewsTable(db) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS product_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      customer_name TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      review TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
}
async function ensureProductSaleColumn(db) {
  for (const [column,definition] of [["sale_price","INTEGER"],["low_stock_notified_at","TEXT"]]) {
    try { await db.prepare("ALTER TABLE products ADD COLUMN "+column+" "+definition).run(); }
    catch (error) { if (!String(error?.message || error).toLowerCase().includes("duplicate column")) throw error; }
  }
}

async function getProducts(db) {
  await ensureProductSaleColumn(db);
  await ensureReviewsTable(db);
  const result = await db.prepare(`
    SELECT p.id, p.name, p.description, p.category, p.materials,
           p.price, p.sale_price, p.image, p.stock, p.active,
           COALESCE(ROUND(AVG(r.rating), 1), 0) AS rating_average,
           COUNT(r.id) AS rating_count,
           (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi WHERE oi.product_id = p.id) AS units_sold,
           (SELECT COALESCE(SUM(oi.quantity), 0)
              FROM order_items oi JOIN orders o ON o.id = oi.order_id
             WHERE oi.product_id = p.id
               AND datetime(o.created_at) >= datetime('now', '-30 days')) AS recent_units_sold
    FROM products p
    LEFT JOIN product_reviews r ON r.product_id = p.id
    WHERE p.active = 1
    GROUP BY p.id
    ORDER BY p.created_at DESC
  `).all();
  return result.results || [];
}
async function getProductReviews(db, productId) {
  await ensureReviewsTable(db);
  const product = await db.prepare("SELECT id FROM products WHERE id=? AND active=1").bind(productId).first();
  if (!product) return json({success:false,message:"Product not found."},404);
  const [rows, summary] = await Promise.all([
    db.prepare("SELECT id,customer_name,rating,review,created_at FROM product_reviews WHERE product_id=? ORDER BY created_at DESC LIMIT 50").bind(productId).all(),
    db.prepare("SELECT COALESCE(ROUND(AVG(rating),1),0) AS average,COUNT(*) AS count FROM product_reviews WHERE product_id=?").bind(productId).first()
  ]);
  return json({success:true,reviews:rows.results||[],average:Number(summary?.average||0),count:Number(summary?.count||0)});
}
async function createProductReview(db, body) {
  await ensureReviewsTable(db);
  const productId=Number(body.productId);
  const name=String(body.name||"").trim().slice(0,80);
  const rating=Number(body.rating);
  const review=String(body.review||"").trim().slice(0,500);
  if(!Number.isInteger(productId)||productId<1||!name||!Number.isInteger(rating)||rating<1||rating>5||!review){
    return json({success:false,message:"Please provide your name, a 1-5 star rating and a review."},400);
  }
  const product=await db.prepare("SELECT id FROM products WHERE id=? AND active=1").bind(productId).first();
  if(!product)return json({success:false,message:"Product not found."},404);
  await db.prepare("INSERT INTO product_reviews(product_id,customer_name,rating,review) VALUES(?,?,?,?)").bind(productId,name,rating,review).run();
  const summary=await db.prepare("SELECT ROUND(AVG(rating),1) AS average,COUNT(*) AS count FROM product_reviews WHERE product_id=?").bind(productId).first();
  return json({success:true,message:"Thank you! Your rating has been submitted.",average:Number(summary?.average||0),count:Number(summary?.count||0)},201);
}

async function ensureSupportRequestsTable(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS support_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_number TEXT NOT NULL UNIQUE, customer_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, order_number TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL, message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Open', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  try { await db.prepare("ALTER TABLE support_requests ADD COLUMN admin_note TEXT").run(); }
  catch(error) { if(!String(error?.message||error).toLowerCase().includes("duplicate column")) throw error; }
  for (const [column,definition] of [["admin_reply","TEXT"],["admin_reply_at","TEXT"],["priority","TEXT NOT NULL DEFAULT 'Medium'"],["image_data","TEXT"],["image_type","TEXT"],["custom_price","TEXT"],["production_note","TEXT"]]) {
    try { await db.prepare("ALTER TABLE support_requests ADD COLUMN "+column+" "+definition).run(); }
    catch(error) { if(!String(error?.message||error).toLowerCase().includes("duplicate column")) throw error; }
  }
}
async function ensureOrderCancellationTable(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS order_cancellations (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL UNIQUE, order_number TEXT NOT NULL, customer_email TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
}
async function ensureReturnRequestsTable(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS return_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL UNIQUE, order_number TEXT NOT NULL, customer_email TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending', admin_note TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
}
async function ensureOrderUpdateColumns(db) {
  for (const [column,definition] of [["expected_delivery_date","TEXT"],["payment_status","TEXT NOT NULL DEFAULT 'Pending'"],["loyalty_points_earned","INTEGER NOT NULL DEFAULT 0"],["loyalty_points_redeemed","INTEGER NOT NULL DEFAULT 0"],["referral_code","TEXT"],["referral_discount","INTEGER NOT NULL DEFAULT 0"]]) {
    try { await db.prepare("ALTER TABLE orders ADD COLUMN "+column+" "+definition).run(); }
    catch(error) { if(!String(error?.message||error).toLowerCase().includes("duplicate column")) throw error; }
  }
}
async function sendCustomerEmail(env,to,subject,text) {
  if(!to) return {sent:false,error:"Customer email was not provided."};
  if(!env.GMAIL_SCRIPT_URL || !env.GMAIL_SCRIPT_SECRET) return {sent:false,error:"Gmail notification is not configured."};
  try {
    const response=await fetch(env.GMAIL_SCRIPT_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({secret:env.GMAIL_SCRIPT_SECRET,to,subject,text})});
    const result=await response.json().catch(()=>({success:false,message:"Gmail script returned an unreadable response."}));
    return response.ok && result.success===true ? {sent:true,error:""} : {sent:false,error:result.message||("Gmail script returned HTTP "+response.status)};
  } catch(error) { return {sent:false,error:error?.message||String(error)}; }
}
async function sendLowStockAlerts(env,db,orderNumber,items) {
  const recipient=String(env.ORDER_NOTIFY_EMAIL||"").trim();
  if(!recipient || !env.GMAIL_SCRIPT_URL || !env.GMAIL_SCRIPT_SECRET) return;
  const alerts=[];
  for(const item of items) {
    const product=await db.prepare("SELECT id,name,stock,low_stock_notified_at FROM products WHERE id=?").bind(item.id).first();
    if(product && Number(product.stock)<=5 && !product.low_stock_notified_at) alerts.push(product);
  }
  if(!alerts.length) return;
  const lines=alerts.map(p=>"Product: "+p.name+" | Remaining stock: "+p.stock).join("\n");
  const result=await sendCustomerEmail(env,recipient,"RaVastra low stock alert — "+alerts.length+" product(s)",["Low stock alert for RaVastra.","",lines,"","Order that caused this alert: "+orderNumber,"Please update stock in the Admin Dashboard."].join("\n"));
  if(result.sent) {
    for(const product of alerts) await db.prepare("UPDATE products SET low_stock_notified_at=CURRENT_TIMESTAMP WHERE id=? AND low_stock_notified_at IS NULL").bind(product.id).run();
  } else console.error("LOW_STOCK_EMAIL_FAILED",result.error);
}
async function ensureCollectionTable(db) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS collection_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_number TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      material TEXT NOT NULL,
      quantity TEXT DEFAULT '',
      address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
  for (const [column, definition] of [["email","TEXT NOT NULL DEFAULT ''"],["photo_key","TEXT"],["pickup_date","TEXT"]]) {
    try {
      await db.prepare("ALTER TABLE collection_requests ADD COLUMN " + column + " " + definition).run();
    } catch (error) {
      if (!String(error?.message || error).toLowerCase().includes("duplicate column")) throw error;
    }
  }
}

async function createCollection(env, formData) {
  const db = env.DB;
  await ensureCollectionTable(db);
  const name = String(formData.get("name") || "").trim();
  const phone = String(formData.get("phone") || "").replace(/\s/g, "");
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const material = String(formData.get("material") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const quantity = String(formData.get("quantity") || "").trim();
  const address = String(formData.get("address") || "").trim();
  const photo = formData.get("photo");
  if (!name || !phone || !email || !material || !address) return json({success:false,message:"Name, phone, email, material and address are required."},400);
  if (!/^[6-9]\d{9}$/.test(phone)) return json({success:false,message:"Please enter a valid 10-digit Indian phone number."},400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({success:false,message:"Please enter a valid email address."},400);

  let attachment = null;
  if (photo && typeof photo === "object" && photo.size > 0) {
    if (photo.size > 2.5 * 1024 * 1024) return json({success:false,message:"Photo must be 2.5 MB or smaller."},400);
    if (!["image/jpeg","image/png","image/webp"].includes(photo.type)) return json({success:false,message:"Please upload a JPG, PNG or WEBP photo."},400);
    const bytes = new Uint8Array(await photo.arrayBuffer());
    let binary = "";
    for (let i=0;i<bytes.length;i+=0x8000) binary += String.fromCharCode(...bytes.subarray(i,i+0x8000));
    attachment = {filename:photo.name || "collection-item-photo",content:btoa(binary)};
  }

  const requestNumber = "RC" + Date.now();
  const storedMaterial = description ? material + " — " + description : material;
  let photoKey = null;
  if (photo && typeof photo === "object" && photo.size > 0 && env.COLLECTION_PHOTOS) {
    photoKey = "collections/" + requestNumber + "/" + crypto.randomUUID();
    await env.COLLECTION_PHOTOS.put(photoKey, photo.stream(), {
      httpMetadata: { contentType: photo.type }
    });
  }
  await db.prepare("INSERT INTO collection_requests (request_number,customer_name,phone,email,material,quantity,address,photo_key) VALUES (?,?,?,?,?,?,?,?)")
    .bind(requestNumber,name,phone,email,storedMaterial,quantity,address,photoKey).run();

  let notificationSent = false;
  let notificationError = "";
  if (env.RESEND_API_KEY && env.ORDER_NOTIFY_EMAIL) {
    const message = [
      "A new RaVastra waste / reusable-item collection request has been received.","",
      "Request: " + requestNumber,"Name: " + name,"Phone: " + phone,
      "Material: " + material,"Item details: " + (description || "Not provided"),
      "Quantity: " + (quantity || "Not provided"),"Pickup address: " + address,
      "Photo: " + (attachment ? "Attached to this email" : "Not provided")
    ].join("\n");
    try {
      const emailBody = {from:"RaVastra <onboarding@resend.dev>",to:[env.ORDER_NOTIFY_EMAIL],
        subject:"New RaVastra collection request " + requestNumber,text:message};
      if (attachment) emailBody.attachments = [attachment];
      const response = await fetch("https://api.resend.com/emails",{
        method:"POST",headers:{"Authorization":"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json"},
        body:JSON.stringify(emailBody)});
      const responseText = await response.text();
      if (response.ok) notificationSent = true;
      else {
        notificationError = "Email provider returned HTTP " + response.status;
        console.error("COLLECTION_EMAIL_FAILED",response.status,responseText);
      }
    } catch(error) {
      notificationError = error?.message || String(error);
      console.error("COLLECTION_EMAIL_FAILED",notificationError);
    }
  } else {
    notificationError = "RESEND_API_KEY or ORDER_NOTIFY_EMAIL is missing";
    console.error("COLLECTION_EMAIL_NOT_CONFIGURED");
  }

  return json({success:true,requestNumber,notificationSent,notificationError,
    message:notificationSent ? "Request received and email notification sent." : "Request received, but email notification could not be sent."},201);
}
async function sendOrderNotification(env, details) {
  if (!env.RESEND_API_KEY || !env.ORDER_NOTIFY_EMAIL) return;

  const itemLines = details.items.map(item =>
    `- ${item.name} x ${item.quantity} = INR ${item.price * item.quantity}`
  ).join("\n");

  const message = [
    "A new RaVastra Cash on Delivery order has been placed.",
    "",
    `Order: ${details.orderNumber}`,
    `Customer: ${details.name}`,
    `Phone: ${details.phone}`,
    `Email: ${details.email || "Not provided"}`,
    `Address: ${details.address}, ${details.city}, ${details.state} - ${details.pincode}`,
    "",
    "Items:",
    itemLines,
    "",
    `Total: INR ${details.total}`,
    "Payment: Cash on Delivery"
  ].join("\n");

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.RESEND_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: "RaVastra <onboarding@resend.dev>",
        to: [env.ORDER_NOTIFY_EMAIL],
        subject: `New RaVastra order ${details.orderNumber}`,
        text: message
      })
    });

    if (!response.ok) {
      console.error("ORDER_EMAIL_FAILED", response.status, await response.text());
    }
  } catch (error) {
    console.error("ORDER_EMAIL_FAILED", error?.message || String(error));
  }
}

async function ensureCouponTable(db) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS coupons (
      code TEXT PRIMARY KEY,
      discount_percent INTEGER NOT NULL,
      minimum_order INTEGER NOT NULL DEFAULT 0,
      expires_on TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    )
  `).run();
  await db.prepare("INSERT OR IGNORE INTO coupons(code,discount_percent,minimum_order,expires_on,active) VALUES('RAVASTRA10',10,500,'2026-12-31',1)").run();
  for (const [column,definition] of [["usage_limit","INTEGER"],["used_count","INTEGER NOT NULL DEFAULT 0"]]) {
    try { await db.prepare("ALTER TABLE coupons ADD COLUMN "+column+" "+definition).run(); }
    catch(error) { if(!String(error?.message||error).toLowerCase().includes("duplicate column")) throw error; }
  }
  await db.prepare("CREATE TABLE IF NOT EXISTS coupon_redemptions (order_number TEXT PRIMARY KEY, code TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  for (const [column,definition] of [["coupon_code","TEXT"],["discount_amount","INTEGER NOT NULL DEFAULT 0"]]) {
    try { await db.prepare("ALTER TABLE orders ADD COLUMN "+column+" "+definition).run(); }
    catch(error) { if(!String(error?.message||error).toLowerCase().includes("duplicate column")) throw error; }
  }
  await db.prepare("INSERT OR IGNORE INTO coupon_redemptions(order_number,code) SELECT order_number,coupon_code FROM orders WHERE coupon_code IS NOT NULL AND coupon_code<>''").run();
  await db.prepare("UPDATE coupons SET used_count=MAX(used_count,(SELECT COUNT(*) FROM coupon_redemptions WHERE code=coupons.code))").run();
}
async function checkCoupon(db, code, amount) {
  await ensureCouponTable(db);
  const coupon=await db.prepare("SELECT code,discount_percent,minimum_order,expires_on,active,usage_limit,used_count FROM coupons WHERE code=? COLLATE NOCASE").bind(code).first();
  if(!coupon || Number(coupon.active)!==1) return {valid:false,message:"Invalid coupon code."};
  if(coupon.expires_on < new Date().toISOString().slice(0,10)) return {valid:false,message:"This coupon has expired."};
  if(coupon.usage_limit!==null && coupon.usage_limit!==undefined && Number(coupon.used_count)>=Number(coupon.usage_limit)) return {valid:false,message:"This coupon usage limit has been reached."};
  if(Number(amount)<Number(coupon.minimum_order)) return {valid:false,message:"Minimum order for this coupon is ₹"+Number(coupon.minimum_order).toLocaleString("en-IN")+"."};
  const discount=Math.min(Number(amount),Math.floor(Number(amount)*Number(coupon.discount_percent)/100));
  return {valid:true,code:coupon.code,discount,percent:Number(coupon.discount_percent),minimumOrder:Number(coupon.minimum_order),expiresOn:coupon.expires_on};
}

async function createOrder(env, body) {
  const db = env.DB;
  await ensureProductSaleColumn(db);
  await ensureCouponTable(db);
  await ensureOrderUpdateColumns(db);
  await ensureLoyaltyTables(db);
  const customer = body.customer || body;

  const name = String(customer.name || customer.customer_name || "").trim();
  const phone = String(customer.phone || "").replace(/\s/g, "");
  const address = String(customer.address || "").trim();
  const city = String(customer.city || "").trim();
  const state = String(customer.state || "").trim();
  const pincode = String(customer.pincode || "").trim();
  const email = String(customer.email || "").trim();

  if (!name || !phone || !email || !address || !city || !state || !pincode) {
    return json({ success:false, message:"Please provide name, phone, email, address, city, state and PIN code." },400);
  }
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return json({success:false,message:"Please enter a valid customer email address."},400);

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
    SELECT id, name, price, sale_price, stock, active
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

    const regularPrice = Number(product.price);
    const salePrice = Number(product.sale_price);
    const price = Number.isSafeInteger(salePrice) && salePrice > 0 && salePrice < regularPrice ? salePrice : regularPrice;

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
    return json({ success:false, message:"Invalid order total." },400);
  }

  let couponCode = String(body.couponCode || "").trim().toUpperCase();
  let discountAmount = 0;
  if (couponCode) {
    const coupon = await checkCoupon(db,couponCode,subtotal);
    if (!coupon.valid) return json({success:false,message:coupon.message},400);
    couponCode = coupon.code;
    discountAmount = coupon.discount;
  }
  const totalAfterCoupon = subtotal - discountAmount;
  const referralCode=String(body.referralCode||"").trim().toUpperCase();
  let referralDiscount=0,referrerEmail="";
  if(referralCode){
    const buyerEmail=email.trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail)) return json({success:false,message:"Enter your email to use a referral code."},400);
    const referralSession=await getLoyaltySession(db,String(body.loyaltySessionToken||""));
    if(!referralSession || referralSession.email!==buyerEmail) return json({success:false,message:"Verify your checkout email with OTP before using a referral code."},401);
    const referrer=await db.prepare("SELECT email FROM customer_referral_codes WHERE code=?").bind(referralCode).first();
    if(!referrer) return json({success:false,message:"Referral code is invalid."},400);
    referrerEmail=String(referrer.email||"").toLowerCase();
    if(!referrerEmail || referrerEmail===buyerEmail) return json({success:false,message:"You cannot use your own referral code."},400);
    if(subtotal<300) return json({success:false,message:"Referral discount requires a minimum order of ₹300."},400);
    const prior=await db.prepare("SELECT order_number FROM orders WHERE lower(email)=? LIMIT 1").bind(buyerEmail).first();
    const used=await db.prepare("SELECT order_number FROM referral_attributions WHERE referred_email=?").bind(buyerEmail).first();
    if(prior || used) return json({success:false,message:"Referral discount is only for a customer's first order."},400);
    referralDiscount=Math.floor(subtotal*0.15);
  }
  const pointsToRedeem=Number(body.loyaltyPointsToRedeem||0);
  let loyaltyEmail="";
  if(!Number.isSafeInteger(pointsToRedeem)||pointsToRedeem<0) return json({success:false,message:"Invalid loyalty points amount."},400);
  if(pointsToRedeem>0){
    await ensureLoyaltyTables(db);
    const session=await getLoyaltySession(db,String(body.loyaltySessionToken||""));
    loyaltyEmail=String(customer.email||"").trim().toLowerCase();
    if(!session || session.email!==loyaltyEmail) return json({success:false,message:"Verify this checkout email with OTP before redeeming points."},401);
    const balance=await getLoyaltyBalance(db,loyaltyEmail);
    if(pointsToRedeem>balance) return json({success:false,message:"You do not have enough loyalty points."},400);
    if(pointsToRedeem%10!==0) return json({success:false,message:"Redeem points in multiples of 10. 10 points = ₹1."},400);
    if(pointsToRedeem/10>totalAfterCoupon-referralDiscount) return json({success:false,message:"Redeemed points cannot exceed the order amount after referral discount."},400);
  }
  const loyaltyDiscountAmount=pointsToRedeem/10;
  const total = totalAfterCoupon-referralDiscount-loyaltyDiscountAmount;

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
      payment_method, subtotal, total, coupon_code, discount_amount, loyalty_points_redeemed, referral_code, referral_discount
    )
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'COD', ?, ?, ?, ?, ?, ?, ?
    WHERE
      (SELECT COUNT(*) FROM products
       WHERE id IN (${placeholders})) = ?
      AND NOT EXISTS (
        SELECT 1 FROM products
        WHERE ${stockConditions}
      )
      AND (? = 0 OR EXISTS (SELECT 1 FROM loyalty_ledger WHERE reference=? AND email=? AND points=?))
      AND (? = '' OR EXISTS (SELECT 1 FROM coupon_redemptions WHERE order_number=?))
      AND (? = '' OR EXISTS (SELECT 1 FROM referral_attributions WHERE order_number=?))
  `).bind(
    orderNumber, name, phone, email,
    address, city, state, pincode,
    subtotal, total, couponCode || null, discountAmount, pointsToRedeem, referralCode || null, referralDiscount,
    ...productIds,
    productIds.length,
    ...productIds.flatMap(id => [id, quantities.get(id)]),
    pointsToRedeem,"redeem:"+orderNumber,loyaltyEmail,-pointsToRedeem,couponCode,orderNumber,referralCode,orderNumber
  );

  // All statements are submitted as one D1 batch.
  // If an order cannot be inserted, the order-item
  // foreign key prevents a partial order from being saved.
  const statements = [];
  if(couponCode) {
    statements.push(db.prepare("INSERT INTO coupon_redemptions(order_number,code) SELECT ?,? WHERE EXISTS (SELECT 1 FROM coupons WHERE code=? AND active=1 AND expires_on>=? AND (usage_limit IS NULL OR used_count<usage_limit))").bind(orderNumber,couponCode,couponCode,new Date().toISOString().slice(0,10)));
    statements.push(db.prepare("UPDATE coupons SET used_count=used_count+1 WHERE code=? AND EXISTS (SELECT 1 FROM coupon_redemptions WHERE order_number=?)").bind(couponCode,orderNumber));
  }
  if(pointsToRedeem>0) statements.push(db.prepare("INSERT INTO loyalty_ledger(email,points,type,reference) SELECT ?,?,'redeem',? WHERE (SELECT COALESCE(SUM(points),0) FROM loyalty_ledger WHERE email=?) >= ?").bind(loyaltyEmail,-pointsToRedeem,"redeem:"+orderNumber,loyaltyEmail,pointsToRedeem));
  if(referralCode) statements.push(db.prepare("INSERT INTO referral_attributions(referred_email,referrer_email,code,order_number) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM orders WHERE lower(email)=?) AND NOT EXISTS (SELECT 1 FROM referral_attributions WHERE referred_email=?)").bind(email.trim().toLowerCase(),referrerEmail,referralCode,orderNumber,email.trim().toLowerCase(),email.trim().toLowerCase()));
  statements.push(insertOrder);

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

  await sendOrderNotification(env, {
    orderNumber, name, phone, email, address, city, state, pincode,
    items: orderItems, total, subtotal, discountAmount, couponCode
  });
  await sendLowStockAlerts(env,db,orderNumber,orderItems);
  let customerEmailSent=false, customerEmailError="";
  if(email) {
    const itemSummary=orderItems.map(item=>item.name+" × "+item.quantity).join("\n");
    const confirmationText=["Namaste "+name+",","","Thank you for shopping with RaVastra! Your Cash on Delivery order has been received.","","Order number: "+orderNumber,"Items:",itemSummary,"","Order total: ₹"+total,"Payment: Cash on Delivery","Current status: New","","We will update you when your order is confirmed and share the expected delivery date.","","RaVastra Team"].join("\n");
    const customerMail=await sendCustomerEmail(env,email,"RaVastra order received — "+orderNumber,confirmationText);
    customerEmailSent=customerMail.sent; customerEmailError=customerMail.error;
    if(!customerMail.sent) console.error("CUSTOMER_ORDER_EMAIL_FAILED",customerMail.error);
  }

  return json({
    success: true,
    orderNumber,
    paymentMethod: "COD",
    subtotal,
    discountAmount,
    couponCode: couponCode || null,
    loyaltyPointsRedeemed:pointsToRedeem,
    loyaltyDiscountAmount,
    referralCode:referralCode||null,
    referralDiscount,
    total,
    customerEmailSent,
    customerEmailError,
    message: customerEmailSent ? "Order placed. Confirmation email sent." : "Order placed, but confirmation email could not be sent: "+customerEmailError
  }, 201);
}


const hex = bytes => [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("");
const sha256 = async value => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
const passwordHash = async password => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:100000,hash:"SHA-256"},key,256);
  return "pbkdf2$100000$"+hex(salt)+"$"+hex(bits);
};
const verifyPassword = async (password, stored) => {
  const [kind, rounds, saltHex, expected] = String(stored||"").split("$");
  if(kind!=="pbkdf2" || Number(rounds)!==100000 || !saltHex || !expected) return false;
  const salt = new Uint8Array(saltHex.match(/.{2}/g).map(x=>parseInt(x,16)));
  const key = await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:100000,hash:"SHA-256"},key,256);
  return hex(bits)===expected;
};
async function ensureLoyaltyTables(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS loyalty_otps (email TEXT PRIMARY KEY, otp_hash TEXT NOT NULL, expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS loyalty_sessions (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires_at TEXT NOT NULL)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS loyalty_ledger (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, points INTEGER NOT NULL, type TEXT NOT NULL, reference TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS customer_referral_codes (code TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS referral_attributions (referred_email TEXT PRIMARY KEY, referrer_email TEXT NOT NULL, code TEXT NOT NULL, order_number TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
  for (const [column,definition] of [["referral_code","TEXT"],["referral_discount","INTEGER NOT NULL DEFAULT 0"]]) {
    try { await db.prepare("ALTER TABLE orders ADD COLUMN "+column+" "+definition).run(); }
    catch(error) { if(!String(error?.message||error).toLowerCase().includes("duplicate column")) throw error; }
  }
}
async function ensureCustomerProfileTable(db) {
  await db.prepare("CREATE TABLE IF NOT EXISTS customer_profiles (email TEXT PRIMARY KEY, full_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', pincode TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
}
async function getOrCreateReferralCode(db,email) {
  const existing=await db.prepare("SELECT code FROM customer_referral_codes WHERE email=?").bind(email).first();
  if(existing?.code) return existing.code;
  for(let attempt=0;attempt<3;attempt++){
    const code="RAV"+Array.from(crypto.getRandomValues(new Uint8Array(4))).map(x=>x.toString(16).padStart(2,"0")).join("").toUpperCase();
    await db.prepare("INSERT OR IGNORE INTO customer_referral_codes(code,email) VALUES(?,?)").bind(code,email).run();
    const row=await db.prepare("SELECT code FROM customer_referral_codes WHERE email=?").bind(email).first();
    if(row?.code) return row.code;
  }
  throw new Error("Could not create a referral code.");
}
async function getLoyaltySession(db, token) {
  if(!token) return null;
  const tokenHash=await sha256(token);
  const session=await db.prepare("SELECT email FROM loyalty_sessions WHERE token_hash=? AND expires_at > CURRENT_TIMESTAMP").bind(tokenHash).first();
  if(!session) return null;
  // Keep customers signed in for 30 days, extending the session while it is actively used.
  const renewedExpiry=new Date(Date.now()+30*24*60*60*1000).toISOString().replace("T"," ").slice(0,19);
  await db.prepare("UPDATE loyalty_sessions SET expires_at=? WHERE token_hash=?").bind(renewedExpiry,tokenHash).run();
  return session;
}
async function getLoyaltyBalance(db,email) {
  const row=await db.prepare("SELECT COALESCE(SUM(points),0) AS balance FROM loyalty_ledger WHERE email=?").bind(email).first();
  return Math.max(0,Number(row?.balance||0));
};
const cookieToken = request => (request.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("rv_admin="))?.slice(9)||"";
const adminAuth = async (request, db) => {
  const token=cookieToken(request);
  if(!token) return null;
  const row=await db.prepare("SELECT admins.id, admins.username FROM admin_sessions JOIN admins ON admins.id=admin_sessions.admin_id WHERE admin_sessions.token_hash=? AND admin_sessions.expires_at > CURRENT_TIMESTAMP").bind(await sha256(token)).first();
  return row||null;
};
const adminJson = (data,status=200,headers={}) => new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",...headers}});
const requireAdmin = async (request,db) => {
  const admin=await adminAuth(request,db);
  return admin;
};
async function adminRoutes(request,env,url) {
  const db=env.DB, path=url.pathname, method=request.method;
  if (["POST","PUT","PATCH","DELETE"].includes(method) && request.headers.get("Origin") !== url.origin) return adminJson({success:false,message:"Request origin rejected."},403);
  if(method==="POST" && path==="/api/admin/setup"){
    try {
      const body=await request.json();
      if(!env.ADMIN_SETUP_SECRET || body.setupSecret!==env.ADMIN_SETUP_SECRET) return adminJson({success:false,message:"Invalid setup secret."},403);
      const count=await db.prepare("SELECT COUNT(*) AS n FROM admins").first();
      if(Number(count?.n||0)>0) return adminJson({success:false,message:"Admin setup is already complete."},409);
      const username=String(body.username||"").trim();
      const password=String(body.password||"");
      if(!/^[a-zA-Z0-9_.-]{3,40}$/.test(username) || password.length<12) return adminJson({success:false,message:"Use a 3-40 character username and a password of at least 12 characters."},400);
      await db.prepare("INSERT INTO admins(username,password_hash) VALUES(?,?)").bind(username,await passwordHash(password)).run();
      return adminJson({success:true,message:"Admin account created. Remove ADMIN_SETUP_SECRET after setup."},201);
    } catch (error) {
      console.error("ADMIN_SETUP_FAILURE", error?.stack || error?.message || String(error));
      return adminJson({success:false,message:"Admin setup diagnostic: "+String(error?.message || error)},500);
    }
  }
  if(method==="POST" && path==="/api/admin/login"){
    const body=await request.json(), username=String(body.username||"").trim(), password=String(body.password||"");
    const admin=await db.prepare("SELECT id,username,password_hash FROM admins WHERE username=?").bind(username).first();
    if(!admin || !(await verifyPassword(password,admin.password_hash))) return adminJson({success:false,message:"Incorrect username or password."},401);
    const token=hex(crypto.getRandomValues(new Uint8Array(32)));
    const expires=new Date(Date.now()+8*60*60*1000).toISOString().replace("T"," ").slice(0,19);
    await db.prepare("INSERT INTO admin_sessions(token_hash,admin_id,expires_at) VALUES(?,?,?)").bind(await sha256(token),admin.id,expires).run();
    return adminJson({success:true,username:admin.username},200,{"Set-Cookie":`rv_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=28800`});
  }
  if(path.startsWith("/api/admin/")){
    const admin=await requireAdmin(request,db);
    if(!admin) return adminJson({success:false,message:"Authentication required."},401);
    if(method==="POST" && path==="/api/admin/logout"){
      const token=cookieToken(request);
      await db.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(await sha256(token)).run();
      return adminJson({success:true},200,{"Set-Cookie":"rv_admin=; HttpOnly; Secure; SameSite=Strict; Path=/api/admin; Max-Age=0"});
    }
    if(method==="GET" && path==="/api/admin/me") return adminJson({success:true,username:admin.username});
    if(method==="GET" && path==="/api/admin/upi-settings"){
      await db.prepare("CREATE TABLE IF NOT EXISTS store_payment_settings (id INTEGER PRIMARY KEY CHECK(id=1), upi_id TEXT NOT NULL DEFAULT '', payee_name TEXT NOT NULL DEFAULT 'RaVastra')").run();
      const settings=await db.prepare("SELECT upi_id,payee_name FROM store_payment_settings WHERE id=1").first();
      return adminJson({success:true,settings:settings||{upi_id:"",payee_name:"RaVastra"}});
    }
    if(method==="PUT" && path==="/api/admin/upi-settings"){
      await db.prepare("CREATE TABLE IF NOT EXISTS store_payment_settings (id INTEGER PRIMARY KEY CHECK(id=1), upi_id TEXT NOT NULL DEFAULT '', payee_name TEXT NOT NULL DEFAULT 'RaVastra')").run();
      const b=await request.json(), upiId=String(b.upiId||"").trim().toLowerCase(), payeeName=String(b.payeeName||"RaVastra").trim().slice(0,80);
      if(upiId && !/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9.-]{2,64}$/.test(upiId)) return adminJson({success:false,message:"Enter a valid UPI ID, for example name@bank."},400);
      if(!payeeName) return adminJson({success:false,message:"Enter the payee name."},400);
      await db.prepare("INSERT INTO store_payment_settings(id,upi_id,payee_name) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET upi_id=excluded.upi_id,payee_name=excluded.payee_name").bind(upiId,payeeName).run();
      return adminJson({success:true,message:"UPI settings saved."});
    }
    if(method==="GET" && path==="/api/admin/coupons"){
      await ensureCouponTable(db);
      const r=await db.prepare("SELECT code,discount_percent,minimum_order,expires_on,active,usage_limit,used_count FROM coupons ORDER BY code").all();
      return adminJson({success:true,coupons:r.results||[]});
    }
    if(method==="POST" && path==="/api/admin/coupons"){
      await ensureCouponTable(db);
      const b=await request.json(), code=String(b.code||"").trim().toUpperCase();
      const percent=Number(b.discount_percent), minimum=Number(b.minimum_order), expires=String(b.expires_on||"").trim();
      const limit=b.usage_limit===""||b.usage_limit===null||b.usage_limit===undefined?null:Number(b.usage_limit);
      if(!/^[A-Z0-9_-]{3,30}$/.test(code)) return adminJson({success:false,message:"Coupon code must be 3-30 letters, numbers, hyphens or underscores."},400);
      if(!Number.isInteger(percent)||percent<1||percent>90||!Number.isSafeInteger(minimum)||minimum<0||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(expires)||!(limit===null||(Number.isSafeInteger(limit)&&limit>0))) return adminJson({success:false,message:"Enter a discount from 1-90%, valid minimum order, expiry and usage limit."},400);
      try { await db.prepare("INSERT INTO coupons(code,discount_percent,minimum_order,expires_on,active,usage_limit) VALUES(?,?,?,?,?,?)").bind(code,percent,minimum,expires,b.active===false?0:1,limit).run(); }
      catch(error) { if(String(error?.message||error).toLowerCase().includes("unique")) return adminJson({success:false,message:"This coupon code already exists."},409); throw error; }
      return adminJson({success:true,message:"Coupon created."},201);
    }
    const couponMatch=path.match(/^\/api\/admin\/coupons\/([A-Z0-9_-]{3,30})$/i);
    if(couponMatch && method==="PUT"){
      await ensureCouponTable(db);
      const code=decodeURIComponent(couponMatch[1]).toUpperCase(), b=await request.json();
      const percent=Number(b.discount_percent), minimum=Number(b.minimum_order), expires=String(b.expires_on||"").trim();
      const limit=b.usage_limit===""||b.usage_limit===null||b.usage_limit===undefined?null:Number(b.usage_limit);
      if(!Number.isInteger(percent)||percent<1||percent>90||!Number.isSafeInteger(minimum)||minimum<0||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(expires)||!(limit===null||(Number.isSafeInteger(limit)&&limit>0))||![true,false,0,1].includes(b.active)) return adminJson({success:false,message:"Enter valid coupon settings."},400);
      const r=await db.prepare("UPDATE coupons SET discount_percent=?,minimum_order=?,expires_on=?,active=?,usage_limit=? WHERE code=?").bind(percent,minimum,expires,b.active===true||b.active===1?1:0,limit,code).run();
      return adminJson({success:true,changes:r.meta?.changes||0,message:"Coupon updated."});
    }
    if(method==="GET" && path==="/api/admin/products"){
      await ensureProductSaleColumn(db);
      const r=await db.prepare("SELECT id,name,description,category,materials,price,sale_price,image,stock,active,created_at FROM products ORDER BY created_at DESC").all();
      return adminJson({success:true,products:r.results||[]});
    }
    if(method==="POST" && path==="/api/admin/products"){
      await ensureProductSaleColumn(db);
      const b=await request.json(), name=String(b.name||"").trim(), category=String(b.category||"").trim(), price=Number(b.price), stock=Number(b.stock), salePrice=b.sale_price==null||b.sale_price===""?null:Number(b.sale_price);
      if(!name||!category||!Number.isSafeInteger(price)||price<0||!Number.isInteger(stock)||stock<0) return adminJson({success:false,message:"Name, category, valid price and stock are required."},400);
      if(salePrice!==null&&(!Number.isSafeInteger(salePrice)||salePrice<=0||salePrice>=price)) return adminJson({success:false,message:"Sale price must be greater than 0 and lower than the regular price."},400);
      await db.prepare("INSERT INTO products(name,description,category,materials,price,sale_price,image,stock,active) VALUES(?,?,?,?,?,?,?,?,?)").bind(name,String(b.description||""),category,String(b.materials||""),price,salePrice,String(b.image||""),stock,b.active===false?0:1).run();
      return adminJson({success:true,message:"Product added."},201);
    }
    const productMatch=path.match(/^\/api\/admin\/products\/(\d+)$/);
    if(productMatch && method==="PUT"){
      await ensureProductSaleColumn(db);
      const id=Number(productMatch[1]), b=await request.json(), name=String(b.name||"").trim(), category=String(b.category||"").trim(), price=Number(b.price), stock=Number(b.stock), salePrice=b.sale_price==null||b.sale_price===""?null:Number(b.sale_price);
      if(!name||!category||!Number.isSafeInteger(price)||price<0||!Number.isInteger(stock)||stock<0) return adminJson({success:false,message:"Invalid product fields."},400);
      if(salePrice!==null&&(!Number.isSafeInteger(salePrice)||salePrice<=0||salePrice>=price)) return adminJson({success:false,message:"Sale price must be greater than 0 and lower than the regular price."},400);
      const r=await db.prepare("UPDATE products SET name=?,description=?,category=?,materials=?,price=?,sale_price=?,image=?,stock=?,active=?,low_stock_notified_at=CASE WHEN ?>5 THEN NULL ELSE low_stock_notified_at END,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(name,String(b.description||""),category,String(b.materials||""),price,salePrice,String(b.image||""),stock,b.active===false?0:1,stock,id).run();
      return adminJson({success:true,changes:r.meta?.changes||0});
    }
    if(productMatch && method==="DELETE"){
      const id=Number(productMatch[1]);
      const r=await db.prepare("UPDATE products SET active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(id).run();
      return adminJson({success:true,changes:r.meta?.changes||0,message:"Product hidden from storefront."});
    }
    if(method==="GET" && path==="/api/admin/collections"){
      await ensureCollectionTable(db);
      await ensureCollectionTable(db);
      const r=await db.prepare("SELECT id,request_number,customer_name,phone,email,material,quantity,address,status,pickup_date,created_at,photo_key FROM collection_requests ORDER BY created_at DESC LIMIT 200").all();
      const requests=(r.results||[]).map(({photo_key,...item})=>({...item,photoAvailable:!!photo_key}));
      return adminJson({success:true,requests});
    }
    const collectionPhotoMatch=path.match(/^\/api\/admin\/collections\/(\d+)\/photo$/);
    if(collectionPhotoMatch && method==="GET"){
      if(!env.COLLECTION_PHOTOS) return adminJson({success:false,message:"Collection photo storage is not configured."},503);
      await ensureCollectionTable(db);
      const item=await db.prepare("SELECT photo_key FROM collection_requests WHERE id=?").bind(Number(collectionPhotoMatch[1])).first();
      if(!item?.photo_key) return adminJson({success:false,message:"No photo is saved for this request."},404);
      const object=await env.COLLECTION_PHOTOS.get(item.photo_key);
      if(!object) return adminJson({success:false,message:"Saved photo could not be found."},404);
      return new Response(object.body,{headers:{"Content-Type":object.httpMetadata?.contentType||"application/octet-stream","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
    }
    const collectionMatch=path.match(/^\/api\/admin\/collections\/(\d+)$/);
    if(collectionMatch && method==="PATCH"){
      await ensureCollectionTable(db);
      const body=await request.json();
      const status=String(body.status||"");
      const pickupDate=String(body.pickupDate||"").trim();
      if(!["Pending","Accepted","Collected","Completed","Rejected"].includes(status)) return adminJson({success:false,message:"Invalid collection request status."},400);
      if(pickupDate && !/^\d{4}-\d{2}-\d{2}$/.test(pickupDate)) return adminJson({success:false,message:"Enter a valid pickup date."},400);
      const requestId=Number(collectionMatch[1]);
      const existing=await db.prepare("SELECT request_number,customer_name,phone,email,material,address,status,pickup_date FROM collection_requests WHERE id=?").bind(requestId).first();
      if(!existing) return adminJson({success:false,message:"Collection request not found."},404);
      const nextPickupDate=pickupDate || existing.pickup_date || null;
      const r=await db.prepare("UPDATE collection_requests SET status=?,pickup_date=? WHERE id=?").bind(status,nextPickupDate,requestId).run();
      if(!r.meta?.changes) return adminJson({success:false,message:"Collection request status was not changed."},404);
      let emailNotificationSent=false;
      let emailNotificationError="";
      if(existing.status!==status || existing.pickup_date!==nextPickupDate){
        if(!existing.email){
          emailNotificationError="Customer email was not provided for this older request.";
        } else {
          const statusMessages={
            Pending:{subject:"RaVastra: We received your collection request",heading:"Your request has been received",body:"Thank you for contacting RaVastra. We have received your Give Waste collection request and our team will review it shortly.",next:"We will update you when the request is reviewed."},
            Accepted:{subject:"RaVastra: Your collection request is accepted",heading:"Good news! Your request is accepted",body:"Our team has accepted your Give Waste collection request.",next:"Our team will contact you to coordinate the collection."},
            Collected:{subject:"RaVastra: Your items have been collected",heading:"Collection completed",body:"The items listed in your Give Waste request have been collected by our team.",next:"Thank you for helping give reusable materials a new life."},
            Completed:{subject:"RaVastra: Your collection request is complete",heading:"Your request is successfully completed",body:"Your Give Waste collection request has been marked as completed.",next:"Your contribution helps reduce waste and support reuse. Thank you!"},
            Rejected:{subject:"RaVastra: Update about your collection request",heading:"An update about your request",body:"We are sorry, but we are unable to accept this Give Waste collection request at this time.",next:"Please contact the RaVastra team if you need more information."}
          };
          const copy=statusMessages[status]||{subject:"RaVastra: Collection request update",heading:"Your request status has changed",body:"Your Give Waste collection request has been updated.",next:"Please contact RaVastra if you have questions."};
          const subject=copy.subject;
          const emailText=["Namaste "+existing.customer_name+",","",copy.heading,"",copy.body,"",copy.next,"","Request number: "+existing.request_number,"Previous status: "+(existing.status||"New"),"Current status: "+status,"Item: "+existing.material,"Pickup address: "+existing.address,"Expected pickup date: "+(nextPickupDate||"To be confirmed"),"","Thank you,","RaVastra Team"].join("\n");
          if(env.GMAIL_SCRIPT_URL && env.GMAIL_SCRIPT_SECRET){
            try{
              const gmailResponse=await fetch(env.GMAIL_SCRIPT_URL,{
                method:"POST",
                headers:{"Content-Type":"application/json"},
                body:JSON.stringify({secret:env.GMAIL_SCRIPT_SECRET,to:existing.email,subject,text:emailText})
              });
              const gmailResult=await gmailResponse.json().catch(()=>({success:false,message:"Gmail script returned an unreadable response."}));
              emailNotificationSent=gmailResponse.ok && gmailResult.success===true;
              if(!emailNotificationSent) emailNotificationError=gmailResult.message||("Gmail script returned HTTP "+gmailResponse.status);
            }catch(error){
              emailNotificationError=error?.message||String(error);
            }
          } else {
            emailNotificationError="Gmail notification is not configured. Set GMAIL_SCRIPT_URL and GMAIL_SCRIPT_SECRET in Cloudflare; Resend fallback is disabled for customer status emails.";
          }
          if(emailNotificationError) console.error("COLLECTION_STATUS_EMAIL_FAILED",emailNotificationError);
        }
      }
      return adminJson({success:true,message:"Collection request status updated.",changes:r.meta.changes,emailNotificationSent,emailNotificationError});
    }
    if(method==="GET" && path==="/api/admin/referrals"){
      await ensureLoyaltyTables(db);
      const [summary,rows]=await Promise.all([
        db.prepare("SELECT COUNT(*) AS referredCustomers,COALESCE(SUM(o.referral_discount),0) AS discountsGiven FROM referral_attributions a LEFT JOIN orders o ON o.order_number=a.order_number").first(),
        db.prepare("SELECT a.order_number,a.referred_email,a.referrer_email,a.code,a.created_at,o.status,o.total,COALESCE((SELECT points FROM loyalty_ledger l WHERE l.reference='referral:'||o.id),0) AS reward_points FROM referral_attributions a LEFT JOIN orders o ON o.order_number=a.order_number ORDER BY a.created_at DESC LIMIT 100").all()
      ]);
      return adminJson({success:true,summary:summary||{},referrals:(rows.results||[]).map(row=>{
            const parts=String(row.referred_email||"").split("@");
            const friendLabel=parts.length===2?(parts[0].length<3?parts[0][0]+"••":parts[0].slice(0,2)+"•••")+"@"+parts[1]:"RaVastra friend";
            return {friendLabel,created_at:row.created_at,status:row.status,order_number:row.order_number};
          })});
    }
    if(method==="GET" && path==="/api/admin/analytics"){
      await ensureOrderUpdateColumns(db);
      await ensureCollectionTable(db);
      const indiaDayStart="datetime('now','+5 hours','+30 minutes','start of day','-5 hours','-30 minutes')";
      const [summary,topProducts,recentOrders,collections,lowStock,dailyReport]=await Promise.all([
        db.prepare(`SELECT COUNT(*) AS totalOrders,
          SUM(CASE WHEN status='Delivered' THEN 1 ELSE 0 END) AS deliveredOrders,
          SUM(CASE WHEN status IN ('New','Confirmed') THEN 1 ELSE 0 END) AS pendingOrders,
          SUM(CASE WHEN status='Processing' THEN 1 ELSE 0 END) AS processingOrders,
          SUM(CASE WHEN status='Shipped' THEN 1 ELSE 0 END) AS shippedOrders,
          SUM(CASE WHEN status='Cancelled' THEN 1 ELSE 0 END) AS cancelledOrders,
          SUM(CASE WHEN status='Delivered' THEN total ELSE 0 END) AS deliveredRevenue,
          SUM(CASE WHEN status<>'Cancelled' THEN total ELSE 0 END) AS activeOrderValue,
          SUM(CASE WHEN status<>'Cancelled' THEN 1 ELSE 0 END) AS activeOrders
          FROM orders`).first(),
        db.prepare(`SELECT product_id,product_name,SUM(quantity) AS units_sold,
          SUM(quantity*unit_price) AS sales_value
          FROM order_items oi JOIN orders o ON o.id=oi.order_id
          WHERE o.status<>'Cancelled'
          GROUP BY product_id,product_name ORDER BY units_sold DESC LIMIT 5`).all(),
        db.prepare("SELECT order_number,customer_name,total,status,created_at FROM orders ORDER BY created_at DESC LIMIT 8").all(),
        db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('Pending','New') THEN 1 ELSE 0 END) AS pending FROM collection_requests").first(),
        db.prepare("SELECT id,name,stock,category FROM products WHERE active=1 AND stock<=5 ORDER BY stock ASC,name ASC LIMIT 100").all(),
        db.prepare("SELECT COUNT(*) AS ordersToday, COALESCE(SUM(CASE WHEN status='Delivered' THEN total ELSE 0 END),0) AS deliveredSalesToday, COALESCE(SUM(CASE WHEN payment_status='Paid' THEN total ELSE 0 END),0) AS paidOrdersValueToday, SUM(CASE WHEN status IN ('New','Confirmed','Processing','Shipped') THEN 1 ELSE 0 END) AS activeOrdersToday FROM orders WHERE datetime(created_at)>="+indiaDayStart).first()
      ]);
      return adminJson({success:true,summary:summary||{},dailyReport:dailyReport||{},topProducts:topProducts.results||[],recentOrders:recentOrders.results||[],collections:collections||{},lowStockProducts:lowStock.results||[],lowStockThreshold:5});
    }
    if(method==="GET" && path==="/api/admin/support"){
      await ensureSupportRequestsTable(db);
      const r=await db.prepare("SELECT id,ticket_number,customer_name,email,phone,order_number,topic,message,status,priority,admin_note,admin_reply,admin_reply_at,created_at,image_data,image_type,custom_price,production_note FROM support_requests ORDER BY CASE status WHEN 'Open' THEN 0 WHEN 'In Progress' THEN 1 ELSE 2 END,created_at DESC LIMIT 500").all();
      return adminJson({success:true,tickets:r.results||[]});
    }
    const supportMatch=path.match(/^\/api\/admin\/support\/(\d+)$/);
    if(supportMatch && method==="PATCH"){
      await ensureSupportRequestsTable(db);
      const body=await request.json(),status=String(body.status||"");
      const priority=["High","Medium","Low"].includes(String(body.priority||""))?String(body.priority):"Medium";
      const note=String(body.adminNote||"").trim().slice(0,1000);
      const adminReply=String(body.adminReply||"").trim().slice(0,1500);
      if(!["Open","In Progress","Resolved","Accepted","Awaiting Customer","Design Confirmed","In Production","Ready for Dispatch","Completed","Rejected"].includes(status)) return adminJson({success:false,message:"Invalid request status."},400);
      const id=Number(supportMatch[1]);
      const ticket=await db.prepare("SELECT ticket_number,customer_name,email,topic,status,admin_reply FROM support_requests WHERE id=?").bind(id).first();
      if(!ticket) return adminJson({success:false,message:"Support ticket not found."},404);
      const replyChanged=adminReply!==String(ticket.admin_reply||"").trim();
      const customPrice=String(body.customPrice||"").trim().slice(0,30); const productionNote=String(body.productionNote||"").trim().slice(0,1000); const r=await db.prepare("UPDATE support_requests SET status=?,priority=?,admin_note=?,admin_reply=?,admin_reply_at=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE admin_reply_at END,custom_price=?,production_note=? WHERE id=?").bind(status,priority,note,adminReply,replyChanged?1:0,customPrice,productionNote,id).run();
      if(!r.meta?.changes) return adminJson({success:false,message:"Support ticket not found."},404);
      let emailNotificationSent=false,emailNotificationError="",replyEmailNotificationSent=false,replyEmailNotificationError="",memoryStatusEmailNotificationSent=false,memoryStatusEmailNotificationError="";
      const statusChanged=status!==String(ticket.status||"");
      const isMemoryRequest=/(photography booking request|custom frames & memory diaries)/i.test(String(ticket.topic||""));
      if(isMemoryRequest && statusChanged){
        const subject="RaVastra Memories & Photography update — "+ticket.ticket_number;
        const message=[
          "Namaste "+(ticket.customer_name||"Customer")+",",
          "",
          "Your RaVastra Memories & Photography request has been updated.",
          "",
          "Ticket Number: "+ticket.ticket_number,
          "Request: "+ticket.topic,
          "Current Status: "+status,
          customPrice?"Quoted Price: ₹"+customPrice:"",
          adminReply?"Message from RaVastra:":""
          ,adminReply,
          "",
          "You can track your request on the RaVastra Memories & Photography page using your ticket number and registered email address.",
          "",
          "Regards,",
          "RaVastra Memories & Photography Team"
        ].filter(Boolean).join("\\n");
        const emailResult=await sendCustomerEmail(env,ticket.email,subject,message);
        memoryStatusEmailNotificationSent=emailResult.sent;
        memoryStatusEmailNotificationError=emailResult.error;
        if(!emailResult.sent) console.error("MEMORIES_STATUS_EMAIL_FAILED",ticket.ticket_number,emailResult.error);
      } else if(status==="Resolved" && statusChanged){
        const subject="Your RaVastra support ticket has been resolved — "+ticket.ticket_number;
        const message=[
          "Namaste "+(ticket.customer_name||"Customer")+",",
          "",
          "We are happy to inform you that your RaVastra support request has been marked as Resolved.",
          "",
          "Ticket Number: "+ticket.ticket_number,
          "Topic: "+ticket.topic,
          "",
          "Thank you for contacting RaVastra Support.",
          "If you still need help, please submit a new support request through our Customer Support Centre.",
          "",
          "Regards,",
          "RaVastra Support Team"
        ].join("\\n");
        const emailResult=await sendCustomerEmail(env,ticket.email,subject,message);
        emailNotificationSent=emailResult.sent;
        emailNotificationError=emailResult.error;
        if(!emailResult.sent) console.error("SUPPORT_RESOLVED_EMAIL_FAILED",ticket.ticket_number,emailResult.error);
      }
      if(adminReply && replyChanged && !(isMemoryRequest && statusChanged)){
        const replySubject="RaVastra Support has replied — "+ticket.ticket_number;
        const replyMessage=["Namaste "+(ticket.customer_name||"Customer")+",","","Our support team has replied to your request.","","Ticket Number: "+ticket.ticket_number,"Topic: "+ticket.topic,"","Reply from RaVastra Support:","",adminReply,"","To check the latest ticket status, visit the Customer Support Centre and enter your ticket number and email address.","","Regards,","RaVastra Support Team"].join("\\n");
        const replyEmail=await sendCustomerEmail(env,ticket.email,replySubject,replyMessage);
        replyEmailNotificationSent=replyEmail.sent;
        replyEmailNotificationError=replyEmail.error;
        if(!replyEmail.sent) console.error("SUPPORT_REPLY_EMAIL_FAILED",ticket.ticket_number,replyEmail.error);
      }
      return adminJson({success:true,message:"Support ticket updated.",emailNotificationSent,emailNotificationError,replyEmailNotificationSent,replyEmailNotificationError,memoryStatusEmailNotificationSent,memoryStatusEmailNotificationError});
    }
    if(method==="GET" && path==="/api/admin/returns"){
      await ensureReturnRequestsTable(db);
      const r=await db.prepare("SELECT id,order_id,order_number,customer_email,reason,status,admin_note,created_at,updated_at FROM return_requests ORDER BY created_at DESC LIMIT 300").all();
      return adminJson({success:true,requests:r.results||[]});
    }
    const returnMatch=path.match(/^\/api\/admin\/returns\/(\d+)$/);
    if(returnMatch && method==="PATCH"){
      await ensureReturnRequestsTable(db);
      const body=await request.json();
      const status=String(body.status||"");
      const note=String(body.adminNote||"").trim().slice(0,500);
      if(!["Pending","Approved","Rejected","Completed"].includes(status)) return adminJson({success:false,message:"Invalid return request status."},400);
      const id=Number(returnMatch[1]);
      const r=await db.prepare("UPDATE return_requests SET status=?,admin_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status,note,id).run();
      if(!r.meta?.changes) return adminJson({success:false,message:"Return request not found."},404);
      return adminJson({success:true,message:"Return request updated."});
    }
    if(method==="GET" && path==="/api/admin/orders"){
      await db.prepare("CREATE TABLE IF NOT EXISTS store_payment_settings (id INTEGER PRIMARY KEY CHECK(id=1), upi_id TEXT NOT NULL DEFAULT '', payee_name TEXT NOT NULL DEFAULT 'RaVastra')").run();
      await ensureOrderCancellationTable(db);
      await ensureOrderUpdateColumns(db);
      const r=await db.prepare("SELECT o.*, (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id) AS item_count, (SELECT reason FROM order_cancellations c WHERE c.order_id=o.id LIMIT 1) AS cancellation_reason FROM orders o ORDER BY o.created_at DESC LIMIT 200").all();
      const paymentSettings=await db.prepare("SELECT upi_id,payee_name FROM store_payment_settings WHERE id=1").first();
      return adminJson({success:true,orders:r.results||[],paymentSettings:paymentSettings||{upi_id:"",payee_name:"RaVastra"}});
    }
    const paymentMatch=path.match(/^\/api\/admin\/orders\/(\d+)\/payment$/);
    if(paymentMatch && method==="PATCH"){
      await ensureOrderUpdateColumns(db);
      const id=Number(paymentMatch[1]), body=await request.json();
      const paymentStatus=String(body.paymentStatus||"");
      if(!["Pending","Paid"].includes(paymentStatus)) return adminJson({success:false,message:"Invalid payment status."},400);
      const order=await db.prepare("SELECT id,payment_status FROM orders WHERE id=?").bind(id).first();
      if(!order) return adminJson({success:false,message:"Order not found."},404);
      await db.prepare("UPDATE orders SET payment_status=? WHERE id=?").bind(paymentStatus,id).run();
      return adminJson({success:true,message:paymentStatus==="Paid"?"Payment marked received. Verify the transaction in your UPI app.":"Payment status reset to Pending."});
    }
    const orderMatch=path.match(/^\/api\/admin\/orders\/(\d+)$/);
    if(orderMatch && method==="PATCH"){
      await ensureOrderUpdateColumns(db);
      const body=await request.json();
      const status=String(body.status||"");
      const deliveryDate=String(body.expectedDeliveryDate||"").trim();
      if(!["New","Confirmed","Processing","Shipped","Delivered","Cancelled"].includes(status)) return adminJson({success:false,message:"Invalid order status."},400);
      if(deliveryDate && !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) return adminJson({success:false,message:"Enter a valid expected delivery date."},400);
      const id=Number(orderMatch[1]);
      await ensureLoyaltyTables(db);
      const existing=await db.prepare("SELECT id,order_number,customer_name,email,status,expected_delivery_date,total,loyalty_points_earned,payment_status FROM orders WHERE id=?").bind(id).first();
      if(!existing) return adminJson({success:false,message:"Order not found."},404);
      if(status==="Delivered" && existing.payment_status!=="Paid") return adminJson({success:false,message:"Verify COD cash or UPI payment and mark payment received before marking this order Delivered."},400);
      const nextDate=deliveryDate || existing.expected_delivery_date || null;
      const r=await db.prepare("UPDATE orders SET status=?,expected_delivery_date=? WHERE id=?").bind(status,nextDate,id).run();
      let emailNotificationSent=false,emailNotificationError="";
      let loyaltyPointsEarned=Number(existing.loyalty_points_earned||0);
      if(status==="Delivered"){
        const referred=await db.prepare("SELECT a.referrer_email,o.id FROM referral_attributions a JOIN orders o ON o.order_number=a.order_number WHERE a.order_number=?").bind(existing.order_number).first();
        if(referred?.referrer_email){
          const referralEarn=await db.prepare("INSERT OR IGNORE INTO loyalty_ledger(email,points,type,reference) VALUES(?,500,'referral',?)").bind(referred.referrer_email,"referral:"+referred.id).run();
          if(Number(referralEarn.meta?.changes||0)>0){
            const referrerBalance=await getLoyaltyBalance(db,referred.referrer_email);
            const owner=await db.prepare("SELECT customer_name FROM orders WHERE lower(email)=? ORDER BY created_at ASC LIMIT 1").bind(referred.referrer_email).first();
            const referralMail=await sendCustomerEmail(env,referred.referrer_email,"RaVastra Referral Reward: 500 points earned",["Namaste "+(owner?.customer_name||"RaVastra customer")+",","","Your referral has completed a Delivered order.","You earned 500 bonus loyalty points (₹50 value).","Your current points balance is "+referrerBalance+".","Thank you for inviting someone to RaVastra!","","RaVastra Team"].join("\n"));
            if(!referralMail.sent) console.error("REFERRAL_REWARD_EMAIL_FAILED",referralMail.error);
          }
        }
      }
      if(status==="Delivered" && existing.email && loyaltyPointsEarned===0){
        const earned=Math.floor(Number(existing.total||0)/100);
        if(earned>0){
          const earnResult=await db.prepare("INSERT OR IGNORE INTO loyalty_ledger(email,points,type,reference) VALUES(?,?,'earn',?)").bind(String(existing.email).trim().toLowerCase(),earned,"earn:"+id).run();
          const ledgerEarn=await db.prepare("SELECT points FROM loyalty_ledger WHERE reference=?").bind("earn:"+id).first();
          loyaltyPointsEarned=Number(ledgerEarn?.points||0);
          if(loyaltyPointsEarned>0) await db.prepare("UPDATE orders SET loyalty_points_earned=? WHERE id=?").bind(loyaltyPointsEarned,id).run();
          if(Number(earnResult.meta?.changes||0)>0){
            const balance=await getLoyaltyBalance(db,String(existing.email).trim().toLowerCase());
            const pointsMail=await sendCustomerEmail(env,existing.email,"RaVastra Rewards: "+loyaltyPointsEarned+" points earned",["Namaste "+existing.customer_name+",","","Your order "+existing.order_number+" has been delivered. Thank you!","You earned "+loyaltyPointsEarned+" loyalty points.","Your current points balance is "+balance+".","100 points = ₹10 discount. You can redeem points on your next order after email OTP verification.","","RaVastra Team"].join("\n"));
            if(!pointsMail.sent) console.error("LOYALTY_POINTS_EMAIL_FAILED",pointsMail.error);
          }
        }
      }
      if(existing.email && (existing.status!==status || existing.expected_delivery_date!==nextDate)){
        const messages={New:["Order received","We have received your RaVastra order."],Confirmed:["Order confirmed","Your RaVastra order is confirmed and we are preparing it."],Processing:["Order is being prepared","Your order is now being processed."],Shipped:["Your order is out for delivery","Your RaVastra order has been shipped and is on its way."],Delivered:["Your order has been delivered","Your RaVastra order has been marked as delivered. Thank you for shopping with RaVastra!"],Cancelled:["Order cancelled","Your RaVastra order has been cancelled. Please contact our team if you need help."]};
        const copy=messages[status];
        const mail=await sendCustomerEmail(env,existing.email,"RaVastra: "+copy[0]+" — "+existing.order_number,["Namaste "+existing.customer_name+",","",copy[1],"","Order number: "+existing.order_number,"Previous status: "+existing.status,"Current status: "+status,"Expected delivery date: "+(nextDate||"To be confirmed"),"","Thank you,","RaVastra Team"].join("\n"));
        emailNotificationSent=mail.sent;emailNotificationError=mail.error;
      } else if(!existing.email) emailNotificationError="Customer did not provide an email address.";
      return adminJson({success:true,changes:r.meta?.changes||0,emailNotificationSent,emailNotificationError,expectedDeliveryDate:nextDate,loyaltyPointsEarned});
    }
    return adminJson({success:false,message:"Admin route not found."},404);
  }
  return null;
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


      if (path.startsWith("/api/admin/")) {
        const result = await adminRoutes(request, env, url);
        if (result) return result;
      }

      if (request.method === "GET" && path === "/api/health") {
        await env.DB.prepare("SELECT 1").first();

        return json({
          success: true,
          database: "connected",
          project: "RaVastra"
        });
      }

      if (request.method === "GET" && path === "/api/coupons") {
        await ensureCouponTable(env.DB);
        const today=new Date().toISOString().slice(0,10);
        const r=await env.DB.prepare("SELECT code,discount_percent,minimum_order,expires_on,usage_limit,used_count FROM coupons WHERE active=1 AND expires_on>=? AND (usage_limit IS NULL OR used_count<usage_limit) ORDER BY discount_percent DESC, code ASC").bind(today).all();
        return json({success:true,coupons:r.results||[]});
      }

      if (request.method === "GET" && path === "/api/coupons/validate") {
        const code=String(url.searchParams.get("code")||"").trim().toUpperCase();
        const amount=Number(url.searchParams.get("amount"));
        if(!code || !Number.isSafeInteger(amount) || amount<=0) return json({success:false,message:"Enter a coupon code and valid cart amount."},400);
        const result=await checkCoupon(env.DB,code,amount);
        return json({success:result.valid,...result},result.valid?200:400);
      }

      if (request.method === "GET" && path === "/api/products") {
        const products = await getProducts(env.DB);

        return json({
          success: true,
          products
        });
      }

      if (request.method === "GET" && path === "/api/reviews") {
        const productId=Number(url.searchParams.get("productId"));
        if(!Number.isInteger(productId)||productId<1) return json({success:false,message:"Valid productId is required."},400);
        return await getProductReviews(env.DB,productId);
      }
      if (request.method === "POST" && path === "/api/reviews") {
        const body=await request.json();
        return await createProductReview(env.DB,body);
      }


      if (request.method === "POST" && path === "/api/support/status") {
        const body=await request.json();
        const ticketNumber=String(body.ticketNumber||"").trim().toUpperCase().slice(0,20);
        const email=String(body.email||"").trim().toLowerCase().slice(0,160);
        if(!/^RVH[A-Z0-9]{6,12}$/.test(ticketNumber)||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
          return json({success:false,message:"Enter a valid ticket number and email address."},400);
        }
        await ensureSupportRequestsTable(env.DB);
        const ticket=await env.DB.prepare("SELECT ticket_number,topic,status,created_at,admin_reply,admin_reply_at,custom_price,production_note FROM support_requests WHERE ticket_number=? AND lower(email)=?").bind(ticketNumber,email).first();
        if(!ticket) return json({success:false,message:"Ticket not found. Please check the ticket number and email address."},404);
        return json({success:true,ticket});
      }

      if (request.method === "POST" && path === "/api/support") {
        const body=await request.json();
        const name=String(body.name||"").trim().slice(0,100);
        const email=String(body.email||"").trim().toLowerCase().slice(0,160);
        const phone=String(body.phone||"").replace(/\s/g,"").slice(0,10);
        const orderNumber=String(body.orderNumber||"").trim().slice(0,40);
        const topic=String(body.topic||"").trim().slice(0,60);
        const message=String(body.message||"").trim().slice(0,1500);
        if(name.length<2||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||! /^[6-9]\d{9}$/.test(phone)||topic.length<2||message.length<10){
          return json({success:false,message:"Please enter valid contact details and a message of at least 10 characters."},400);
        }
        await ensureSupportRequestsTable(env.DB);
        const imageData=String(body.imageData||"").trim();
        const imageType=String(body.imageType||"").trim().toLowerCase();
        if(imageData && (!["image/jpeg","image/png","image/webp"].includes(imageType)||imageData.length>620000||!/^[A-Za-z0-9+/]+={0,2}$/.test(imageData))) return json({success:false,message:"Photo must be JPG, PNG or WEBP and within the upload limit."},400);
        const ticketNumber="RVH"+Date.now().toString().slice(-9);
        await env.DB.prepare("INSERT INTO support_requests(ticket_number,customer_name,email,phone,order_number,topic,message,image_data,image_type) VALUES(?,?,?,?,?,?,?,?,?)").bind(ticketNumber,name,email,phone,orderNumber,topic,message,imageData||null,imageData?imageType:null).run();
        const adminEmail=String(env.ORDER_NOTIFY_EMAIL||"").trim();
        const adminMail=await sendCustomerEmail(env,adminEmail,"RaVastra Memories & Photography request — "+ticketNumber,["NEW RAVASTRA REQUEST","Ticket: "+ticketNumber,"Name: "+name,"Email: "+email,"Phone: "+phone,"Topic: "+topic,"","Request details:",message,"","Customer photo attached: "+(imageData?"Yes — view in Admin Dashboard > Memories & Photography":"No")].join("\n"));
        const customerMail=await sendCustomerEmail(env,email,"RaVastra request received — "+ticketNumber,["Hello "+name+",","Your RaVastra request has been successfully saved.","Ticket number: "+ticketNumber,"Request type: "+topic,"Our team will review your request and contact you.","","Track it on the Memories & Photography page using this ticket number and your email.","","RaVastra Team"].join("\n"));
        return json({success:true,ticketNumber,adminNotified:adminMail.sent,adminEmailError:adminMail.error||"",customerNotified:customerMail.sent,customerEmailError:customerMail.error||"",message:"Your request has been saved successfully."},201);
      }

      if (request.method === "POST" && path === "/api/collections/track") {
        await ensureCollectionTable(env.DB);
        const body=await request.json().catch(()=>({}));
        const requestNumber=String(body.requestNumber||"").trim().toUpperCase();
        const phone=String(body.phone||"").replace(/\s/g,"").replace(/^\+/,"");
        if(!/^RC\d{13}$/.test(requestNumber)||! /^[6-9]\d{9}$/.test(phone)) return json({success:false,message:"Enter a valid request ID and 10-digit mobile number."},400);
        const item=await env.DB.prepare("SELECT request_number,customer_name,material,quantity,status,pickup_date,created_at FROM collection_requests WHERE request_number=? AND REPLACE(REPLACE(phone,' ',''),'+','')=?").bind(requestNumber,phone).first();
        if(!item) return json({success:false,message:"Request not found. Check the request ID and registered mobile number."},404);
        return json({success:true,request:item});
      }

      if (request.method === "POST" && path === "/api/collections") {
        const formData = await request.formData();
        return await createCollection(env, formData);
      }

      if (request.method === "POST" && path === "/api/loyalty/send-otp") {
        await ensureLoyaltyTables(env.DB);
        const body=await request.json(),email=String(body.email||"").trim().toLowerCase();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({success:false,message:"Enter a valid email address."},400);
        const old=await env.DB.prepare("SELECT last_sent_at FROM loyalty_otps WHERE email=?").bind(email).first();
        if(old && Date.now()-Date.parse(old.last_sent_at+" UTC")<60000) return json({success:false,message:"Please wait one minute before requesting another OTP."},429);
        const otp=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0");
        const otpHash=await sha256(email+":"+otp+":"+String(env.GMAIL_SCRIPT_SECRET||""));
        const expires=new Date(Date.now()+10*60*1000).toISOString().replace("T"," ").slice(0,19);
        await env.DB.prepare("INSERT INTO loyalty_otps(email,otp_hash,expires_at,attempts,last_sent_at) VALUES(?,?,?,0,CURRENT_TIMESTAMP) ON CONFLICT(email) DO UPDATE SET otp_hash=excluded.otp_hash,expires_at=excluded.expires_at,attempts=0,last_sent_at=CURRENT_TIMESTAMP").bind(email,otpHash,expires).run();
        const mail=await sendCustomerEmail(env,email,"Your RaVastra Loyalty OTP",["Your RaVastra verification code is: "+otp,"","This code expires in 10 minutes. Do not share it with anyone.","If you did not request this code, you can ignore this email.","","RaVastra Team"].join("\n"));
        if(!mail.sent){await env.DB.prepare("DELETE FROM loyalty_otps WHERE email=?").bind(email).run();return json({success:false,message:"OTP email could not be sent: "+mail.error},502);}
        return json({success:true,message:"OTP sent to your email. It is valid for 10 minutes."});
      }
      if (request.method === "POST" && path === "/api/loyalty/verify-otp") {
        await ensureLoyaltyTables(env.DB);
        const body=await request.json(),email=String(body.email||"").trim().toLowerCase(),otp=String(body.otp||"").trim();
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^\d{6}$/.test(otp)) return json({success:false,message:"Enter your email and 6-digit OTP."},400);
        const row=await env.DB.prepare("SELECT otp_hash,expires_at,attempts FROM loyalty_otps WHERE email=?").bind(email).first();
        if(!row || row.expires_at<=new Date().toISOString().replace("T"," ").slice(0,19) || Number(row.attempts)>=5){
          await env.DB.prepare("DELETE FROM loyalty_otps WHERE email=?").bind(email).run();
          return json({success:false,message:"OTP expired or unavailable. Request a new OTP."},400);
        }
        const candidate=await sha256(email+":"+otp+":"+String(env.GMAIL_SCRIPT_SECRET||""));
        if(candidate!==row.otp_hash){
          await env.DB.prepare("UPDATE loyalty_otps SET attempts=attempts+1 WHERE email=?").bind(email).run();
          return json({success:false,message:"Incorrect OTP. Please check and try again."},400);
        }
        await env.DB.prepare("UPDATE loyalty_otps SET otp_hash='USED',attempts=5 WHERE email=?").bind(email).run();
        const token=hex(crypto.getRandomValues(new Uint8Array(32)));
        const expires=new Date(Date.now()+12*60*60*1000).toISOString().replace("T"," ").slice(0,19);
        await env.DB.prepare("INSERT INTO loyalty_sessions(token_hash,email,expires_at) VALUES(?,?,?)").bind(await sha256(token),email,expires).run();
        const referralCode=await getOrCreateReferralCode(env.DB,email);
        return json({success:true,token,email,balance:await getLoyaltyBalance(env.DB,email),referralCode,message:"Email verified successfully."});
      }
      if (request.method === "GET" && path === "/api/loyalty/balance") {
        await ensureLoyaltyTables(env.DB);
        const token=String(request.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
        const session=await getLoyaltySession(env.DB,token);
        if(!session) return json({success:false,message:"Please verify your email with OTP again."},401);
        return json({success:true,email:session.email,balance:await getLoyaltyBalance(env.DB,session.email)});
      }

      if (request.method === "PUT" && path === "/api/customer/profile") {
        await ensureCustomerProfileTable(env.DB);
        await ensureReturnRequestsTable(env.DB);
        const token=String(request.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
        const session=await getLoyaltySession(env.DB,token);
        if(!session) return json({success:false,message:"Your login has expired. Please verify your email again."},401);
        const body=await request.json();
        const fullName=String(body.fullName||"").trim().replace(/\s+/g," ");
        const phone=String(body.phone||"").replace(/\D/g,"");
        const address=String(body.address||"").trim();
        const city=String(body.city||"").trim();
        const state=String(body.state||"").trim();
        const pincode=String(body.pincode||"").replace(/\D/g,"");
        if(fullName.length<2||fullName.length>100) return json({success:false,message:"Enter your name (2–100 characters)."},400);
        if(!/^[6-9]\d{9}$/.test(phone)) return json({success:false,message:"Enter a valid 10-digit Indian mobile number."},400);
        if(address.length<5||address.length>300) return json({success:false,message:"Enter your delivery address (5–300 characters)."},400);
        if(city.length<2||city.length>80||state.length<2||state.length>80) return json({success:false,message:"Enter a valid city and state."},400);
        if(!/^\d{6}$/.test(pincode)) return json({success:false,message:"Enter a valid 6-digit PIN code."},400);
        await env.DB.prepare("INSERT INTO customer_profiles(email,full_name,phone,address,city,state,pincode,updated_at) VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(email) DO UPDATE SET full_name=excluded.full_name,phone=excluded.phone,address=excluded.address,city=excluded.city,state=excluded.state,pincode=excluded.pincode,updated_at=CURRENT_TIMESTAMP").bind(session.email,fullName,phone,address,city,state,pincode).run();
        return json({success:true,message:"Profile saved successfully.",profile:{fullName,phone,address,city,state,pincode}});
      }

      if (request.method === "POST" && path === "/api/customer/returns") {
        await ensureReturnRequestsTable(env.DB);
        const token=String(request.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
        const session=await getLoyaltySession(env.DB,token);
        if(!session) return json({success:false,message:"Please log in again to request a return."},401);
        const body=await request.json();
        const orderId=Number(body.orderId);
        const reason=String(body.reason||"").trim();
        if(!Number.isInteger(orderId)||orderId<1||reason.length<5||reason.length>500) return json({success:false,message:"Select an order and enter a reason (5–500 characters)."},400);
        const order=await env.DB.prepare("SELECT id,order_number,status FROM orders WHERE id=? AND LOWER(email)=?").bind(orderId,session.email).first();
        if(!order) return json({success:false,message:"Order not found in your account."},404);
        if(order.status!=="Delivered") return json({success:false,message:"Return or exchange requests are available after delivery."},400);
        const existing=await env.DB.prepare("SELECT id FROM return_requests WHERE order_id=?").bind(orderId).first();
        if(existing) return json({success:false,message:"A return or exchange request already exists for this order."},409);
        await env.DB.prepare("INSERT INTO return_requests(order_id,order_number,customer_email,reason,status) VALUES(?,?,?,?,'Pending')").bind(orderId,order.order_number,session.email,reason).run();
        return json({success:true,message:"Your return or exchange request has been submitted. Our team will review it shortly."},201);
      }

      if (request.method === "GET" && path === "/api/customer/referral") {
        await ensureLoyaltyTables(env.DB);
        const token=String(request.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
        const session=await getLoyaltySession(env.DB,token);
        if(!session) return json({success:false,message:"Please verify your email with OTP again."},401);
        const referralCode=await getOrCreateReferralCode(env.DB,session.email);
        const [summary,rows,walletBalance]=await Promise.all([
          env.DB.prepare(`SELECT COUNT(*) AS total,
            SUM(CASE WHEN o.status='Delivered' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN o.status NOT IN ('Delivered','Cancelled') OR o.status IS NULL THEN 1 ELSE 0 END) AS inProgress,
            COALESCE(SUM(CASE WHEN o.status='Delivered' THEN COALESCE((SELECT points FROM loyalty_ledger l WHERE l.reference='referral:'||o.id),0) ELSE 0 END),0) AS pointsCredited
            FROM referral_attributions a LEFT JOIN orders o ON o.order_number=a.order_number
            WHERE a.referrer_email=?`).bind(session.email).first(),
          env.DB.prepare(`SELECT a.created_at,o.status,o.order_number,
            COALESCE((SELECT points FROM loyalty_ledger l WHERE l.reference='referral:'||o.id),0) AS reward_points
            FROM referral_attributions a LEFT JOIN orders o ON o.order_number=a.order_number
            WHERE a.referrer_email=? ORDER BY a.created_at DESC LIMIT 30`).bind(session.email).all(),
          getLoyaltyBalance(env.DB,session.email)
        ]);
        return json({success:true,email:session.email,referralCode,walletBalance,
          summary:{total:Number(summary?.total||0),completed:Number(summary?.completed||0),inProgress:Number(summary?.inProgress||0),pointsCredited:Number(summary?.pointsCredited||0)},
          referrals:rows.results||[]});
      }

      if (request.method === "POST" && /^\/api\/customer\/orders\/\d+\/cancel$/.test(path)) {
        await ensureOrderUpdateColumns(env.DB);
        await ensureOrderCancellationTable(env.DB);
        const token=String(request.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
        const session=await getLoyaltySession(env.DB,token);
        if(!session) return json({success:false,message:"Please verify your email with OTP again."},401);
        const match=path.match(/^\/api\/customer\/orders\/(\d+)\/cancel$/);
        const orderId=Number(match[1]);
        const body=await request.json().catch(()=>({}));
        const reason=String(body.reason||"").trim().slice(0,300);
        if(reason.length<3) return json({success:false,message:"Please enter a cancellation reason."},400);
        const order=await env.DB.prepare("SELECT id,order_number,customer_name,email,status FROM orders WHERE id=? AND LOWER(email)=?").bind(orderId,session.email).first();
        if(!order) return json({success:false,message:"Order not found in your account."},404);
        if(!["New","Confirmed"].includes(String(order.status))) return json({success:false,message:"This order can no longer be cancelled. Please contact RaVastra support."},400);
        const prior=await env.DB.prepare("SELECT id FROM order_cancellations WHERE order_id=?").bind(orderId).first();
        if(prior) return json({success:false,message:"A cancellation request already exists for this order."},409);
        await env.DB.prepare("INSERT INTO order_cancellations(order_id,order_number,customer_email,reason) VALUES(?,?,?,?)").bind(orderId,order.order_number,session.email,reason).run();
        const updated=await env.DB.prepare("UPDATE orders SET status='Cancelled' WHERE id=? AND status IN ('New','Confirmed')").bind(orderId).run();
        if(!Number(updated.meta?.changes||0)) return json({success:false,message:"Order status changed. Refresh your orders and try again."},409);
        const mail=await sendCustomerEmail(env,session.email,"RaVastra: Order cancelled — "+order.order_number,["Namaste "+(order.customer_name||"RaVastra customer")+",","","Your order has been cancelled successfully as requested.","Order number: "+order.order_number,"Cancellation reason: "+reason,"","RaVastra Team"].join("\n"));
        return json({success:true,message:"Your order has been cancelled.",emailNotificationSent:mail.sent,emailNotificationError:mail.error});
      }

      if (request.method === "GET" && path === "/api/customer/orders") {
        await ensureOrderCancellationTable(env.DB);
        await ensureLoyaltyTables(env.DB);
        await ensureOrderUpdateColumns(env.DB);
        const token=String(request.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
        const session=await getLoyaltySession(env.DB,token);
        if(!session) return json({success:false,message:"Please verify your email with OTP again."},401);
        const rows=await env.DB.prepare("SELECT id,order_number,status,total,created_at,expected_delivery_date,loyalty_points_earned,loyalty_points_redeemed,referral_discount,customer_name,phone,address,city,state,pincode,(SELECT reason FROM order_cancellations c WHERE c.order_id=orders.id LIMIT 1) AS cancellation_reason FROM orders WHERE LOWER(email)=? ORDER BY created_at DESC LIMIT 50").bind(session.email).all();
        const orders=[];
        for(const order of (rows.results||[])){
          const items=await env.DB.prepare("SELECT product_id,product_name,quantity,unit_price FROM order_items WHERE order_id=? ORDER BY id").bind(order.id).all();
          orders.push({...order,items:items.results||[]});
        }
        const totalSpent=orders.reduce((sum,order)=>sum+Number(order.total||0),0);
        return json({success:true,email:session.email,orders,summary:{totalOrders:orders.length,totalSpent,delivered:orders.filter(o=>o.status==="Delivered").length,pending:orders.filter(o=>!["Delivered","Cancelled"].includes(o.status)).length},profile:orders[0]?{fullName:orders[0].customer_name||"",phone:orders[0].phone||"",address:orders[0].address||"",city:orders[0].city||"",state:orders[0].state||"",pincode:orders[0].pincode||{}}:null});
      }

      if (request.method === "GET" && path === "/api/customer/account") {
        await ensureOrderUpdateColumns(env.DB);
        await ensureLoyaltyTables(env.DB);
        await ensureCustomerProfileTable(env.DB);
        await ensureReturnRequestsTable(env.DB);
        const token=String(request.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
        const session=await getLoyaltySession(env.DB,token);
        if(!session) return json({success:false,message:"Your login has expired. Please verify your email again."},401);
        const email=session.email;
        let profile=await env.DB.prepare("SELECT full_name AS fullName,phone,address,city,state,pincode FROM customer_profiles WHERE email=?").bind(email).first();
        if(!profile){
          const lastOrder=await env.DB.prepare("SELECT customer_name AS fullName,phone,address,city,state,pincode FROM orders WHERE LOWER(email)=? ORDER BY created_at DESC LIMIT 1").bind(email).first();
          profile=lastOrder||{fullName:"",phone:"",address:"",city:"",state:"",pincode:""};
          if(profile.fullName||profile.phone||profile.address){
            await env.DB.prepare("INSERT OR IGNORE INTO customer_profiles(email,full_name,phone,address,city,state,pincode) VALUES(?,?,?,?,?,?,?)").bind(email,profile.fullName||"",profile.phone||"",profile.address||"",profile.city||"",profile.state||"",profile.pincode||"").run();
          }
        }
        const referralCode=await getOrCreateReferralCode(env.DB,email);
        const balance=await getLoyaltyBalance(env.DB,email);
        const referralSummary=await env.DB.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN o.status='Delivered' THEN 100 ELSE 0 END),0) AS pointsEarned FROM referral_attributions ra LEFT JOIN orders o ON o.order_number=ra.order_number WHERE ra.referrer_email=?").bind(email).first();
        const rows=await env.DB.prepare("SELECT o.id,o.order_number,o.status,o.total,o.created_at,o.expected_delivery_date,o.loyalty_points_earned,o.loyalty_points_redeemed,o.referral_discount,(SELECT rr.status FROM return_requests rr WHERE rr.order_id=o.id LIMIT 1) AS return_request_status FROM orders o WHERE LOWER(o.email)=? ORDER BY created_at DESC LIMIT 30").bind(email).all();
        const orders=[];
        for(const order of (rows.results||[])){
          const items=await env.DB.prepare("SELECT product_id,product_name,quantity,unit_price FROM order_items WHERE order_id=? ORDER BY id").bind(order.id).all();
          orders.push({...order,items:items.results||[]});
        }
        return json({success:true,email,profile,balance,referralCode,referrals:{total:Number(referralSummary?.total||0),pointsEarned:Number(referralSummary?.pointsEarned||0)},orders});
      }

      if (request.method === "GET" && path === "/api/orders/track") {
        const orderNumber=String(url.searchParams.get("orderNumber")||"").trim();
        const phone=String(url.searchParams.get("phone")||"").replace(/\s/g,"");
        if(!orderNumber||! /^[6-9]\d{9}$/.test(phone)) return json({success:false,message:"Enter a valid order number and 10-digit mobile number."},400);
        await ensureOrderUpdateColumns(env.DB);
        const order=await env.DB.prepare("SELECT id,order_number,status,total,created_at,expected_delivery_date,loyalty_points_earned,loyalty_points_redeemed FROM orders WHERE order_number=? AND phone=?").bind(orderNumber,phone).first();
        if(!order) return json({success:false,message:"Order not found. Please check your order number and mobile number."},404);
        const rows=await env.DB.prepare("SELECT product_name,quantity,unit_price FROM order_items WHERE order_id=? ORDER BY id").bind(order.id).all();
        return json({success:true,order,items:rows.results||[]});
      }

      if (request.method === "POST" && path === "/api/orders") {
        const body = await request.json();
        return await createOrder(env, body);
      }

      // Serve static storefront and admin assets after API routes.
      // Unknown API paths should return JSON; all other paths
      // should be served by the Cloudflare static assets binding.
      if (path.startsWith("/api/")) {
        return json({
          success: false,
          message: "API route not found."
        }, 404);
      }

      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }

      return new Response("Static assets are not configured.", { status: 404 });

    } catch (error) {
      console.error("RaVastra Worker error:", error?.stack || error?.message || String(error));
      const message = path === "/api/support"
        ? "Request could not be saved: " + String(error?.message || "Unknown server error").slice(0,240)
        : "Server error. Please try again later.";
      return json({ success: false, message }, 500);
    }
  }
};
