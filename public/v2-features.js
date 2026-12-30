/* ==========================================================================
   Meu Busão v2.0 — Módulo de Recursos Colaborativos, Notícias Oficiais e Multi-Cidades
   1. Reportes em Tempo Real por Linha / Horário (25 opções pré-definidas, ZERO texto livre)
      • Expiração dinâmica (TTL: 35–45m, 60–90m, 150–240m)
      • Renovação automática por confirmação ("Ainda está assim")
      • Indicador "há X min" com perda gradual de destaque visual perto da expiração
      • Histórico 7 dias para estatísticas da linha
   2. Notícias Oficiais em Tempo Real (PBH / SUMOB / BHTrans + destaques urgentes)
   3. Registro Multi-Cidades (city_id + persistência + isolamento de dados)
   ========================================================================== */

(function () {
  "use strict";

  const STORAGE_DEVICE_HASH = "meubusao_device_hash_v2";
  const STORAGE_CITY_ID = "meubusao_selected_city_v2";
  const STORAGE_LOCAL_REPORTS = "meubusao_local_reports_v2";
  const STORAGE_VOTED_IDS = "meubusao_report_votes_v2";

  const ENCOURAGEMENT_MESSAGES = [
    "Seu relato ajuda outros passageiros agora! Compartilhe como está o ônibus e colabore para dar visibilidade à real situação do transporte público.",
    "Em segundos, seu feedback ajuda quem ainda está no ponto e contribui para melhorar a transparência do transporte público.",
  ];

  /* ------------------------------------------------------------------------
     Catálogo Oficial das 25 Opções Pré-Preenchidas (5 Categorias — Sem Texto Livre)
     ------------------------------------------------------------------------ */

  const REPORT_CATEGORIES = [
    {
      id: "lotacao",
      title: "👥 Lotação",
      ttlHint: "Expira em 35–45 min",
      tags: [
        { id: "lot_vazio", label: "Ônibus vazio", icon: "🟢", tone: "good", ttlMin: 35 },
        { id: "lot_sentado", label: "Lugares disponíveis (dá para ir sentado)", icon: "💺", tone: "good", ttlMin: 35 },
        { id: "lot_cheio", label: "Ônibus cheio", icon: "🟠", tone: "warn", ttlMin: 40 },
        { id: "lot_superlotado", label: "Superlotado (não está parando nos pontos)", icon: "🔴", tone: "danger", ttlMin: 45 },
      ],
    },
    {
      id: "pontualidade",
      title: "⏱️ Pontualidade e Trajeto",
      ttlHint: "Expira em 40–90 min",
      tags: [
        { id: "pont_no_horario", label: "No horário", icon: "✅", tone: "good", ttlMin: 40 },
        { id: "pont_atraso", label: "Linha em atraso", icon: "⏳", tone: "warn", ttlMin: 75 },
        { id: "pont_transito_lento", label: "Trânsito lento", icon: "🚦", tone: "warn", ttlMin: 40 },
        { id: "pont_desvio", label: "Desvio de rota", icon: "↪️", tone: "warn", ttlMin: 75 },
        { id: "pont_quebrou", label: "Ônibus quebrou / problema mecânico", icon: "🔧", tone: "danger", ttlMin: 90 },
      ],
    },
    {
      id: "conforto",
      title: "🚌 Conforto e Estrutura",
      ttlHint: "Expira em 2h30–4h",
      tags: [
        { id: "conf_limpo", label: "Ônibus limpo", icon: "✨", tone: "good", ttlMin: 180 },
        { id: "conf_sujo", label: "Ônibus sujo", icon: "🧹", tone: "warn", ttlMin: 180 },
        { id: "conf_mau_cheiro", label: "Mau cheiro dentro do ônibus", icon: "💨", tone: "warn", ttlMin: 150 },
        { id: "conf_ar_ok", label: "Ar-condicionado funcionando", icon: "❄️", tone: "good", ttlMin: 180 },
        { id: "conf_ar_quebrado", label: "Ar-condicionado desligado ou quebrado", icon: "🥵", tone: "warn", ttlMin: 240 },
        { id: "conf_goteira", label: "Goteira / entrando água (dias de chuva)", icon: "🌧️", tone: "warn", ttlMin: 180 },
        { id: "conf_validador", label: "Validador / catraca com defeito", icon: "💳", tone: "warn", ttlMin: 240 },
        { id: "conf_elevador_pcd", label: "Elevador PCD com defeito", icon: "♿", tone: "danger", ttlMin: 240 },
      ],
    },
    {
      id: "motorista",
      title: "🧑‍✈️ Motorista",
      ttlHint: "Expira em 60–90 min",
      tags: [
        { id: "mot_educado", label: "Motorista educado", icon: "👍", tone: "good", ttlMin: 75 },
        { id: "mot_maleducado", label: "Motorista mal-educado", icon: "👎", tone: "warn", ttlMin: 75 },
        { id: "mot_acelerando", label: "Motorista acelerando demais / freadas bruscas", icon: "⚠️", tone: "danger", ttlMin: 75 },
        { id: "mot_nao_parou", label: "Motorista não parou no ponto", icon: "🚫", tone: "danger", ttlMin: 75 },
      ],
    },
    {
      id: "seguranca",
      title: "🛡️ Segurança e Convivência",
      ttlHint: "Expira em 35–45 min",
      tags: [
        { id: "seg_tranquila", label: "Viagem tranquila", icon: "🕊️", tone: "good", ttlMin: 40 },
        { id: "seg_confusao", label: "Confusão dentro do ônibus", icon: "🚨", tone: "danger", ttlMin: 40 },
        { id: "seg_furto", label: "Atenção redobrada (risco de furto)", icon: "👀", tone: "danger", ttlMin: 45 },
        { id: "seg_som_alto", label: "Som alto / barulho excessivo", icon: "🔊", tone: "warn", ttlMin: 35 },
      ],
    },
  ];

  const TAG_BY_ID = {};
  REPORT_CATEGORIES.forEach((cat) => {
    cat.tags.forEach((t) => {
      TAG_BY_ID[t.id] = { ...t, category: cat.id, categoryTitle: cat.title };
    });
  });

  function getDeviceHash() {
    try {
      let h = localStorage.getItem(STORAGE_DEVICE_HASH);
      if (!h) {
        h = "mb_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
        localStorage.setItem(STORAGE_DEVICE_HASH, h);
      }
      return h;
    } catch {
      return "mb_anon";
    }
  }

  function getVotedMap() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_VOTED_IDS) || "{}") || {};
    } catch {
      return {};
    }
  }

  function markVotedLocal(reportId, type) {
    try {
      const m = getVotedMap();
      m[`${type}_${reportId}`] = Date.now();
      localStorage.setItem(STORAGE_VOTED_IDS, JSON.stringify(m));
    } catch {
      // ignore
    }
  }

  function hasVotedLocal(reportId, type) {
    return Boolean(getVotedMap()[`${type}_${reportId}`]);
  }

  function getApiBase(isStaticMode) {
    const host = (typeof window !== "undefined" && window.location && window.location.hostname) || "";
    const isLocalHost = host === "127.0.0.1" || host === "localhost";
    if (!isStaticMode && isLocalHost) return { mode: "local_server", base: "./api/v2" };
    const cfg = window.MEUBUSAO_V2_CONFIG || {};
    const remote = String(cfg.apiBaseUrl || "").trim().replace(/\/+$/, "");
    if (remote) return { mode: "cloud", base: `${remote}/v2` };
    if (!isStaticMode) return { mode: "local_server", base: "./api/v2" };
    return { mode: "local_offline", base: "" };
  }

  /* ------------------------------------------------------------------------
     Armazenamento Local Fallback (usado offline ou antes de conectar Cloudflare D1)
     ------------------------------------------------------------------------ */

  function readLocalReports() {
    try {
      const arr = JSON.parse(localStorage.getItem(STORAGE_LOCAL_REPORTS) || "[]");
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function writeLocalReports(arr) {
    try {
      // Mantém últimos 200 registros no histórico local (limpa muito antigos > 14 dias)
      const cutoff = Math.floor(Date.now() / 1000) - 14 * 86400;
      const pruned = arr.filter((r) => Number(r.created_at || 0) >= cutoff).slice(0, 200);
      localStorage.setItem(STORAGE_LOCAL_REPORTS, JSON.stringify(pruned));
    } catch {
      // ignore
    }
  }

  function computeLocalTtl(tagId, avgDurationMin) {
    const meta = TAG_BY_ID[tagId];
    if (!meta) return 45;
    if ((meta.category === "pontualidade" && meta.ttlMin >= 60) || meta.category === "motorista") {
      const d = Number(avgDurationMin || 0);
      if (Number.isFinite(d) && d >= 35) return Math.max(60, Math.min(90, Math.round(d)));
    }
    return meta.ttlMin;
  }

  function localGetReports(cityId, lineCode) {
    const now = Math.floor(Date.now() / 1000);
    const sevenDaysAgo = now - 7 * 86400;
    const all = readLocalReports().filter(
      (r) => r.city_id === cityId && r.line_code === lineCode && Number(r.flags_count || 0) < 5
    );
    const active = all.filter((r) => Number(r.expires_at) > now).sort((a, b) => b.updated_at - a.updated_at);

    const statsMap = new Map();
    all
      .filter((r) => Number(r.created_at) >= sevenDaysAgo)
      .forEach((r) => {
        const prev = statsMap.get(r.tag_id) || {
          tag_id: r.tag_id,
          category: r.category,
          reports_count: 0,
          total_confirmations: 0,
        };
        prev.reports_count += 1;
        prev.total_confirmations += Number(r.confirmations || 1);
        statsMap.set(r.tag_id, prev);
      });

    const stats_7d = Array.from(statsMap.values())
      .sort((a, b) => b.total_confirmations - a.total_confirmations)
      .slice(0, 5);

    return {
      city_id: cityId,
      line_code: lineCode,
      server_now: now,
      source: "local_device",
      active,
      stats_7d,
    };
  }

  function localCreateReports({ city_id, line_code, direction_key, slot_time, vehicle_number, tags, avg_duration_min }) {
    const now = Math.floor(Date.now() / 1000);
    const arr = readLocalReports();
    const processed = [];
    const vehNum = String(vehicle_number || "").replace(/\D/g, "").slice(0, 5);

    tags.forEach((tagId) => {
      const meta = TAG_BY_ID[tagId];
      if (!meta) return;
      const ttlMin = computeLocalTtl(tagId, avg_duration_min);
      const expiresAt = now + ttlMin * 60;

      const existing = arr.find(
        (r) =>
          r.city_id === city_id &&
          r.line_code === line_code &&
          r.tag_id === tagId &&
          (r.slot_time || "") === (slot_time || "") &&
          (r.vehicle_number || "") === vehNum &&
          Number(r.expires_at) > now &&
          Number(r.flags_count || 0) < 5
      );
      if (existing) {
        existing.updated_at = now;
        existing.expires_at = expiresAt;
        if (!hasVotedLocal(existing.id, "confirm")) {
          existing.confirmations = Number(existing.confirmations || 1) + 1;
          markVotedLocal(existing.id, "confirm");
        }
        processed.push({ id: existing.id, tag_id: tagId, vehicle_number: vehNum, action: "renewed" });
      } else {
        const id = Date.now() + Math.floor(Math.random() * 999);
        arr.unshift({
          id,
          city_id,
          line_code,
          direction_key: direction_key || "",
          slot_time: slot_time || "",
          vehicle_number: vehNum,
          tag_id: tagId,
          category: meta.category,
          ttl_min: ttlMin,
          created_at: now,
          updated_at: now,
          expires_at: expiresAt,
          confirmations: 1,
          flags_count: 0,
        });
        markVotedLocal(id, "confirm");
        processed.push({ id, tag_id: tagId, vehicle_number: vehNum, action: "created" });
      }
    });

    writeLocalReports(arr);
    return { ok: true, server_now: now, processed, source: "local_device" };
  }

  function localVoteReport(reportId, voteType) {
    const now = Math.floor(Date.now() / 1000);
    const arr = readLocalReports();
    const item = arr.find((r) => Number(r.id) === Number(reportId) && Number(r.expires_at) > now);
    if (!item) return { ok: false, error: "Alerta já expirou." };
    const already = hasVotedLocal(reportId, voteType);
    if (voteType === "confirm") {
      item.updated_at = now;
      item.expires_at = now + Number(item.ttl_min || 45) * 60;
      if (!already) {
        item.confirmations = Number(item.confirmations || 1) + 1;
        markVotedLocal(reportId, "confirm");
      }
    } else if (!already) {
      item.flags_count = Number(item.flags_count || 0) + 1;
      markVotedLocal(reportId, "flag");
    }
    writeLocalReports(arr);
    return { ok: true, already_voted: already, confirmations: item.confirmations, expires_at: item.expires_at };
  }

  /* ------------------------------------------------------------------------
     API Pública de Reportes (Cache Cliente 30s + Cloudflare D1 + Fallback)
     ------------------------------------------------------------------------ */

  const REPORTS_CLIENT_TTL_MS = 30 * 1000;
  const NEWS_CLIENT_TTL_MS = 15 * 60 * 1000;
  const STATIC_CDN_DATA_BASE = "https://meubusao.app/data";
  const _reportsMemCache = new Map();

  function reportsCacheKey(cityId, lineCode) {
    return `${String(cityId || "bh").toLowerCase()}|${String(lineCode || "").trim().toUpperCase()}`;
  }

  function invalidateReportsCache(cityId, lineCode) {
    if (cityId && lineCode) {
      _reportsMemCache.delete(reportsCacheKey(cityId, lineCode));
    } else {
      _reportsMemCache.clear();
    }
  }

  async function fetchLineReports(cityId, lineCode, isStaticMode, forceRefresh = false) {
    const key = reportsCacheKey(cityId, lineCode);
    const nowMs = Date.now();
    if (!forceRefresh) {
      const cached = _reportsMemCache.get(key);
      if (cached && nowMs - cached.ts < REPORTS_CLIENT_TTL_MS) {
        return cached.data;
      }
    }

    const api = getApiBase(isStaticMode);
    if (api.base) {
      try {
        const res = await fetch(
          `${api.base}/reports?city=${encodeURIComponent(cityId)}&line=${encodeURIComponent(lineCode)}`,
          forceRefresh ? { cache: "no-store" } : undefined
        );
        if (res.ok) {
          const data = await res.json();
          data.source = api.mode;
          _reportsMemCache.set(key, { ts: Date.now(), data });
          return data;
        }
      } catch {
        // fallback offline
      }
    }
    const localData = localGetReports(cityId, lineCode);
    _reportsMemCache.set(key, { ts: Date.now(), data: localData });
    return localData;
  }

  async function submitLineReports(payload, isStaticMode) {
    invalidateReportsCache(payload && payload.city_id, payload && payload.line_code);
    const api = getApiBase(isStaticMode);
    const body = { ...payload, device_hash: getDeviceHash() };
    if (api.base) {
      try {
        const res = await fetch(`${api.base}/reports`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (res.ok) {
          (data.processed || []).forEach((p) => {
            if (p.id) markVotedLocal(p.id, "confirm");
          });
          data.source = api.mode;
          return data;
        }
        return { ok: false, error: data.error || "Erro ao enviar relato." };
      } catch {
        // fallback local offline
      }
    }
    return localCreateReports(body);
  }

  async function voteReport(reportId, voteType, isStaticMode) {
    invalidateReportsCache();
    const api = getApiBase(isStaticMode);
    if (api.base) {
      try {
        const res = await fetch(`${api.base}/reports/${encodeURIComponent(reportId)}/${voteType}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ device_hash: getDeviceHash() }),
        });
        const data = await res.json();
        if (res.ok) {
          markVotedLocal(reportId, voteType);
          return data;
        }
        return { ok: false, error: data.error || "Não foi possível registrar." };
      } catch {
        // fallback local
      }
    }
    return localVoteReport(reportId, voteType);
  }

  function formatAgoAndFreshness(report, serverNow) {
    const now = Number(serverNow || Math.floor(Date.now() / 1000));
    const refTs = Number(report.updated_at || report.created_at || now);
    const expTs = Number(report.expires_at || refTs + Number(report.ttl_min || 45) * 60);
    const elapsedMin = Math.max(0, Math.floor((now - refTs) / 60));
    const remainingSec = Math.max(0, expTs - now);
    const totalSec = Math.max(60, Number(report.ttl_min || 45) * 60);
    const remainingRatio = Math.max(0, Math.min(1, remainingSec / totalSec));

    let agoLabel;
    if (elapsedMin < 1) agoLabel = "agora mesmo";
    else if (elapsedMin < 60) agoLabel = `há ${elapsedMin} min`;
    else {
      const h = Math.floor(elapsedMin / 60);
      const m = elapsedMin % 60;
      agoLabel = m > 0 ? `há ${h}h ${m}min` : `há ${h}h`;
    }

    const remainingMin = Math.max(1, Math.ceil(remainingSec / 60));
    let freshnessClass = "fresh";
    if (remainingRatio < 0.28) freshnessClass = "expiring";
    else if (remainingRatio < 0.55) freshnessClass = "aging";

    return { agoLabel, remainingMin, remainingRatio, freshnessClass };
  }

  /* ------------------------------------------------------------------------
     Multi-Cidades (city_id + Persistência + Fallback BH)
     ------------------------------------------------------------------------ */

  const DEFAULT_BH_CITY = {
    id: "bh",
    name: "Belo Horizonte",
    state: "MG",
    label: "Belo Horizonte (MG)",
    status: "active",
    bundled: true,
    agency: "SUMOB / BHTrans",
    timezone: "America/Sao_Paulo",
    center: [-19.9191, -43.9386],
    official_portal_url: "https://portalsumob.pbh.gov.br/quadrodehorario",
    complaint_label: "Registrar reclamação ou sugestão (PBH / SUMOB)",
    complaint_url: "https://servicos.pbh.gov.br/",
    ombudsman_label: "Ouvidoria PBH (156)",
    ombudsman_url: "https://prefeitura.pbh.gov.br/ouvidoria",
    news_source_name: "PBH / SUMOB / BHTrans",
    news_source_url: "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito",
    has_realtime_gps: true,
    has_explore: true,
  };

  function getSavedCityId() {
    try {
      return localStorage.getItem(STORAGE_CITY_ID) || "";
    } catch {
      return "";
    }
  }

  function saveCityId(cityId) {
    try {
      localStorage.setItem(STORAGE_CITY_ID, cityId);
    } catch {
      // ignore
    }
  }

  async function loadCitiesRegistry(isStaticMode, fetchStaticJSON) {
    try {
      if (isStaticMode) {
        const isNativePackaged =
          location.protocol === "file:" ||
          location.hostname === "appassets.androidplatform.net";
        if (isNativePackaged) {
          const cacheKey = "meubusao_remote_cities_registry_v1";
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 2200);
            const r = await fetch("https://meubusao.app/data/cities.json", {
              signal: ctrl.signal,
              cache: "no-store",
            });
            clearTimeout(timer);
            if (r.ok) {
              const remoteData = await r.json();
              if (remoteData && Array.isArray(remoteData.cities) && remoteData.cities.length > 0) {
                try { localStorage.setItem(cacheKey, JSON.stringify(remoteData)); } catch {}
                return remoteData;
              }
            }
          } catch {
            try {
              const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
              if (cached && Array.isArray(cached.cities) && cached.cities.length > 0) {
                return cached;
              }
            } catch {}
          }
        }
        return await fetchStaticJSON("cities.json");
      }
      const res = await fetch("./api/v2/cities");
      if (res.ok) return await res.json();
    } catch {
      // fallback BH
    }
    return { version: "2.0.0", default_city: "bh", cities: [DEFAULT_BH_CITY] };
  }

  function readCachedNews(cityId) {
    try {
      const raw = localStorage.getItem(`meubusao_v2_news_cache_v1_${cityId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        parsed.ts &&
        Date.now() - parsed.ts < NEWS_CLIENT_TTL_MS &&
        parsed.data &&
        Array.isArray(parsed.data.items) &&
        parsed.data.items.length > 0
      ) {
        return parsed.data;
      }
    } catch {
      // ignore
    }
    return null;
  }

  function writeCachedNews(cityId, data) {
    try {
      if (data && Array.isArray(data.items) && data.items.length > 0) {
        localStorage.setItem(`meubusao_v2_news_cache_v1_${cityId}`, JSON.stringify({ ts: Date.now(), data }));
      }
    } catch {
      // ignore
    }
  }

  async function loadOfficialNews(cityId, isStaticMode, fetchStaticJSON, forceRefresh = false) {
    const cid = String(cityId || "bh").toLowerCase();
    const newsRelPath = cid === "bh" ? "news_bh.json" : `cities/${cid}/news_${cid}.json`;

    // 1. Cache local de 15 min (evita chamadas repetidas ao abrir e fechar o app)
    if (!forceRefresh) {
      const cached = readCachedNews(cid);
      if (cached) return cached;
    }

    const api = getApiBase(isStaticMode);

    // 2. Em produção estática/APK, prioriza o espelho CDN gratuito (poupa ~30-40% das chamadas no Worker)
    if (isStaticMode && !forceRefresh) {
      if (navigator.onLine) {
        try {
          const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
          const timer = ctrl ? setTimeout(() => ctrl.abort(), 3500) : null;
          const cdnRes = await fetch(`${STATIC_CDN_DATA_BASE}/${newsRelPath}`, {
            signal: ctrl ? ctrl.signal : undefined,
          });
          if (timer) clearTimeout(timer);
          if (cdnRes.ok) {
            const cdnData = await cdnRes.json();
            if (cdnData && Array.isArray(cdnData.items) && cdnData.items.length > 0) {
              writeCachedNews(cid, cdnData);
              return cdnData;
            }
          }
        } catch {
          // fallback para Worker ou JSON embutido
        }
      }
    }

    // 3. Atualização manual (forceRefresh) ou servidor local ou fallback do CDN -> chama Worker / servidor
    if (api.base) {
      try {
        const forceParam = forceRefresh ? "&force=1" : "";
        const res = await fetch(`${api.base}/news?city=${encodeURIComponent(cid)}${forceParam}`, {
          cache: forceRefresh ? "no-store" : "default",
        });
        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.items) && data.items.length > 0) {
            writeCachedNews(cid, data);
            return data;
          }
        }
      } catch {
        // fallback para JSON estático embutido / GitHub Pages
      }
    }

    // 4. Fallback offline: arquivo embutido no APK/site ou download sob demanda de cidade
    try {
      const staticData = await fetchStaticJSON(newsRelPath);
      if (staticData && Array.isArray(staticData.items) && staticData.items.length > 0) {
        writeCachedNews(cid, staticData);
        return staticData;
      }
    } catch {
      // ignore
    }

    if (cid === "bh") {
      return {
        city_id: "bh",
        source_name: "PBH / SUMOB / BHTrans",
        source_url: "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito",
        live: false,
        urgent_count: 0,
        items: [],
      };
    }

    return {
      city_id: cid,
      source_name: "Portal Oficial de Mobilidade",
      source_url: "",
      live: false,
      urgent_count: 0,
      items: [],
    };
  }

  window.MEUBUSAO_V2 = {
    ENCOURAGEMENT_MESSAGES,
    REPORT_CATEGORIES,
    TAG_BY_ID,
    DEFAULT_BH_CITY,
    getApiBase,
    getDeviceHash,
    hasVotedLocal,
    fetchLineReports,
    submitLineReports,
    voteReport,
    invalidateReportsCache,
    formatAgoAndFreshness,
    getSavedCityId,
    saveCityId,
    loadCitiesRegistry,
    loadOfficialNews,
  };
})();
