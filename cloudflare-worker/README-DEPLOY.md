# Deploy do Backend Meu Busão v2.0 (Cloudflare Workers + D1)

Este backend gratuito/econômico permite que os **reportes em tempo real dos passageiros** fiquem visíveis entre **todos os celulares** (com expiração dinâmica TTL, renovação por confirmação e histórico de estatísticas) e fornece cache rápido de notícias oficiais.

## Passo a passo (leva 3 minutos — plano gratuito Cloudflare suporta até 100 mil req/dia!)

1. Crie uma conta gratuita em https://dash.cloudflare.com (ou faça login).
2. No terminal, dentro da pasta `cloudflare-worker/`:
   ```bash
   npx wrangler login
   npx wrangler d1 create meubusao-v2
   ```
3. Copie o `database_id` retornado pelo comando acima e cole em `cloudflare-worker/wrangler.toml`.
4. Crie as tabelas no banco D1:
   ```bash
   npx wrangler d1 execute meubusao-v2 --remote --file=./schema.sql
   ```
5. Faça o deploy do Worker:
   ```bash
   npx wrangler deploy
   ```
6. Copie a URL gerada (ex.: `https://meubusao-v2-api.SEU-USUARIO.workers.dev`) e cole em `public/v2-config.js` no campo `apiBaseUrl`.
7. Faça commit + push no GitHub (e o app Android já passará a sincronizar automaticamente com a nuvem!).
