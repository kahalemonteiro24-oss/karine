import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const te=new TextEncoder();
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{"Content-Type":"application/json"}});
async function valid(raw:string,sig:string|null,secret:string) {
 if(!sig?.startsWith("sha256=")) return false;
 const k=await crypto.subtle.importKey("raw",te.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const d=new Uint8Array(await crypto.subtle.sign("HMAC",k,te.encode(raw))), h=[...d].map(v=>v.toString(16).padStart(2,"0")).join(""), got=sig.slice(7);
 if(h.length!==got.length) return false; let diff=0; for(let i=0;i<h.length;i++) diff|=h.charCodeAt(i)^got.charCodeAt(i); return diff===0;
}
async function send(to:string,text:string) {
 const v=Deno.env.get("WHATSAPP_GRAPH_VERSION")||"v23.0", id=Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")!, token=Deno.env.get("WHATSAPP_ACCESS_TOKEN")!;
 const r=await fetch("https://graph.facebook.com/"+v+"/"+id+"/messages",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to,type:"text",text:{body:text}})});
 if(!r.ok) console.error("WhatsApp send failed",r.status,await r.text());
}
async function ai(text:string) {
 const key=Deno.env.get("GEMINI_API_KEY")!;
 const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key="+key,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{role:"user",parts:[{text:"Você é KARINE, assistente pessoal. Classifique a mensagem e retorne JSON puro {intent:task|shopping|general,title,reply}. Responda em português. Se faltar informação, pergunte. Mensagem: "+text}]}],generationConfig:{responseMimeType:"application/json"}})});
 const d=await r.json(); if(!r.ok) throw new Error(d.error?.message||"Gemini falhou");
 const raw=d.candidates?.[0]?.content?.parts?.[0]?.text; if(!raw) throw new Error("Gemini sem resposta"); return JSON.parse(raw);
}
Deno.serve(async req=>{
 const verify=Deno.env.get("WHATSAPP_VERIFY_TOKEN");
 if(req.method==="GET") { const u=new URL(req.url); if(u.searchParams.get("hub.mode")==="subscribe"&&u.searchParams.get("hub.verify_token")===verify) return new Response(u.searchParams.get("hub.challenge")||""); return new Response("Forbidden",{status:403}); }
 if(req.method!=="POST") return new Response("Method not allowed",{status:405});
 const raw=await req.text(), secret=Deno.env.get("WHATSAPP_APP_SECRET");
 if(!secret||!(await valid(raw,req.headers.get("x-hub-signature-256"),secret))) return new Response("Invalid signature",{status:401});
 try {
  const p=JSON.parse(raw), value=p.entry?.[0]?.changes?.[0]?.value, m=value?.messages?.[0];
  if(!m?.from||!m?.id||m.type!=="text") return json({ok:true});
  const required=["SUPABASE_SERVICE_ROLE_KEY","GEMINI_API_KEY","WHATSAPP_ACCESS_TOKEN","WHATSAPP_PHONE_NUMBER_ID"];
  if(required.some(k=>!Deno.env.get(k))) return json({error:"Secrets incompletos"},503);
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const phone=String(m.from).replace(/\D/g,""), {data:profile}=await db.from("profiles").select("id").eq("phone",phone).maybeSingle();
  if(!profile) { await send(phone,"Vincule seu número na área WhatsApp da KARINE usando DDI + DDD + telefone."); return json({ok:true,linked:false}); }
  const {data:prior}=await db.from("conversation_messages").select("id").eq("provider","whatsapp").eq("provider_message_id",m.id).maybeSingle();
  if(prior) return json({ok:true,duplicate:true});
  const text=String(m.text.body||"").slice(0,4000);
  const {error:insertError}=await db.from("conversation_messages").insert({user_id:profile.id,provider:"whatsapp",provider_message_id:m.id,role:"user",content:text});
  if(insertError) return json({error:"Falha ao registrar mensagem"},500);
  let response="Não consegui entender. Pode explicar de outra forma?";
  try {
   const parsed=await ai(text);
   if(parsed.intent==="task"&&parsed.title) { const {error}=await db.from("tasks").insert({user_id:profile.id,title:String(parsed.title).slice(0,200),source:"whatsapp"}); if(error) throw error; }
   else if(parsed.intent==="shopping"&&parsed.title) { const {error}=await db.from("shopping_items").insert({user_id:profile.id,name:String(parsed.title).slice(0,200)}); if(error) throw error; }
   response=String(parsed.reply||"Anotado!");
  } catch(e) { console.error(e); response="Tive um problema ao processar sua mensagem. Tente novamente."; }
  await db.from("conversation_messages").insert({user_id:profile.id,provider:"whatsapp",role:"assistant",content:response});
  await send(phone,response); return json({ok:true});
 } catch(e) { console.error(e); return json({error:"Falha no webhook"},500); }
});
