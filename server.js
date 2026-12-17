require("dotenv").config();
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const Razorpay = require("razorpay");
const OpenAI = require("openai");
const crypto = require("crypto");
const path = require("path");

const app = express();
app.set("trust proxy", 1);
const db = new Database(process.env.DATABASE_FILE || "./sempin.sqlite");
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL, credits INTEGER NOT NULL DEFAULT 5,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS videos (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
 topic TEXT NOT NULL, language TEXT NOT NULL, format TEXT NOT NULL,
 duration INTEGER NOT NULL, script TEXT NOT NULL, scenes TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'script_ready', video_url TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS payments (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
 razorpay_order_id TEXT UNIQUE, amount INTEGER NOT NULL,
 credits INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'created',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(user_id) REFERENCES users(id)
);
`);
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:"1mb"}));
app.use(express.urlencoded({extended:false}));
app.use(session({
  store:new SQLiteStore({db:"sessions.sqlite",dir:"."}),
  secret:process.env.SESSION_SECRET || "development-only-change-this-secret",
  resave:false,saveUninitialized:false,
  cookie:{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:7*24*60*60*1000}
}));
app.use(express.static(path.join(__dirname,"public")));

const openai = process.env.OPENAI_API_KEY ? new OpenAI({apiKey:process.env.OPENAI_API_KEY}) : null;
const razorpay = process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
 ? new Razorpay({key_id:process.env.RAZORPAY_KEY_ID,key_secret:process.env.RAZORPAY_KEY_SECRET}) : null;

function requireAuth(req,res,next){ if(!req.session.userId) return res.status(401).json({error:"कृपया पहले लॉगिन करें।"}); next(); }
function safeUser(id){ return db.prepare("SELECT id,email,credits,created_at FROM users WHERE id=?").get(id); }
function demoScript(topic,language,duration){
 const hindi=language!=="English";
 const script=hindi
 ? `क्या आप जानते हैं ${topic} के बारे में? आज हम इस विषय की सबसे दिलचस्प बातें जानेंगे। सबसे पहले इसकी खासियत समझेंगे, फिर कुछ ऐसे तथ्य देखेंगे जो आपको हैरान कर सकते हैं। अंत तक जुड़े रहिए और ऐसी ही कहानियों के लिए Sempin AI को फॉलो कीजिए।`
 : `Have you ever wondered about ${topic}? In this video, we'll explore the most interesting parts, uncover a few surprising facts, and explain why this topic matters. Stay until the end, and follow Sempin AI for more stories.`;
 return {script,scenes:[
  {title:"Hook",visual:`Cinematic opening shot about: ${topic}`,seconds:Math.max(4,Math.round(duration*.15))},
  {title:"Main idea",visual:`Explain the core idea of ${topic} with clear supporting visuals`,seconds:Math.round(duration*.35)},
  {title:"Interesting detail",visual:`Show a surprising fact or example related to ${topic}`,seconds:Math.round(duration*.35)},
  {title:"Closing",visual:"Memorable takeaway, channel branding and follow prompt",seconds:Math.max(4,Math.round(duration*.15))}
 ]};
}
async function generateScript(topic,language,duration,format){
 if(!openai) return demoScript(topic,language,duration);
 const prompt=`Create a ${duration}-second ${format} video script in ${language}. Topic: ${topic}.
Return valid JSON only with keys: title (string), script (string), scenes (array of 4 objects with title, narration, visual_prompt, seconds).
Make it engaging, factual, original, suitable for a general audience. Do not invent citations or claim uncertain facts as certain.`;
 const response=await openai.chat.completions.create({
  model:process.env.OPENAI_MODEL||"gpt-4o-mini",
  messages:[{role:"system",content:"You are a professional short-form video writer and storyboard artist."},{role:"user",content:prompt}],
  response_format:{type:"json_object"}
 });
 const parsed=JSON.parse(response.choices[0].message.content);
 return {title:parsed.title||topic,script:parsed.script,scenes:parsed.scenes||[]};
}
app.get("/api/config",(req,res)=>res.json({razorpayEnabled:!!razorpay,aiEnabled:!!openai,videoProvider:process.env.VIDEO_PROVIDER||"demo"}));
app.post("/api/register",async(req,res)=>{
 try{
  const email=String(req.body.email||"").trim().toLowerCase();
  const password=String(req.body.password||"");
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<8) return res.status(400).json({error:"सही ईमेल और कम से कम 8 अक्षर का पासवर्ड दें।"});
  const hash=await bcrypt.hash(password,12);
  const info=db.prepare("INSERT INTO users(email,password_hash,credits) VALUES(?,?,5)").run(email,hash);
  req.session.userId=info.lastInsertRowid;
  res.json({user:safeUser(req.session.userId)});
 }catch(e){res.status(400).json({error:e.code==="SQLITE_CONSTRAINT_UNIQUE"?"यह ईमेल पहले से रजिस्टर है।":"रजिस्ट्रेशन नहीं हो पाया।"});}
});
app.post("/api/login",async(req,res)=>{
 const email=String(req.body.email||"").trim().toLowerCase(), password=String(req.body.password||"");
 const user=db.prepare("SELECT * FROM users WHERE email=?").get(email);
 if(!user||!(await bcrypt.compare(password,user.password_hash))) return res.status(401).json({error:"ईमेल या पासवर्ड सही नहीं है।"});
 req.session.userId=user.id;res.json({user:safeUser(user.id)});
});
app.post("/api/logout",(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get("/api/me",requireAuth,(req,res)=>res.json({user:safeUser(req.session.userId)}));
app.get("/api/videos",requireAuth,(req,res)=>{
 const videos=db.prepare("SELECT id,topic,language,format,duration,status,created_at FROM videos WHERE user_id=? ORDER BY id DESC").all(req.session.userId);
 res.json({videos});
});
app.post("/api/generate-script",requireAuth,async(req,res)=>{
 const topic=String(req.body.topic||"").trim(),language=String(req.body.language||"Hindi"),format=String(req.body.format||"short");
 const duration=Math.min(600,Math.max(15,Number(req.body.duration)||60));
 if(topic.length<3||topic.length>500) return res.status(400).json({error:"टॉपिक 3 से 500 अक्षरों के बीच होना चाहिए।"});
 const user=safeUser(req.session.userId);
 if(user.credits<1) return res.status(402).json({error:"आपके फ्री/पेड वीडियो क्रेडिट खत्म हो गए हैं। आगे बढ़ने के लिए पैक खरीदें।"});
 try{
  const result=await generateScript(topic,language,duration,format);
  // Consume one credit only after script generation succeeds.
  const update=db.prepare("UPDATE users SET credits=credits-1 WHERE id=? AND credits>0").run(req.session.userId);
  if(!update.changes) return res.status(402).json({error:"क्रेडिट उपलब्ध नहीं है।"});
  const info=db.prepare("INSERT INTO videos(user_id,topic,language,format,duration,script,scenes) VALUES(?,?,?,?,?,?,?)")
   .run(req.session.userId,topic,language,format,duration,result.script,JSON.stringify(result.scenes));
  res.json({video:{id:info.lastInsertRowid,...result,status:"script_ready"},user:safeUser(req.session.userId),videoGeneration:"not_configured"});
 }catch(e){console.error(e);res.status(500).json({error:"स्क्रिप्ट तैयार नहीं हो पाई। कृपया दोबारा कोशिश करें।"});}
});
app.post("/api/create-order",requireAuth,async(req,res)=>{
 const packs={"10":9900,"30":24900,"100":59900};
 const credits=Number(req.body.credits),amount=packs[String(credits)];
 if(!amount) return res.status(400).json({error:"अमान्य पैक।"});
 if(!razorpay) return res.status(503).json({error:"Razorpay अभी कॉन्फ़िगर नहीं है। पहले Test API keys जोड़ें।"});
 try{
  const order=await razorpay.orders.create({amount,currency:"INR",receipt:`sempin_${req.session.userId}_${Date.now()}`});
  db.prepare("INSERT INTO payments(user_id,razorpay_order_id,amount,credits,status) VALUES(?,?,?,?,?)").run(req.session.userId,order.id,amount,credits,"created");
  res.json({order,keyId:process.env.RAZORPAY_KEY_ID,credits});
 }catch(e){console.error(e);res.status(500).json({error:"पेमेंट ऑर्डर नहीं बन पाया।"});}
});
app.post("/api/verify-payment",requireAuth,(req,res)=>{
 const {razorpay_order_id,razorpay_payment_id,razorpay_signature}=req.body;
 if(!razorpay||!razorpay_order_id||!razorpay_payment_id||!razorpay_signature) return res.status(400).json({error:"पेमेंट विवरण अधूरे हैं।"});
 const expected=crypto.createHmac("sha256",process.env.RAZORPAY_KEY_SECRET).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex");
 if(expected!==razorpay_signature) return res.status(400).json({error:"पेमेंट सिग्नेचर सत्यापित नहीं हुआ।"});
 const payment=db.prepare("SELECT * FROM payments WHERE razorpay_order_id=? AND user_id=?").get(razorpay_order_id,req.session.userId);
 if(!payment) return res.status(404).json({error:"ऑर्डर नहीं मिला।"});
 if(payment.status!=="paid"){
  const tx=db.transaction(()=>{
   db.prepare("UPDATE payments SET status='paid' WHERE id=?").run(payment.id);
   db.prepare("UPDATE users SET credits=credits+? WHERE id=?").run(payment.credits,req.session.userId);
  });tx();
 }
 res.json({ok:true,user:safeUser(req.session.userId)});
});
// Video provider adapter intentionally left unconfigured: do not pretend a real MP4 was rendered.
app.post("/api/render-video",requireAuth,(req,res)=>res.status(501).json({error:"AI video provider अभी जोड़ा नहीं गया है। Script और storyboard तैयार हैं; असली clips और MP4 export के लिए provider API integration बाकी है।"}));
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
const port=Number(process.env.PORT)||3000;
app.listen(port,()=>console.log(`Sempin AI running at http://localhost:${port}`));
