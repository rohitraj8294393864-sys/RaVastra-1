const form=document.getElementById("supportForm");const message=document.getElementById("supportMessage");form.addEventListener("submit",async event=>{event.preventDefault();const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="Submitting...";message.textContent="Sending your request...";const values=Object.fromEntries(new FormData(form).entries());try{const response=await fetch("/api/support",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});const result=await response.json();if(!response.ok)throw new Error(result.message||"Could not submit your request.");message.textContent="Thank you! Your support ticket is "+result.ticketNumber+". A confirmation email has been sent if email service is available.";form.reset();}catch(error){message.textContent=error.message||"Please try again later.";}finally{button.disabled=false;button.textContent="Submit Support Request ↗";}});document.getElementById("year").textContent=new Date().getFullYear();
const ticketLookupForm=document.getElementById("ticketLookupForm");
if(ticketLookupForm){
 ticketLookupForm.addEventListener("submit",async event=>{
  event.preventDefault();
  const button=ticketLookupForm.querySelector('button[type="submit"]'),output=document.getElementById("ticketLookupResult");
  button.disabled=true;button.textContent="Checking...";output.textContent="Checking your ticket...";
  const values=Object.fromEntries(new FormData(ticketLookupForm).entries());
  values.ticketNumber=String(values.ticketNumber||"").trim().toUpperCase();
  try{
   const response=await fetch("/api/support/status",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});
   const result=await response.json();
   if(!response.ok)throw new Error(result.message||"Could not find this ticket.");
   const t=result.ticket;
   output.innerHTML='<strong>Ticket '+escapeTicketText(t.ticket_number)+'</strong><br>Topic: '+escapeTicketText(t.topic)+'<br>Status: <strong>'+escapeTicketText(t.status)+'</strong><br>Submitted: '+escapeTicketText(t.created_at)+(t.admin_reply?'<br><br><strong>Reply from RaVastra Support</strong><br>'+escapeTicketText(t.admin_reply).replace(/\n/g,'<br>')+(t.admin_reply_at?'<br><small>'+escapeTicketText(t.admin_reply_at)+'</small>':''):'');
  }catch(error){output.textContent=error.message||"Please try again later.";}
  finally{button.disabled=false;button.textContent="Check Ticket Status ↗";}
 });
}
function escapeTicketText(value){return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));}
