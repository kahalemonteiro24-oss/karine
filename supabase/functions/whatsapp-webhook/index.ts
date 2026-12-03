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
 const r=await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key="+key,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{role:"user",parts:[{text:"Você é KARINE, assistente pessoal. Classifique e retorne JSON puro com intent task|shopping|calendar|general, title, reply, start, end, description, location. Para calendar, só preencha start/end como ISO 8601 com fuso -03:00 quando a pessoa informar data e horário suficientes; nunca invente. Se faltar data ou horário, deixe start/end vazios e pergunte. Mensagem: "+text}]}],generationConfig:{responseMimeType:"application/json"}})});
 const d=await r.json(); if(!r.ok) throw new Error(d.error?.message||"Gemini falhou");
 const raw=d.candidates?.[0]?.content?.parts?.[0]?.text; if(!raw) throw new Error("Gemini sem resposta"); return JSON.parse(raw);
}

const te2=new TextEncoder(), td2=new TextDecoder();
const b64x=(a:Uint8Array)=>btoa(String.fromCharCode(...a)).replace(/\\+/g,"-").replace(/\\//g,"_").replace(/=+$/,"");
const un64x=(s:string)=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
async function tokenKey(){
 const secret=Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY"); if(!secret) throw new Error("Chave de criptografia Google não configurada");
 return crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",te2.encode(secret)),"AES-GCM",false,["decrypt","encrypt"]);
}
async function openBundle(v:string){
 const p=v.split("."), plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:un64x(p[0])},await tokenKey(),un64x(p[1]));
 return JSON.parse(td2.decode(plain));
}
async function sealBundle(v:unknown){
 const iv=crypto.getRandomValues(new Uint8Array(12)), data=await crypto.subtle.encrypt({name:"AES-GCM",iv},await tokenKey(),te2.encode(JSON.stringify(v)));
 return b64x(iv)+"."+b64x(new Uint8Array(data));
}
async function createGoogleEvent(db:any,userId:string,event:any){
 const {data:row,error}=await db.from("integrations").select("*").eq("user_id",userId).eq("provider","google_calendar").maybeSingle();
 if(error||!row?.access_token_encrypted) throw new Error("Conecte primeiro o Google Agenda no painel KARINE.");
 let bundle=await openBundle(row.access_token_encrypted);
 if(bundle.expires_at<Date.now()+60000){
  if(!bundle.refresh_token) throw new Error("A autorização Google expirou. Reconecte sua conta.");
  const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:Deno.env.get("GOOGLE_CLIENT_ID")!,client_secret:Deno.env.get("GOOGLE_CLIENT_SECRET")!,refresh_token:bundle.refresh_token,grant_type:"refresh_token"})});
  const t=await r.json(); if(!r.ok) throw new Error(t.error_description||"Não foi possível renovar a autorização Google.");
  bundle={...bundle,access_token:t.access_token,expires_at:Date.now()+t.expires_in*1000};
  await db.from("integrations").update({access_token_encrypted:await sealBundle(bundle),token_expires_at:new Date(bundle.expires_at).toISOString()}).eq("id",row.id);
 }
 const r=await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events",{method:"POST",headers:{Authorization:"Bearer "+bundle.access_token,"Content-Type":"application/json"},body:JSON.stringify({summary:String(event.title).slice(0,200),description:event.description||undefined,location:event.location||undefined,start:{dateTime:event.start},end:{dateTime:event.end}})});
 const result=await r.json(); if(!r.ok) throw new Error(result.error?.message||"Falha ao criar evento na Agenda Google.");
 return result;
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
   else if(parsed.intent==="calendar") {
    if(!parsed.title||!parsed.start||!parsed.end) response=String(parsed.reply||"Qual é a data e o horário do compromisso?");
    else {
     const event=await createGoogleEvent(db,profile.id,parsed);
     response="Compromisso adicionado à sua Google Agenda: "+String(event.summary||parsed.title)+".";
    }
   } else response=String(parsed.reply||"Anotado!");
  } catch(e) { console.error(e); response="Tive um problema ao processar sua mensagem. Tente novamente."; }
  await db.from("conversation_messages").insert({user_id:profile.id,provider:"whatsapp",role:"assistant",content:response});
  await send(phone,response); return json({ok:true});
 } catch(e) { console.error(e); return json({error:"Falha no webhook"},500); }
});
