# KARINE — MVP

Assistente pessoal com interface web, Supabase e integração planejada com WhatsApp e Google Agenda.

## Estado atual

- Frontend React + Vite.
- Projeto Supabase criado em São Paulo.
- Migration inicial com perfis, tarefas, eventos, listas de compras, orçamentos, integrações e histórico.
- Edge Function de webhook WhatsApp em código-fonte, com verificação da Meta, validação HMAC e interpretação de comandos via Gemini.
- Edge Function Google Calendar ainda é um esqueleto autenticado. OAuth, refresh tokens e operações na Agenda precisam ser implementados.
- Nenhuma integração externa está ativa por este repositório ainda.

## Requisitos

- Node.js 20+
- Projeto Supabase
- Conta Google Cloud para Calendar API
- Conta Meta Developer / WhatsApp Business Platform para WhatsApp
- Chave Gemini (Free tier sujeito a limites e condições de privacidade)

## Rodar localmente

```bash
npm install
cp .env.example .env
npm run dev
```

Edite o `.env` com a URL e a chave publishable do Supabase.

## Banco de dados

A migration está em `supabase/migrations/202612030001_karine_initial_schema.sql`.

O projeto Supabase já recebeu a estrutura correspondente. Para outros ambientes, use Supabase CLI:

```bash
supabase link --project-ref uqglzepblawdlyuqshhr
supabase db push
```

## Edge Functions

Os fontes estão em `supabase/functions`. Antes de implantar, configure os secrets no Supabase. Não coloque tokens privados neste repositório.

WhatsApp:

```bash
supabase functions deploy whatsapp-webhook
```

Google Calendar:

```bash
supabase functions deploy google-calendar
```

A função Calendar é apenas um ponto de partida e não deve ser considerada uma integração concluída.

## Segurança e custos

- Nunca exponha service-role key, access tokens ou client secrets no frontend ou no Git.
- A chave publishable do Supabase é própria para uso público com RLS habilitado.
- O uso gratuito do Gemini tem limites e condições específicas; evite enviar dados sensíveis.
- A WhatsApp Business Platform pode cobrar por conversas/mensagens conforme as regras e tarifas vigentes da Meta.
- O MVP não deve ser considerado pronto para produção antes de testes, revisão de segurança e conclusão do OAuth do Google.


## Integrações — configuração obrigatória

As Edge Functions já estão implantadas no projeto Supabase. Para ativar as conexões, configure os secrets em **Supabase Dashboard → Edge Functions → Secrets**. Não os coloque no GitHub nem os envie pelo chat.

### Google Agenda

1. No Google Cloud Console, crie/selecione um projeto e habilite **Google Calendar API**.
2. Configure a tela de consentimento OAuth e crie um OAuth Client ID do tipo **Web application**.
3. Cadastre este URI em Authorized redirect URIs:
   `https://uqglzepblawdlyuqshhr.supabase.co/functions/v1/google-calendar`
4. Cadastre estes secrets no Supabase:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_OAUTH_STATE_SECRET` — segredo aleatório forte (32+ caracteres)
   - `GOOGLE_TOKEN_ENCRYPTION_KEY` — segredo aleatório forte, diferente do anterior
   - `GOOGLE_REDIRECT_URI` — o URI acima
5. Entre na KARINE e clique em **Conectar Google Agenda**.

A integração usa OAuth, refresh token criptografado em AES-GCM e permite consultar, criar e excluir eventos pelo backend. A conta precisa conceder os escopos de calendário solicitados.

### WhatsApp Business Cloud API

1. Crie um app em Meta for Developers e adicione o produto WhatsApp.
2. Configure o webhook para:
   `https://uqglzepblawdlyuqshhr.supabase.co/functions/v1/whatsapp-webhook`
3. Defina um token de verificação próprio e assine o campo `messages`.
4. Cadastre estes secrets no Supabase:
   - `WHATSAPP_VERIFY_TOKEN`
   - `WHATSAPP_APP_SECRET`
   - `WHATSAPP_ACCESS_TOKEN`
   - `WHATSAPP_PHONE_NUMBER_ID`
   - `WHATSAPP_GRAPH_VERSION` (opcional; padrão atual no código: `v27.0`)
   - `GEMINI_API_KEY`
5. Na KARINE, salve o telefone com DDI e DDD, por exemplo `55 + DDD + número`. O número deve corresponder ao WhatsApp que enviará mensagens.

A função valida a assinatura HMAC da Meta, evita processar IDs de mensagem repetidos e usa Gemini para classificar tarefas e itens de compra. A Meta pode cobrar pelo uso da WhatsApp Business Platform conforme a categoria, país e regras vigentes.

**Importante:** as funções estão implantadas, mas a integração só fica operacional depois de inserir credenciais válidas e concluir os cadastros externos. Não compartilhe tokens privados no chat ou no repositório.
