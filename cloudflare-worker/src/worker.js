import NL_MAP from "./nlmap.js";
/**
 * Meu Busão v2.0 — API de Escala na Borda (Fase A)
 * Plataforma: Cloudflare Workers + Cloudflare D1 + Cloudflare Edge Cache
 *
 * Otimizações de escala (100k → 1M+ req/dia):
 *  - BLOQUEIO TOTAL DE TEXTO LIVRE: apenas 25 tag_id pré-aprovados são aceitos.
 *  - Edge Cache (30s) em GET /v2/reports com invalidação imediata ao criar/confirmar/denunciar.
 *  - Edge Cache (15 min) em GET /v2/news com timeout curto + fallback para CDN estático.
 *  - Proxy cacheado (15s) em GET /v2/realtime para GPS PBH (máx. 4 req/min para a prefeitura).
 *  - Proxy cacheado (D1 90 dias + Edge 24h) em GET /v2/geocode (protege contra limite do Nominatim).
 *  - Cron Trigger diário (04:00 UTC) podando votos/relatos > 30 dias e geocode > 90 dias.
 */

const TAG_CATALOG = {
  // Lotação (35–45 min)
  lot_vazio: { category: "lotacao", ttlMin: 35 },
  lot_sentado: { category: "lotacao", ttlMin: 35 },
  lot_cheio: { category: "lotacao", ttlMin: 40 },
  lot_superlotado: { category: "lotacao", ttlMin: 45 },

  // Pontualidade e Trajeto (40–90 min)
  pont_no_horario: { category: "pontualidade", ttlMin: 40 },
  pont_atraso: { category: "pontualidade", ttlMin: 75 },
  pont_transito_lento: { category: "pontualidade", ttlMin: 40 },
  pont_desvio: { category: "pontualidade", ttlMin: 75 },
  pont_quebrou: { category: "pontualidade", ttlMin: 90 },

  // Conforto e Estrutura (150–240 min)
  conf_limpo: { category: "conforto", ttlMin: 180 },
  conf_sujo: { category: "conforto", ttlMin: 180 },
  conf_mau_cheiro: { category: "conforto", ttlMin: 150 },
  conf_ar_ok: { category: "conforto", ttlMin: 180 },
  conf_ar_quebrado: { category: "conforto", ttlMin: 240 },
  conf_goteira: { category: "conforto", ttlMin: 180 },
  conf_validador: { category: "conforto", ttlMin: 240 },
  conf_elevador_pcd: { category: "conforto", ttlMin: 240 },

  // Motorista (75 min)
  mot_educado: { category: "motorista", ttlMin: 75 },
  mot_maleducado: { category: "motorista", ttlMin: 75 },
  mot_acelerando: { category: "motorista", ttlMin: 75 },
  mot_nao_parou: { category: "motorista", ttlMin: 75 },

  // Segurança e Convivência (35–45 min)
  seg_tranquila: { category: "seguranca", ttlMin: 40 },
  seg_confusao: { category: "seguranca", ttlMin: 40 },
  seg_furto: { category: "seguranca", ttlMin: 45 },
  seg_som_alto: { category: "seguranca", ttlMin: 35 },
};

const VALID_CITIES = new Set([
  "bh",
  "rmbh",
  "contagem",
  "juizdefora",
  "betim",
  "montesclaros",
  "uberaba",
  "governadorvaladares",
  "divinopolis",
  "setelagoas",
  "ipatinga",
  "uberlandia",
  "ribeiraodasneves",
  "sp",
  "rj",
  "vix",
  "cwb",
  "poa",
  "bsb",
  "ssa",
  "for",
  "mcz",
  "slz",
  "campinas",
  "niteroi",
]);

const URGENT_RE =
  /greve|paralisa[cç][aã]o|interdi[cç][aã]o|interven[cç][oõ]es|desvio|bloqueio|esquema especial|altera[cç][aã]o|altera[cç][oõ]es|emerg[eê]ncia|interrup[cç][aã]o|suspens[aã]o/i;

const PBH_CKAN_LINES_URL =
  "https://ckan.pbh.gov.br/api/3/action/datastore_search?resource_id=150bddd0-9a2c-4731-ade9-54aa56717fb6&limit=3000";

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    ...extra,
  };
}

function jsonResp(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8", ...extraHeaders }),
  });
}

function cleanCode(val, maxLen = 20) {
  return String(val || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, maxLen);
}

function cleanSlot(val) {
  const s = String(val || "").trim();
  return /^\d{2}:\d{2}$/.test(s) ? s : "";
}

function cleanVehicleNumber(val) {
  // Aceita estritamente dígitos (1 a 5 dígitos: até 4 p/ Suplementar, 5 p/ Convencional/MOVE)
  const digits = String(val || "").replace(/\D/g, "").slice(0, 5);
  return /^\d{1,5}$/.test(digits) ? digits : "";
}

function cleanHash(val, fallbackIp) {
  const raw = String(val || fallbackIp || "anon")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
  return raw || "anon";
}

