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

// Starter hosting manager: demo records only, not real DNS or mailbox provisioning.
const hosting={domains:[],mailboxes:[]};
function hostingAuth(req,res,next){
 if(!process.env.ADMIN_KEY||req.get("x-admin-key")!==process.env.ADMIN_KEY)return res.status(401).json({error:"ভুল অ্যাক্সেস কী।"});
 next();
}
app.get("/api/hosting/status",hostingAuth,(req,res)=>res.json({mode:"demo",providerConnected:false,warning:"এটি ডেমো ম্যানেজার। কোনো বাস্তব DNS, mailbox বা hosting account তৈরি হচ্ছে না।",domains:hosting.domains,mailboxes:hosting.mailboxes}));
app.post("/api/hosting/domains",hostingAuth,(req,res)=>{
 const domain=String(req.body.domain||"").trim().toLowerCase();
 if(!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))return res.status(400).json({error:"সঠিক ডোমেইন লিখুন।"});
 if(hosting.domains.some(x=>x.domain===domain))return res.status(409).json({error:"ডোমেইনটি আগে যোগ করা হয়েছে।"});
 const item={id:Date.now().toString(36),domain,status:"pending",createdAt:new Date().toISOString()};
 hosting.domains.push(item);res.status(201).json({ok:true,item,note:"শুধু ডেমো রেকর্ড যোগ হয়েছে; ডোমেইন কেনা বা DNS পরিবর্তন হয়নি।"});
});
app.post("/api/hosting/mailboxes",hostingAuth,(req,res)=>{
 const email=String(req.body.email||"").trim().toLowerCase();
 const domain=email.split("@")[1];
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:"সঠিক ইমেইল ঠিকানা লিখুন।"});
 if(!hosting.domains.some(x=>x.domain===domain))return res.status(400).json({error:"আগে Domains অংশে ডোমেইন যোগ করুন।"});
 if(hosting.mailboxes.some(x=>x.email===email))return res.status(409).json({error:"এই mailbox রেকর্ড আগে আছে।"});
 const item={id:Date.now().toString(36),email,status:"requested",createdAt:new Date().toISOString()};
 hosting.mailboxes.push(item);res.status(201).json({ok:true,item,note:"শুধু অনুরোধের ডেমো রেকর্ড তৈরি হয়েছে; বাস্তব mailbox তৈরি হয়নি।"});
});
app.patch("/api/hosting/mailboxes/:id",hostingAuth,(req,res)=>{
 const item=hosting.mailboxes.find(x=>x.id===req.params.id);
 if(!item)return res.status(404).json({error:"Mailbox রেকর্ড পাওয়া যায়নি।"});
 if(!["active","suspended","requested"].includes(req.body.status))return res.status(400).json({error:"অবৈধ status।"});
 item.status=req.body.status;res.json({ok:true,item,note:"শুধু ডেমো status পরিবর্তন হয়েছে; provider account-এ কোনো পরিবর্তন হয়নি।"});
});
app.get("/health",(req,res)=>res.json({ok:true}));
app.listen(process.env.PORT||3000,"0.0.0.0",()=>console.log("Smart Email Sender started"));
