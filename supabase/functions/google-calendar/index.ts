import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const CORS = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS, GET"};
const out = (x: unknown, s=200) => new Response(JSON.stringify(x), {status:s,headers:{...CORS,"Content-Type":"application/json"}});
const te = new TextEncoder(), td = new TextDecoder();
const base = Deno.env.get("SUPABASE_URL")!;
const redirect = Deno.env.get("GOOGLE_REDIRECT_URI") || base + "/functions/v1/google-calendar";
const b64 = (a: Uint8Array) => btoa(String.fromCharCode(...a)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const un64 = (s:string) => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));
async function mac(s:string) {
 const secret=Deno.env.get("GOOGLE_OAUTH_STATE_SECRET"); if(!secret) throw new Error("GOOGLE_OAUTH_STATE_SECRET ausente");
 const k=await crypto.subtle.importKey("raw",te.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 return new Uint8Array(await crypto.subtle.sign("HMAC",k,te.encode(s)));
}
async function makeState(uid:string) {
 const p=b64(te.encode(JSON.stringify({uid,exp:Date.now()+600000,nonce:crypto.randomUUID()})));
 return p+"."+b64(await mac(p));
}
async function parseState(s:string) {
 const a=s.split("."); if(a.length!==2) throw new Error("State inválido");
 const x=await mac(a[0]), y=un64(a[1]); if(x.length!==y.length || !x.every((v,i)=>v===y[i])) throw new Error("Assinatura OAuth inválida");
 const d=JSON.parse(td.decode(un64(a[0]))); if(!d.uid || d.exp<Date.now()) throw new Error("State expirado"); return d.uid as string;
}
async function key() {
 const secret=Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY"); if(!secret) throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY ausente");
 return crypto.subtle.importKey("raw",await crypto.subtle.digest("SHA-256",te.encode(secret)),"AES-GCM",false,["encrypt","decrypt"]);
}
async function seal(v:unknown) {
 const iv=crypto.getRandomValues(new Uint8Array(12)), c=await crypto.subtle.encrypt({name:"AES-GCM",iv},await key(),te.encode(JSON.stringify(v)));
 return b64(iv)+"."+b64(new Uint8Array(c));
}
async function unseal(v:string) {
 const p=v.split("."), c=await crypto.subtle.decrypt({name:"AES-GCM",iv:un64(p[0])},await key(),un64(p[1]));
 return JSON.parse(td.decode(c));
}
const admin=()=>createClient(base,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
async function token(params:Record<string,string>) {
 const r=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(params)});
 const d=await r.json(); if(!r.ok) throw new Error(d.error_description||d.error||"OAuth Google falhou"); return d;
}
async function currentUser(req:Request) {
 const h=req.headers.get("Authorization"); if(!h?.startsWith("Bearer ")) return null;
 const c=createClient(base,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:h}},auth:{persistSession:false}});
 const {data,error}=await c.auth.getUser(); return error?null:data.user;
}
async function accessToken(uid:string) {
 const db=admin(), {data,error}=await db.from("integrations").select("*").eq("user_id",uid).eq("provider","google_calendar").maybeSingle();
 if(error||!data?.access_token_encrypted) throw new Error("Google Agenda não conectado");
 const bundle=await unseal(data.access_token_encrypted);
 if(bundle.expires_at>Date.now()+60000) return bundle.access_token as string;
 if(!bundle.refresh_token) throw new Error("Token Google expirado. Reconecte a conta.");
 const fresh=await token({client_id:Deno.env.get("GOOGLE_CLIENT_ID")!,client_secret:Deno.env.get("GOOGLE_CLIENT_SECRET")!,refresh_token:bundle.refresh_token,grant_type:"refresh_token"});
 const next={...bundle,access_token:fresh.access_token,expires_at:Date.now()+fresh.expires_in*1000};
 await db.from("integrations").update({access_token_encrypted:await seal(next),token_expires_at:new Date(next.expires_at).toISOString()}).eq("id",data.id);
 return next.access_token as string;
}
async function calendar(uid:string,path:string,init:RequestInit={}) {
 const t=await accessToken(uid), r=await fetch("https://www.googleapis.com/calendar/v3/"+path,{...init,headers:{Authorization:"Bearer "+t,"Content-Type":"application/json",...(init.headers||{})}});
 const d=r.status===204?null:await r.json(); if(!r.ok) throw new Error(d?.error?.message||"Google Calendar API falhou"); return d;
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:CORS});
 if(req.method==="GET") {
  const u=new URL(req.url), code=u.searchParams.get("code"), state=u.searchParams.get("state");
  if(u.searchParams.has("error")) return new Response("Autorização Google cancelada.",{status:400});
  try {
   if(!code||!state) throw new Error("Parâmetros OAuth ausentes");
   const uid=await parseState(state);
   const t=await token({code,client_id:Deno.env.get("GOOGLE_CLIENT_ID")!,client_secret:Deno.env.get("GOOGLE_CLIENT_SECRET")!,redirect_uri:redirect,grant_type:"authorization_code"});
   const db=admin(); let refresh=t.refresh_token;
   if(!refresh) { const {data:old}=await db.from("integrations").select("access_token_encrypted").eq("user_id",uid).eq("provider","google_calendar").maybeSingle(); if(old?.access_token_encrypted) refresh=(await unseal(old.access_token_encrypted)).refresh_token; }
   if(!refresh) throw new Error("Google não forneceu refresh token. Revogue o acesso do app na Conta Google e tente novamente.");
   const bundle={access_token:t.access_token,refresh_token:refresh,expires_at:Date.now()+t.expires_in*1000};
   const {error}=await db.from("integrations").upsert({user_id:uid,provider:"google_calendar",access_token_encrypted:await seal(bundle),token_expires_at:new Date(bundle.expires_at).toISOString(),metadata:{scope:t.scope,token_type:t.token_type}},{onConflict:"user_id,provider"});
   if(error) throw error;
   return new Response("<html lang='pt-BR'><meta charset='utf-8'><body style='font:16px system-ui;padding:40px;text-align:center'><h2>Google Agenda conectado!</h2><p>Volte para a KARINE.</p></body></html>",{headers:{"Content-Type":"text/html; charset=utf-8"}});
  } catch(e) { return new Response("Falha ao conectar: "+String(e),{status:400}); }
 }
 if(req.method!=="POST") return out({error:"Method not allowed"},405);
 const user=await currentUser(req); if(!user) return out({error:"Sessão inválida"},401);
 try {
  const b=await req.json();
  if(b.action==="connect_url") {
   const id=Deno.env.get("GOOGLE_CLIENT_ID"); if(!id) return out({error:"Configure GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET nos secrets do Supabase"},503);
   const u=new URL("https://accounts.google.com/o/oauth2/v2/auth");
   u.search=new URLSearchParams({client_id:id,redirect_uri:redirect,response_type:"code",scope:"openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly",access_type:"offline",prompt:"consent",include_granted_scopes:"true",state:await makeState(user.id)}).toString();
   return out({url:u.toString(),redirect_uri:redirect});
  }
  if(b.action==="status") {
   const {data}=await admin().from("integrations").select("id,metadata").eq("user_id",user.id).eq("provider","google_calendar").maybeSingle();
   return out({connected:!!data,metadata:data?.metadata||null});
  }
  if(b.action==="list_events") {
   const lo=encodeURIComponent(b.timeMin||new Date().toISOString()), hi=encodeURIComponent(b.timeMax||new Date(Date.now()+30*86400000).toISOString());
   const d=await calendar(user.id,"calendars/primary/events?singleEvents=true&orderBy=startTime&timeMin="+lo+"&timeMax="+hi+"&maxResults=50");
   return out({events:d.items||[]});
  }
  if(b.action==="create_event") {
   if(!b.summary||!b.start||!b.end) return out({error:"Informe summary, start e end"},400);
   const d=await calendar(user.id,"calendars/primary/events",{method:"POST",body:JSON.stringify({summary:String(b.summary).slice(0,200),description:b.description,location:b.location,start:b.start,end:b.end})});
   return out({event:d});
  }
  if(b.action==="delete_event") {
   if(!b.eventId) return out({error:"eventId obrigatório"},400);
   await calendar(user.id,"calendars/primary/events/"+encodeURIComponent(b.eventId),{method:"DELETE"}); return out({ok:true});
  }
  return out({error:"Ação desconhecida"},400);
 } catch(e) { return out({error:String(e instanceof Error?e.message:e)},400); }
});
