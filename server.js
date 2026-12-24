const express=require("express");
const multer=require("multer");
const path=require("path");
const app=express();
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:5}});
app.use(express.static(path.join(__dirname,"public")));
app.use(express.json({limit:"100kb"}));

app.get("/api/config",(req,res)=>res.json({configured:!!process.env.RESEND_API_KEY}));

app.post("/api/send",upload.array("attachments",5),async(req,res)=>{
 try{
  if(!process.env.ADMIN_KEY||req.get("x-admin-key")!==process.env.ADMIN_KEY)
   return res.status(401).json({error:"ভুল অ্যাক্সেস কী।"});
  const {to,cc,bcc,subject,message,fromName}=req.body;
  if(!to||!subject||!message)
   return res.status(400).json({error:"প্রাপক, বিষয় ও বার্তা পূরণ করুন।"});
  if(!process.env.RESEND_API_KEY)
   return res.status(503).json({error:"Render-এ RESEND_API_KEY সেট করুন।"});
  const safeName=String(fromName||"Saiful Ahmed").replace(/[<>\r\n"]/g,"").trim().slice(0,80)||"Saiful Ahmed";
  const from=`${safeName} <onboarding@resend.dev>`;
  const payload={from,to:to.split(",").map(x=>x.trim()),subject,text:message,reply_to:process.env.REPLY_TO||undefined,cc:cc?cc.split(",").map(x=>x.trim()):undefined,bcc:bcc?bcc.split(",").map(x=>x.trim()):undefined,attachments:(req.files||[]).map(f=>({filename:f.originalname,content:f.buffer.toString("base64"),content_type:f.mimetype}))};
  Object.keys(payload).forEach(k=>payload[k]===undefined&&delete payload[k]);
  const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json"},body:JSON.stringify(payload)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){console.error("Resend API error",response.status,data);return res.status(response.status).json({error:data.message||"Resend দিয়ে ইমেইল পাঠানো যায়নি। Sender domain ও API Key পরীক্ষা করুন।"});}
  return res.json({ok:true,message:"Resend ইমেইল গ্রহণ করেছে। ID: "+(data.id||"প্রাপ্ত")});
 }catch(e){console.error(e);return res.status(500).json({error:"সার্ভারে সমস্যা হয়েছে। আবার চেষ্টা করুন।"});}
});

// Mailry integration: real hosted mailbox/API, credentials stay server-side.
function mailryAuth(req,res,next){
 if(!process.env.ADMIN_KEY||req.get("x-admin-key")!==process.env.ADMIN_KEY)return res.status(401).json({error:"ভুল অ্যাক্সেস কী।"});
 next();
}
app.get("/api/hosting/status",mailryAuth,(req,res)=>res.json({
 mode:process.env.MAILRY_API_KEY&&process.env.MAILRY_EMAIL_ID?"mailry-connected":"needs-setup",
 provider:"Mailry",
 providerConnected:!!(process.env.MAILRY_API_KEY&&process.env.MAILRY_EMAIL_ID),
 mailboxConfigured:!!process.env.MAILRY_EMAIL_ID,
 dashboard:"https://app.mailry.co",
 webmail:"https://mail.mailry.co",
 limits:"Free plan: 1 mailbox, 1 custom domain, 250 MB, 1,000 API emails/month (50/day).",
 warning:"Mailry account, domain verification and mailbox must be created in Mailry dashboard. This app does not buy domains or create extra mailboxes."
}));
app.get("/health",(req,res)=>res.json({ok:true}));
app.listen(process.env.PORT||3000,"0.0.0.0",()=>console.log("Smart Email Sender started"));
