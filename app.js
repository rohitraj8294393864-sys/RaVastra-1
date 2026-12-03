
const API = "/api";
const money = value => "₹" + Number(value || 0).toLocaleString("en-IN");
const $ = id => document.getElementById(id);

let products = [];
let cart = JSON.parse(localStorage.getItem("ravastra-cart") || "[]");
let activeCategory = "All";

const fallbackProducts = [
  {id:"demo-1",name:"Everyday Recrafted Tote",price:499,category:"Bags & Accessories",materials:"Reclaimed fabric",description:"A practical everyday carry bag made using reclaimed fabric.",image:"https://images.unsplash.com/photo-1590874103328-eac38a683ce7?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-2",name:"Woven Utility Pouch",price:299,category:"Bags & Accessories",materials:"Recycled textile",description:"A compact pouch for everyday essentials.",image:"https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-3",name:"Second-Life Desk Organiser",price:399,category:"Home Decor",materials:"Reclaimed wood and paper",description:"A useful organiser for a thoughtful workspace.",image:"https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-4",name:"Recrafted Planter Cover",price:349,category:"Home Decor",materials:"Reused textile",description:"A decorative cover for your favourite planter.",image:"https://images.unsplash.com/photo-1485955900006-10f4d324d411?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-5",name:"Reusable Market Carry Bag",price:249,category:"Bags & Accessories",materials:"Recycled fabric",description:"A reusable companion for everyday shopping.",image:"https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=700&q=80",stock:10},
  {id:"demo-6",name:"Recycled Paper Journal",price:199,category:"Stationery",materials:"Recycled paper",description:"A journal for notes, ideas and everyday plans.",image:"https://images.unsplash.com/photo-1517842645767-c639042777db?auto=format&fit=crop&w=700&q=80",stock:10}
];

function saveCart(){
  localStorage.setItem("ravastra-cart",JSON.stringify(cart));
  updateCart();
}

function toast(message){
  let el=$("checkoutMessage");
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
  renderProducts();
}

function renderProducts(){
  const grid=$("productGrid");
  if(!grid)return;
  const search=($("productSearch")?.value||"").toLowerCase().trim();
  const filtered=products.filter(p=>{
    const categoryMatch=activeCategory==="All"||p.category===activeCategory;
    const searchMatch=[p.name,p.category,p.materials].join(" ").toLowerCase().includes(search);
    return categoryMatch&&searchMatch;
  });
  if(!filtered.length){
    grid.innerHTML='<p class="empty-products">No products found. Try another search.</p>';
    return;
  }
  grid.innerHTML=filtered.map(p=>`
    <article class="product-card">
      <div class="product-image-wrap">
        <img class="product-image" src="${safe(p.image)}" alt="${safe(p.name)}" loading="lazy">
        <span class="product-tag">${safe(p.category||"RaVastra")}</span>
      </div>
      <div class="product-info">
        <div class="product-category">${safe(p.category||"Collection")}</div>
        <h3 class="product-name">${safe(p.name)}</h3>
        <div class="product-price">${money(p.price)}</div>
        <div class="product-bottom">
          <button class="add-cart" data-add="${safe(p.id)}">Add to bag +</button>
          <button class="details-link" data-detail="${safe(p.id)}">View details</button>
        </div>
      </div>
    </article>`).join("");
}

