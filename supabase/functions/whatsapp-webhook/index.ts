import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const encoder = new TextEncoder();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function verifySignature(raw: string, signature: string | null, secret: string) {
  if (!signature?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(raw)));
  const hex = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  const received = signature.slice(7);
  if (received.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ received.charCodeAt(i);
  return diff === 0;
}

async function interpret(text: string, apiKey: string) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text:
          `Interprete a mensagem para uma assistente pessoal. Retorne somente JSON válido no formato { "intent":"task|shopping|general", "title":"...", "reply":"..." }. Mensagem: ${text}`
        }]}],
        generationConfig: { responseMimeType: "application/json" },
      }),
    },
  );
  if (!response.ok) throw new Error(`Gemini error: ${response.status}`);
  const data = await response.json();
  const value = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!value) throw new Error("Gemini returned an empty response");
  return JSON.parse(value);
}

async function sendWhatsApp(to: string, message: string, token: string, phoneId: string) {
  const response = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", to,
      type: "text", text: { body: message },
    }),
  });
  if (!response.ok) console.error("WhatsApp send failed", response.status, await response.text());
}

Deno.serve(async (req) => {
  const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN");
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && token === verifyToken && challenge) return new Response(challenge);
    return new Response("Forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const raw = await req.text();
  const appSecret = Deno.env.get("WHATSAPP_APP_SECRET");
  if (!appSecret || !(await verifySignature(raw, req.headers.get("x-hub-signature-256"), appSecret))) {
    return new Response("Invalid signature", { status: 401 });
  }

  const payload = JSON.parse(raw);
  const value = payload.entry?.[0]?.changes?.[0]?.value;
  const message = value?.messages?.[0];
  if (!message?.from || !message?.id || message.type !== "text") return json({ ok: true });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const phone = String(message.from);
  const { data: profile } = await supabase.from("profiles").select("id").eq("phone", phone).maybeSingle();
  if (!profile) {
    await sendWhatsApp(phone, "Ainda não encontrei uma conta vinculada a este número. Cadastre seu telefone na KARINE para começar.", Deno.env.get("WHATSAPP_ACCESS_TOKEN")!, Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")!);
    return json({ ok: true });
  }

  const { data: prior } = await supabase.from("conversation_messages").select("id").eq("provider", "whatsapp").eq("provider_message_id", message.id).maybeSingle();
  if (prior) return json({ ok: true, duplicate: true });

  const incoming = message.text.body as string;
  const { data: logged } = await supabase.from("conversation_messages").insert({
    user_id: profile.id, provider: "whatsapp", provider_message_id: message.id, role: "user", content: incoming,
  }).select("id").single();
  if (!logged) return json({ ok: false }, 500);

  let reply = "Não consegui interpretar. Pode reformular?";
  try {
    const parsed = await interpret(incoming, Deno.env.get("GEMINI_API_KEY")!);
    if (parsed.intent === "task" && parsed.title) {
      await supabase.from("tasks").insert({ user_id: profile.id, title: parsed.title, source: "whatsapp" });
    } else if (parsed.intent === "shopping" && parsed.title) {
      await supabase.from("shopping_items").insert({ user_id: profile.id, name: parsed.title });
    }
    reply = String(parsed.reply || "Anotado!");
  } catch (error) {
    console.error(error);
    reply = "Tive um problema ao processar sua mensagem. Tente novamente.";
  }

  await supabase.from("conversation_messages").insert({
    user_id: profile.id, provider: "whatsapp", role: "assistant", content: reply,
  });
  await sendWhatsApp(phone, reply, Deno.env.get("WHATSAPP_ACCESS_TOKEN")!, Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")!);
  return json({ ok: true });
});
