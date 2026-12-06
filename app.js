
const API = "/api";
const money = value => "₹" + Number(value || 0).toLocaleString("en-IN");
function effectivePrice(p){const regular=Number(p.price)||0,sale=Number(p.sale_price);return Number.isFinite(sale)&&sale>0&&sale<regular?sale:regular;}
function priceMarkup(p){const regular=Number(p.price)||0,sale=Number(p.sale_price);const htmlMoney=value=>'<span class="currency-symbol" aria-label="Indian rupees">₹</span><span class="price-amount">'+Number(value||0).toLocaleString("en-IN")+'</span>';if(Number.isFinite(sale)&&sale>0&&sale<regular){const off=Math.round((regular-sale)/regular*100);return '<span class="sale-price">'+htmlMoney(sale)+'</span> <del class="regular-price">'+htmlMoney(regular)+'</del> <span class="discount-badge">'+off+'% OFF</span>';}return '<span class="plain-price">'+htmlMoney(regular)+'</span>';}
const $ = id => document.getElementById(id);
const customerSessionKey="ravastra-customer-session";
async function syncCustomerHeader(){
 const link=$("accountHeaderLink"),logout=$("headerLogout");if(!link||!logout)return;
 const token=localStorage.getItem(customerSessionKey)||sessionStorage.getItem(customerSessionKey)||"";
 if(!token){link.querySelector("small").textContent="Login";logout.hidden=true;return;}
 try{
  const response=await fetch(API+"/loyalty/balance",{headers:{Authorization:"Bearer "+token}});
  if(response.status===401)throw new Error("Session expired");
  if(!response.ok){link.querySelector("small").textContent="My Account";logout.hidden=false;return;}
  const data=await response.json();
  link.querySelector("small").textContent="My Account";
  link.title=data.email||"My Account";
  logout.hidden=false;
 }catch(error){
  if(error.message==="Session expired"){localStorage.removeItem(customerSessionKey);sessionStorage.removeItem(customerSessionKey);link.querySelector("small").textContent="Login";link.removeAttribute("title");logout.hidden=true;}
 }
}


let products = [];
let cart = JSON.parse(localStorage.getItem("ravastra-cart") || "[]");
let activeCategory = "All";
let wishlist = JSON.parse(localStorage.getItem("ravastra-wishlist") || "[]").map(String);
let showWishlistOnly = false;
let appliedCoupon = null;
let loyaltySessionToken = "";
let verifiedLoyaltyEmail = "";
let loyaltyBalance = 0;
let loyaltyPointsToRedeem = 0;

const fallbackProducts = [
  {id:"demo-1",name:"Everyday Recrafted Tote",price:499,category:"Bags & Accessories",materials:"Reclaimed fabric",description:"A practical everyday carry bag made using reclaimed fabric.",image:"https://images.unsplash.com/photo-1590874103328-eac38a683ce7?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-2",name:"Woven Utility Pouch",price:299,category:"Bags & Accessories",materials:"Recycled textile",description:"A compact pouch for everyday essentials.",image:"https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-3",name:"Second-Life Desk Organiser",price:399,category:"Home Decor",materials:"Reclaimed wood and paper",description:"A useful organiser for a thoughtful workspace.",image:"https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-4",name:"Recrafted Planter Cover",price:349,category:"Home Decor",materials:"Reused textile",description:"A decorative cover for your favourite planter.",image:"https://images.unsplash.com/photo-1485955900006-10f4d324d411?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-5",name:"Reusable Market Carry Bag",price:249,category:"Bags & Accessories",materials:"Recycled fabric",description:"A reusable companion for everyday shopping.",image:"https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-6",name:"Recycled Paper Journal",price:199,category:"Stationery",materials:"Recycled paper",description:"A journal for notes, ideas and everyday plans.",image:"https://images.unsplash.com/photo-1517842645767-c639042777db?auto=format&fit=crop&w=700&q=80",stock:10}
];

