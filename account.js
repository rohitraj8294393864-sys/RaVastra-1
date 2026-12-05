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
 try{const response=await fetch(API+"/loyalty/verify-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,otp})});const data=await response.json();if(!response.ok)throw new Error(data.message||"Email verification failed.");accountToken=data.token;localStorage.setItem(tokenKey,accountToken);localStorage.removeItem(tokenKey);sessionStorage.removeItem(tokenKey);const requestedReturn=new URLSearchParams(location.search).get("return")||"/";const safeReturn=requestedReturn.startsWith("/")&&!requestedReturn.startsWith("//")?requestedReturn:"/";window.location.replace(safeReturn);}
 catch(error){msg.textContent=error.message;}finally{button.disabled=false;button.textContent="Verify & Login";}
}
function renderOrders(orders){
 accountOrdersData=orders;
 const root=$("accountOrders");
 if(!orders.length){root.innerHTML='<div class="account-empty">You have not placed any orders yet. Your orders will appear here after checkout.</div>';return;}
 root.innerHTML=orders.map(order=>{
  const items=(order.items||[]).map(item=>'<li>'+safe(item.product_name)+' × '+Number(item.quantity)+' — '+money(Number(item.unit_price)*Number(item.quantity))+'</li>').join("");
  return '<article class="account-order"><div class="account-order-head"><strong>'+safe(order.order_number)+'</strong><strong>'+safe(order.status||"New")+'</strong></div><p>Order date: '+safe(order.created_at)+' · Total: <strong>'+money(order.total)+'</strong></p><p>Expected delivery: <strong>'+safe(order.expected_delivery_date||"To be confirmed")+'</strong></p>'+(Number(order.referral_discount||0)>0?'<p>Referral discount: '+money(order.referral_discount)+'</p>':"")+'<p>Loyalty points earned: '+Number(order.loyalty_points_earned||0)+' · Redeemed: '+Number(order.loyalty_points_redeemed||0)+'</p><ul>'+items+'</ul><button type="button" class="secondary-button account-invoice-button" data-invoice-index="'+orders.indexOf(order)+'">Download Invoice (PDF)</button>'+(order.status==="Delivered"?(order.return_request_status?'<p class="account-return-status">Return / exchange request: <strong>'+safe(order.return_request_status)+'</strong></p>':'<button type="button" class="secondary-button" data-return-order="'+Number(order.id)+'">Request Return / Exchange</button>'):"")+'</article>';
 }).join("");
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
$("accountOrders").addEventListener("click",async event=>{const invoice=event.target.closest("[data-invoice-index]");if(invoice){downloadInvoice(Number(invoice.dataset.invoiceIndex));return;}const button=event.target.closest("[data-return-order]");if(!button)return;const reason=prompt("Please tell us why you want to return or exchange this order (5–500 characters):");if(reason===null)return;if(reason.trim().length<5||reason.trim().length>500){alert("Please enter a reason between 5 and 500 characters.");return;}button.disabled=true;button.textContent="Submitting...";try{const response=await fetch(API+"/customer/returns",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+accountToken},body:JSON.stringify({orderId:Number(button.dataset.returnOrder),reason:reason.trim()})});const result=await response.json();if(!response.ok)throw new Error(result.message||"Request could not be submitted.");alert(result.message);await loadAccount();}catch(error){alert(error.message);button.disabled=false;button.textContent="Request Return / Exchange";}});
$("sendAccountOtp").addEventListener("click",sendOtp);$("accountLoginForm").addEventListener("submit",login);$("logoutButton").addEventListener("click",logout);
function renderReferralShare(code){const link=code?location.origin+"/?ref="+encodeURIComponent(code):"";const field=$("referralShareLink");field.value=link;const qr=$("referralQrCode");qr.innerHTML="";if(link&&window.QRCode){new QRCode(qr,{text:link,width:140,height:140,colorDark:"#173d32",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.H});}else if(link){qr.textContent="QR code loading…";setTimeout(()=>{if(window.QRCode)renderReferralShare(code);},500);}}
async function shareReferral(){const code=$("accountReferralCode").textContent.trim();if(!code||code==="—")return;const shareUrl=location.origin+"/?ref="+encodeURIComponent(code);const message="Join me on RaVastra! Discover beautiful conscious-living products and explore our special welcome offer. Use my referral code: "+code+" — "+shareUrl;try{if(navigator.share){await navigator.share({title:"RaVastra — Refer & Earn",text:message,url:shareUrl});}else{await navigator.clipboard.writeText(message);alert("Referral message copied. Share it with your friends.");}$("referralCongrats").classList.remove("account-hidden");$("referralCongrats").scrollIntoView({behavior:"smooth",block:"center"});}catch(error){if(error.name!=="AbortError")alert("Sharing is unavailable. Please copy your referral code and share it manually.");}}
$("copyReferralCode").addEventListener("click",async()=>{const code=$("accountReferralCode").textContent;try{await navigator.clipboard.writeText(code);$("copyReferralCode").textContent="Copied!";}catch{$("copyReferralCode").textContent="Copy unavailable";}});
$("shareReferralCode").addEventListener("click",shareReferral);
$("shareAgainReferral").addEventListener("click",shareReferral);
$("copyReferralLink").addEventListener("click",async()=>{const link=$("referralShareLink").value;if(!link)return;try{await navigator.clipboard.writeText(link);$("copyReferralLink").textContent="Copied!";}catch{$("referralShareLink").select();document.execCommand("copy");$("copyReferralLink").textContent="Copied!";}});
if(accountToken){loadAccount().catch(error=>{if(error.status===401){localStorage.removeItem(tokenKey);sessionStorage.removeItem(tokenKey);accountToken="";}else{$("accountLoginMessage").textContent="Account could not load. Please check your connection and refresh.";}});}