function safe(value){
  return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

function addToCart(id){
  const product=products.find(p=>String(p.id)===String(id));
  if(!product)return;
  const existing=cart.find(item=>String(item.id)===String(id));
  if(existing)existing.quantity++;
  else cart.push({id:product.id,name:product.name,price:Number(product.price),image:product.image,quantity:1});
  saveCart();
  openCart();
}

function updateCart(){
  const count=cart.reduce((sum,item)=>sum+item.quantity,0);
  $("cartCount").textContent=count;
  $("drawerCount").textContent=count;
  $("cartSubtotal").textContent=money(cart.reduce((sum,item)=>sum+item.price*item.quantity,0));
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
        <p>${money(item.price)}</p>
        <div class="quantity-controls">
          <button data-qty="${safe(item.id)}" data-change="-1">−</button>
          <span>${item.quantity}</span>
          <button data-qty="${safe(item.id)}" data-change="1">+</button>
        </div>
      </div>
      <button class="remove-item" data-remove="${safe(item.id)}">Remove</button>
    </div>`).join("");
}

function changeQuantity(id,change){
  const item=cart.find(p=>String(p.id)===String(id));
  if(!item)return;
  item.quantity+=change;
  if(item.quantity<=0)cart=cart.filter(p=>String(p.id)!==String(id));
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
  document.body.classList.remove("no-scroll");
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
        <div class="detail-price">${money(p.price)}</div>
        <p>${safe(p.description||"Thoughtfully made by RaVastra.")}</p>
        <h3>Materials</h3>
        <p>${safe(p.materials||"Details will be updated soon.")}</p>
        <h3>Availability</h3>
        <p>${Number(p.stock)>0?"In stock":"Please contact us for availability."}</p>
        <button class="primary-button" data-add="${safe(p.id)}">Add to bag ↗</button>
      </div>
    </div>`;
  $("productModal").classList.add("open");
  $("productModal").setAttribute("aria-hidden","false");
  document.body.classList.add("no-scroll");
}
function closeProduct(){
  $("productModal").classList.remove("open");
  $("productModal").setAttribute("aria-hidden","true");
  document.body.classList.remove("no-scroll");
}

function setCategory(category){
  activeCategory=category;
  document.querySelectorAll(".category-chip").forEach(btn=>{
    btn.classList.toggle("active",btn.dataset.category===category);
  });
  renderProducts();
}

async function submitCollection(event){
  event.preventDefault();
  const form=event.currentTarget;
  const message=$("collectionMessage");
  const data=Object.fromEntries(new FormData(form).entries());
  message.textContent="Submitting request...";
  try{
    const response=await fetch(`${API}/collections`,{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(data)
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Request could not be submitted.");
    message.textContent="Request received! Your request ID: "+(result.requestId||"Submitted");
    form.reset();
  }catch(error){
    message.textContent="Collection requests are not connected yet. Please try again after the website setup is complete.";
  }
}

async function checkout(){
  if(!cart.length){toast("Your bag is empty.");return;}
  toast("Opening secure Cash on Delivery checkout...");
  try{
    const response=await fetch(`${API}/orders`,{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        items:cart.map(item=>({productId:item.id,quantity:item.quantity})),
        paymentMethod:"COD"
      })
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||"Checkout is not ready.");
    toast("Order created: "+result.orderId+". Customer details will be collected in the next checkout step.");
    cart=[];
    saveCart();
  }catch(error){
    toast("Checkout is not active yet. We are connecting the secure order system.");
  }
}

document.addEventListener("click",event=>{
  const add=event.target.closest("[data-add]");
  if(add){addToCart(add.dataset.add);return;}
  const detail=event.target.closest("[data-detail]");
  if(detail){openProduct(detail.dataset.detail);return;}
  const qty=event.target.closest("[data-qty]");
  if(qty){changeQuantity(qty.dataset.qty,Number(qty.dataset.change));return;}
  const remove=event.target.closest("[data-remove]");
  if(remove){cart=cart.filter(item=>String(item.id)!==String(remove.dataset.remove));saveCart();return;}
  const category=event.target.closest(".category-chip");
  if(category){setCategory(category.dataset.category);return;}
  if(event.target.closest("[data-close-modal]"))closeProduct();
});

$("cartOpen").addEventListener("click",openCart);
$("cartClose").addEventListener("click",closeCart);
$("cartOverlay").addEventListener("click",closeCart);
$("checkoutButton").addEventListener("click",checkout);
$("productSearch").addEventListener("input",renderProducts);
$("collectionForm").addEventListener("submit",submitCollection);
$("menuToggle").addEventListener("click",()=>{
  $("mainNav").classList.toggle("open");
});
$("mainNav").addEventListener("click",event=>{
  if(event.target.closest("a"))$("mainNav").classList.remove("open");
});
$("year").textContent=new Date().getFullYear();

updateCart();
loadProducts();
