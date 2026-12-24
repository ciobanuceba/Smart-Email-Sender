const express=require("express");
const multer=require("multer");
const path=require("path");
const app=express();
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:5}});
app.use(express.static(path.join(__dirname,"public")));
app.use(express.json({limit:"100kb"}));

function requireAdmin(req,res,next){
 if(!process.env.ADMIN_KEY||req.get("x-admin-key")!==process.env.ADMIN_KEY)
  return res.status(401).json({error:"ভুল অ্যাক্সেস কী।"});
 next();
}
function resendHeaders(){return {Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json"};}
async function resendRequest(url,options={}){
 const response=await fetch("https://api.resend.com"+url,{...options,headers:{...resendHeaders(),...(options.headers||{})}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.message||data.error||"Resend API request failed ("+response.status+")");
 return data;
}

app.get("/api/config",(req,res)=>res.json({
 configured:!!process.env.RESEND_API_KEY,
 replyConfigured:!!process.env.REPLY_TO,
 replyAddress:process.env.REPLY_TO||null
}));

app.post("/api/send",upload.array("attachments",5),async(req,res)=>{
 try{
  if(!process.env.ADMIN_KEY||req.get("x-admin-key")!==process.env.ADMIN_KEY)
   return res.status(401).json({error:"ভুল অ্যাক্সেস কী।"});
  const {to,cc,bcc,subject,message,fromName,fromEmail}=req.body;
  if(!to||!subject||!message)return res.status(400).json({error:"প্রাপক, বিষয় ও বার্তা পূরণ করুন।"});
  if(!process.env.RESEND_API_KEY)return res.status(503).json({error:"Render-এ RESEND_API_KEY সেট করুন।"});
  const configuredFrom=process.env.MAIL_FROM||"onboarding@resend.dev";
  const selectedFrom=String(fromEmail||configuredFrom).trim().toLowerCase();
  const emailPattern=/^[^\\s<>@]+@[^\\s<>@]+\\.[^\\s<>@]+$/;
  const allowedDomain=configuredFrom.split("@")[1]?.toLowerCase();
  if(!emailPattern.test(selectedFrom)||!allowedDomain||selectedFrom.split("@")[1]!==allowedDomain)
   return res.status(400).json({error:"From Email অবশ্যই Render-এর MAIL_FROM-এ সেট করা verified domain-এর হতে হবে।"});
  const safeName=String(fromName||"Saiful Ahmed").replace(/[<>\\r\\n"]/g,"").trim().slice(0,80)||"Saiful Ahmed";
  const payload={
   from:safeName+" <"+selectedFrom+">",
   to:to.split(",").map(x=>x.trim()),
   subject,
   text:message,
   reply_to:process.env.REPLY_TO||undefined,
   cc:cc?cc.split(",").map(x=>x.trim()):undefined,
   bcc:bcc?bcc.split(",").map(x=>x.trim()):undefined,
   attachments:(req.files||[]).map(f=>({filename:f.originalname,content:f.buffer.toString("base64"),content_type:f.mimetype}))
  };
  Object.keys(payload).forEach(k=>payload[k]===undefined&&delete payload[k]);
  const data=await resendRequest("/emails",{method:"POST",body:JSON.stringify(payload)});
  return res.json({ok:true,message:"Resend ইমেইল গ্রহণ করেছে। ID: "+(data.id||"প্রাপ্ত")});
 }catch(e){console.error("Send error:",e.message);return res.status(500).json({error:e.message||"ইমেইল পাঠানো যায়নি।"});}
});

// Inbound Reply Inbox. Resend stores received messages; no local ephemeral storage required.
app.get("/api/inbox",requireAdmin,async(req,res)=>{
 try{
  if(!process.env.RESEND_API_KEY)return res.status(503).json({error:"RESEND_API_KEY সেট করা নেই।"});
  const data=await resendRequest("/emails/receiving");
  res.json({ok:true,emails:data.data||[],has_more:!!data.has_more,replyAddress:process.env.REPLY_TO||null});
 }catch(e){res.status(502).json({error:e.message});}
});
app.get("/api/inbox/:id",requireAdmin,async(req,res)=>{
 try{
  if(!/^[a-zA-Z0-9-]{8,100}$/.test(req.params.id))return res.status(400).json({error:"ভুল Email ID"});
  const data=await resendRequest("/emails/receiving/"+encodeURIComponent(req.params.id));
  res.json({ok:true,email:data});
 }catch(e){res.status(502).json({error:e.message});}
});
app.post("/api/reply",requireAdmin,async(req,res)=>{
 try{
  if(!process.env.RESEND_API_KEY)return res.status(503).json({error:"RESEND_API_KEY সেট করা নেই।"});
  const {emailId,message,fromName}=req.body||{};
  if(!emailId||!message||!String(message).trim())return res.status(400).json({error:"ইমেইল নির্বাচন করে রিপ্লাই লিখুন।"});
  if(!/^[a-zA-Z0-9-]{8,100}$/.test(emailId))return res.status(400).json({error:"ভুল Email ID"});
  const original=await resendRequest("/emails/receiving/"+encodeURIComponent(emailId));
  const headers=original.headers||{};
  const replyHeader=headers["reply-to"]||headers["Reply-To"]||headers["REPLY-TO"];
  const source=Array.isArray(replyHeader)?replyHeader[0]:replyHeader;
  const match=String(source||original.from||"").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if(!match)throw new Error("প্রেরকের বৈধ Reply-To/From ঠিকানা পাওয়া যায়নি।");
  const recipient=[match[0]];
  const safeName=String(fromName||"Saiful Ahmed").replace(/[<>\\r\\n"]/g,"").trim().slice(0,80)||"Saiful Ahmed";
  const subject=/^re:/i.test(original.subject||"")?original.subject:"Re: "+(original.subject||"(No subject)");
  const payload={from:safeName+" <"+(process.env.MAIL_FROM||"onboarding@resend.dev")+">",to:Array.isArray(recipient)?recipient:[recipient],subject,text:String(message).trim()};
  const sent=await resendRequest("/emails",{method:"POST",body:JSON.stringify(payload)});
  res.json({ok:true,message:"রিপ্লাই পাঠানোর জন্য Resend গ্রহণ করেছে। ID: "+(sent.id||"প্রাপ্ত")});
 }catch(e){console.error("Reply error:",e.message);res.status(502).json({error:e.message});}
});

// Mailry status retained for the previous hosting page.
app.get("/api/hosting/status",requireAdmin,(req,res)=>res.json({
 mode:process.env.MAILRY_API_KEY&&process.env.MAILRY_EMAIL_ID?"mailry-connected":"needs-setup",
 provider:"Mailry",
 providerConnected:!!(process.env.MAILRY_API_KEY&&process.env.MAILRY_EMAIL_ID),
 mailboxConfigured:!!process.env.MAILRY_EMAIL_ID,
 dashboard:"https://app.mailry.co",
 webmail:"https://mail.mailry.co",
 limits:"Free plan: 1 mailbox, 1 custom domain, 250 MB, 1,000 API emails/month (50/day cap).",
 warning:"Mailry setup is separate from the Resend sender and reply inbox."
}));

// Domain Manager readiness. Credentials remain server-side in Render Environment.
app.get("/api/domain/status",requireAdmin,(req,res)=>res.json({
 provider:"Cloudflare DNS",
 configured:!!(process.env.CLOUDFLARE_API_TOKEN&&process.env.CLOUDFLARE_ZONE_ID),
 tokenConfigured:!!process.env.CLOUDFLARE_API_TOKEN,
 zoneConfigured:!!process.env.CLOUDFLARE_ZONE_ID,
 note:"DNS management requires a domain/zone you control and a Cloudflare API token. This status endpoint does not register or purchase domains."
}));
app.get("/api/hosting/manager-status",requireAdmin,(req,res)=>res.json({
 provider:"HestiaCP",
 configured:!!(process.env.HESTIA_HOST&&process.env.HESTIA_USER&&process.env.HESTIA_PASSWORD),
 hostConfigured:!!process.env.HESTIA_HOST,
 userConfigured:!!process.env.HESTIA_USER,
 passwordConfigured:!!process.env.HESTIA_PASSWORD,
 note:"Hosting account automation requires an active VPS with HestiaCP and its API enabled. No hosting accounts are created by this status endpoint."
}));

app.get("/health",(req,res)=>res.json({ok:true}));
app.listen(process.env.PORT||3000,"0.0.0.0",()=>console.log("Smart Email Sender started"));
