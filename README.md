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