function saveWishlist(){
  localStorage.setItem("ravastra-wishlist",JSON.stringify(wishlist));
  updateWishlistCount();
  renderProducts();
}
function updateWishlistCount(){
  const count=$("wishlistCount");
  if(count)count.textContent=wishlist.length;
}
function toggleWishlist(id){
  const key=String(id);
  wishlist=wishlist.includes(key)?wishlist.filter(item=>item!==key):[...wishlist,key];
  saveWishlist();
  toast(wishlist.includes(key)?"Added to wishlist.":"Removed from wishlist.");
}
function saveCart(){
  localStorage.setItem("ravastra-cart",JSON.stringify(cart));
  updateCart();
}
function toast(message){
  const el=$("checkoutMessage");
  if(el) el.textContent=message;
}
async function loadProducts(){
  try{
    const response=await fetch(`${API}/products`);
    if(!response.ok) throw new Error("Catalogue unavailable");
    const data=await response.json();
    products=Array.isArray(data.products)?data.products:data;
    if(!Array.isArray(products)) throw new Error("Invalid catalogue");
    $("catalogueNote").textContent="Live catalogue from RaVastra.";
  }catch(error){
    products=fallbackProducts;
    $("catalogueNote").textContent="Preview catalogue: sample products only. Live products will appear after database setup.";
  }
  cart.forEach(item=>{const liveProduct=products.find(p=>String(p.id)===String(item.id));if(liveProduct)item.price=effectivePrice(liveProduct);});
  saveCart();
  renderProducts();
  renderMerchandisingSections();
  renderRecentlyViewed();
}
function renderMerchandisingSections(){
  const bestSection=$("bestSellersSection"), bestGrid=$("bestSellersGrid");
  const trendSection=$("trendingSection"), trendGrid=$("trendingGrid");
  if(!bestSection||!bestGrid||!trendSection||!trendGrid)return;
  const available=products.filter(p=>Number(p.stock)>0);
  const best=available.filter(p=>Number(p.units_sold)>0)
    .sort((x,y)=>Number(y.units_sold)-Number(x.units_sold)).slice(0,4);
  const trending=available.filter(p=>Number(p.recent_units_sold)>0)
    .sort((x,y)=>Number(y.recent_units_sold)-Number(x.recent_units_sold)).slice(0,4);
  const cards=(items,label,metric)=>items.map(p=>`
    <article class="product-card">
      <a class="product-image-link" href="/product.html?id=${encodeURIComponent(p.id)}" aria-label="View ${safe(p.name)} details">
        <div class="product-image-wrap"><img class="product-image" src="${safe(String(p.image||"").trim().split(/\s+/)[0])}" alt="${safe(p.name)}" loading="lazy"><span class="product-tag">${label}</span></div>
      </a>
      <div class="product-info">
        <h3 class="product-name"><a href="/product.html?id=${encodeURIComponent(p.id)}">${safe(p.name)}</a></h3>
        <div class="product-price">${priceMarkup(p)}</div>
        <p class="merchandising-proof">${Number(p[metric])} ${label==="Best Seller"?"sold":"sold in the last 30 days"}</p>
        <div class="product-bottom"><a class="details-link" href="/product.html?id=${encodeURIComponent(p.id)}">View details</a></div>
      </div>
    </article>`).join("");
  bestSection.hidden=best.length===0;
  bestGrid.innerHTML=cards(best,"Best Seller","units_sold");
  trendSection.hidden=trending.length===0;
  trendGrid.innerHTML=cards(trending,"Trending","recent_units_sold");
}
function renderProducts(){
  const grid=$("productGrid");
  if(!grid)return;
  const search=($("productSearch")?.value||"").toLowerCase().trim();
  const priceRange=$("priceFilter")?.value||"all";
  const sortBy=$("sortProducts")?.value||"featured";
  const inStockOnly=$("inStockOnly")?.checked||false;
  let filtered=products.filter(p=>{
    const categoryMatch=activeCategory==="All"||p.category===activeCategory;
    const wishlistMatch=!showWishlistOnly||wishlist.includes(String(p.id));
    const searchMatch=[p.name,p.category,p.materials,p.description].join(" ").toLowerCase().includes(search);
    const price=effectivePrice(p);
    const priceMatch=priceRange==="all"||(priceRange==="1000+"?price>=1000:(price>=Number(priceRange.split("-")[0])&&price<=Number(priceRange.split("-")[1])));
    const stockMatch=!inStockOnly||Number(p.stock)>0;
    return categoryMatch&&wishlistMatch&&searchMatch&&priceMatch&&stockMatch;
  });
  if(sortBy==="price-low")filtered.sort((a,b)=>effectivePrice(a)-effectivePrice(b));
  else if(sortBy==="price-high")filtered.sort((a,b)=>effectivePrice(b)-effectivePrice(a));
  else if(sortBy==="name")filtered.sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  else if(sortBy==="newest")filtered.sort((a,b)=>new Date(b.created_at||b.createdAt||0)-new Date(a.created_at||a.createdAt||0));
  else if(sortBy==="popular")filtered.sort((a,b)=>Number(b.rating_average||0)-Number(a.rating_average||0)||Number(b.rating_count||0)-Number(a.rating_count||0));
  const results=$("catalogueResults");
  if(results)results.textContent=filtered.length+" product"+(filtered.length===1?"":"s")+" found";
  if(!filtered.length){
    grid.innerHTML='<p class="empty-products">No products found. Try changing your search or filters.</p>';
    return;
  }
  grid.innerHTML=filtered.map(p=>`
    <article class="product-card">
      <a class="product-image-link" href="/product.html?id=${encodeURIComponent(p.id)}" aria-label="View ${safe(p.name)} details">
        <div class="product-image-wrap">
          <button class="wishlist-heart ${wishlist.includes(String(p.id))?"is-saved":""}" data-wishlist="${safe(p.id)}" aria-label="${wishlist.includes(String(p.id))?"Remove from":"Add to"} wishlist" aria-pressed="${wishlist.includes(String(p.id))}">${wishlist.includes(String(p.id))?"♥":"♡"}</button>
          <img class="product-image" src="${safe(String(p.image||"").trim().split(/\s+/)[0])}" alt="${safe(p.name)}" loading="lazy">
          <span class="product-tag">${safe(p.category||"RaVastra")}</span>
        </div>
      </a>
      <div class="product-info">
        <div class="product-category">${safe(p.category||"Collection")}</div>
        <h3 class="product-name"><a href="/product.html?id=${encodeURIComponent(p.id)}">${safe(p.name)}</a></h3>
        <div class="product-price">${priceMarkup(p)}</div>
        <a class="product-rating-summary" href="/product.html?id=${encodeURIComponent(p.id)}#reviewsSection">${Number(p.rating_count)>0?"★ "+Number(p.rating_average).toFixed(1)+" · "+Number(p.rating_count)+" rating(s)":"☆ No ratings yet"} · Read reviews</a>
        <div class="product-bottom">
          <button class="add-cart" data-add="${safe(p.id)}" ${Number(p.stock)<=0?"disabled":""}>${Number(p.stock)<=0?"Out of stock":"Add to bag +"}</button>
          <a class="details-link" href="/product.html?id=${encodeURIComponent(p.id)}">View details</a>
        </div>
      </div>
    </article>`).join("");
}
function renderRecentlyViewed(){
  const section=$("recentlyViewedSection"), grid=$("recentlyViewedGrid");
  if(!section||!grid)return;
  let ids=[];
  try{ids=JSON.parse(localStorage.getItem("ravastra-recently-viewed")||"[]").map(String);}catch(error){ids=[];}
  const recent=ids.map(id=>products.find(p=>String(p.id)===id)).filter(Boolean).slice(0,8);
  section.hidden=recent.length===0;
  if(!recent.length){grid.innerHTML="";return;}
  grid.innerHTML=recent.map(p=>`
    <article class="product-card">
      <a class="product-image-link" href="/product.html?id=${encodeURIComponent(p.id)}" aria-label="View ${safe(p.name)} details">
        <div class="product-image-wrap"><img class="product-image" src="${safe(String(p.image||"").trim().split(/\s+/)[0])}" alt="${safe(p.name)}" loading="lazy"><span class="product-tag">Recently viewed</span></div>
      </a>
      <div class="product-info">
        <div class="product-category">${safe(p.category||"Collection")}</div>
        <h3 class="product-name"><a href="/product.html?id=${encodeURIComponent(p.id)}">${safe(p.name)}</a></h3>
        <div class="product-price">${priceMarkup(p)}</div>
        <div class="product-bottom"><a class="details-link" href="/product.html?id=${encodeURIComponent(p.id)}">View details</a></div>
      </div>
    </article>`).join("");
}
function safe(value){
  return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function addToCart(id){
  const product=products.find(p=>String(p.id)===String(id));
  if(!product)return;
  if(Number(product.stock)<=0){toast("This product is currently out of stock.");openCart();return;}
  const existing=cart.find(item=>String(item.id)===String(id));
  if(existing){
    if(existing.quantity>=Number(product.stock)){toast("Available stock limit reached.");openCart();return;}
    existing.quantity++;
  }else cart.push({id:product.id,name:product.name,price:effectivePrice(product),image:product.image,quantity:1});
  saveCart();
  openCart();
}
function updateCart(){
  cart=cart.filter(item=>item&&Number(item.quantity)>0&&Number(item.price)>=0);
  const clearButton=$("clearCart");
  if(clearButton)clearButton.hidden=cart.length===0;
  const count=cart.reduce((sum,item)=>sum+Number(item.quantity||0),0);
  $("cartCount").textContent=count;
  $("drawerCount").textContent=count;
  $("cartSubtotal").textContent=money(cart.reduce((sum,item)=>sum+Number(item.price)*Number(item.quantity),0));
  const container=$("cartItems");
  if(!cart.length){
    container.innerHTML='<p class="empty-cart">Your bag is waiting for something lovely.</p>';
    return;
  }
  container.innerHTML=cart.map(item=>`
    <div class="cart-item">
      <img src="${safe(item.image)}" alt="${safe(item.name)}">
      <div>
        <h3>${safe(item.name)}</h3>
        <p>${money(item.price)} each</p>
        <strong class="cart-line-total">${money(Number(item.price)*Number(item.quantity))}</strong>
        <div class="quantity-controls">
          <button data-qty="${safe(item.id)}" data-change="-1" aria-label="Decrease quantity">−</button>
          <span>${item.quantity}</span>
          <button data-qty="${safe(item.id)}" data-change="1" aria-label="Increase quantity">+</button>
        </div>
      </div>
      <button class="remove-item" data-remove="${safe(item.id)}">Remove</button>
    </div>`).join("");
}
function changeQuantity(id,change){
  const item=cart.find(p=>String(p.id)===String(id));
  if(!item)return;
  const product=products.find(p=>String(p.id)===String(id));
  item.quantity+=change;
  if(item.quantity<=0)cart=cart.filter(p=>String(p.id)!==String(id));
  else if(product && item.quantity>Number(product.stock)){item.quantity=Number(product.stock);toast("Available stock limit reached.");}
  saveCart();
}
function openCart(){
  $("cartDrawer").classList.add("open");
  $("cartOverlay").classList.add("open");
  document.body.classList.add("no-scroll");
}
function closeCart(){
  $("cartDrawer").classList.remove("open");
  $("cartOverlay").classList.remove("open");
  if(!$("productModal").classList.contains("open"))document.body.classList.remove("no-scroll");
}
function openProduct(id){
  const p=products.find(item=>String(item.id)===String(id));
  if(!p)return;
  $("productDetail").innerHTML=`
    <div class="detail-layout">
      <img src="${safe(p.image)}" alt="${safe(p.name)}">
      <div class="detail-copy">
        <p class="eyebrow">${safe(p.category||"RAVASTRA COLLECTION")}</p>
        <h2>${safe(p.name)}</h2>
        <div class="detail-price">${priceMarkup(p)}</div>
        <p class="detail-rating-summary" id="detailRatingSummary">Loading ratings...</p>
        <p>${safe(p.description||"Thoughtfully made by RaVastra.")}</p>
        <h3>Materials</h3>
        <p>${safe(p.materials||"Details will be updated soon.")}</p>
        <h3>Availability</h3>
        <p>${Number(p.stock)>0?"In stock — "+Number(p.stock)+" available":"Out of stock"}</p>
        <button class="primary-button" data-add="${safe(p.id)}" ${Number(p.stock)<=0?"disabled":""}>Add to bag ↗</button>
      </div>
    </div>
    <section class="reviews-panel">
      <h3>Customer ratings & reviews</h3>
      <div id="productReviewsList"><p>Loading reviews...</p></div>
      <form id="productReviewForm" class="review-form" data-product-id="${safe(p.id)}">
        <h4>Rate this product</h4>
        <label>Your name<input name="name" maxlength="80" required placeholder="Enter your name"></label>
        <label>Your rating<select name="rating" required><option value="">Choose stars</option><option value="5">★★★★★ - Excellent</option><option value="4">★★★★ - Very good</option><option value="3">★★★ - Good</option><option value="2">★★ - Fair</option><option value="1">★ - Poor</option></select></label>
        <label>Your review<textarea name="review" rows="3" maxlength="500" required placeholder="Share your experience with this product"></textarea></label>
        <button class="primary-button" type="submit">Submit rating</button>
        <p class="review-message" id="reviewMessage" aria-live="polite"></p>
      </form>
    </section>`;
  $("productModal").classList.add("open");
  loadProductReviews(p.id);
  $("productModal").setAttribute("aria-hidden","false");
  document.body.classList.add("no-scroll");
}
async function loadProductReviews(productId){
  const list=$("productReviewsList");
  const summary=$("detailRatingSummary");
  try{
    const response=await fetch(`${API}/reviews?productId=${encodeURIComponent(productId)}`);
    const data=await response.json();
    if(!response.ok)throw new Error(data.message||"Could not load reviews.");
    summary.textContent=data.count?("★ "+Number(data.average).toFixed(1)+" out of 5 · "+data.count+" rating(s)"):"No ratings yet — be the first to rate this product.";
    list.innerHTML=data.reviews.length?data.reviews.map(r=>`
      <article class="customer-review">
        <div class="review-stars">${"★".repeat(Number(r.rating))}${"☆".repeat(5-Number(r.rating))}</div>
        <strong>${safe(r.customer_name)}</strong>
        <p>${safe(r.review)}</p>
        <small>${safe(r.created_at)}</small>
      </article>`).join(""):'<p class="no-reviews">No customer reviews yet.</p>';
  }catch(error){summary.textContent="Ratings temporarily unavailable.";list.textContent=error.message;}
}
function closeProduct(){
  $("productModal").classList.remove("open");
  $("productModal").setAttribute("aria-hidden","true");
  if(!$("cartDrawer").classList.contains("open"))document.body.classList.remove("no-scroll");
}
function setCategory(category){
  activeCategory=category;
  document.querySelectorAll(".category-chip").forEach(btn=>btn.classList.toggle("active",btn.dataset.category===category));
  renderProducts();
}
function showCheckout(){
  if(!cart.length){toast("Your bag is empty.");return;}
  const total=cart.reduce((sum,item)=>sum+Number(item.price)*Number(item.quantity),0);
  appliedCoupon=null;
  loyaltySessionToken="";verifiedLoyaltyEmail="";loyaltyBalance=0;loyaltyPointsToRedeem=0;
  closeCart();
  $("productDetail").innerHTML=`
    <div class="checkout-panel">
      <p class="eyebrow">SECURE ORDER · CASH ON DELIVERY</p>
      <h2>Delivery details</h2>
      <p class="checkout-intro">Enter your details so we can deliver your RaVastra order.</p>
      <div class="checkout-summary">
        <h3>Order summary</h3>
        ${cart.map(item=>`<div class="checkout-line"><span>${safe(item.name)} × ${Number(item.quantity)}</span><strong>${money(Number(item.price)*Number(item.quantity))}</strong></div>`).join("")}
        <div class="checkout-line" id="couponDiscountLine" hidden><span>Coupon discount</span><strong id="couponDiscountValue"></strong></div>
        <div class="checkout-line checkout-total"><span>Total payable (COD)</span><strong id="checkoutGrandTotal">${money(total)}</strong></div>
      </div>
      <div class="coupon-entry" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;margin:14px 0">
        <label style="flex:1;min-width:180px">Coupon code<input id="couponCodeInput" maxlength="40" placeholder="Enter coupon code" autocomplete="off"></label>
        <button type="button" class="secondary-button" id="applyCouponButton">Apply</button>
        <p id="couponMessage" class="form-message" style="width:100%;margin:0" aria-live="polite">Choose an available coupon below or enter a code.</p>
        <div id="availableCoupons" class="available-coupons" style="width:100%;display:grid;gap:8px;margin-top:8px" aria-live="polite"><p class="form-message">Loading available coupons...</p></div>
      </div>
      <form id="checkoutForm" class="checkout-form">
        <label>Full name<input name="name" required maxlength="100" autocomplete="name" placeholder="Your full name"></label>
        <label>Mobile number<input name="phone" required type="tel" inputmode="numeric" pattern="[6-9][0-9]{9}" maxlength="10" autocomplete="tel" placeholder="10-digit mobile number"></label>
        <label>Email (optional)<input name="email" id="checkoutEmail" type="email" maxlength="150" autocomplete="email" placeholder="you@example.com" required></label>
        <div class="loyalty-checkout checkout-wide">
          <strong>RaVastra Rewards</strong>
          <p>Earn 1 point for every ₹100 after your order is delivered. Redeem 100 points for ₹10 off.</p>
          <div class="loyalty-otp-row"><button type="button" class="secondary-button" id="sendLoyaltyOtp">Send email OTP</button><input id="loyaltyOtpInput" inputmode="numeric" maxlength="6" placeholder="6-digit OTP" aria-label="Email OTP"><button type="button" class="secondary-button" id="verifyLoyaltyOtp">Verify</button></div>
          <p id="loyaltyMessage" class="form-message" aria-live="polite">Verify your email to check and redeem available points.</p>
          <p id="myReferralCode" class="form-message" aria-live="polite"></p>
          <label>Referral code (new customers only)<input id="referralCodeInput" name="referralCode" maxlength="20" autocomplete="off" placeholder="Enter friend's referral code"></label>
          <small>Your friend can enjoy UP TO 50% OFF! You can earn UP TO 1500 POINTS after their eligible order is delivered.</small>
          <div class="loyalty-redeem-row" id="loyaltyRedeemRow" hidden><label>Points to redeem<input id="loyaltyPointsInput" type="number" min="0" step="1" value="0"></label><button type="button" class="secondary-button" id="applyLoyaltyPoints">Apply points</button></div>
        </div>
        <div class="checkout-line" id="loyaltyDiscountLine" hidden><span>Loyalty points discount</span><strong id="loyaltyDiscountValue"></strong></div>
        <label class="checkout-wide">Full delivery address<textarea name="address" required rows="3" maxlength="500" autocomplete="street-address" placeholder="House / flat, street, area"></textarea></label>
        <label>City<input name="city" required maxlength="80" autocomplete="address-level2" placeholder="City"></label>
        <label>State<input name="state" required maxlength="80" autocomplete="address-level1" placeholder="State"></label>
        <label>PIN code<input name="pincode" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="postal-code" placeholder="6-digit PIN code"></label>
        <div class="cod-note checkout-wide"><strong>Payment method: Cash on Delivery (COD)</strong><span>Pay when your order is delivered. No online payment is collected here.</span></div>
        <p id="orderFormMessage" class="form-message checkout-wide" role="status"></p>
        <div class="checkout-actions checkout-wide">
          <button type="button" class="secondary-button" id="backToBag">Back to bag</button>
          <button type="submit" class="primary-button" id="placeOrderButton">Place COD order ↗</button>
        </div>
      </form>
    </div>`;
  const incomingReferral=new URLSearchParams(window.location.search).get("ref");
  if(incomingReferral && $("referralCodeInput")) $("referralCodeInput").value=incomingReferral.trim().toUpperCase();
  $("productModal").classList.add("open");
  $("productModal").setAttribute("aria-hidden","false");
  document.body.classList.add("no-scroll");
  // Fill checkout details from the signed-in customer profile, when available.
  (async()=>{
    const savedToken=localStorage.getItem(customerSessionKey)||sessionStorage.getItem(customerSessionKey)||"";
    if(!savedToken)return;
    try{
      const response=await fetch(API+"/customer/account",{headers:{Authorization:"Bearer "+savedToken}});
      if(!response.ok)return;
      const account=await response.json(),profile=account.profile||{},form=$("checkoutForm");
      if(!form)return;
      const fields={name:profile.fullName,phone:profile.phone,email:account.email,address:profile.address,city:profile.city,state:profile.state,pincode:profile.pincode};
      for(const [name,value] of Object.entries(fields)){
        const field=form.elements.namedItem(name);
        if(field && value && !String(field.value||"").trim())field.value=value;
      }
      if(profile.fullName||profile.phone||profile.address){
        const note=document.createElement("p");note.className="form-message checkout-wide";note.textContent="Your saved delivery profile has been filled in. Please check the details before placing your order.";
        form.insertBefore(note,form.firstChild);
      }
    }catch(error){console.warn("Saved checkout profile could not be loaded.",error);}
  })();
  $("checkoutEmail").addEventListener("input",()=>{
    const current=$("checkoutEmail").value.trim().toLowerCase();
    if(verifiedLoyaltyEmail && current!==verifiedLoyaltyEmail){
      loyaltySessionToken="";verifiedLoyaltyEmail="";loyaltyBalance=0;loyaltyPointsToRedeem=0;
      $("loyaltyRedeemRow").hidden=true;$("loyaltyDiscountLine").hidden=true;
      $("loyaltyMessage").textContent="Email changed. Verify this email again to use points.";
      $("checkoutGrandTotal").textContent=money(total-(appliedCoupon?.discount||0));
    }
  });
  $("sendLoyaltyOtp").addEventListener("click",async()=>{
    const email=$("checkoutEmail").value.trim().toLowerCase(),button=$("sendLoyaltyOtp"),msg=$("loyaltyMessage");
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){msg.textContent="Please enter a valid email address first.";return;}
    button.disabled=true;button.textContent="Sending...";
    try{const response=await fetch(API+"/loyalty/send-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email})});const data=await response.json();if(!response.ok)throw new Error(data.message||"OTP could not be sent.");msg.textContent=data.message;}
    catch(error){msg.textContent=error.message;}finally{button.disabled=false;button.textContent="Send email OTP";}
  });
  $("verifyLoyaltyOtp").addEventListener("click",async()=>{
    const email=$("checkoutEmail").value.trim().toLowerCase(),otp=$("loyaltyOtpInput").value.trim(),button=$("verifyLoyaltyOtp"),msg=$("loyaltyMessage");
    button.disabled=true;button.textContent="Verifying...";
    try{const response=await fetch(API+"/loyalty/verify-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,otp})});const data=await response.json();if(!response.ok)throw new Error(data.message||"OTP verification failed.");loyaltySessionToken=data.token;verifiedLoyaltyEmail=data.email;loyaltyBalance=Number(data.balance||0);loyaltyPointsToRedeem=0;$("loyaltyRedeemRow").hidden=loyaltyBalance<=0;$("loyaltyPointsInput").value="0";msg.textContent="Email verified. Available balance: "+loyaltyBalance+" points (₹"+(loyaltyBalance/10)+").";
      $("myReferralCode").textContent="Your referral code: "+data.referralCode+" — share it with a new customer.";}
    catch(error){loyaltySessionToken="";verifiedLoyaltyEmail="";msg.textContent=error.message;}
    finally{button.disabled=false;button.textContent="Verify";}
  });
  $("applyLoyaltyPoints").addEventListener("click",()=>{
    const requested=Number($("loyaltyPointsInput").value),availableTotal=total-(appliedCoupon?.discount||0);
    if(!loyaltySessionToken||verifiedLoyaltyEmail!==$("checkoutEmail").value.trim().toLowerCase()){ $("loyaltyMessage").textContent="Verify your email before redeeming points.";return;}
    if(!Number.isSafeInteger(requested)||requested<0){$("loyaltyMessage").textContent="Enter a whole number of points.";return;}
    if(requested%10!==0){$("loyaltyMessage").textContent="Redeem points in multiples of 10. 100 points = ₹10.";return;}
    const maxRedeemPoints=Math.min(loyaltyBalance,Math.floor(availableTotal*10));
    if(requested>maxRedeemPoints){$("loyaltyMessage").textContent="You can redeem up to "+(Math.floor(maxRedeemPoints/10)*10)+" points for this order.";return;}
    loyaltyPointsToRedeem=requested;
    const rupeeDiscount=requested/10;
    $("loyaltyDiscountLine").hidden=requested===0;
    $("loyaltyDiscountValue").textContent="-"+money(rupeeDiscount);
    $("checkoutGrandTotal").textContent=money(availableTotal-rupeeDiscount);
    $("loyaltyMessage").textContent=requested+" points applied (₹"+rupeeDiscount+" off). Remaining points after this order: "+(loyaltyBalance-requested)+".";
  });
  async function loadAvailableCoupons(){
    const list=$("availableCoupons");
    try{
      const response=await fetch(API+"/coupons");
      const data=await response.json();
      if(!response.ok)throw new Error(data.message||"Coupons could not be loaded.");
      const coupons=Array.isArray(data.coupons)?data.coupons:[];
      if(!coupons.length){list.innerHTML='<p class="form-message">No active coupons available right now.</p>';return;}
      list.innerHTML=coupons.map(c=>'<div class="available-coupon" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;border:1px dashed #b7a18a;border-radius:10px;padding:10px"><div><strong>'+safe(c.code)+'</strong><div class="form-message">'+Number(c.discount_percent)+'% OFF · Min. order '+money(Number(c.minimum_order))+' · Valid till '+safe(c.expires_on)+(c.usage_limit===null||c.usage_limit===undefined?'':' · '+Math.max(0,Number(c.usage_limit)-Number(c.used_count||0))+' uses left')+'</div></div><button type="button" class="secondary-button coupon-choose" data-coupon="'+safe(c.code)+'">Apply coupon</button></div>').join("");
      list.querySelectorAll(".coupon-choose").forEach(btn=>btn.addEventListener("click",()=>{
        $("couponCodeInput").value=btn.dataset.coupon||"";
        $("applyCouponButton").click();
      }));
    }catch(error){list.innerHTML='<p class="form-message">Could not load coupons. You can still enter a coupon code manually.</p>';}
  }
  loadAvailableCoupons();
  $("applyCouponButton").addEventListener("click",async()=>{
    const input=$("couponCodeInput"),msg=$("couponMessage"),button=$("applyCouponButton");
    const code=String(input.value||"").trim().toUpperCase();
    const amount=cart.reduce((sum,item)=>sum+Number(item.price)*Number(item.quantity),0);
    if(!code){msg.textContent="Please enter a coupon code.";return;}
    button.disabled=true;button.textContent="Checking...";
    try{
      const response=await fetch(API+"/coupons/validate?"+new URLSearchParams({code,amount}));
      const result=await response.json();
      if(!response.ok||!result.valid)throw new Error(result.message||"Coupon is not valid.");
      appliedCoupon={code:result.code,discount:Number(result.discount)};
      loyaltyPointsToRedeem=0;
      $("loyaltyPointsInput").value="0";$("loyaltyDiscountLine").hidden=true;
      $("couponDiscountLine").hidden=false;
      $("couponDiscountValue").textContent="-"+money(appliedCoupon.discount);
      $("checkoutGrandTotal").textContent=money(amount-appliedCoupon.discount);
      msg.textContent=result.percent+"% discount applied! Minimum order ₹"+Number(result.minimumOrder).toLocaleString("en-IN")+". Valid until "+result.expiresOn+".";
      input.disabled=true;button.textContent="Applied";button.disabled=true;
    }catch(error){appliedCoupon=null;msg.textContent=error.message;button.textContent="Apply";button.disabled=false;}
  });
  // Handle the checkout button directly as a fallback for browsers/pages
  // where delegated form submission is not triggered.
  $("placeOrderButton").addEventListener("click", event => {
    event.preventDefault();
    const form = $("checkoutForm");
    if (!form || !form.reportValidity()) return;
    placeOrder({ preventDefault() {}, currentTarget: form });
  });
}
async function placeOrder(event){
  event.preventDefault();
  const form=event.currentTarget;
  const button=$("placeOrderButton");
  const message=$("orderFormMessage");
  if(!cart.length){message.textContent="Your cart is empty. Please add a product first.";return;}
  const customer=Object.fromEntries(new FormData(form).entries());
  const items=cart.map(item=>({id:Number(item.id),quantity:Number(item.quantity)}));
  if(items.some(item=>!Number.isInteger(item.id)||item.id<=0)){
    message.textContent="This item is a preview product and cannot be ordered. Please use a live store product.";
    return;
  }
  button.disabled=true;
  button.textContent="Placing order...";
  message.textContent="Please wait while we securely submit your COD order.";
  try{
    const response=await fetch(`${API}/orders`,{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({customer,items,paymentMethod:"COD",couponCode:appliedCoupon?.code||"",loyaltySessionToken,loyaltyPointsToRedeem,referralCode:$("referralCodeInput")?.value.trim().toUpperCase()||""})
    });
    const result=await response.json().catch(()=>({message:"Unexpected server response"}));
    if(!response.ok)throw new Error(result.message||"Order could not be placed. Please check your details and try again.");
    cart=[];
    appliedCoupon=null;
    loyaltySessionToken="";verifiedLoyaltyEmail="";loyaltyBalance=0;loyaltyPointsToRedeem=0;
    saveCart();
    $("productDetail").innerHTML=`
      <div class="order-success">
        <p class="eyebrow">THANK YOU FOR CHOOSING RAVASTRA</p>
        <h2>Your order is placed!</h2>
        <p>Your Cash on Delivery order has been received successfully.</p>
        <div class="order-number">Order number <strong>${safe(result.orderNumber)}</strong></div>
        ${result.discountAmount?'<p>Coupon '+safe(result.couponCode)+' discount: <strong>- '+money(result.discountAmount)+'</strong></p>':''}
        ${result.referralDiscount?'<p>Referral discount: <strong>- '+money(result.referralDiscount)+'</strong></p>':''}
        ${result.loyaltyPointsRedeemed?'<p>Loyalty points used: <strong>'+Number(result.loyaltyPointsRedeemed)+'</strong> (₹'+Number(result.loyaltyDiscountAmount||0)+' discount)</p>':''}
        <p>Total payable on delivery: <strong>${money(result.total)}</strong></p>
        <p>You will earn loyalty points after this order is marked Delivered.</p>
        <p>Our team will process your order. You can close this window and continue shopping.</p>
        <button class="primary-button" data-close-modal>Continue shopping ↗</button>
      </div>`;
  }catch(error){
    message.textContent=error.message||"Order could not be placed. Please try again.";
    button.disabled=false;
    button.textContent="Place COD order ↗";
  }
}
const homeAccountTokenKey="ravastra-customer-session";
let homeAccountOrders=[];
const homeSafe=value=>String(value==null?"":value).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const homeMoney=value=>'<span class="home-currency" aria-label="Indian rupees">₹</span><span class="home-price-amount">'+Number(value||0).toLocaleString("en-IN")+'</span>';
async function homeAccountSendOtp(){
 const email=$("homeAccountEmail").value.trim().toLowerCase(),message=$("homeAccountMessage"),button=$("homeAccountSendOtp");
 if(!email){message.textContent="Please enter your checkout email address.";return;}
 button.disabled=true;button.textContent="Sending OTP...";
 try{const response=await fetch(API+"/loyalty/send-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email})});const data=await response.json();if(!response.ok)throw new Error(data.message||"OTP could not be sent.");message.textContent="OTP sent. Check your email Inbox and Spam folder. It is valid for 10 minutes.";}
 catch(error){message.textContent=error.message||"Could not send OTP.";}finally{button.disabled=false;button.textContent="Send email OTP";}
}
async function homeAccountVerify(){
 const email=$("homeAccountEmail").value.trim().toLowerCase(),otp=$("homeAccountOtp").value.trim(),message=$("homeAccountMessage"),button=$("homeAccountVerifyOtp");
 if(!email||!/^\d{6}$/.test(otp)){message.textContent="Enter your email and the 6-digit OTP.";return;}
 button.disabled=true;button.textContent="Verifying...";
 try{const response=await fetch(API+"/loyalty/verify-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,otp})});const data=await response.json();if(!response.ok)throw new Error(data.message||"Verification failed.");localStorage.setItem(homeAccountTokenKey,data.token);sessionStorage.removeItem(homeAccountTokenKey);await homeAccountLoad(data.token);}
 catch(error){message.textContent=error.message||"Verification failed.";}finally{button.disabled=false;button.textContent="Verify & View My Orders";}
}
async function homeAccountLoad(token){
 const message=$("homeAccountMessage");message.textContent="Loading your account and orders...";
 try{const response=await fetch(API+"/customer/orders",{headers:{Authorization:"Bearer "+token}});const data=await response.json();if(!response.ok)throw new Error(data.message||"Orders could not be loaded.");const profileResponse=await fetch(API+"/customer/account",{headers:{Authorization:"Bearer "+token}});const profileData=await profileResponse.json().catch(()=>({}));if(!profileResponse.ok)throw new Error(profileData.message||"Account profile could not be loaded.");homeAccountOrders=data.orders||[];$("homeAccountDashboard").hidden=false;$("homeAccountName").textContent=data.profile?.fullName||"Welcome to RaVastra";$("homeAccountEmailLabel").textContent=data.email||"";const summary=data.summary||{};$("homeAccountStats").innerHTML=[["Total orders",summary.totalOrders||0],["Delivered",summary.delivered||0],["In progress",summary.pending||0],["Total purchases",homeMoney(summary.totalSpent||0)]].map(([label,value])=>'<div class="home-account-stat"><small>'+label+'</small><strong>'+value+'</strong></div>').join("");const p=profileData.profile||data.profile||{};$("homeAccountProfile").innerHTML='<strong>Account details</strong><p>Name: '+homeSafe(p.fullName||"Not available")+'</p><p>Email: '+homeSafe(data.email)+'</p><p>Phone: '+homeSafe(p.phone||"Not available")+'</p><p>Saved delivery address: '+homeSafe([p.address,p.city,p.state,p.pincode].filter(Boolean).join(", ")||"Not available")+'</p>';$("homeProfileName").value=p.fullName||"";$("homeProfilePhone").value=p.phone||"";$("homeProfileAddress").value=p.address||"";$("homeProfileCity").value=p.city||"";$("homeProfileState").value=p.state||"";$("homeProfilePincode").value=p.pincode||"";$("homeAccountLogin")?.classList.add("home-account-login-hidden");$("homeAccountMessage").textContent="Your account is verified. Here are your orders.";renderHomeAccountOrders();$("homeAccountDashboard").scrollIntoView({behavior:"smooth",block:"start"});}
 catch(error){message.textContent=error.message||"Account could not load.";if(/verify your email|login/i.test(message.textContent)){localStorage.removeItem(homeAccountTokenKey);}}
}
function renderHomeAccountOrders(){
 const root=$("homeAccountOrderList"),query=($("homeAccountSearch").value||"").trim().toLowerCase();
 const orders=homeAccountOrders.filter(o=>[o.order_number,o.status,...(o.items||[]).map(i=>i.product_name)].join(" ").toLowerCase().includes(query));
 if(!orders.length){root.innerHTML='<div class="home-account-order">No orders found'+(homeAccountOrders.length?' for this search.':' yet for this email address.')+'</div>';return;}
 root.innerHTML=orders.map(o=>{
  const cancelButton=["New","Confirmed"].includes(o.status)?'<button type="button" class="secondary-button home-cancel-order" data-cancelorder="'+o.id+'">Cancel order</button>':"";
  const reason=o.cancellation_reason?'<p><strong>Cancellation reason:</strong> '+homeSafe(o.cancellation_reason)+'</p>':"";
  return '<article class="home-account-order"><div class="home-account-order-top"><div><small>ORDER NUMBER</small><strong>'+homeSafe(o.order_number)+'</strong></div><div><small>ORDER DATE</small><strong>'+homeSafe(o.created_at)+'</strong></div><div><small>ORDER TOTAL</small><strong>'+homeMoney(o.total)+'</strong></div></div><div class="home-account-order-status"><strong>'+(o.status==="Delivered"?"✓ Delivered":o.status==="Cancelled"?"Order cancelled":"● "+homeSafe(o.status||"Order received"))+'</strong> · Expected delivery: '+homeSafe(o.expected_delivery_date||"To be confirmed")+'</div><ul class="home-account-order-items">'+(o.items||[]).map(i=>'<li><span>'+homeSafe(i.product_name)+' × '+Number(i.quantity)+'</span><strong>'+homeMoney(Number(i.unit_price)*Number(i.quantity))+'</strong></li>').join("")+'</ul><div class="home-account-order-meta"><span>Points earned: '+Number(o.loyalty_points_earned||0)+'</span><span>Points used: '+Number(o.loyalty_points_redeemed||0)+'</span><span>Payment: Cash on Delivery</span></div><p><strong>Delivery details:</strong> '+homeSafe([o.customer_name,o.phone,o.address,o.city,o.state,o.pincode].filter(Boolean).join(" · ")||"Not available")+'</p>'+cancelButton+reason+'</article>';
 }).join("");
 root.querySelectorAll("[data-cancelorder]").forEach(button=>button.addEventListener("click",()=>cancelHomeOrder(button.dataset.cancelorder)));
}
async function cancelHomeOrder(orderId){
 const reason=window.prompt("Please tell us why you want to cancel this order:");
 if(reason===null)return;
 if(reason.trim().length<3){window.alert("Please enter a short cancellation reason.");return;}
 const token=localStorage.getItem(homeAccountTokenKey)||sessionStorage.getItem(homeAccountTokenKey)||"";
 if(!token){window.alert("Please verify your email again.");return;}
 if(!window.confirm("Are you sure you want to cancel this order?"))return;
 try{
  const response=await fetch(API+"/customer/orders/"+encodeURIComponent(orderId)+"/cancel",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({reason:reason.trim()})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.message||"Order could not be cancelled.");
  window.alert(data.message+(data.emailNotificationSent?" A confirmation email has been sent.":""));
  await homeAccountLoad(token);
 }catch(error){window.alert(error.message||"Unable to cancel this order.");}
}
async function saveHomeAccountProfile(event){
 event.preventDefault();
 const token=localStorage.getItem(homeAccountTokenKey)||sessionStorage.getItem(homeAccountTokenKey)||"";
 const form=$("homeAccountProfileForm"),button=form.querySelector('button[type="submit"]'),message=$("homeProfileMessage");
 if(!token){message.textContent="Please verify your email again.";return;}
 const profile=Object.fromEntries(new FormData(form).entries());
 profile.phone=String(profile.phone||"").replace(/\D/g,"");
 profile.pincode=String(profile.pincode||"").replace(/\D/g,"");
 button.disabled=true;button.textContent="Saving...";message.textContent="";
 try{
  const response=await fetch(API+"/customer/profile",{method:"PUT",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(profile)});
  const data=await response.json().catch(()=>({message:"Server returned an invalid response."}));
  if(!response.ok)throw new Error(data.message||"Profile could not be saved.");
  const p=data.profile||profile;
  $("homeAccountName").textContent=p.fullName||"Welcome to RaVastra";
  $("homeAccountProfile").innerHTML='<strong>Account details</strong><p>Name: '+homeSafe(p.fullName)+'</p><p>Email: '+homeSafe($("homeAccountEmailLabel").textContent)+'</p><p>Phone: '+homeSafe(p.phone)+'</p><p>Saved delivery address: '+homeSafe([p.address,p.city,p.state,p.pincode].filter(Boolean).join(", "))+'</p>';
  message.textContent="Profile and delivery address saved successfully.";
 }catch(error){message.textContent=error.message||"Profile could not be saved.";}
 finally{button.disabled=false;button.textContent="Save profile & address";}
}
async function trackOrder(event){
  event.preventDefault();
  const form=event.currentTarget, result=$("trackOrderResult"), button=form.querySelector('button[type="submit"]');
  const values=Object.fromEntries(new FormData(form).entries());
  result.textContent="Checking your order..."; button.disabled=true;
  try{
    const params=new URLSearchParams({orderNumber:String(values.orderNumber||"").trim(),phone:String(values.phone||"").replace(/\s/g,"")});
    const response=await fetch(`${API}/orders/track?${params.toString()}`);
    const data=await response.json();
    if(!response.ok)throw new Error(data.message||"Order could not be found. Check your details.");
    const steps=["New","Confirmed","Processing","Shipped","Delivered"];
    const status=String(data.order.status||"New");
    const cancelled=status==="Cancelled";
    result.innerHTML=`<div class="track-order-card"><p class="eyebrow">ORDER ${safe(data.order.order_number)}</p><h3>${cancelled?"Order cancelled":"Current status: "+safe(status)}</h3><p>Placed on: ${safe(data.order.created_at)}</p><p>Expected delivery: <strong>${safe(data.order.expected_delivery_date||"To be confirmed")}</strong></p><p>Loyalty points earned: <strong>${Number(data.order.loyalty_points_earned||0)}</strong> · Points redeemed: <strong>${Number(data.order.loyalty_points_redeemed||0)}</strong></p><div class="track-progress ${cancelled?"is-cancelled":""}">${steps.map((step,i)=>`<div class="track-step ${!cancelled&&steps.indexOf(status)>=i?"completed":""}"><span>${i+1}</span><small>${step}</small></div>`).join("")}</div><div class="track-order-lines">${(data.items||[]).map(item=>`<p><span>${safe(item.product_name)} × ${Number(item.quantity)}</span><strong>${money(Number(item.unit_price)*Number(item.quantity))}</strong></p>`).join("")}</div><p class="track-order-total">Total payable (COD): <strong>${money(data.order.total)}</strong></p></div>`;
  }catch(error){result.textContent=error.message||"Unable to track this order right now."}
  finally{button.disabled=false;}
}
function clearCollectionPhotoPreview(){
  const input=$("collectionPhoto");
  const preview=$("collectionPhotoPreview");
  const image=$("collectionPhotoPreviewImage");
  if(image.dataset.objectUrl)URL.revokeObjectURL(image.dataset.objectUrl);
  image.removeAttribute("src");
  delete image.dataset.objectUrl;
  preview.hidden=true;
}
function updateCollectionPhotoPreview(){
  const input=$("collectionPhoto");
  const file=input.files&&input.files[0];
  const preview=$("collectionPhotoPreview");
  const image=$("collectionPhotoPreviewImage");
  const name=$("collectionPhotoName");
  if(image.dataset.objectUrl)URL.revokeObjectURL(image.dataset.objectUrl);
  delete image.dataset.objectUrl;
  if(!file){preview.hidden=true;image.removeAttribute("src");name.textContent="";return;}
  if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>2.5*1024*1024){
    input.value="";
    preview.hidden=true;
    image.removeAttribute("src");
    name.textContent="";
    $("collectionMessage").textContent="Please choose a JPG, PNG or WEBP image up to 2.5 MB.";
    return;
  }
  const url=URL.createObjectURL(file);
  image.src=url;
  image.dataset.objectUrl=url;
  name.textContent=file.name+" · "+(file.size/1024/1024).toFixed(2)+" MB";
  preview.hidden=false;
  $("collectionMessage").textContent="";
}
async function trackCollectionRequest(event){
 event.preventDefault();
 const form=event.currentTarget,button=form.querySelector('button[type="submit"]'),output=$("collectionTrackMessage"),values=Object.fromEntries(new FormData(form));
 values.requestNumber=String(values.requestNumber||"").trim().toUpperCase();
 button.disabled=true;button.textContent="Checking...";output.textContent="Checking your collection request...";
 try{
  const response=await fetch(API+"/collections/track",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});
  const result=await response.json();if(!response.ok||!result.success)throw new Error(result.message||"Could not find this request.");
  const r=result.request;
  const safe=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  output.innerHTML="<strong>Request "+safe(r.request_number)+"</strong><br>Category: "+safe(r.material)+"<br>Quantity: "+safe(r.quantity||"Not specified")+"<br>Status: <strong>"+safe(r.status)+"</strong>"+(r.pickup_date?"<br>Scheduled pickup: <strong>"+safe(r.pickup_date)+"</strong>":"")+"<br>Submitted: "+safe(r.created_at);
 }catch(error){output.textContent=error.message||"Please try again later.";}
 finally{button.disabled=false;button.textContent="Track Collection Request ↗";}
}

async function submitCollection(event){
  event.preventDefault();
  const form=event.currentTarget;
  const message=$("collectionMessage");
  const button=form.querySelector('button[type="submit"]');
  button.disabled=true;
  button.textContent="Submitting...";
  message.textContent="Submitting request...";
  try{
    const response=await fetch(`${API}/collections`,{method:"POST",body:new FormData(form)});
    const result=await response.json();
    if(!response.ok)throw new Error(result.message||"Request could not be submitted.");
    const requestId=result.requestNumber||"Submitted";
    message.textContent="Request received! Your Request ID is "+requestId+". Save it to track your collection request.";
    const trackId=document.querySelector('#collectionTrackForm [name="requestNumber"]');
    if(trackId)trackId.value=requestId;
    form.reset();
    clearCollectionPhotoPreview();
  }catch(error){message.textContent=error.message||"Collection request could not be submitted. Please try again.";}
  finally{button.disabled=false;button.textContent="Send collection request ↗";}
}

$("collectionTrackForm")?.addEventListener("submit",trackCollectionRequest);

document.addEventListener("click",event=>{
  const heart=event.target.closest("[data-wishlist]");
  if(heart){event.preventDefault();event.stopPropagation();toggleWishlist(heart.dataset.wishlist);return;}
  const add=event.target.closest("[data-add]");
  if(add){addToCart(add.dataset.add);return;}
  const detail=event.target.closest("[data-detail]");
  if(detail){window.location.href="/product.html?id="+encodeURIComponent(detail.dataset.detail);return;}
  const qty=event.target.closest("[data-qty]");
  if(qty){changeQuantity(qty.dataset.qty,Number(qty.dataset.change));return;}
  const remove=event.target.closest("[data-remove]");
  if(remove){cart=cart.filter(item=>String(item.id)!==String(remove.dataset.remove));saveCart();return;}
  const category=event.target.closest(".category-chip");
  if(category){setCategory(category.dataset.category);return;}
  if(event.target.closest("[data-close-modal]"))closeProduct();
  if(event.target.closest("#backToBag")){closeProduct();openCart();}
});
document.addEventListener("submit",async event=>{
  if(event.target.id==="checkoutForm"){placeOrder(event);return;}
  if(event.target.id==="productReviewForm"){
    event.preventDefault();
    const form=event.target,button=form.querySelector('button[type="submit"]'),message=$("reviewMessage");
    const values=Object.fromEntries(new FormData(form).entries());
    button.disabled=true;button.textContent="Submitting...";
    try{
      const response=await fetch(`${API}/reviews`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({productId:Number(form.dataset.productId),name:values.name,rating:Number(values.rating),review:values.review})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.message||"Could not submit rating.");
      message.textContent="Thank you! Your rating has been submitted.";
      form.reset();
      await loadProductReviews(form.dataset.productId);
      await loadProducts();
    }catch(error){message.textContent=error.message;}
    finally{button.disabled=false;button.textContent="Submit rating";}
  }
});
$("clearCart").addEventListener("click",()=>{cart=[];saveCart();toast("Your bag has been cleared.");});
$("cartOpen").addEventListener("click",openCart);
$("cartClose").addEventListener("click",closeCart);
$("cartOverlay").addEventListener("click",closeCart);
$("checkoutButton").addEventListener("click",showCheckout);
$("productSearch").addEventListener("input",renderProducts);
$("wishlistToggle").addEventListener("click",event=>{event.preventDefault();showWishlistOnly=!showWishlistOnly;$("wishlistToggle").classList.toggle("wishlist-active",showWishlistOnly);$("shop").scrollIntoView({behavior:"smooth"});renderProducts();$("catalogueResults").textContent=showWishlistOnly?"Showing saved wishlist items":"Showing all products";});
$("priceFilter").addEventListener("change",renderProducts);
$("sortProducts").addEventListener("change",renderProducts);
$("inStockOnly").addEventListener("change",renderProducts);
$("collectionForm").addEventListener("submit",submitCollection);
$("collectionPhoto").addEventListener("change",updateCollectionPhotoPreview);
$("removeCollectionPhoto").addEventListener("click",()=>{
  $("collectionPhoto").value="";
  clearCollectionPhotoPreview();
});
$("trackOrderForm").addEventListener("submit",trackOrder);
$("homeAccountSendOtp").addEventListener("click",homeAccountSendOtp);
$("homeAccountVerifyOtp").addEventListener("click",homeAccountVerify);
$("homeAccountLogout").addEventListener("click",homeAccountLogout);
$("homeAccountSearch").addEventListener("input",renderHomeAccountOrders);
$("homeAccountProfileForm").addEventListener("submit",saveHomeAccountProfile);
$("mainNav").addEventListener("click",event=>{if(event.target.closest('a[href="#myAccountOrders"]')){setTimeout(()=>$("myAccountOrders").scrollIntoView({behavior:"smooth"}),0);}});
const savedHomeAccountToken=localStorage.getItem(homeAccountTokenKey)||sessionStorage.getItem(homeAccountTokenKey)||"";
if(savedHomeAccountToken)homeAccountLoad(savedHomeAccountToken);

$("menuToggle").addEventListener("click",()=>$("mainNav").classList.toggle("open"));
$("mainNav").addEventListener("click",event=>{if(event.target.closest("a"))$("mainNav").classList.remove("open");});
$("year").textContent=new Date().getFullYear();
updateCart();
updateWishlistCount();
syncCustomerHeader();
$("headerLogout").addEventListener("click",()=>{
 sessionStorage.removeItem(customerSessionKey);
 $("accountHeaderLink").querySelector("small").textContent="Login";
 $("accountHeaderLink").removeAttribute("title");
 $("headerLogout").hidden=true;
 toast("You have been logged out.");
});
window.addEventListener("focus",syncCustomerHeader);

loadProducts();
if(new URLSearchParams(window.location.search).get("openCart")==="1") openCart();
