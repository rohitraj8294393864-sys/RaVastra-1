const API = "/api";
const $ = id => document.getElementById(id);
const money = value => '<span class="currency-symbol" aria-label="Indian rupees">₹</span><span class="price-amount">' + Number(value || 0).toLocaleString("en-IN") + '</span>';
const effectivePrice = p => {const regular=Number(p.price)||0,sale=Number(p.sale_price);return Number.isFinite(sale)&&sale>0&&sale<regular?sale:regular;};
const priceMarkup = p => {const regular=Number(p.price)||0,sale=Number(p.sale_price);if(Number.isFinite(sale)&&sale>0&&sale<regular){const off=Math.round((regular-sale)/regular*100);return '<span class="sale-price">'+money(sale)+'</span> <del class="regular-price">'+money(regular)+'</del> <span class="discount-badge">'+off+'% OFF</span>';}return money(regular);};
const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const productId = new URLSearchParams(window.location.search).get("id");
let product = null;
let galleryImages = [];
let galleryIndex = 0;
let touchStartX = 0;

function renderGallery() {
  const stage = $("productGalleryStage");
  const thumbs = $("productGalleryThumbs");
  if (!stage || !galleryImages.length) return;
  const url = galleryImages[galleryIndex];
  stage.innerHTML = `<img src="${safe(url)}" alt="${safe(product.name)} photo ${galleryIndex+1}" onerror="this.style.display='none';this.parentElement.classList.add('image-unavailable')">`;
  thumbs.innerHTML = galleryImages.map((image,index)=>`
    <button type="button" class="gallery-thumb ${index===galleryIndex?'active':''}" data-gallery-index="${index}" aria-label="Show photo ${index+1}">
      <img src="${safe(image)}" alt="">
    </button>`).join("");
  $("galleryCounter").textContent = (galleryIndex+1) + " / " + galleryImages.length;
  $("galleryPrev").disabled = galleryImages.length < 2;
  $("galleryNext").disabled = galleryImages.length < 2;
  $("galleryPrev").hidden = galleryImages.length < 2;
  $("galleryNext").hidden = galleryImages.length < 2;
  thumbs.hidden = galleryImages.length < 2;
  $("galleryCounter").hidden = galleryImages.length < 2;
}
function moveGallery(direction) {
  if (galleryImages.length < 2) return;
  galleryIndex = (galleryIndex + direction + galleryImages.length) % galleryImages.length;
  renderGallery();
}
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
    try{
      const recent=JSON.parse(localStorage.getItem("ravastra-recently-viewed")||"[]").map(String).filter(id=>id!==String(product.id));
      recent.unshift(String(product.id));
      localStorage.setItem("ravastra-recently-viewed",JSON.stringify(recent.slice(0,8)));
    }catch(error){}
    document.title = product.name + " | RaVastra";
    $("breadcrumbName").textContent = product.name;
    galleryImages = [...new Set((String(product.image || "").match(/https?:\/\/[^\s,]+/gi) || []).map(url => url.trim()).filter(Boolean))];
    if (!galleryImages.length) galleryImages = [""];
    galleryIndex = 0;
    container.innerHTML = `
      <section class="product-detail-page">
        <div class="product-gallery">
          <div class="product-detail-image" id="productGalleryStage">
            <img src="${safe(galleryImages[0])}" alt="${safe(product.name)}" onerror="this.style.display='none';this.parentElement.classList.add('image-unavailable')">
          </div>
          <button type="button" class="gallery-arrow gallery-prev" id="galleryPrev" aria-label="Previous photo" ${galleryImages.length<2?'hidden':''}>‹</button>
          <button type="button" class="gallery-arrow gallery-next" id="galleryNext" aria-label="Next photo" ${galleryImages.length<2?'hidden':''}>›</button>
          <span class="gallery-counter" id="galleryCounter" ${galleryImages.length<2?'hidden':''}>1 / ${galleryImages.length}</span>
          <div class="gallery-thumbs" id="productGalleryThumbs" ${galleryImages.length<2?'hidden':''}></div>
          <p class="gallery-hint" ${galleryImages.length<2?'hidden':''}>Swipe or tap arrows to see more photos</p>
        </div>
        <div class="product-detail-copy">
          <p class="eyebrow">${safe(product.category || "RAVASTRA COLLECTION")}</p>
          <h1>${safe(product.name)}</h1>
          <p class="product-detail-price">${priceMarkup(product)}</p>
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
    renderGallery();
    renderRelatedProducts(products);
    await loadReviews();
  } catch (error) {
    container.innerHTML = '<p class="empty-products">' + safe(error.message) + ' <a href="/#shop">Return to shop</a>.</p>';
    $("reviewsSection").hidden = true;
  }
}

$("productPageContent").addEventListener("click", event => {
  if (event.target.closest("#galleryPrev")) { moveGallery(-1); return; }
  if (event.target.closest("#galleryNext")) { moveGallery(1); return; }
  const thumb = event.target.closest("[data-gallery-index]");
  if (thumb) { galleryIndex = Number(thumb.dataset.galleryIndex); renderGallery(); return; }
  if (event.target.id !== "addProductButton" || !product) return;
  const message = $("productAddMessage");
  try {
    const cart = JSON.parse(localStorage.getItem("ravastra-cart") || "[]");
    const existing = cart.find(item => String(item.id) === String(product.id));
    if (existing) {
      if (existing.quantity >= Number(product.stock)) { message.textContent = "Available stock limit reached."; return; }
      existing.quantity += 1;
    } else {
      cart.push({id:product.id,name:product.name,price:effectivePrice(product),image:galleryImages[0],quantity:1});
    }
    localStorage.setItem("ravastra-cart", JSON.stringify(cart));
    message.innerHTML = 'Added to your bag. <a href="/?openCart=1">View bag and checkout ↗</a>';
  } catch (error) { message.textContent = "Could not update your bag. Please try again."; }
});
$("productPageContent").addEventListener("touchstart", event => {
  touchStartX = event.changedTouches[0].screenX;
}, {passive:true});
$("productPageContent").addEventListener("touchend", event => {
  const delta = event.changedTouches[0].screenX - touchStartX;
  if (Math.abs(delta) > 45) moveGallery(delta < 0 ? 1 : -1);
}, {passive:true});


function renderRelatedProducts(allProducts) {
  const related = allProducts
    .filter(item => String(item.id) !== String(product.id) && Number(item.stock) > 0)
    .sort((a,b) => {
      const aMatch = String(a.category || "").toLowerCase() === String(product.category || "").toLowerCase() ? 1 : 0;
      const bMatch = String(b.category || "").toLowerCase() === String(product.category || "").toLowerCase() ? 1 : 0;
      return bMatch - aMatch;
    })
    .slice(0,4);
  if (!related.length) return;
  const section = document.createElement("section");
  section.className = "related-products-section";
  section.innerHTML = `
    <div class="related-products-heading">
      <p class="eyebrow">DISCOVER MORE</p>
      <h2>You may also like</h2>
    </div>
    <div class="related-products-grid">
      ${related.map(item => `
        <article class="product-card">
          <a class="product-image-link" href="/product.html?id=${encodeURIComponent(item.id)}">
            <div class="product-image-wrap">
              <img class="product-image" src="${safe(String(item.image || "").trim().split(/\s+/)[0])}" alt="${safe(item.name)}" loading="lazy">
              <span class="product-tag">${safe(item.category || "RaVastra")}</span>
            </div>
          </a>
          <div class="product-info">
            <h3 class="product-name"><a href="/product.html?id=${encodeURIComponent(item.id)}">${safe(item.name)}</a></h3>
            <div class="product-price">${priceMarkup(item)}</div>
            <a class="details-link" href="/product.html?id=${encodeURIComponent(item.id)}">View details</a>
          </div>
        </article>`).join("")}
    </div>`;
  $("productPageContent").appendChild(section);
}

async function loadReviews() {
  const summary = $("detailRatingSummary");
  const list = $("productReviewsList");
  try {
    const response = await fetch(API + "/reviews?productId=" + encodeURIComponent(product.id));
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Could not load reviews.");
    summary.textContent = data.count ? "★ " + Number(data.average).toFixed(1) + " out of 5 · " + data.count + " rating(s)" : "No ratings yet — be the first to rate this product.";
    $("ratingJump").textContent = data.count ? "★ " + Number(data.average).toFixed(1) + " · " + data.count + " customer rating(s) — Read reviews" : "☆ No ratings yet — Rate this product";
    list.innerHTML = data.reviews.length ? data.reviews.map(review => `
      <article class="customer-review">
        <div class="review-stars">${"★".repeat(Number(review.rating))}${"☆".repeat(5 - Number(review.rating))}</div>
        <strong>${safe(review.customer_name)}</strong><p>${safe(review.review)}</p><small>${safe(review.created_at)}</small>
      </article>`).join("") : '<p class="no-reviews">No customer reviews yet.</p>';
  } catch (error) { summary.textContent = "Ratings temporarily unavailable."; list.textContent = error.message; }
}
$("productReviewForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!product) return;
  const form = event.currentTarget, button = form.querySelector('button[type="submit"]'), message = $("reviewMessage");
  const values = Object.fromEntries(new FormData(form).entries());
  button.disabled = true; button.textContent = "Submitting...";
  try {
    const response = await fetch(API + "/reviews", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({productId:Number(product.id),name:values.name,rating:Number(values.rating),review:values.review})});
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "Could not submit rating.");
    message.textContent = "Thank you! Your rating has been submitted.";
    form.reset(); await loadReviews();
  } catch (error) { message.textContent = error.message; }
  finally { button.disabled = false; button.textContent = "Submit rating"; }
});
$("year").textContent = new Date().getFullYear();
loadProduct();
