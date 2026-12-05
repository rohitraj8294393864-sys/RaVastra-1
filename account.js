const API="/api";
const $=id=>document.getElementById(id);
const tokenKey="ravastra-customer-session";
const safe=value=>String(value==null?"":value).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const money=value=>"₹"+Number(value||0).toLocaleString("en-IN");
let accountToken=localStorage.getItem(tokenKey)||sessionStorage.getItem(tokenKey)||"";
if(accountToken)localStorage.setItem(tokenKey,accountToken);
let accountOrdersData=[];
async function sendOtp(){
 const email=$("accountEmail").value.trim().toLowerCase(),msg=$("accountLoginMessage"),button=$("sendAccountOtp");
 if(!email){msg.textContent="Enter your email address first.";return;}
 button.disabled=true;button.textContent="Sending...";
 try{const response=await fetch(API+"/loyalty/send-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email})});const data=await response.json();if(!response.ok)throw new Error(data.message||"OTP could not be sent.");msg.textContent="OTP sent to your email. Check Inbox and Spam. It is valid for 10 minutes.";}
 catch(error){msg.textContent=error.message;}finally{button.disabled=false;button.textContent="Send email OTP";}
}
async function login(event){
 event.preventDefault();const email=$("accountEmail").value.trim().toLowerCase(),otp=$("accountOtp").value.trim(),msg=$("accountLoginMessage"),button=$("verifyAccountOtp");
 button.disabled=true;button.textContent="Verifying...";
 try{const response=await fetch(API+"/loyalty/verify-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,otp})});const data=await response.json();if(!response.ok)throw new Error(data.message||"Email verification failed.");accountToken=data.token;localStorage.setItem(tokenKey,accountToken);sessionStorage.removeItem(tokenKey);const requestedReturn=new URLSearchParams(location.search).get("return")||"/";const safeReturn=requestedReturn.startsWith("/")&&!requestedReturn.startsWith("//")?requestedReturn:"/";window.location.replace(safeReturn);}
 catch(error){msg.textContent=error.message;}finally{button.disabled=false;button.textContent="Verify & Login";}
}
let orderFilter="All";
let orderSearch="";
function orderStatusGroup(status){if(status==="Delivered")return "Delivered";if(status==="Cancelled")return "Cancelled";return "To receive";}
function orderTimeline(status){
 const steps=["New","Confirmed","Processing","Shipped","Delivered"];
 if(status==="Cancelled")return '<div class="order-cancelled-note">✕ This order was cancelled.</div>';
 const active=Math.max(0,steps.indexOf(status));
 return '<div class="order-timeline">'+steps.map((step,index)=>'<div class="order-step '+(index<=active?'done':'')+'"><span>'+(index<active?'✓':index+1)+'</span><small>'+step+'</small></div>').join("")+'</div>';
}
function renderOrders(orders){
 accountOrdersData=orders;
 const root=$("accountOrders");
 const query=orderSearch.trim().toLowerCase();
 const filtered=orders.filter(order=>{
  const matchesFilter=orderFilter==="All"||orderStatusGroup(order.status)===orderFilter;
  const text=[order.order_number,order.status,...(order.items||[]).map(item=>item.product_name)].join(" ").toLowerCase();
  return matchesFilter&&(!query||text.includes(query));
 });
 const counts={All:orders.length,"To receive":orders.filter(o=>orderStatusGroup(o.status)==="To receive").length,Delivered:orders.filter(o=>o.status==="Delivered").length,Cancelled:orders.filter(o=>o.status==="Cancelled").length};
 const filters=$("orderFilters");
 if(filters)filters.innerHTML=["All","To receive","Delivered","Cancelled"].map(label=>'<button type="button" class="order-filter '+(orderFilter===label?'active':'')+'" data-order-filter="'+label+'">'+label+' <span>'+counts[label]+'</span></button>').join("");
 if(!filtered.length){root.innerHTML='<div class="account-empty">'+(orders.length?'No matching orders found. Try another filter or search.':'You have not placed any orders yet. Your orders will appear here after checkout.')+'</div>';return;}
 root.innerHTML=filtered.map(order=>{
  const originalIndex=orders.indexOf(order);
  const items=(order.items||[]).map(item=>'<li><span>'+safe(item.product_name)+' × '+Number(item.quantity)+'</span><strong>'+money(Number(item.unit_price)*Number(item.quantity))+'</strong></li>').join("");
  const itemCount=(order.items||[]).reduce((sum,item)=>sum+Number(item.quantity||0),0);
  return '<article class="account-order amazon-order"><div class="amazon-order-top"><div><small>ORDER PLACED</small><strong>'+safe(order.created_at)+'</strong></div><div><small>ORDER NUMBER</small><strong>'+safe(order.order_number)+'</strong></div><div class="amazon-order-total"><small>TOTAL</small><strong>'+money(order.total)+'</strong></div></div><div class="amazon-order-body"><div class="amazon-order-status"><strong class="'+(order.status==="Cancelled"?"status-cancelled":"status-live")+'">'+(order.status==="Delivered"?"✓ Delivered":order.status==="Cancelled"?"Order cancelled":safe(order.status||"Order received"))+'</strong><span>'+(order.status==="Delivered"?"Your item has been delivered.":order.status==="Cancelled"?"This order will not be delivered.":"Expected delivery: "+safe(order.expected_delivery_date||"To be confirmed"))+'</span></div>'+orderTimeline(order.status||"New")+'<details class="order-details"><summary>View order details · '+itemCount+' item(s)</summary><ul class="order-item-list">'+items+'</ul><p>Payment method: <strong>Cash on Delivery</strong></p>'+(Number(order.referral_discount||0)>0?'<p>Referral discount: '+money(order.referral_discount)+'</p>':'')+'<p>Loyalty points earned: '+Number(order.loyalty_points_earned||0)+' · Redeemed: '+Number(order.loyalty_points_redeemed||0)+'</p></details><div class="amazon-order-actions"><button type="button" class="secondary-button" data-invoice-index="'+originalIndex+'">Download invoice</button><button type="button" class="secondary-button" data-reorder-index="'+originalIndex+'">Buy again</button>'+(order.status==="Delivered"?(order.return_request_status?'<span class="account-return-status">Return / exchange: '+safe(order.return_request_status)+'</span>':'<button type="button" class="secondary-button" data-return-order="'+Number(order.id)+'">Return / Exchange</button>'):'')+'</div></div></article>';
 }).join("");
}
async function buyAgain(index){
 const order=accountOrdersData[index];if(!order)return;
 try{
  const response=await fetch(API+"/products");if(!response.ok)throw new Error("Products could not be loaded.");
  const data=await response.json(),products=Array.isArray(data.products)?data.products:data;
  const cart=JSON.parse(localStorage.getItem("ravastra-cart")||"[]");
  let added=0,unavailable=[];
  for(const item of order.items||[]){
   const product=products.find(p=>String(p.id)===String(item.product_id));
   if(!product||Number(product.stock)<=0){unavailable.push(item.product_name);continue;}
   const existing=cart.find(row=>String(row.id)===String(product.id));
   const qty=Math.min(Number(item.quantity)||1,Number(product.stock));
   if(existing)existing.quantity=Math.min(Number(existing.quantity)+qty,Number(product.stock));
   else cart.push({id:product.id,name:product.name,price:Number(product.sale_price)>0&&Number(product.sale_price)<Number(product.price)?Number(product.sale_price):Number(product.price),image:product.image||"",quantity:qty});
   added++;
  }
  localStorage.setItem("ravastra-cart",JSON.stringify(cart));
  alert(added?"Available items added to your cart. "+(unavailable.length?unavailable.length+" item(s) were unavailable.":""):"Items from this order are currently unavailable.");
  if(added)location.href="/#shop";
 }catch(error){alert(error.message||"Could not add items to cart.");}
}
async function loadAccount(){
 const response=await fetch(API+"/customer/account",{headers:{Authorization:"Bearer "+accountToken}});const data=await response.json();if(!response.ok){const error=new Error(data.message||"Could not load account.");error.status=response.status;throw error;}
 $("loginPanel").classList.add("account-hidden");$("accountPanel").classList.remove("account-hidden");$("logoutButton").classList.remove("account-hidden");
 $("accountWelcome").textContent="Logged in as "+data.email;$("accountPoints").textContent=Number(data.balance||0).toLocaleString("en-IN");$("accountReferralCount").textContent=Number(data.referrals&&data.referrals.total||0).toLocaleString("en-IN");$("accountReferralCode").textContent=data.referralCode||"—";renderReferralShare(data.referralCode||"");const profile=data.profile||{};$("profileFullName").value=profile.fullName||"";$("profilePhone").value=profile.phone||"";$("profileAddress").value=profile.address||"";$("profileCity").value=profile.city||"";$("profileState").value=profile.state||"";$("profilePincode").value=profile.pincode||"";$("profileMessage").textContent="";renderOrders(data.orders||[]);
}
async function saveCustomerProfile(event){
 event.preventDefault();
 const button=$("saveCustomerProfile"),message=$("profileMessage");
 const profile={fullName:$("profileFullName").value.trim(),phone:$("profilePhone").value.replace(/\D/g,""),address:$("profileAddress").value.trim(),city:$("profileCity").value.trim(),state:$("profileState").value.trim(),pincode:$("profilePincode").value.replace(/\D/g,"")};
 button.disabled=true;button.textContent="Saving...";
 try{
  const response=await fetch(API+"/customer/profile",{method:"PUT",headers:{"Content-Type":"application/json",Authorization:"Bearer "+accountToken},body:JSON.stringify(profile)});
  const data=await response.json();if(!response.ok)throw new Error(data.message||"Profile could not be saved.");
  message.textContent="Profile saved successfully.";message.style.color="#267344";
 }catch(error){message.textContent=error.message;message.style.color="#a32636";}
 finally{button.disabled=false;button.textContent="Save Profile";}
}
function downloadInvoice(index){
 const order=accountOrdersData[index];if(!order)return;
 const printWindow=window.open("","_blank","width=900,height=700");
 if(!printWindow){alert("Please allow pop-ups for RaVastra to download your invoice.");return;}
 const rows=(order.items||[]).map(item=>'<tr><td>'+safe(item.product_name)+'</td><td>'+Number(item.quantity)+'</td><td>'+money(item.unit_price)+'</td><td>'+money(Number(item.unit_price)*Number(item.quantity))+'</td></tr>').join("");
 const customer=$("accountWelcome").textContent.replace("Logged in as ","");
 const html='<!doctype html><html><head><meta charset="utf-8"><title>Invoice '+safe(order.order_number)+'</title><style>body{font-family:Arial,sans-serif;color:#292321;margin:36px;line-height:1.5}.head{display:flex;justify-content:space-between;border-bottom:2px solid #781b2b;padding-bottom:18px}.brand{font-size:28px;font-weight:bold;color:#781b2b}.muted{color:#716662;font-size:13px}h1{font-size:22px;margin:28px 0 8px}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{padding:12px 9px;border-bottom:1px solid #ddd;text-align:left;font-size:13px}th{background:#f8f1ed}td:nth-child(n+2),th:nth-child(n+2){text-align:right}.total{margin:22px 0 0 auto;max-width:280px;border-top:2px solid #781b2b;padding-top:12px;font-size:20px;font-weight:bold;text-align:right}.foot{margin-top:45px;border-top:1px solid #ddd;padding-top:14px;font-size:12px;color:#716662}@media print{body{margin:18mm}}</style></head><body><div class="head"><div><div class="brand">RaVastra</div><div class="muted">REIMAGINE • RECREATE</div></div><div style="text-align:right"><strong>ORDER INVOICE</strong><br><span class="muted">Order: '+safe(order.order_number)+'</span><br><span class="muted">Date: '+safe(order.created_at)+'</span></div></div><h1>Order details</h1><div class="muted">Customer: '+safe(customer)+'</div><div class="muted">Order status: '+safe(order.status||"New")+'</div><div class="muted">Expected delivery: '+safe(order.expected_delivery_date||"To be confirmed")+'</div><table><thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>'+rows+'</tbody></table>'+(Number(order.referral_discount||0)>0?'<p class="muted">Referral discount applied: '+money(order.referral_discount)+'</p>':"")+'<div class="total">Order total: '+money(order.total)+'</div><div class="foot">Thank you for shopping with RaVastra.<br>This is an order payment summary for your records. For Cash on Delivery orders, payment is due at delivery.</div><script>window.onload=function(){window.print();};<\/script></body></html>';
 printWindow.document.open();printWindow.document.write(html);printWindow.document.close();
}
function logout(){accountToken="";localStorage.removeItem(tokenKey);sessionStorage.removeItem(tokenKey);$("accountPanel").classList.add("account-hidden");$("logoutButton").classList.add("account-hidden");$("loginPanel").classList.remove("account-hidden");$("accountLoginMessage").textContent="You have been logged out.";}
$("customerProfileForm").addEventListener("submit",saveCustomerProfile);
$("accountOrders").addEventListener("click",async event=>{const reorder=event.target.closest("[data-reorder-index]");if(reorder){buyAgain(Number(reorder.dataset.reorderIndex));return;}const invoice=event.target.closest("[data-invoice-index]");if(invoice){downloadInvoice(Number(invoice.dataset.invoiceIndex));return;}const button=event.target.closest("[data-return-order]");if(!button)return;const reason=prompt("Please tell us why you want to return or exchange this order (5–500 characters):");if(reason===null)return;if(reason.trim().length<5||reason.trim().length>500){alert("Please enter a reason between 5 and 500 characters.");return;}button.disabled=true;button.textContent="Submitting...";try{const response=await fetch(API+"/customer/returns",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+accountToken},body:JSON.stringify({orderId:Number(button.dataset.returnOrder),reason:reason.trim()})});const result=await response.json();if(!response.ok)throw new Error(result.message||"Request could not be submitted.");alert(result.message);await loadAccount();}catch(error){alert(error.message);button.disabled=false;button.textContent="Request Return / Exchange";}});
$("orderFilters").addEventListener("click",event=>{const button=event.target.closest("[data-order-filter]");if(!button)return;orderFilter=button.dataset.orderFilter;renderOrders(accountOrdersData);});$("orderSearch").addEventListener("input",event=>{orderSearch=event.target.value;renderOrders(accountOrdersData);});$("sendAccountOtp").addEventListener("click",sendOtp);$("accountLoginForm").addEventListener("submit",login);$("logoutButton").addEventListener("click",logout);
function renderReferralShare(code){const link=code?location.origin+"/?ref="+encodeURIComponent(code):"";const field=$("referralShareLink");field.value=link;const qr=$("referralQrCode");qr.innerHTML="";if(link&&window.QRCode){new QRCode(qr,{text:link,width:140,height:140,colorDark:"#173d32",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.H});}else if(link){qr.textContent="QR code loading…";setTimeout(()=>{if(window.QRCode)renderReferralShare(code);},500);}}
async function shareReferral(){const code=$("accountReferralCode").textContent.trim();if(!code||code==="—")return;const shareUrl=location.origin+"/?ref="+encodeURIComponent(code);const message="Join me on RaVastra! Discover beautiful conscious-living products and explore our special welcome offer. Use my referral code: "+code+" — "+shareUrl;try{if(navigator.share){await navigator.share({title:"RaVastra — Refer & Earn",text:message,url:shareUrl});}else{await navigator.clipboard.writeText(message);alert("Referral message copied. Share it with your friends.");}$("referralCongrats").classList.remove("account-hidden");$("referralCongrats").scrollIntoView({behavior:"smooth",block:"center"});}catch(error){if(error.name!=="AbortError")alert("Sharing is unavailable. Please copy your referral code and share it manually.");}}
$("copyReferralCode").addEventListener("click",async()=>{const code=$("accountReferralCode").textContent;try{await navigator.clipboard.writeText(code);$("copyReferralCode").textContent="Copied!";}catch{$("copyReferralCode").textContent="Copy unavailable";}});
$("shareReferralCode").addEventListener("click",shareReferral);
$("shareAgainReferral").addEventListener("click",shareReferral);
$("copyReferralLink").addEventListener("click",async()=>{const link=$("referralShareLink").value;if(!link)return;try{await navigator.clipboard.writeText(link);$("copyReferralLink").textContent="Copied!";}catch{$("referralShareLink").select();document.execCommand("copy");$("copyReferralLink").textContent="Copied!";}});
if(accountToken){loadAccount().catch(error=>{console.error("RaVastra account load diagnostic:",error);if(error.status===401){localStorage.removeItem(tokenKey);sessionStorage.removeItem(tokenKey);accountToken="";$("accountLoginMessage").textContent="Login session expired. Please verify your email again.";}else{$("accountLoginMessage").textContent="Account loading failed ("+(error.status?"HTTP "+error.status:"network error")+"): "+(error.message||"Unknown error");}});}