function normalizeQueryKey(cityId, q) {
  const clean = String(q || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s,.-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${cityId}:${clean}`;
}

function computeTtlMinutes(tagId, avgDurationMin) {
  const meta = TAG_CATALOG[tagId];
  if (!meta) return 45;
  if ((meta.category === "pontualidade" && meta.ttlMin >= 60) || meta.category === "motorista") {
    const dur = Number(avgDurationMin || 0);
    if (Number.isFinite(dur) && dur >= 35) {
      return Math.max(60, Math.min(90, Math.round(dur)));
    }
  }
  return meta.ttlMin;
}

/* Cache em memória por isolate (funciona imediatamente em *.workers.dev,
   complementando caches.default quando houver domínio próprio) */
const MEM_CACHE = new Map();
const MEM_CACHE_MAX = 400;

function memCacheGet(key) {
  const entry = MEM_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    MEM_CACHE.delete(key);
    return null;
  }
  return entry.value;
}

function memCacheSet(key, value, ttlSec) {
  if (MEM_CACHE.size >= MEM_CACHE_MAX) {
    const firstKey = MEM_CACHE.keys().next().value;
    if (firstKey !== undefined) MEM_CACHE.delete(firstKey);
  }
  MEM_CACHE.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 });
}

function memCacheDelete(key) {
  MEM_CACHE.delete(key);
}

function makeEdgeCacheKey(origin, pathAndQuery) {
  return new Request(`${origin}${pathAndQuery}`, { method: "GET" });
}

function reportsMemKey(cityId, lineCode) {
  return `reports:${cityId}:${lineCode}`;
}

function reportsEdgeCacheKey(origin, cityId, lineCode) {
  return makeEdgeCacheKey(
    origin,
    `/v2/reports?city=${encodeURIComponent(cityId)}&line=${encodeURIComponent(lineCode)}`
  );
}

async function purgeReportsEdgeCache(origin, cityId, lineCode, ctx) {
  memCacheDelete(reportsMemKey(cityId, lineCode));
  try {
    const cache = caches.default;
    const key = reportsEdgeCacheKey(origin, cityId, lineCode);
    const p = cache.delete(key);
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(p);
    } else {
      await p;
    }
  } catch {
    // ignore cache errors
  }
}

/* ============================================================================
   1. REPORTES ESTRUTURADOS (Cache 30s Isolate + Edge + Invalidação imediata)
   ============================================================================ */

async function handleGetReports(env, url, ctx) {
  const cityId = (url.searchParams.get("city") || "bh").toLowerCase();
  const lineCode = cleanCode(url.searchParams.get("line"));
  if (!VALID_CITIES.has(cityId) || !lineCode) {
    return jsonResp({ error: "Parâmetros city e line obrigatórios." }, 400);
  }

  const mKey = reportsMemKey(cityId, lineCode);
  const memHit = memCacheGet(mKey);
  if (memHit) {
    return jsonResp(memHit, 200, {
      "Cache-Control": "public, max-age=30, s-maxage=30",
      "X-Edge-Cache": "HIT",
    });
  }

  const cache = caches.default;
  const cacheKey = reportsEdgeCacheKey(url.origin, cityId, lineCode);
  try {
    const cached = await cache.match(cacheKey);
    if (cached) {
      const hit = new Response(cached.body, cached);
      hit.headers.set("X-Edge-Cache", "HIT");
      return hit;
    }
  } catch {
    // prossegue sem cache
  }

  const now = Math.floor(Date.now() / 1000);
  const sevenDaysAgo = now - 7 * 86400;

  let activeRes;
  try {
    activeRes = await env.DB.prepare(
      `SELECT id, city_id, line_code, direction_key, slot_time, vehicle_number, tag_id, category,
              ttl_min, created_at, updated_at, expires_at, confirmations
       FROM reports
       WHERE city_id = ? AND line_code = ? AND expires_at > ? AND flags_count < 5
       ORDER BY updated_at DESC
       LIMIT 30`
    )
      .bind(cityId, lineCode, now)
      .all();
  } catch {
    // Auto-migração caso a tabela antiga ainda não tenha a coluna vehicle_number
    try {
      await env.DB.prepare(`ALTER TABLE reports ADD COLUMN vehicle_number TEXT NOT NULL DEFAULT ''`).run();
    } catch {
      // coluna já existe
    }
    activeRes = await env.DB.prepare(
      `SELECT id, city_id, line_code, direction_key, slot_time, vehicle_number, tag_id, category,
              ttl_min, created_at, updated_at, expires_at, confirmations
       FROM reports
       WHERE city_id = ? AND line_code = ? AND expires_at > ? AND flags_count < 5
       ORDER BY updated_at DESC
       LIMIT 30`
    )
      .bind(cityId, lineCode, now)
      .all();
  }

  const statsRes = await env.DB.prepare(
    `SELECT tag_id, category, COUNT(*) AS reports_count, SUM(confirmations) AS total_confirmations
     FROM reports
     WHERE city_id = ? AND line_code = ? AND created_at >= ? AND flags_count < 5
     GROUP BY tag_id, category
     ORDER BY total_confirmations DESC
     LIMIT 5`
  )
    .bind(cityId, lineCode, sevenDaysAgo)
    .all();

  const payload = {
    city_id: cityId,
    line_code: lineCode,
    server_now: now,
    active: activeRes.results || [],
    stats_7d: statsRes.results || [],
  };
  memCacheSet(mKey, payload, 30);

  const resp = jsonResp(payload, 200, {
    "Cache-Control": "public, max-age=30, s-maxage=30",
    "X-Edge-Cache": "MISS",
  });

  try {
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(cache.put(cacheKey, resp.clone()));
    }
  } catch {
    // ignore
  }
  return resp;
}

async function handleCreateReport(env, request, url, ctx) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResp({ error: "JSON inválido." }, 400);
  }

  const cityId = String(body.city_id || "bh").toLowerCase();
  const lineCode = cleanCode(body.line_code);
  const directionKey = String(body.direction_key || "").trim().slice(0, 140);
  const slotTime = cleanSlot(body.slot_time);
  const rawVehicle = String(body.vehicle_number || "").trim();
  const vehicleNumber = cleanVehicleNumber(rawVehicle);
  const avgDurationMin = Number(body.avg_duration_min || 0);
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const deviceHash = cleanHash(body.device_hash, ip);

  if (!VALID_CITIES.has(cityId) || !lineCode) {
    return jsonResp({ error: "Cidade ou linha inválida." }, 400);
  }
  if (rawVehicle && (!vehicleNumber || rawVehicle !== vehicleNumber)) {
    return jsonResp({ error: "Número do veículo inválido. Informe apenas dígitos (até 4 para Suplementar ou 5 para Convencional/MOVE)." }, 400);
  }

  // Valida estritamente a whitelist de tags (bloqueia qualquer texto livre)
  const rawTags = Array.isArray(body.tags) ? body.tags : body.tag_id ? [body.tag_id] : [];
  const tags = [];
  for (const t of rawTags) {
    const k = String(t || "").trim();
    if (TAG_CATALOG[k] && !tags.includes(k)) {
      tags.push(k);
    }
    if (tags.length >= 4) break;
  }
  if (tags.length === 0) {
    return jsonResp({ error: "Selecione pelo menos uma opção pré-preenchida válida." }, 400);
  }

  const now = Math.floor(Date.now() / 1000);

  // Rate limit leve: até 12 envios por dispositivo em 15 minutos
  const rate = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM reports WHERE device_hash = ? AND created_at > ?`
  )
    .bind(deviceHash, now - 900)
    .first();
  if (rate && Number(rate.cnt) >= 12) {
    return jsonResp({ error: "Muitos envios seguidos. Aguarde alguns minutos." }, 429);
  }

  // Garante coluna vehicle_number em bancos migrados
  try {
    await env.DB.prepare(`ALTER TABLE reports ADD COLUMN vehicle_number TEXT NOT NULL DEFAULT ''`).run();
  } catch {
    // já existe
  }

  const processed = [];
  for (const tagId of tags) {
    const meta = TAG_CATALOG[tagId];
    const ttlMin = computeTtlMinutes(tagId, avgDurationMin);
    const expiresAt = now + ttlMin * 60;

    const existing = await env.DB.prepare(
      `SELECT id, confirmations FROM reports
       WHERE city_id = ? AND line_code = ? AND tag_id = ? AND slot_time = ? AND vehicle_number = ?
         AND expires_at > ? AND flags_count < 5
       ORDER BY updated_at DESC
       LIMIT 1`
    )
      .bind(cityId, lineCode, tagId, slotTime, vehicleNumber, now)
      .first();

    if (existing) {
      const vote = await env.DB.prepare(
        `INSERT OR IGNORE INTO report_votes (report_id, device_hash, vote_type, created_at)
         VALUES (?, ?, 'confirm', ?)`
      )
        .bind(existing.id, deviceHash, now)
        .run();
      const inc = vote.meta && vote.meta.changes > 0 ? 1 : 0;
      await env.DB.prepare(
        `UPDATE reports
         SET confirmations = confirmations + ?, updated_at = ?, expires_at = ?
         WHERE id = ?`
      )
        .bind(inc, now, expiresAt, existing.id)
        .run();
      processed.push({ id: existing.id, tag_id: tagId, vehicle_number: vehicleNumber, action: "renewed" });
    } else {
      const ins = await env.DB.prepare(
        `INSERT INTO reports
         (city_id, line_code, direction_key, slot_time, vehicle_number, tag_id, category, ttl_min,
          created_at, updated_at, expires_at, confirmations, flags_count, device_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`
      )
        .bind(
          cityId,
          lineCode,
          directionKey,
          slotTime,
          vehicleNumber,
          tagId,
          meta.category,
          ttlMin,
          now,
          now,
          expiresAt,
          deviceHash
        )
        .run();

      const newId = ins.meta ? ins.meta.last_row_id : null;
      if (newId) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO report_votes (report_id, device_hash, vote_type, created_at)
           VALUES (?, ?, 'confirm', ?)`
        )
          .bind(newId, deviceHash, now)
          .run();
      }
      processed.push({ id: newId, tag_id: tagId, vehicle_number: vehicleNumber, action: "created" });
    }
  }

  // Invalida o Edge Cache desta linha para refletir o novo relato imediatamente
  await purgeReportsEdgeCache(url.origin, cityId, lineCode, ctx);

  return jsonResp({ ok: true, server_now: now, processed }, 201);
}

async function handleVoteReport(env, request, url, ctx, reportId, voteType) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const deviceHash = cleanHash(body.device_hash, ip);
  const now = Math.floor(Date.now() / 1000);

  const row = await env.DB.prepare(
    `SELECT id, city_id, line_code, ttl_min, confirmations, flags_count
     FROM reports WHERE id = ? AND expires_at > ?`
  )
    .bind(reportId, now)
    .first();

  if (!row) {
    return jsonResp({ error: "Alerta já expirou ou não encontrado." }, 404);
  }

  const vote = await env.DB.prepare(
    `INSERT OR IGNORE INTO report_votes (report_id, device_hash, vote_type, created_at)
     VALUES (?, ?, ?, ?)`
  )
    .bind(reportId, deviceHash, voteType, now)
    .run();

  const changed = vote.meta && vote.meta.changes > 0;
  if (voteType === "confirm") {
    const newExpires = now + Number(row.ttl_min || 45) * 60;
    await env.DB.prepare(
      `UPDATE reports SET confirmations = confirmations + ?, updated_at = ?, expires_at = ? WHERE id = ?`
    )
      .bind(changed ? 1 : 0, now, newExpires, reportId)
      .run();
    await purgeReportsEdgeCache(url.origin, row.city_id, row.line_code, ctx);
    return jsonResp({
      ok: true,
      already_voted: !changed,
      confirmations: Number(row.confirmations) + (changed ? 1 : 0),
      expires_at: newExpires,
    });
  } else {
    await env.DB.prepare(`UPDATE reports SET flags_count = flags_count + ? WHERE id = ?`)
      .bind(changed ? 1 : 0, reportId)
      .run();
    await purgeReportsEdgeCache(url.origin, row.city_id, row.line_code, ctx);
    return jsonResp({ ok: true, already_voted: !changed });
  }
}

/* ============================================================================
   2. NOTÍCIAS OFICIAIS (Edge Cache 15 min + Fallback CDN estático)
   ============================================================================ */

async function fetchNtcPortalNews(baseUrl, path, sourceLabel, idPrefix, filterTransport) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; MeuBusao/2.1)" },
    signal: AbortSignal.timeout(5000),
    cf: { cacheTtl: 900, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const htmlText = await res.text();
  const items = [];
  const seen = new Set();
  const blockRe = /<a[^>]+href="(\/portal\/noticias\/0\/3\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const kwRe = /(onibus|ônibus|transporte|trânsito|transito|mobilidade|passe|tarifa|interdi|desvio|semáforo|semaforo|viári|viari|linha|ecos|transcon)/i;
  const strip = (s) => String(s || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();

  let m;
  while ((m = blockRe.exec(htmlText)) !== null) {
    const rel = m[1];
    if (seen.has(rel)) continue;
    const inner = m[2];
    const tm = inner.match(/class="ntc_titulo_noticia[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (!tm) continue;
    const title = strip(tm[1]);
    if (title.length < 12 || title.length > 220) continue;
    const dm = inner.match(/class="ntc_descricao_noticia[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const cm = inner.match(/class="ntc_categoria_noticia[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const dtm = inner.match(/class="ntc_data_noticia[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    const summaryRaw = dm ? strip(dm[1]) : "";
    const catRaw = cm ? strip(cm[1]) : "";
    if (filterTransport && !kwRe.test(`${catRaw} ${title} ${summaryRaw}`)) continue;
    seen.add(rel);
    const summary = summaryRaw.length > 235 ? `${summaryRaw.slice(0, 232)}...` : summaryRaw;
    items.push({
      id: `${idPrefix}-${rel.replace(/[^a-z0-9]/gi, "-").slice(-36)}`,
      title,
      summary: summary || `Comunicado oficial publicado em ${sourceLabel}.`,
      published_label: dtm ? strip(dtm[1]) : sourceLabel,
      source: sourceLabel,
      url: `${baseUrl}${rel}`,
      urgent: URGENT_RE.test(`${title} ${summary}`),
      category: URGENT_RE.test(`${title} ${summary}`) ? "Alerta / Operação" : catRaw || "Comunicado Oficial",
    });
    if (items.length >= 12) break;
  }
  return items;
}

async function fetchGoogleRssNews(query, sourceLabel, idPrefix, requiredRe, stripSuffixes = []) {
  const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`;
  const res = await fetch(rssUrl, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; MeuBusao/2.1)" },
    signal: AbortSignal.timeout(5000),
    cf: { cacheTtl: 900, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xmlText = await res.text();
  const items = [];
  const seen = new Set();
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  const tagVal = (chunk, tag) => {
    const mm = chunk.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
    return mm ? mm[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim() : "";
  };
  let m;
  while ((m = itemRe.exec(xmlText)) !== null) {
    let title = tagVal(m[1], "title");
    const link = tagVal(m[1], "link");
    const pubRaw = tagVal(m[1], "pubDate");
    if (!title || !link) continue;
    for (const suf of stripSuffixes) {
      if (title.toLowerCase().endsWith(suf.toLowerCase())) {
        title = title.slice(0, -suf.length).replace(/[\s\-|]+$/, "");
      }
    }
    if (requiredRe && !requiredRe.test(title)) continue;
    if (/(licita|pregão|pregao|vacina|creche|rabec|ipva|resíduo|residuo)/i.test(title)) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    let pubLabel = sourceLabel;
    if (pubRaw) {
      const dt = new Date(pubRaw);
      if (!Number.isNaN(dt.getTime())) {
        if (dt.getUTCFullYear() < 2025) continue;
        const dd = String(dt.getUTCDate()).padStart(2, "0");
        const mo = String(dt.getUTCMonth() + 1).padStart(2, "0");
        pubLabel = `${dd}/${mo}/${dt.getUTCFullYear()}`;
      }
    }
    seen.add(key);
    items.push({
      id: `${idPrefix}-${items.length + 1}`,
      title,
      summary: `Notícia oficial indexada de ${sourceLabel}.`,
      published_label: pubLabel,
      source: sourceLabel,
      url: link,
      urgent: URGENT_RE.test(title),
      category: URGENT_RE.test(title) ? "Alerta / Operação" : "Comunicado Oficial",
    });
    if (items.length >= 12) break;
  }
  return items;
}

const WORKER_NEWS_SOURCES = {
  bh: { name: "PBH / SUMOB / BHTrans", url: "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito", mirror: "https://meubusao.app/data/news_bh.json" },
  rmbh: { name: "SEINFRA / DER-MG (RMBH)", url: "https://www.der.mg.gov.br/noticias", mirror: "https://meubusao.app/data/cities/rmbh/news_rmbh.json" },
  contagem: { name: "TransCon / Prefeitura de Contagem", url: "https://www.transcon.contagem.mg.gov.br/portal/noticias", mirror: "https://meubusao.app/data/cities/contagem/news_contagem.json" },
  juizdefora: { name: "SMU / Prefeitura de Juiz de Fora", url: "https://www.pjf.mg.gov.br/secretarias/smu/portal-de-servicos/transporte/onibus.html", mirror: "https://meubusao.app/data/cities/juizdefora/news_juizdefora.json" },
  betim: { name: "ECOS / Prefeitura de Betim", url: "https://www.betim.mg.gov.br/portal/noticias", mirror: "https://meubusao.app/data/cities/betim/news_betim.json" },
  montesclaros: { name: "MCTrans / MocBus", url: "https://portal.montesclaros.mg.gov.br/noticias", mirror: "https://meubusao.app/data/cities/montesclaros/news_montesclaros.json" },
  uberaba: { name: "SETR / Prefeitura de Uberaba", url: "https://www.uberaba.mg.gov.br/portal/noticias", mirror: "https://meubusao.app/data/cities/uberaba/news_uberaba.json" },
  governadorvaladares: { name: "SMOSU / Prefeitura de Gov. Valadares", url: "https://www.valadares.mg.gov.br/noticias", mirror: "https://meubusao.app/data/cities/governadorvaladares/news_governadorvaladares.json" },
  divinopolis: { name: "SETTRANS / Prefeitura de Divinópolis", url: "https://www.divinopolis.mg.gov.br/portal/noticias", mirror: "https://meubusao.app/data/cities/divinopolis/news_divinopolis.json" },
  setelagoas: { name: "SELTRANS / Prefeitura de Sete Lagoas", url: "https://www.setelagoas.mg.gov.br/noticias", mirror: "https://meubusao.app/data/cities/setelagoas/news_setelagoas.json" },
  ipatinga: { name: "SESUMA / Prefeitura de Ipatinga", url: "https://www.ipatinga.mg.gov.br/noticias", mirror: "https://meubusao.app/data/cities/ipatinga/news_ipatinga.json" },
  poa: { name: "EPTC / Prefeitura de Porto Alegre", url: "https://prefeitura.poa.br/eptc/noticias", mirror: "https://meubusao.app/data/cities/poa/news_poa.json" },
  cwb: { name: "URBS / Prefeitura de Curitiba", url: "https://www.curitiba.pr.gov.br/noticias", mirror: "https://meubusao.app/data/cities/cwb/news_cwb.json" },
  rj: { name: "SMTR / Prefeitura do Rio", url: "https://prefeitura.rio/noticias/", mirror: "https://meubusao.app/data/cities/rj/news_rj.json" },
  uberlandia: { name: "SETTRAN / Prefeitura de Uberlândia", url: "https://www.uberlandia.mg.gov.br/tags/transporte-coletivo/", mirror: "https://meubusao.app/data/cities/uberlandia/news_uberlandia.json" },
  sp: { name: "SPTrans / Prefeitura de SP", url: "https://www.sptrans.com.br/noticias/", mirror: "https://meubusao.app/data/cities/sp/news_sp.json" },
  ssa: { name: "SEMOB / Prefeitura de Salvador", url: "https://mobilidade.salvador.ba.gov.br/", mirror: "https://meubusao.app/data/cities/ssa/news_ssa.json" },
  for: { name: "ETUFOR / Prefeitura de Fortaleza", url: "https://www.fortaleza.ce.gov.br/noticias", mirror: "https://meubusao.app/data/cities/for/news_for.json" },
  mcz: { name: "DMTT / Prefeitura de Maceió", url: "https://maceio.al.gov.br/noticias/dmtt", mirror: "https://meubusao.app/data/cities/mcz/news_mcz.json" },
  slz: { name: "SMTT / Prefeitura de São Luís", url: "https://www.saoluis.ma.gov.br/smtt", mirror: "https://meubusao.app/data/cities/slz/news_slz.json" },
  campinas: { name: "EMDEC / Prefeitura de Campinas", url: "https://www.emdec.com.br/", mirror: "https://meubusao.app/data/cities/campinas/news_campinas.json" },
  niteroi: { name: "SMU / NitTrans / Pref. de Niterói", url: "https://nittrans.niteroi.rj.gov.br/", mirror: "https://meubusao.app/data/cities/niteroi/news_niteroi.json" },
};

async function handleGetOfficialNews(url, ctx) {
  const cityId = (url.searchParams.get("city") || "bh").toLowerCase();
  const force = url.searchParams.get("force") === "1";
  const meta = WORKER_NEWS_SOURCES[cityId];
  if (!meta) {
    return jsonResp({ city_id: cityId, items: [], live: false });
  }

  const newsMemKey = `news:${cityId}`;
  if (!force) {
    const memHit = memCacheGet(newsMemKey);
    if (memHit) {
      return jsonResp(memHit, 200, {
        "Cache-Control": "public, max-age=600, s-maxage=900",
        "X-Edge-Cache": "HIT",
      });
    }
  }

  const cache = caches.default;
  const cacheKey = makeEdgeCacheKey(url.origin, `/v2/news?city=${encodeURIComponent(cityId)}`);
  if (!force) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const hit = new Response(cached.body, cached);
        hit.headers.set("X-Edge-Cache", "HIT");
        return hit;
      }
    } catch {
      // ignore
    }
  }

  let payload = null;
  try {
    let items = [];
    if (cityId === "bh") {
      const res = await fetch(meta.url, {
        headers: { "User-Agent": "MeuBusaoBH/2.1" },
        signal: AbortSignal.timeout(4500),
        cf: { cacheTtl: 900, cacheEverything: true },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const pageHtml = await res.text();
      const seen = new Set();
      const linkRe = /<a[^>]+href="(\/noticias\/[a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      const dateRe = /(\d{2}\/\d{2}\/\d{4})\s*(?:\||às|-)?\s*(\d{2}:\d{2})?/;
      let m;
      while ((m = linkRe.exec(pageHtml)) !== null) {
        const rel = m[1];
        if (rel === "/noticias/transporte-e-transito" || rel === "/noticias/todas") continue;
        const title = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        if (title.length < 22 || title.length > 220) continue;
        const fullUrl = `https://prefeitura.pbh.gov.br${rel}`;
        if (seen.has(fullUrl)) continue;
        seen.add(fullUrl);
        const ctxHtml = pageHtml.slice(Math.max(0, m.index - 300), Math.min(pageHtml.length, m.index + 500));
        const dm = dateRe.exec(ctxHtml.replace(/<[^>]+>/g, " "));
        const pubLabel = dm ? `${dm[1]} • ${dm[2] || "08:00"}` : "Portal PBH";
        items.push({
          id: rel.split("/").pop().slice(0, 48),
          title,
          summary: "Comunicado oficial publicado pela Prefeitura de Belo Horizonte (Transporte e Trânsito).",
          published_label: pubLabel,
          source: meta.name,
          url: fullUrl,
          urgent: URGENT_RE.test(title),
          category: URGENT_RE.test(title) ? "Alerta / Operação" : "Comunicado Oficial",
        });
        if (items.length >= 15) break;
      }
    } else if (cityId === "contagem") {
      items = await fetchNtcPortalNews("https://www.transcon.contagem.mg.gov.br", "/portal/noticias", "TransCon / Contagem", "ctg", false);
    } else if (cityId === "betim") {
      items = await fetchNtcPortalNews("https://www.betim.mg.gov.br", "/portal/noticias", "ECOS / Pref. de Betim", "btm", true);
    } else if (cityId === "rmbh") {
      const res = await fetch(meta.url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; MeuBusao/2.1)" },
        signal: AbortSignal.timeout(4500),
        cf: { cacheTtl: 900, cacheEverything: true },
      });
      if (res.ok) {
        const htmlText = await res.text();
        const linkRe = /<a[^>]+href="(\/noticias\/\d+-[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        const dateRe = /(\d{2}\/\d{2}\/\d{4})/;
        const seen = new Set();
        let m;
        while ((m = linkRe.exec(htmlText)) !== null) {
          const rel = m[1];
          if (seen.has(rel)) continue;
          let title = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
          if (title.length < 18) {
            const ctxSlice = htmlText.slice(m.index + m[0].length, m.index + m[0].length + 450);
            const hm = ctxSlice.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
            if (hm) title = hm[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
          }
          if (title.length < 18 || title.length > 220) continue;
          seen.add(rel);
          const ctxTxt = htmlText.slice(Math.max(0, m.index - 200), Math.min(htmlText.length, m.index + 500)).replace(/<[^>]+>/g, " ");
          const dm = dateRe.exec(ctxTxt);
          items.push({
            id: `rmbh-der-${rel.split("/").pop().slice(0, 36)}`,
            title,
            summary: "Comunicado oficial publicado no portal do DER-MG (infraestrutura e transporte estadual).",
            published_label: dm ? dm[1] : "DER-MG",
            source: "DER-MG / SEINFRA",
            url: `https://www.der.mg.gov.br${rel}`,
            urgent: URGENT_RE.test(title),
            category: URGENT_RE.test(title) ? "Alerta / Operação" : "Comunicado Oficial",
          });
          if (items.length >= 10) break;
        }
      }
    } else if (cityId === "juizdefora") {
      items = await fetchGoogleRssNews(
        "site:pjf.mg.gov.br (onibus OR transporte OR transito OR SMU OR tarifa OR mobilidade)",
        "SMU / Pref. Juiz de Fora",
        "jf",
        /(ônibus|onibus|transporte|trânsito|transito|smu|tarifa|mobilidade|interdi|desvio|linha)/i,
        [" - Prefeitura de Juiz de Fora (PJF)", " - Prefeitura de Juiz de Fora"]
      );
    } else if (cityId === "montesclaros") {
      items = await fetchGoogleRssNews(
        "(site:montesclaros.mg.gov.br OR site:mctransonline.com.br) (onibus OR transporte OR transito OR MCTrans OR mobilidade)",
        "MCTrans / Pref. Montes Claros",
        "moc",
        /(ônibus|onibus|transporte|trânsito|transito|mctrans|mocbus|mobilidade|avenida|ponte|viário|viario)/i,
        [" - Prefeitura Montes Claros"]
      );
    } else if (cityId === "uberaba") {
      items = await fetchGoogleRssNews(
        "site:uberaba.mg.gov.br (onibus OR transporte OR transito OR BRT OR vetor OR mobilidade OR interdicao)",
        "SETR / Pref. Uberaba",
        "ura",
        /(ônibus|onibus|transporte|trânsito|transito|brt|vetor|mobilidade|interdi|desvio|linha|tarifa)/i,
        [" - Prefeitura Municipal de Uberaba", " - Prefeitura de Uberaba"]
      );
    } else if (cityId === "governadorvaladares") {
      items = await fetchGoogleRssNews(
        "site:valadares.mg.gov.br (onibus OR transporte OR transito OR mobilidade OR interdicao OR tarifa)",
        "SMOSU / Pref. Gov. Valadares",
        "gv",
        /(ônibus|onibus|transporte|trânsito|transito|mobilidade|interdi|desvio|linha|tarifa|smosu)/i,
        [" - Prefeitura Municipal de Governador Valadares", " - Prefeitura de Governador Valadares"]
      );
    } else if (cityId === "divinopolis") {
      items = await fetchGoogleRssNews(
        "site:divinopolis.mg.gov.br (onibus OR transporte OR transito OR SETTRANS OR mobilidade OR interdicao)",
        "SETTRANS / Pref. Divinópolis",
        "div",
        /(ônibus|onibus|transporte|trânsito|transito|settrans|mobilidade|interdi|desvio|linha|tarifa)/i,
        [" - Prefeitura de Divinópolis", " - Prefeitura Municipal de Divinópolis"]
      );
    } else if (cityId === "setelagoas") {
      items = await fetchGoogleRssNews(
        "site:setelagoas.mg.gov.br (onibus OR transporte OR transito OR SELTRANS OR mobilidade OR interdicao)",
        "SELTRANS / Pref. Sete Lagoas",
        "sl",
        /(ônibus|onibus|transporte|trânsito|transito|seltrans|mobilidade|interdi|desvio|linha|tarifa|turi)/i,
        [" - Prefeitura Municipal de Sete Lagoas", " - Prefeitura de Sete Lagoas"]
      );
    } else if (cityId === "ipatinga") {
      items = await fetchGoogleRssNews(
        "site:ipatinga.mg.gov.br (onibus OR transporte OR transito OR mobilidade OR interdicao OR saritur)",
        "SESUMA / Pref. Ipatinga",
        "ipa",
        /(ônibus|onibus|transporte|trânsito|transito|mobilidade|interdi|desvio|linha|tarifa|saritur|autotrans)/i,
        [" - Prefeitura Municipal de Ipatinga", " - Prefeitura de Ipatinga"]
      );
    } else if (cityId === "poa") {
      items = await fetchGoogleRssNews(
        "site:prefeitura.poa.br (eptc OR onibus OR transporte OR transito OR mobilidade OR linha)",
        "EPTC / Pref. Porto Alegre",
        "poa",
        /(eptc|ônibus|onibus|transporte|trânsito|transito|mobilidade|linha|tarifa|desvio|bloqueio|terminal)/i,
        [" - Prefeitura de Porto Alegre", " - EPTC"]
      );
    } else if (cityId === "cwb") {
      items = await fetchGoogleRssNews(
        "(site:curitiba.pr.gov.br OR site:urbs.curitiba.pr.gov.br) (urbs OR onibus OR transporte OR transito OR linha OR biarticulado OR terminal)",
        "URBS / Pref. Curitiba",
        "cwb",
        /(urbs|ônibus|onibus|transporte|trânsito|transito|linha|biarticulado|terminal|tarifa|desvio|interdi|tubo)/i,
        [" - Prefeitura de Curitiba", " - URBS"]
      );
    } else if (cityId === "rj") {
      items = await fetchGoogleRssNews(
        "(site:prefeitura.rio OR site:cor.rio OR site:transportes.prefeitura.rio) (onibus OR brt OR smtr OR transporte OR transito OR interdicao OR desvio)",
        "SMTR / Pref. do Rio",
        "rj",
        /(ônibus|onibus|brt|smtr|transporte|trânsito|transito|interdi|desvio|linha|tarifa|vlt|mobilidade)/i,
        [" - Prefeitura da Cidade do Rio de Janeiro - prefeitura.rio", " - Prefeitura do Rio", " - prefeitura.rio"]
      );
    } else if (cityId === "uberlandia") {
      items = await fetchGoogleRssNews(
        "site:uberlandia.mg.gov.br (onibus OR transporte OR transito OR SETTRAN OR SIT OR tarifa OR mobilidade OR interdicao)",
        "SETTRAN / Pref. Uberlândia",
        "udi",
        /(ônibus|onibus|transporte|trânsito|transito|settran|sit|tarifa|mobilidade|interdi|desvio|linha|terminal)/i,
        [" - Portal da Prefeitura de Uberlândia", " – Portal da Prefeitura de Uberlândia", " - Prefeitura de Uberlândia"]
      );
    } else if (cityId === "sp") {
      items = await fetchGoogleRssNews(
        '"SPTrans" (onibus OR linha OR terminal OR corredor OR tarifa OR "Bilhete Único" OR desvio)',
        "SPTrans / Prefeitura de SP",
        "sp",
        /(sptrans|ônibus|onibus|corredor|bilhete|terminal|desvio|linha|tarifa|transporte|mobilidade)/i,
        [" - Prefeitura de São Paulo", " - SPTrans", " | SPTrans"]
      );
      items = items.filter((it) => String(it.title || "").length >= 18);
    } else if (cityId === "ssa") {
      items = await fetchGoogleRssNews(
        "(site:salvador.ba.gov.br OR site:mobilidade.salvador.ba.gov.br) (semob OR onibus OR brt OR transporte OR transalvador OR interdicao OR linha)",
        "SEMOB / Pref. Salvador",
        "ssa",
        /(semob|ônibus|onibus|brt|transporte|transalvador|interdi|linha|tarifa|mobilidade|desvio)/i,
        [" - Prefeitura de Salvador", " - SEMOB"]
      );
    } else if (cityId === "for") {
      items = await fetchGoogleRssNews(
        "site:fortaleza.ce.gov.br (etufor OR onibus OR transporte OR terminal OR bilhete unico OR linha OR desvio)",
        "ETUFOR / Pref. Fortaleza",
        "for",
        /(etufor|ônibus|onibus|transporte|terminal|bilhete|linha|desvio|tarifa|mobilidade|trânsito|transito)/i,
        [" - Prefeitura de Fortaleza", " - ETUFOR"]
      );
    } else if (cityId === "mcz") {
      items = await fetchGoogleRssNews(
        "site:maceio.al.gov.br (dmtt OR onibus OR transporte OR vamu OR terminal OR transito OR linha)",
        "DMTT / Pref. Maceió",
        "mcz",
        /(dmtt|smtt|ônibus|onibus|transporte|vamu|terminal|trânsito|transito|linha|tarifa|mobilidade|desvio)/i,
        [" - Prefeitura de Maceió", " - DMTT"]
      );
    } else if (cityId === "slz") {
      items = await fetchGoogleRssNews(
        '"São Luís" (SMTT OR onibus OR "transporte público" OR "transporte coletivo" OR terminal)',
        "SMTT / Pref. São Luís",
        "slz",
        /(smtt|ônibus|onibus|transporte|terminal|integra|trânsito|transito|linha|tarifa|mobilidade|desvio)/i,
        [" - Prefeitura de São Luís", " - SMTT"]
      );
    } else if (cityId === "campinas") {
      items = await fetchGoogleRssNews(
        "(site:emdec.com.br OR site:campinas.sp.gov.br) (emdec OR onibus OR brt OR transporte OR linha OR terminal OR desvio)",
        "EMDEC / Pref. Campinas",
        "cps",
        /(emdec|ônibus|onibus|brt|transporte|linha|terminal|desvio|tarifa|mobilidade|trânsito|transito)/i,
        [" - EMDEC", " - Prefeitura de Campinas"]
      );
    } else if (cityId === "niteroi") {
      items = await fetchGoogleRssNews(
        '"Niterói" (NitTrans OR onibus OR "transporte público" OR "Bilhete Único")',
        "SMU / NitTrans",
        "nit",
        /(niter[oó]i|nittrans|ônibus|onibus|transporte|bilhete)/i,
        [" - Prefeitura Municipal de Niterói", " - Prefeitura de Niterói", " - NitTrans"]
      );
    }

    if (items.length > 0) {
      const ordered = [...items.filter((i) => i.urgent), ...items.filter((i) => !i.urgent)];
      payload = {
        city_id: cityId,
        source_name: meta.name,
        source_url: meta.url,
        live: true,
        fetched_at: new Date().toISOString(),
        urgent_count: ordered.filter((i) => i.urgent).length,
        items: ordered,
      };
    }
  } catch {
    // Fallback rápido para espelho diário oficial publicado no GitHub Pages
  }

  if (!payload) {
    try {
      const mirrorRes = await fetch(meta.mirror, {
        headers: { "User-Agent": "MeuBusao/2.1" },
        signal: AbortSignal.timeout(4000),
        cf: { cacheTtl: 900, cacheEverything: true },
      });
      if (mirrorRes.ok) {
        payload = await mirrorRes.json();
      }
    } catch {
      // ignore
    }
  }

  if (!payload) {
    return jsonResp({ city_id: cityId, source_name: meta.name, source_url: meta.url, live: false, items: [] }, 200);
  }

  memCacheSet(newsMemKey, payload, 900);
  const resp = jsonResp(payload, 200, {
    "Cache-Control": "public, max-age=600, s-maxage=900",
    "X-Edge-Cache": "MISS",
  });
  try {
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(cache.put(cacheKey, resp.clone()));
    }
  } catch {
    // ignore
  }
  return resp;
}

/* ============================================================================
   3. PROXY CACHEADO (15s) DE GPS TEMPO REAL PBH (protege temporeal.pbh.gov.br)
   ============================================================================ */

const IN_FLIGHT_UPSTREAM = new Map();

function isFreshPbhTimestamp(hr, nowMs) {
  const s = String(hr || "").trim();
  if (!/^\d{14}$/.test(s)) return false;
  const y = Number(s.slice(0, 4));
  const mo = Number(s.slice(4, 6));
  const d = Number(s.slice(6, 8));
  const h = Number(s.slice(8, 10));
  const mi = Number(s.slice(10, 12));
  const sec = Number(s.slice(12, 14));
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return false;
  // PBH HR vem no formato YYYYMMDDHHMMSS em horário de Brasília (UTC-3)
  const tsMs = Date.UTC(y, mo - 1, d, h + 3, mi, sec);
  const ageMs = nowMs - tsMs;
  return ageMs >= -120000 && ageMs <= 360000;
}

async function fetchCachedJson(origin, internalKey, upstreamUrl, ttlSeconds, timeoutMs, ctx) {
  const memHit = memCacheGet(internalKey);
  if (memHit) return memHit;

  const existing = IN_FLIGHT_UPSTREAM.get(internalKey);
  if (existing) return existing;

  const promise = (async () => {
    const staleKey = `${internalKey}:stale`;
    const staleTtl = Math.max(ttlSeconds * 6, 180);
    const cache = caches.default;
    const key = makeEdgeCacheKey(origin, internalKey);
    try {
      const hit = await cache.match(key);
      if (hit) {
        const parsedHit = await hit.json();
        memCacheSet(internalKey, parsedHit, ttlSeconds);
        memCacheSet(staleKey, parsedHit, staleTtl);
        return parsedHit;
      }
    } catch {
      // ignore
    }
    try {
      const res = await fetch(upstreamUrl, {
        headers: {
          "User-Agent": "MeuBusaoBH/2.0 (CloudflareEdgeCache)",
          Accept: "application/json, text/plain, */*",
        },
        signal: AbortSignal.timeout(timeoutMs),
        cf: { cacheTtl: ttlSeconds, cacheEverything: true },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const parsed = JSON.parse(text);
      memCacheSet(internalKey, parsed, ttlSeconds);
      memCacheSet(staleKey, parsed, staleTtl);
      try {
        const toStore = new Response(text, {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`,
          },
        });
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(cache.put(key, toStore));
        }
      } catch {
        // ignore
      }
      return parsed;
    } catch (err) {
      const stale = memCacheGet(staleKey);
      if (stale) return stale;
      throw err;
    }
  })();

  IN_FLIGHT_UPSTREAM.set(internalKey, promise);
  return promise.finally(() => {
    if (IN_FLIGHT_UPSTREAM.get(internalKey) === promise) {
      IN_FLIGHT_UPSTREAM.delete(internalKey);
    }
  });
}

function parsePbhCsvToArray(csvText) {
  const lines = String(csvText || "").split(/\r?\n/);
  let headers = null;
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = line.split(";");
    if (!headers) {
      headers = cols.map((h) => h.trim().toUpperCase());
      continue;
    }
    if (cols.length < 7) continue;
    const rec = {};
    for (let j = 0; j < headers.length && j < cols.length; j++) {
      const k = headers[j];
      let val = cols[j].trim();
      if (k === "LT" || k === "LG" || k === "VL") {
        val = val.replace(",", ".");
      }
      rec[k] = val;
    }
    rows.push(rec);
  }
  return rows;
}

async function fetchPbhFeedCached(origin, isSup, timeoutMs, ctx) {
  const internalKey = isSup ? "/__internal/pbh_feed_sc_v5" : "/__internal/pbh_feed_c_v5";
  const staleKey = `${internalKey}:stale`;
  const ttlSeconds = 20;
  const staleTtl = 180;

  const memHit = memCacheGet(internalKey);
  if (memHit) return memHit;

  const existing = IN_FLIGHT_UPSTREAM.get(internalKey);
  if (existing) return existing;

  const csvUrl = isSup
    ? "https://temporeal.pbh.gov.br/?param=SC"
    : "https://temporeal.pbh.gov.br/?param=C";
  const jsonUrl = isSup
    ? "https://temporeal.pbh.gov.br/?param=SD"
    : "https://temporeal.pbh.gov.br/?param=D";

  const promise = (async () => {
    const cache = caches.default;
    const key = makeEdgeCacheKey(origin, internalKey);
    try {
      const hit = await cache.match(key);
      if (hit) {
        const parsedHit = await hit.json();
        memCacheSet(internalKey, parsedHit, ttlSeconds);
        memCacheSet(staleKey, parsedHit, staleTtl);
        return parsedHit;
      }
    } catch {
      // ignore
    }

    let parsed = null;
    let lastErr = null;

    // 1. Endpoint leve ?param=C / ?param=SC (CSV com apenas a última posição de cada veículo)
    try {
      const res = await fetch(csvUrl, {
        headers: {
          "User-Agent": "MeuBusaoBH/2.5 (CloudflareEdgeCache)",
          Accept: "text/csv, text/plain, */*",
        },
        signal: AbortSignal.timeout(timeoutMs),
        cf: { cacheTtl: ttlSeconds, cacheEverything: true },
      });
      if (!res.ok) throw new Error(`CSV HTTP ${res.status}`);
      const text = await res.text();
      const rows = parsePbhCsvToArray(text);
      if (rows.length > 0) {
        parsed = rows;
      } else {
        throw new Error("CSV vazio");
      }
    } catch (err) {
      lastErr = err;
    }

    // 2. Fallback automático para ?param=D / ?param=SD (JSON)
    if (!parsed) {
      try {
        const res = await fetch(jsonUrl, {
          headers: {
            "User-Agent": "MeuBusaoBH/2.5 (CloudflareEdgeCache)",
            Accept: "application/json, text/plain, */*",
          },
          signal: AbortSignal.timeout(9500),
          cf: { cacheTtl: ttlSeconds, cacheEverything: true },
        });
        if (!res.ok) throw new Error(`JSON HTTP ${res.status}`);
        const data = await res.json();
        if (Array.isArray(data)) {
          parsed = data;
        } else {
          throw new Error("JSON inválido");
        }
      } catch (err) {
        lastErr = err;
      }
    }

    if (!parsed) {
      const stale = memCacheGet(staleKey);
      if (stale) return stale;
      throw lastErr || new Error("Feed PBH indisponível");
    }

    memCacheSet(internalKey, parsed, ttlSeconds);
    memCacheSet(staleKey, parsed, staleTtl);
    try {
      const toStore = new Response(JSON.stringify(parsed), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": `public, max-age=${ttlSeconds}, s-maxage=${ttlSeconds}`,
        },
      });
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(cache.put(key, toStore));
      }
    } catch {
      // ignore
    }
    return parsed;
  })();

  IN_FLIGHT_UPSTREAM.set(internalKey, promise);
  return promise.finally(() => {
    if (IN_FLIGHT_UPSTREAM.get(internalKey) === promise) {
      IN_FLIGHT_UPSTREAM.delete(internalKey);
    }
  });
}

async function handlePbhRealtimeProxy(url, ctx) {
  const shortName = cleanCode(url.searchParams.get("linha"), 16);
  const isSup = url.searchParams.get("suplementar") === "1";
  if (!shortName) {
    return jsonResp({ available: false, vehicles: [], reason: "Linha não informada." }, 400);
  }

  const rtMemKey = `rt6:${shortName}:${isSup ? "1" : "0"}`;
  const memHit = memCacheGet(rtMemKey);
  if (memHit) {
    return jsonResp(memHit, 200, {
      "Cache-Control": "public, max-age=20, s-maxage=20",
      "X-Edge-Cache": "HIT",
    });
  }

  const cache = caches.default;
  const lineCacheKey = makeEdgeCacheKey(
    url.origin,
    `/v2/realtime?v=6&linha=${encodeURIComponent(shortName)}&suplementar=${isSup ? "1" : "0"}`
  );
  try {
    const cached = await cache.match(lineCacheKey);
    if (cached) {
      const hit = new Response(cached.body, cached);
      hit.headers.set("X-Edge-Cache", "HIT");
      return hit;
    }
  } catch {
    // ignore
  }

  try {
    const normShort = shortName.replace(/[^0-9A-Z]/g, "");
    const strippedShort = /^\d+$/.test(normShort) ? String(parseInt(normShort, 10)) : normShort;
    const targetNls = new Set();
    let ckanLoaded = false;

    const staticNls = NL_MAP[normShort] || NL_MAP[strippedShort];
    if (staticNls && staticNls.length) {
      ckanLoaded = true;
      for (const nl of staticNls) {
        targetNls.add(nl);
        targetNls.add(String(parseInt(nl, 10)));
      }
    }

    // Só usa o código público cru se o dicionário oficial CKAN não respondeu ou para linhas suplementares sem NL próprio
    if (!ckanLoaded || (isSup && targetNls.size === 0)) {
      targetNls.add(shortName);
      targetNls.add(normShort);
      targetNls.add(strippedShort);
    }

    const feed = await fetchPbhFeedCached(url.origin, isSup, 7000, ctx);

    const nowMs = Date.now();
    // Deduplica por veículo (NV), mantendo sempre a posição mais recente (maior HR)
    const byVehicle = new Map();
    const globalActiveIds = new Set();
    if (Array.isArray(feed)) {
      for (const item of feed) {
        const lat = Number(item.LT);
        const lon = Number(item.LG);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (lat < -20.25 || lat > -19.55 || lon < -44.25 || lon > -43.65) continue;

        const sv = String(item.SV || "").trim();
        const speed = Number(item.VL || 0);
        // Apenas veículos em serviço ativo (SV=1 ida ou SV=2 volta)
        if (!isSup) {
          if (sv !== "1" && sv !== "2") continue;
        } else {
          if (sv !== "1" && sv !== "2" && !(sv === "" && speed >= 5)) continue;
        }

        const hr = String(item.HR || "").trim();
        if (!isFreshPbhTimestamp(hr, nowMs)) continue;

        const id = String(item.NV || "").trim();
        const key = id || `${lat.toFixed(5)},${lon.toFixed(5)}`;
        globalActiveIds.add(key);

        if (targetNls.size === 0) continue;
        const nlRaw = String(item.NL || "").trim().toUpperCase();
        const nlStripped = /^\d+$/.test(nlRaw) ? String(parseInt(nlRaw, 10)) : nlRaw;
        if (!targetNls.has(nlRaw) && !targetNls.has(nlStripped)) continue;

        const prev = byVehicle.get(key);
        if (!prev || hr >= prev.hr) {
          byVehicle.set(key, {
            id,
            lat,
            lon,
            speed,
            direction: sv,
            hr,
          });
        }
      }
    }
    const vehicles = Array.from(byVehicle.values());
    const globalFreshActive = globalActiveIds.size;
    const bhHour = new Date(nowMs - 3 * 3600 * 1000).getUTCHours();
    const degraded = !isSup && vehicles.length === 0 && bhHour >= 6 && bhHour <= 22 && globalFreshActive < 25;

    const payload = {
      available: true,
      source: "PBH / SUMOB Tempo Real (Cache Borda 20s)",
      mapped_nls: Array.from(targetNls),
      fleet_active: globalFreshActive,
      degraded,
      vehicles,
    };
    if (degraded) {
      payload.notice =
        "Central de GPS da PBH com instabilidade momentânea (poucos ônibus transmitindo sinal agora).";
    } else if (vehicles.length === 0) {
      payload.notice = `Sem sinal GPS da PBH para a linha ${shortName} no momento. Atualizando a cada 30s...`;
    }
    memCacheSet(rtMemKey, payload, 20);

    const resp = jsonResp(payload, 200, {
      "Cache-Control": "public, max-age=20, s-maxage=20",
      "X-Edge-Cache": "MISS",
    });
    try {
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(cache.put(lineCacheKey, resp.clone()));
      }
    } catch {
      // ignore
    }
    return resp;
  } catch {
    return jsonResp(
      {
        available: false,
        source: "PBH / SUMOB Tempo Real",
        vehicles: [],
        reason: "Sinal GPS da PBH temporariamente indisponível na borda.",
      },
      200,
      { "Cache-Control": "public, max-age=10, s-maxage=10" }
    );
  }
}

function normalizeRjLineCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

async function handleRjRealtimeProxy(url, ctx) {
  const shortName = cleanCode(url.searchParams.get("linha"), 16);
  if (!shortName) {
    return jsonResp({ available: false, vehicles: [], reason: "Linha não informada." }, 400);
  }

  const normTarget = normalizeRjLineCode(shortName);
  const strippedTarget = /^\d+$/.test(normTarget) ? String(parseInt(normTarget, 10)) : normTarget;
  const rtMemKey = `rt_rj_v1:${normTarget}`;
  const memHit = memCacheGet(rtMemKey);
  if (memHit) {
    return jsonResp(memHit, 200, {
      "Cache-Control": "public, max-age=20, s-maxage=20",
      "X-Edge-Cache": "HIT",
    });
  }

  const cache = caches.default;
  const lineCacheKey = makeEdgeCacheKey(
    url.origin,
    `/v2/realtime?city=rj&v=1&linha=${encodeURIComponent(normTarget)}`
  );
  try {
    const cached = await cache.match(lineCacheKey);
    if (cached) {
      const hit = new Response(cached.body, cached);
      hit.headers.set("X-Edge-Cache", "HIT");
      return hit;
    }
  } catch {
    // ignore
  }

  try {
    const [brtRes, srioRes] = await Promise.allSettled([
      fetchCachedJson(
        url.origin,
        "/__internal/rj_brt_v1",
        "https://dados.mobilidade.rio/gps/brt",
        20,
        6500,
        ctx
      ),
      fetchCachedJson(
        url.origin,
        "/__internal/rj_srio_v1",
        "https://dados.mobilidade.rio/sistema-rio/maxtrack/gps",
        20,
        6500,
        ctx
      ),
    ]);

    const nowMs = Date.now();
    const maxAgeMs = 10 * 60 * 1000;
    const byVehicle = new Map();

    // 1. Feed BRT (SMTR / MOBI-Rio)
    if (brtRes.status === "fulfilled" && brtRes.value) {
      const brtList = Array.isArray(brtRes.value.veiculos)
        ? brtRes.value.veiculos
        : Array.isArray(brtRes.value)
          ? brtRes.value
          : [];
      for (const item of brtList) {
        const lineNorm = normalizeRjLineCode(item.linha);
        const lineStripped = /^\d+$/.test(lineNorm) ? String(parseInt(lineNorm, 10)) : lineNorm;
        if (lineNorm !== normTarget && lineStripped !== strippedTarget) continue;

        const lat = Number(item.latitude);
        const lon = Number(item.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (lat < -23.15 || lat > -22.70 || lon < -43.85 || lon > -43.05) continue;

        const tsMs = Number(item.dataHora);
        if (!Number.isFinite(tsMs) || nowMs - tsMs > maxAgeMs || tsMs > nowMs + 120000) continue;

        const id = String(item.codigo || item.placa || "").trim();
        const key = `brt:${id || `${lat.toFixed(5)},${lon.toFixed(5)}`}`;
        const prev = byVehicle.get(key);
        if (!prev || tsMs >= prev._ts) {
          const d = new Date(tsMs - 3 * 3600000);
          const hr =
            String(d.getUTCFullYear()) +
            String(d.getUTCMonth() + 1).padStart(2, "0") +
            String(d.getUTCDate()).padStart(2, "0") +
            String(d.getUTCHours()).padStart(2, "0") +
            String(d.getUTCMinutes()).padStart(2, "0") +
            String(d.getUTCSeconds()).padStart(2, "0");
          const sent = String(item.sentido || "").toLowerCase();
          byVehicle.set(key, {
            id,
            lat,
            lon,
            speed: Number(item.velocidade || 0),
            direction: sent === "volta" ? "2" : sent === "ida" ? "1" : "",
            hr,
            _ts: tsMs,
          });
        }
      }
    }

    // 2. Feed Sistema RIO (SMTR / Maxtrack)
    if (srioRes.status === "fulfilled" && Array.isArray(srioRes.value)) {
      for (const item of srioRes.value) {
        if (String(item.qualidade_sinal || "").toUpperCase() === "SEM_SINAL") continue;
        const rawSvc = item.servico || item.route_id || "";
        const lineNorm = normalizeRjLineCode(rawSvc);
        const lineStripped = /^\d+$/.test(lineNorm) ? String(parseInt(lineNorm, 10)) : lineNorm;
        if (!lineNorm || (lineNorm !== normTarget && lineStripped !== strippedTarget)) continue;

        const lat = Number(item.latitude);
        const lon = Number(item.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
        if (lat < -23.15 || lat > -22.70 || lon < -43.85 || lon > -43.05) continue;

        const tsMs = Date.parse(item.datetime || "");
        if (!Number.isFinite(tsMs) || nowMs - tsMs > maxAgeMs || tsMs > nowMs + 120000) continue;

        const id = String(item.id_veiculo || "").trim();
        const key = `srio:${id || `${lat.toFixed(5)},${lon.toFixed(5)}`}`;
        const prev = byVehicle.get(key);
        if (!prev || tsMs >= prev._ts) {
          const d = new Date(tsMs - 3 * 3600000);
          const hr =
            String(d.getUTCFullYear()) +
            String(d.getUTCMonth() + 1).padStart(2, "0") +
            String(d.getUTCDate()).padStart(2, "0") +
            String(d.getUTCHours()).padStart(2, "0") +
            String(d.getUTCMinutes()).padStart(2, "0") +
            String(d.getUTCSeconds()).padStart(2, "0");
          const sent = String(item.sentido || "").toLowerCase();
          byVehicle.set(key, {
            id,
            lat,
            lon,
            speed: Number(item.velocidade || 0),
            direction: sent === "volta" ? "2" : sent === "ida" ? "1" : "",
            hr,
            _ts: tsMs,
          });
        }
      }
    }

    const vehicles = Array.from(byVehicle.values()).map(({ _ts, ...v }) => v);
    const payload = {
      available: true,
      source: "SMTR / Data.Rio Tempo Real (BRT + Sistema RIO • Cache 20s)",
      vehicles,
    };
    memCacheSet(rtMemKey, payload, 20);

    const resp = jsonResp(payload, 200, {
      "Cache-Control": "public, max-age=20, s-maxage=20",
      "X-Edge-Cache": "MISS",
    });
    try {
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(cache.put(lineCacheKey, resp.clone()));
      }
    } catch {
      // ignore
    }
    return resp;
  } catch {
    return jsonResp(
      {
        available: false,
        source: "SMTR / Data.Rio Tempo Real",
        vehicles: [],
        reason: "Sinal GPS da SMTR/Data.Rio temporariamente indisponível na borda.",
      },
      200,
      { "Cache-Control": "public, max-age=10, s-maxage=10" }
    );
  }
}

/* ============================================================================
   4. GEOCODER CACHEADO (Isolate + Edge 24h + D1 90 dias + Photon OSM)
   ============================================================================ */

async function ensureGeocodeTable(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS geocode_cache (
      query_key TEXT PRIMARY KEY,
      city_id TEXT NOT NULL DEFAULT 'bh',
      results_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )`
  ).run();
}

const CITY_GEO_META = {
  bh: {
    name: "Belo Horizonte",
    state: "MG",
    lat: -19.9191,
    lon: -43.9386,
    bbox: "-44.30,-20.15,-43.75,-19.55",
    viewbox: "-44.30,-19.55,-43.75,-20.15",
  },
  rmbh: {
    name: "Região Metropolitana de Belo Horizonte",
    state: "MG",
    lat: -19.9191,
    lon: -43.9386,
    bbox: "-44.45,-20.20,-43.65,-19.45",
    viewbox: "-44.45,-19.45,-43.65,-20.20",
  },
  contagem: {
    name: "Contagem",
    state: "MG",
    lat: -19.932,
    lon: -44.054,
    bbox: "-44.18,-20.02,-43.96,-19.80",
    viewbox: "-44.18,-19.80,-43.96,-20.02",
  },
  juizdefora: {
    name: "Juiz de Fora",
    state: "MG",
    lat: -21.764,
    lon: -43.35,
    bbox: "-43.48,-21.86,-43.24,-21.64",
    viewbox: "-43.48,-21.64,-43.24,-21.86",
  },
  betim: {
    name: "Betim",
    state: "MG",
    lat: -19.968,
    lon: -44.198,
    bbox: "-44.32,-20.07,-44.07,-19.86",
    viewbox: "-44.32,-19.86,-44.07,-20.07",
  },
  montesclaros: {
    name: "Montes Claros",
    state: "MG",
    lat: -16.735,
    lon: -43.862,
    bbox: "-43.96,-16.82,-43.76,-16.64",
    viewbox: "-43.96,-16.64,-43.76,-16.82",
  },
  uberaba: {
    name: "Uberaba",
    state: "MG",
    lat: -19.747,
    lon: -47.932,
    bbox: "-48.06,-19.84,-47.82,-19.65",
    viewbox: "-48.06,-19.65,-47.82,-19.84",
  },
  governadorvaladares: {
    name: "Governador Valadares",
    state: "MG",
    lat: -18.851,
    lon: -41.95,
    bbox: "-42.06,-18.95,-41.84,-18.76",
    viewbox: "-42.06,-18.76,-41.84,-18.95",
  },
  divinopolis: {
    name: "Divinópolis",
    state: "MG",
    lat: -20.139,
    lon: -44.884,
    bbox: "-45.00,-20.24,-44.78,-20.04",
    viewbox: "-45.00,-20.04,-44.78,-20.24",
  },
  setelagoas: {
    name: "Sete Lagoas",
    state: "MG",
    lat: -19.466,
    lon: -44.247,
    bbox: "-44.36,-19.56,-44.14,-19.37",
    viewbox: "-44.36,-19.37,-44.14,-19.56",
  },
  ipatinga: {
    name: "Ipatinga",
    state: "MG",
    lat: -19.468,
    lon: -42.537,
    bbox: "-42.66,-19.57,-42.42,-19.37",
    viewbox: "-42.66,-19.37,-42.42,-19.57",
  },
  poa: {
    name: "Porto Alegre",
    state: "RS",
    lat: -30.0346,
    lon: -51.2177,
    bbox: "-51.32,-30.26,-51.05,-29.93",
    viewbox: "-51.32,-29.93,-51.05,-30.26",
  },
  cwb: {
    name: "Curitiba",
    state: "PR",
    lat: -25.4284,
    lon: -49.2733,
    bbox: "-49.40,-25.64,-49.17,-25.33",
    viewbox: "-49.40,-25.33,-49.17,-25.64",
  },
  rj: {
    name: "Rio de Janeiro",
    state: "RJ",
    lat: -22.9068,
    lon: -43.1729,
    bbox: "-43.80,-23.09,-43.09,-22.74",
    viewbox: "-43.80,-22.74,-43.09,-23.09",
  },
  uberlandia: {
    name: "Uberlândia",
    state: "MG",
    lat: -18.9186,
    lon: -48.2772,
    bbox: "-48.40,-19.02,-48.16,-18.82",
    viewbox: "-48.40,-18.82,-48.16,-19.02",
  },
  sp: {
    name: "São Paulo",
    state: "SP",
    lat: -23.5505,
    lon: -46.6333,
    bbox: "-46.83,-24.01,-46.36,-23.35",
    viewbox: "-46.83,-23.35,-46.36,-24.01",
  },
  ssa: {
    name: "Salvador",
    state: "BA",
    lat: -12.9714,
    lon: -38.5014,
    bbox: "-38.60,-13.03,-38.28,-12.74",
    viewbox: "-38.60,-12.74,-38.28,-13.03",
  },
  for: {
    name: "Fortaleza",
    state: "CE",
    lat: -3.7319,
    lon: -38.5267,
    bbox: "-38.66,-3.89,-38.40,-3.69",
    viewbox: "-38.66,-3.69,-38.40,-3.89",
  },
  mcz: {
    name: "Maceió",
    state: "AL",
    lat: -9.6658,
    lon: -35.7353,
    bbox: "-35.84,-9.72,-35.56,-9.48",
    viewbox: "-35.84,-9.48,-35.56,-9.72",
  },
  slz: {
    name: "São Luís",
    state: "MA",
    lat: -2.5307,
    lon: -44.3068,
    bbox: "-44.40,-2.72,-44.14,-2.45",
    viewbox: "-44.40,-2.45,-44.14,-2.72",
  },
  campinas: {
    name: "Campinas",
    state: "SP",
    lat: -22.9056,
    lon: -47.0608,
    bbox: "-47.24,-23.06,-46.86,-22.74",
    viewbox: "-47.24,-22.74,-46.86,-23.06",
  },
  niteroi: {
    name: "Niterói",
    state: "RJ",
    lat: -22.8833,
    lon: -43.1036,
    bbox: "-43.18,-23.00,-42.96,-22.84",
    viewbox: "-43.18,-22.84,-42.96,-23.00",
  },
};

async function fetchGeocodeUpstream(cityId, rawQ) {
  const geo = CITY_GEO_META[cityId] || CITY_GEO_META.bh;
  // 1. Photon OSM (rápido, compatível com Cloudflare Edge, dados OpenStreetMap)
  try {
    const photonUrl =
      `https://photon.komoot.io/api/?limit=5&lat=${geo.lat}&lon=${geo.lon}` +
      `&bbox=${geo.bbox}&q=${encodeURIComponent(rawQ + " " + geo.name)}`;
    const res = await fetch(photonUrl, {
      headers: { "User-Agent": "MeuBusao/2.1 (https://meubusao.app/)", Accept: "application/json" },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const json = await res.json();
      const features = Array.isArray(json && json.features) ? json.features : [];
      const mapped = features
        .map((f) => {
          const coords = (f.geometry && f.geometry.coordinates) || [];
          const p = f.properties || {};
          const parts = [p.name, p.street, p.district || p.suburb, p.city].filter(Boolean);
          const dedup = [];
          for (const part of parts) {
            if (!dedup.includes(part)) dedup.push(part);
          }
          return {
            label: dedup.slice(0, 3).join(", ") || rawQ,
            sub: p.district || p.suburb ? `${p.district || p.suburb} • ${geo.name}` : `Endereço em ${geo.name}`,
            lat: Number(coords[1]),
            lon: Number(coords[0]),
            kind: "address",
          };
        })
        .filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
      if (mapped.length > 0) return mapped;
    }
  } catch {
    // tenta fallback Nominatim
  }

  // 2. Fallback Nominatim OSM
  try {
    const nomUrl =
      `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=br` +
      `&viewbox=${geo.viewbox}&bounded=1&q=${encodeURIComponent(rawQ + ", " + geo.name + ", " + (geo.state || "MG"))}`;
    const res = await fetch(nomUrl, {
      headers: {
        "User-Agent": "MeuBusao/2.1 (https://meubusao.app/)",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(4500),
    });
    if (res.ok) {
      const arr = await res.json();
      if (Array.isArray(arr)) {
        return arr
          .map((item) => ({
            label: String(item.display_name || "").split(",").slice(0, 3).join(", "),
            sub: `Endereço em ${geo.name}`,
            lat: parseFloat(item.lat),
            lon: parseFloat(item.lon),
            kind: "address",
          }))
          .filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
      }
    }
  } catch {
    // ignore
  }
  return [];
}

async function handleGeocodeProxy(env, url, ctx) {
  const cityId = (url.searchParams.get("city") || "bh").toLowerCase();
  const rawQ = String(url.searchParams.get("q") || "").trim().slice(0, 80);
  if (!VALID_CITIES.has(cityId) || rawQ.length < 3) {
    return jsonResp({ city_id: cityId, query: rawQ, items: [] }, 400);
  }

  const queryKey = normalizeQueryKey(cityId, rawQ);
  const geoMemKey = `geo:${queryKey}`;
  const memHit = memCacheGet(geoMemKey);
  if (memHit) {
    return jsonResp({ city_id: cityId, query: rawQ, cached: "edge", items: memHit }, 200, {
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
      "X-Edge-Cache": "HIT",
    });
  }

  const cache = caches.default;
  const edgeKey = makeEdgeCacheKey(url.origin, `/v2/geocode?key=${encodeURIComponent(queryKey)}`);

  try {
    const cached = await cache.match(edgeKey);
    if (cached) {
      const hit = new Response(cached.body, cached);
      hit.headers.set("X-Edge-Cache", "HIT");
      return hit;
    }
  } catch {
    // ignore
  }

  const now = Math.floor(Date.now() / 1000);
  const ninetyDaysAgo = now - 90 * 86400;

  try {
    await ensureGeocodeTable(env);
    const dbRow = await env.DB.prepare(
      `SELECT results_json FROM geocode_cache WHERE query_key = ? AND updated_at >= ?`
    )
      .bind(queryKey, ninetyDaysAgo)
      .first();

    if (dbRow && dbRow.results_json) {
      const items = JSON.parse(dbRow.results_json);
      memCacheSet(geoMemKey, items, 86400);
      const resp = jsonResp(
        { city_id: cityId, query: rawQ, cached: "d1", items },
        200,
        { "Cache-Control": "public, max-age=86400, s-maxage=86400", "X-Edge-Cache": "D1-HIT" }
      );
      try {
        if (ctx && typeof ctx.waitUntil === "function") {
          ctx.waitUntil(cache.put(edgeKey, resp.clone()));
        }
      } catch {
        // ignore
      }
      return resp;
    }
  } catch {
    // segue para upstream se D1 falhar
  }

  // Miss: consulta Photon/Nominatim uma única vez e armazena no D1 + Cache
  const items = await fetchGeocodeUpstream(cityId, rawQ);

  if (items.length > 0) {
    memCacheSet(geoMemKey, items, 86400);
    try {
      const writePromise = env.DB.prepare(
        `INSERT OR REPLACE INTO geocode_cache (query_key, city_id, results_json, updated_at)
         VALUES (?, ?, ?, ?)`
      )
        .bind(queryKey, cityId, JSON.stringify(items), now)
        .run();
      if (ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(writePromise);
      } else {
        await writePromise;
      }
    } catch {
      // ignore
    }
  }

  const ttl = items.length > 0 ? 86400 : 300;
  const resp = jsonResp(
    { city_id: cityId, query: rawQ, cached: "miss", items },
    200,
    { "Cache-Control": `public, max-age=${ttl}, s-maxage=${ttl}`, "X-Edge-Cache": "MISS" }
  );
  try {
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(cache.put(edgeKey, resp.clone()));
    }
  } catch {
    // ignore
  }
  return resp;
}

/* ============================================================================
   5. CRON DIÁRIO — LIMPEZA AUTOMÁTICA DO D1 (mantém consultas sub-15ms)
   ============================================================================ */

async function runDailyCleanup(env) {
  const now = Math.floor(Date.now() / 1000);
  const thirtyDaysAgo = now - 30 * 86400;
  const ninetyDaysAgo = now - 90 * 86400;

  await env.DB.prepare(`DELETE FROM report_votes WHERE created_at < ?`).bind(thirtyDaysAgo).run();
  await env.DB.prepare(`DELETE FROM reports WHERE created_at < ?`).bind(thirtyDaysAgo).run();
  try {
    await env.DB.prepare(`DELETE FROM geocode_cache WHERE updated_at < ?`).bind(ninetyDaysAgo).run();
  } catch {
    // tabela pode não ter sido criada ainda
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/v2/health" && request.method === "GET") {
      return jsonResp({
        ok: true,
        service: "meubusao-v2-api",
        version: "2.0.0",
        scale_phase: "A",
        features: ["edge-cache-30s", "news-cache-15m", "realtime-proxy-15s", "geocode-d1-cache", "daily-cron-prune"],
      });
    }

    if (path === "/v2/news" && request.method === "GET") {
      return handleGetOfficialNews(url, ctx);
    }

    if (path === "/v2/realtime" && request.method === "GET") {
      const rtCity = (url.searchParams.get("city") || "bh").toLowerCase();
      if (rtCity === "rj") return handleRjRealtimeProxy(url, ctx);
      if (rtCity === "bh") return handlePbhRealtimeProxy(url, ctx);
      return jsonResp({
        available: false,
        vehicles: [],
        reason: "GPS ao vivo ainda não disponível para esta cidade.",
      });
    }

    if (path === "/v2/geocode" && request.method === "GET") {
      return handleGeocodeProxy(env, url, ctx);
    }

    if (path === "/v2/reports" && request.method === "GET") {
      return handleGetReports(env, url, ctx);
    }

    if (path === "/v2/reports" && request.method === "POST") {
      return handleCreateReport(env, request, url, ctx);
    }

    const confirmMatch = path.match(/^\/v2\/reports\/(\d+)\/confirm$/);
    if (confirmMatch && request.method === "POST") {
      return handleVoteReport(env, request, url, ctx, Number(confirmMatch[1]), "confirm");
    }

    const flagMatch = path.match(/^\/v2\/reports\/(\d+)\/flag$/);
    if (flagMatch && request.method === "POST") {
      return handleVoteReport(env, request, url, ctx, Number(flagMatch[1]), "flag");
    }

    return jsonResp({ error: "Endpoint não encontrado." }, 404);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(runDailyCleanup(env));
  },
};
