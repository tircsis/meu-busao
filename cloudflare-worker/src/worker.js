/**
 * Meu Busão v2.0 — API de Reportes em Tempo Real & Notícias Oficiais
 * Plataforma: Cloudflare Workers + Cloudflare D1 (SQLite na borda)
 *
 * Regras de segurança:
 *  - BLOQUEIO TOTAL DE TEXTO LIVRE: apenas 25 tag_id pré-aprovados são aceitos.
 *  - TTL dinâmico por tipo de ocorrência (35–45m, 60–90m, 150–240m).
 *  - Renovação automática de TTL quando outro passageiro confirma ("Ainda está assim").
 *  - Histórico preservado para estatísticas agregadas da linha.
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

const VALID_CITIES = new Set(["bh", "sp", "rj", "vix", "cwb", "poa", "bsb"]);

const URGENT_RE =
  /greve|paralisa[cç][aã]o|interdi[cç][aã]o|interven[cç][oõ]es|desvio|bloqueio|esquema especial|altera[cç][aã]o|altera[cç][oõ]es|emerg[eê]ncia|interrup[cç][aã]o|suspens[aã]o/i;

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

function cleanHash(val, fallbackIp) {
  const raw = String(val || fallbackIp || "anon")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
  return raw || "anon";
}

function computeTtlMinutes(tagId, avgDurationMin) {
  const meta = TAG_CATALOG[tagId];
  if (!meta) return 45;
  // Para status de viagem (pontualidade/motorista), respeita o tempo médio da linha entre 60 e 90 min
  if ((meta.category === "pontualidade" && meta.ttlMin >= 60) || meta.category === "motorista") {
    const dur = Number(avgDurationMin || 0);
    if (Number.isFinite(dur) && dur >= 35) {
      return Math.max(60, Math.min(90, Math.round(dur)));
    }
  }
  return meta.ttlMin;
}

async function handleGetReports(env, url) {
  const cityId = (url.searchParams.get("city") || "bh").toLowerCase();
  const lineCode = cleanCode(url.searchParams.get("line"));
  if (!VALID_CITIES.has(cityId) || !lineCode) {
    return jsonResp({ error: "Parâmetros city e line obrigatórios." }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const sevenDaysAgo = now - 7 * 86400;

  const activeRes = await env.DB.prepare(
    `SELECT id, city_id, line_code, direction_key, slot_time, tag_id, category,
            ttl_min, created_at, updated_at, expires_at, confirmations
     FROM reports
     WHERE city_id = ? AND line_code = ? AND expires_at > ? AND flags_count < 5
     ORDER BY updated_at DESC
     LIMIT 30`
  )
    .bind(cityId, lineCode, now)
    .all();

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

  return jsonResp({
    city_id: cityId,
    line_code: lineCode,
    server_now: now,
    active: activeRes.results || [],
    stats_7d: statsRes.results || [],
  });
}

async function handleCreateReport(env, request) {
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
  const avgDurationMin = Number(body.avg_duration_min || 0);
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const deviceHash = cleanHash(body.device_hash, ip);

  if (!VALID_CITIES.has(cityId) || !lineCode) {
    return jsonResp({ error: "Cidade ou linha inválida." }, 400);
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
  if (!tags.length) {
    return jsonResp({ error: "Selecione pelo menos uma opção pré-preenchida válida." }, 400);
  }

  const now = Math.floor(Date.now() / 1000);

  // Rate limit simples: máx. 12 envios por aparelho nos últimos 10 minutos
  const rateRow = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM reports WHERE device_hash = ? AND created_at > ?`
  )
    .bind(deviceHash, now - 600)
    .first();
  if (rateRow && Number(rateRow.cnt) >= 12) {
    return jsonResp({ error: "Muitos envios seguidos. Aguarde alguns minutos." }, 429);
  }

  const processed = [];

  for (const tagId of tags) {
    const meta = TAG_CATALOG[tagId];
    const ttlMin = computeTtlMinutes(tagId, avgDurationMin);
    const expiresAt = now + ttlMin * 60;

    // Se já existe o mesmo alerta ativo nesta linha/horário, renova e soma confirmação!
    const existing = await env.DB.prepare(
      `SELECT id, confirmations FROM reports
       WHERE city_id = ? AND line_code = ? AND tag_id = ? AND slot_time = ? AND expires_at > ? AND flags_count < 5
       ORDER BY updated_at DESC LIMIT 1`
    )
      .bind(cityId, lineCode, tagId, slotTime, now)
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

      processed.push({ id: existing.id, tag_id: tagId, action: "renewed" });
    } else {
      const ins = await env.DB.prepare(
        `INSERT INTO reports
         (city_id, line_code, direction_key, slot_time, tag_id, category, ttl_min,
          created_at, updated_at, expires_at, confirmations, flags_count, device_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`
      )
        .bind(
          cityId,
          lineCode,
          directionKey,
          slotTime,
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
      processed.push({ id: newId, tag_id: tagId, action: "created" });
    }
  }

  return jsonResp({ ok: true, server_now: now, processed }, 201);
}

async function handleVoteReport(env, request, reportId, voteType) {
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
    `SELECT id, ttl_min, confirmations, flags_count FROM reports WHERE id = ? AND expires_at > ?`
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
    return jsonResp({ ok: true, already_voted: !changed });
  }
}

async function handleGetOfficialNews(url) {
  const cityId = (url.searchParams.get("city") || "bh").toLowerCase();
  if (cityId !== "bh") {
    return jsonResp({ city_id: cityId, items: [], live: false });
  }

  const sourceUrl = "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito";
  const mirrorUrl = "https://tircsis.github.io/meu-busao/data/news_bh.json";
  try {
    const res = await fetch(sourceUrl, {
      headers: { "User-Agent": "MeuBusaoBH/2.0" },
      signal: AbortSignal.timeout(4500),
      cf: { cacheTtl: 900, cacheEverything: true },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const pageHtml = await res.text();
    const items = [];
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

      const ctx = pageHtml.slice(Math.max(0, m.index - 300), Math.min(pageHtml.length, m.index + 500));
      const dm = dateRe.exec(ctx.replace(/<[^>]+>/g, " "));
      const pubLabel = dm ? `${dm[1]} • ${dm[2] || "08:00"}` : "Portal PBH";

      items.push({
        id: rel.split("/").pop().slice(0, 48),
        title,
        summary: "Comunicado oficial publicado pela Prefeitura de Belo Horizonte (Transporte e Trânsito).",
        published_label: pubLabel,
        source: "PBH / SUMOB / BHTrans",
        url: fullUrl,
        urgent: URGENT_RE.test(title),
        category: URGENT_RE.test(title) ? "Alerta / Operação" : "Comunicado Oficial",
      });
      if (items.length >= 15) break;
    }

    if (items.length > 0) {
      const ordered = [...items.filter((i) => i.urgent), ...items.filter((i) => !i.urgent)];
      return jsonResp(
        {
          city_id: "bh",
          source_name: "PBH / SUMOB / BHTrans",
          source_url: sourceUrl,
          live: true,
          fetched_at: new Date().toISOString(),
          urgent_count: ordered.filter((i) => i.urgent).length,
          items: ordered,
        },
        200,
        { "Cache-Control": "public, max-age=600" }
      );
    }
  } catch {
    // Fallback rápido para espelho diário oficial publicado no GitHub Pages
  }

  try {
    const mirrorRes = await fetch(mirrorUrl, {
      headers: { "User-Agent": "MeuBusaoBH/2.0" },
      signal: AbortSignal.timeout(4000),
      cf: { cacheTtl: 900, cacheEverything: true },
    });
    if (mirrorRes.ok) {
      const data = await mirrorRes.json();
      return jsonResp(data, 200, { "Cache-Control": "public, max-age=600" });
    }
  } catch {
    // ignore
  }
  return jsonResp({ city_id: "bh", live: false, items: [] }, 200);
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/v2/health" && request.method === "GET") {
      return jsonResp({ ok: true, service: "meubusao-v2-api", version: "2.0.0" });
    }

    if (path === "/v2/news" && request.method === "GET") {
      return handleGetOfficialNews(url);
    }

    if (path === "/v2/reports" && request.method === "GET") {
      return handleGetReports(env, url);
    }

    if (path === "/v2/reports" && request.method === "POST") {
      return handleCreateReport(env, request);
    }

    const confirmMatch = path.match(/^\/v2\/reports\/(\d+)\/confirm$/);
    if (confirmMatch && request.method === "POST") {
      return handleVoteReport(env, request, Number(confirmMatch[1]), "confirm");
    }

    const flagMatch = path.match(/^\/v2\/reports\/(\d+)\/flag$/);
    if (flagMatch && request.method === "POST") {
      return handleVoteReport(env, request, Number(flagMatch[1]), "flag");
    }

    return jsonResp({ error: "Endpoint não encontrado." }, 404);
  },
};
