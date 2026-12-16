# Meu Busão — Plano de Escala (100.000 → 1.000.000+ requisições/dia)

Este documento descreve a arquitetura em 3 fases para escalar o **Meu Busão** com custo mínimo, alta disponibilidade e proteção contra picos de horário de rush e expansão multi-cidades.

---

## Fase A — Otimizações de Software e Cache de Borda (**IMPLEMENTADA**, Custo: R$ 0/mês)

Multiplica a capacidade do plano gratuito em **4× a 5×** (~80k a 100k req/dia no Worker atendendo **~40.000 a 60.000 usuários ativos/dia**, já que horários e itinerários rodam offline no APK):

1. **Edge Cache (30s) + invalidação imediata em `GET /v2/reports`** (`cloudflare-worker/src/worker.js`):
   - Leituras simultâneas da mesma linha na hora do rush são servidas pelo cache da borda (`caches.default`, `Cache-Control: public, max-age=30, s-maxage=30`), reduzindo centenas de leituras no D1 para **1 leitura a cada 30 segundos**.
   - Ao criar relato (`POST /v2/reports`), confirmar (`POST /v2/reports/:id/confirm`) ou sinalizar (`POST /v2/reports/:id/flag`), o cache da linha é purgado imediatamente (`caches.default.delete`), garantindo visibilidade instantânea.
2. **Cache cliente (30s) em `public/v2-features.js`**:
   - Alternar entre abas ou reabrir a mesma linha em até 30 segundos reaproveita a resposta em memória (0 requisições extras), sendo invalidado automaticamente em escritas.
3. **Notícias oficiais CDN-first + cache local de 15 min (`public/v2-features.js` + `worker.js`)**:
   - No APK e site estático, carrega primeiro o espelho CDN gratuito (`tircsis.github.io/meu-busao/data/news_bh.json`) com cache de 15 min no `localStorage`, poupando ~30–40% das chamadas diárias ao Worker.
   - O botão manual `↻ Atualizar` consulta o Worker (`/v2/news`, cache de borda 15 min + timeout 4,5s + fallback automático).
4. **Proxy compartilhado (15s) para GPS Tempo Real PBH (`GET /v2/realtime`)**:
   - Cacheia o feed oficial (`temporeal.pbh.gov.br/?param=D|SD`) por **15 segundos** e o dicionário CKAN por **24 horas** na borda da Cloudflare.
   - Mesmo com 100.000 passageiros em BH acompanhando ao vivo, a prefeitura recebe no máximo **4 requisições/minuto** no total.
   - No app (`public/app.js`), usa `/v2/realtime` com fallback transparente para o proxy nativo Android (`./api/realtime`).
5. **Geocodificação em 3 camadas (`GET /v2/geocode` + `geocode_cache` no D1)**:
   - Camada 1: `localStorage` no celular (14 dias, 0 ms).
   - Camada 2: Edge Cache (24h) + tabela `geocode_cache` no Cloudflare D1 (90 dias), compartilhada entre todos os usuários.
   - Camada 3: Fallback direto Nominatim OSM caso a borda esteja indisponível.
6. **Cron Trigger diário (`0 4 * * *` UTC / 01:00 BRT)**:
   - Poda automaticamente `report_votes` e `reports` com mais de 30 dias e `geocode_cache` com mais de 90 dias, mantendo o D1 compacto e respostas sub-15 ms.

---

## Fase B — 100 mil a 500 mil+ requisições/dia (Custo: US$ 5/mês ≈ R$ 28/mês)

**Gatilho de ativação**: quando o painel **Cloudflare Workers → Analytics** ultrapassar consistentemente **70.000 req/dia**.

1. **Ativar Cloudflare Workers Paid (US$ 5/mês)**:
   - **10 milhões de requisições/mês incluídas** (~330k req/dia) + US$ 0,30 por milhão extra.
   - **D1 incluído**: 25 bilhões de leituras/mês e 50 milhões de escritas/mês.
2. **Migrar JSONs diários para Cloudflare R2 (US$ 0 de tráfego)**:
   - Até 10 GB grátis + **egress gratuito ilimitado**, eliminando o limite suave de 100 GB/mês do GitHub Pages conforme a base de usuários e cidades crescer.

---

## Fase C — Escala Nacional / Multi-Cidades (1M a 5M+ req/dia | US$ 15–40/mês)

**Gatilho de ativação**: expansão para múltiplas capitais (SP, RJ, Vitória/RMGV, Curitiba, Porto Alegre, Brasília) ou > 500k req/dia.

1. **Domínio próprio na Cloudflare** (ex.: `api.meubusao.com.br` apontado a partir do domínio na Hostinger) com **WAF + Rate Limiting** anti-bot gratuito.
2. **D1 Read Replicas** distribuídas na América do Sul + particionamento de bancos D1 por região/capital caso ultrapasse dezenas de milhões de registros.
3. **Alertas automáticos** (Cloudflare Observability) para taxa de erro 5xx > 1% e uso > 80% da cota.
