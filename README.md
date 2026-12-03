# KARINE — Assistente pessoal

Aplicação React + Vite com Supabase, preparada para integração com WhatsApp Business Cloud API e Google Agenda.

## Supabase atual

- Projeto: `KARINE`
- Região: São Paulo
- Project ref: `sruhzilrzzhbgycsesnh`
- URL: `https://sruhzilrzzhbgycsesnh.supabase.co`
- Chave publishable: disponível no `.env.example`.

O banco contém perfis, tarefas, eventos, listas e itens de compras, orçamentos, integrações e histórico de conversas. RLS está habilitado nas tabelas expostas.

## Rodar localmente

Requisitos: Node.js 20+.

```bash
npm install
cp .env.example .env
npm run dev
```

Variáveis:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Nunca use a service role key no frontend.

## Edge Functions implantadas

- Google Agenda: `https://sruhzilrzzhbgycsesnh.supabase.co/functions/v1/google-calendar`
- WhatsApp: `https://sruhzilrzzhbgycsesnh.supabase.co/functions/v1/whatsapp-webhook`

### Secrets no Supabase

Configure em Supabase Dashboard → Edge Functions → Secrets.

Google Agenda:
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_OAUTH_STATE_SECRET` — segredo aleatório forte, mínimo 32 caracteres
- `GOOGLE_TOKEN_ENCRYPTION_KEY` — outro segredo aleatório forte
- `GOOGLE_REDIRECT_URI` — `https://sruhzilrzzhbgycsesnh.supabase.co/functions/v1/google-calendar`
- `SUPABASE_SERVICE_ROLE_KEY` — chave secreta do próprio projeto (somente Edge Functions)

WhatsApp:
- `WHATSAPP_VERIFY_TOKEN`
- `WHATSAPP_APP_SECRET`
- `WHATSAPP_ACCESS_TOKEN`
- `WHATSAPP_PHONE_NUMBER_ID`
- `WHATSAPP_GRAPH_VERSION` — opcional, padrão `v27.0`
- `GEMINI_API_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

### Google Cloud

Ative Google Calendar API, configure OAuth Client do tipo Web e adicione este Authorized redirect URI:
`https://sruhzilrzzhbgycsesnh.supabase.co/functions/v1/google-calendar`

Se o app estiver em modo de teste, inclua a conta Google em usuários de teste. Após cadastrar os secrets, clique em Conectar Google Agenda na KARINE.

### Meta WhatsApp

Configure o webhook no Meta Developers:
`https://sruhzilrzzhbgycsesnh.supabase.co/functions/v1/whatsapp-webhook`

Use o token definido em `WHATSAPP_VERIFY_TOKEN` e assine o evento `messages`. Cadastre o telefone na KARINE com DDI + DDD + número.

## Status

- Banco e políticas RLS: criados.
- Edge Functions: implantadas e ativas.
- Credenciais externas: ainda precisam ser cadastradas no Supabase.
- Google OAuth e WhatsApp: dependem de configuração externa.
- Frontend: precisa receber as variáveis de ambiente na hospedagem e passar por build/deploy.

## Custos e privacidade

O projeto pode começar no plano gratuito do Supabase, sujeito aos limites vigentes. WhatsApp Business Platform pode gerar cobranças da Meta. Gemini está sujeito aos limites e termos do plano utilizado. Não envie dados sensíveis para modelos externos.
