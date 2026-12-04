const API = "/api";
const $ = id => document.getElementById(id);
const money = value => "₹" + Number(value || 0).toLocaleString("en-IN");
const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const productId = new URLSearchParams(window.location.search).get("id");
let product = null;

async function loadProduct() {
  const container = $("productPageContent");
  if (!productId) {
    container.innerHTML = '<p class="empty-products">Product not found. <a href="/#shop">Return to shop</a>.</p>';
    $("reviewsSection").hidden = true;
    return;
  }
  try {
    const response = await fetch(API + "/products");
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Products could not be loaded.");
    const products = Array.isArray(data.products) ? data.products : data;
    product = products.find(item => String(item.id) === String(productId));
    if (!product) throw new Error("This product is unavailable or has been removed.");
    document.title = product.name + " | RaVastra";
    $("breadcrumbName").textContent = product.name;
    const imageUrl = String(product.image || "").trim().split(/\s+/)[0];
    container.innerHTML = `
      <section class="product-detail-page">
        <div class="product-detail-image"><img src="${safe(imageUrl)}" alt="${safe(product.name)}" onerror="this.style.display='none';this.parentElement.classList.add('image-unavailable')"></div>
        <div class="product-detail-copy">
          <p class="eyebrow">${safe(product.category || "RAVASTRA COLLECTION")}</p>
          <h1>${safe(product.name)}</h1>
          <p class="product-detail-price">${money(product.price)}</p>
          <a class="product-detail-rating-link" href="#reviewsSection" id="ratingJump">☆ No ratings yet — Rate this product</a>
          <p class="product-detail-description">${safe(product.description || "Thoughtfully made by RaVastra.")}</p>
          <div class="product-detail-facts">
            <div><span>Materials</span><strong>${safe(product.materials || "Details will be updated soon")}</strong></div>
            <div><span>Availability</span><strong>${Number(product.stock) > 0 ? "In stock · " + Number(product.stock) + " available" : "Out of stock"}</strong></div>
          </div>
          <button class="primary-button product-add-button" id="addProductButton" ${Number(product.stock) <= 0 ? "disabled" : ""}>Add to bag ↗</button>
          <p class="product-add-message" id="productAddMessage" aria-live="polite">Cash on Delivery available at checkout.</p>
          <a class="text-link" href="/#shop">Continue shopping</a>
        </div>
      </section>`;
    await loadReviews();
  } catch (error) {
    container.innerHTML = '<p class="empty-products">' + safe(error.message) + ' <a href="/#shop">Return to shop</a>.</p>';
    $("reviewsSection").hidden = true;
  }
}

async function loadReviews() {
  const summary = $("detailRatingSummary");
  const list = $("productReviewsList");
  try {
    const response = await fetch(API + "/reviews?productId=" + encodeURIComponent(product.id));
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Could not load reviews.");
    summary.textContent = data.count
      ? "★ " + Number(data.average).toFixed(1) + " out of 5 · " + data.count + " rating(s)"
      : "No ratings yet — be the first to rate this product.";
    $("ratingJump").textContent = data.count
      ? "★ " + Number(data.average).toFixed(1) + " · " + data.count + " customer rating(s) — Read reviews"
      : "☆ No ratings yet — Rate this product";
    list.innerHTML = data.reviews.length ? data.reviews.map(review => `
      <article class="customer-review">
        <div class="review-stars">${"★".repeat(Number(review.rating))}${"☆".repeat(5 - Number(review.rating))}</div>
        <strong>${safe(review.customer_name)}</strong>
        <p>${safe(review.review)}</p>
        <small>${safe(review.created_at)}</small>
      </article>`).join("") : '<p class="no-reviews">No customer reviews yet.</p>';
  } catch (error) {
    summary.textContent = "Ratings temporarily unavailable.";
    list.textContent = error.message;
  }
}

$("productPageContent").addEventListener("click", event => {
  if (event.target.id !== "addProductButton" || !product) return;
  const message = $("productAddMessage");
  try {
    const cart = JSON.parse(localStorage.getItem("ravastra-cart") || "[]");
    const existing = cart.find(item => String(item.id) === String(product.id));
    if (existing) {
      if (existing.quantity >= Number(product.stock)) {
        message.textContent = "Available stock limit reached.";
        return;
      }
      existing.quantity += 1;
    } else {
      cart.push({
        id: product.id,
        name: product.name,
        price: Number(product.price),
        image: String(product.image || "").trim().split(/\s+/)[0],
        quantity: 1
      });
    }
    localStorage.setItem("ravastra-cart", JSON.stringify(cart));
    message.innerHTML = 'Added to your bag. <a href="/?openCart=1">View bag and checkout ↗</a>';
  } catch (error) {
    message.textContent = "Could not update your bag. Please try again.";
  }
});

$("productReviewForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!product) return;
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const message = $("reviewMessage");
  const values = Object.fromEntries(new FormData(form).entries());
  button.disabled = true;
  button.textContent = "Submitting...";
  try {
    const response = await fetch(API + "/reviews", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        productId: Number(product.id),
        name: values.name,
        rating: Number(values.rating),
        review: values.review
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Could not submit rating.");
    message.textContent = "Thank you! Your rating has been submitted.";
    form.reset();
    await loadReviews();
  } catch (error) {
    message.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Submit rating";
  }
});

$("year").textContent = new Date().getFullYear();
loadProduct();
