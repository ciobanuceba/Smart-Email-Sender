const express=require("express");
const nodemailer=require("nodemailer");
const multer=require("multer");
const path=require("path");
const app=express();
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:5}});
app.use(express.static(path.join(__dirname,"public")));
app.get("/api/config",(req,res)=>res.json({configured:!!(process.env.SMTP_HOST&&process.env.SMTP_USER&&process.env.SMTP_PASS)}));
app.post("/api/send",upload.array("attachments",5),async(req,res)=>{
 try{
  if(!process.env.ADMIN_KEY||req.get("x-admin-key")!==process.env.ADMIN_KEY)return res.status(401).json({error:"ভুল অ্যাক্সেস কী।"});
  const {to,cc,bcc,subject,message}=req.body;
  if(!to||!subject||!message)return res.status(400).json({error:"প্রাপক, বিষয় ও বার্তা পূরণ করুন।"});
  const {SMTP_HOST,SMTP_PORT="587",SMTP_SECURE="false",SMTP_USER,SMTP_PASS,MAIL_FROM,REPLY_TO}=process.env;
  if(!SMTP_HOST||!SMTP_USER||!SMTP_PASS)return res.status(503).json({error:"SMTP সেটিংস Render-এ পূরণ করা হয়নি।"});
  const transporter=nodemailer.createTransport({host:SMTP_HOST,port:Number(SMTP_PORT),secure:SMTP_SECURE==="true",auth:{user:SMTP_USER,pass:SMTP_PASS}});
  await transporter.sendMail({from:MAIL_FROM||SMTP_USER,to,cc:cc||undefined,bcc:bcc||undefined,replyTo:REPLY_TO||SMTP_USER,subject,text:message,attachments:(req.files||[]).map(f=>({filename:f.originalname,content:f.buffer,contentType:f.mimetype}))});
  res.json({ok:true,message:"SMTP সার্ভার ইমেইল গ্রহণ করেছে।"});
 }catch(e){console.error(e);res.status(500).json({error:"ইমেইল পাঠানো যায়নি। SMTP তথ্য পরীক্ষা করুন।"});}
});
app.get("/health",(req,res)=>res.json({ok:true}));
app.listen(process.env.PORT||3000,"0.0.0.0",()=>console.log("Smart Email Sender started"));