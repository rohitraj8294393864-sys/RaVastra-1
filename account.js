const API="/api";
const $=id=>document.getElementById(id);
const tokenKey="ravastra-customer-session";
const safe=value=>String(value==null?"":value).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
const money=value=>"₹"+Number(value||0).toLocaleString("en-IN");
let accountToken=sessionStorage.getItem(tokenKey)||"";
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
 try{const response=await fetch(API+"/loyalty/verify-otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,otp})});const data=await response.json();if(!response.ok)throw new Error(data.message||"Email verification failed.");accountToken=data.token;sessionStorage.setItem(tokenKey,accountToken);await loadAccount();}
 catch(error){msg.textContent=error.message;}finally{button.disabled=false;button.textContent="Verify & Login";}
}
function renderOrders(orders){
 const root=$("accountOrders");
 if(!orders.length){root.innerHTML='<div class="account-empty">You have not placed any orders yet. Your orders will appear here after checkout.</div>';return;}
 root.innerHTML=orders.map(order=>{
  const items=(order.items||[]).map(item=>'<li>'+safe(item.product_name)+' × '+Number(item.quantity)+' — '+money(Number(item.unit_price)*Number(item.quantity))+'</li>').join("");
  return '<article class="account-order"><div class="account-order-head"><strong>'+safe(order.order_number)+'</strong><strong>'+safe(order.status||"New")+'</strong></div><p>Order date: '+safe(order.created_at)+' · Total: <strong>'+money(order.total)+'</strong></p><p>Expected delivery: <strong>'+safe(order.expected_delivery_date||"To be confirmed")+'</strong></p>'+(Number(order.referral_discount||0)>0?'<p>Referral discount: '+money(order.referral_discount)+'</p>':"")+'<p>Loyalty points earned: '+Number(order.loyalty_points_earned||0)+' · Redeemed: '+Number(order.loyalty_points_redeemed||0)+'</p><ul>'+items+'</ul></article>';
 }).join("");
}
async function loadAccount(){
 const response=await fetch(API+"/customer/account",{headers:{Authorization:"Bearer "+accountToken}});const data=await response.json();if(!response.ok)throw new Error(data.message||"Could not load account.");
 $("loginPanel").classList.add("account-hidden");$("accountPanel").classList.remove("account-hidden");$("logoutButton").classList.remove("account-hidden");
 $("accountWelcome").textContent="Logged in as "+data.email;$("accountPoints").textContent=Number(data.balance||0).toLocaleString("en-IN");$("accountReferralCount").textContent=Number(data.referrals&&data.referrals.total||0).toLocaleString("en-IN");$("accountReferralPoints").textContent=Number(data.referrals&&data.referrals.pointsEarned||0).toLocaleString("en-IN");$("accountReferralCode").textContent=data.referralCode||"—";renderOrders(data.orders||[]);
}
function logout(){accountToken="";sessionStorage.removeItem(tokenKey);$("accountPanel").classList.add("account-hidden");$("logoutButton").classList.add("account-hidden");$("loginPanel").classList.remove("account-hidden");$("accountLoginMessage").textContent="You have been logged out.";}
$("sendAccountOtp").addEventListener("click",sendOtp);$("accountLoginForm").addEventListener("submit",login);$("logoutButton").addEventListener("click",logout);
$("copyReferralCode").addEventListener("click",async()=>{const code=$("accountReferralCode").textContent;try{await navigator.clipboard.writeText(code);$("copyReferralCode").textContent="Copied!";}catch{$("copyReferralCode").textContent="Copy unavailable";}});
if(accountToken){loadAccount().catch(error=>{sessionStorage.removeItem(tokenKey);accountToken="";$("accountLoginMessage").textContent=error.message;});}
