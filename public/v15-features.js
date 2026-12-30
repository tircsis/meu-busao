/* ==========================================================================
   Meu Busão v1.5.0 — Módulo de Recursos Avançados:
   1. Calendário automático de feriados nacionais e municipais de Belo Horizonte
   2. Atualização silenciosa dos horários (GitHub Pages -> Cache Storage -> fallback offline)
   3. Motor espacial "Como Chegar" (Origem GPS -> Destino: Direto + 1 Baldeação)
   4. "Linhas perto de mim" (GPS sob demanda — raio de 300 m / 500 m)
   5. "Explore BH de Ônibus" (18 pontos turísticos + 50 bares e restaurantes)
   6. Compartilhar horário no WhatsApp (1 toque)
   ========================================================================== */

(function () {
  "use strict";

  const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=br.com.meubusao.bh";
  const REMOTE_DATA_BASE = "https://meubusao.app/data";
  const LIVE_CACHE_NAME = "meubusao-live-data-v1";
  const STORAGE_LIVE_META = "meubusao_live_sync_meta_v1";

  /* ------------------------------------------------------------------------
     1. Calendário Automático de Feriados Nacionais e de Belo Horizonte (MG)
     ------------------------------------------------------------------------ */

  function computeEasterDate(year) {
    // Algoritmo de Meeus/Jones/Butcher (calendário gregoriano)
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=Março, 4=Abril
    const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(Date.UTC(year, month - 1, day));
  }

  function addDaysUTC(dateUtc, deltaDays) {
    const dt = new Date(dateUtc.getTime());
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    return dt;
  }

  function mmddUTC(dt) {
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const d = String(dt.getUTCDate()).padStart(2, "0");
    return `${m}-${d}`;
  }

  function getNationalHolidayMap(year) {
    const map = {
      "01-01": "Confraternização Universal",
      "04-21": "Tiradentes",
      "05-01": "Dia do Trabalho",
      "09-07": "Independência do Brasil",
      "10-12": "Nossa Senhora Aparecida",
      "11-02": "Finados",
      "11-15": "Proclamação da República",
      "11-20": "Dia da Consciência Negra",
      "12-25": "Natal",
    };

    const easter = computeEasterDate(year);
    map[mmddUTC(addDaysUTC(easter, -47))] = "Carnaval";
    map[mmddUTC(addDaysUTC(easter, -2))] = "Sexta-Feira Santa";
    map[mmddUTC(easter)] = "Páscoa";
    map[mmddUTC(addDaysUTC(easter, 60))] = "Corpus Christi";
    return map;
  }

  function getBHHolidayMap(year) {
    const map = getNationalHolidayMap(year);
    map["08-15"] = "Assunção de Nossa Senhora (Feriado em BH)";
    map["12-08"] = "Imaculada Conceição (Feriado em BH)";
    return map;
  }

  function getCityHolidayMap(year, cityObj) {
    if (!cityObj || !cityObj.id || cityObj.id === "bh") {
      return getBHHolidayMap(year);
    }
    const map = getNationalHolidayMap(year);
    const mun = Array.isArray(cityObj.municipal_holidays) ? cityObj.municipal_holidays : [];
    for (let i = 0; i < mun.length; i++) {
      const h = mun[i];
      if (h && h.mmdd && h.name) {
        map[String(h.mmdd).trim()] = String(h.name).trim();
      }
    }
    return map;
  }

  function getBHHolidayForDateParts(year, month, day) {
    const key = `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const map = getBHHolidayMap(year);
    return map[key] || null;
  }

  function getCityHolidayForDateParts(year, month, day, cityObj) {
    const key = `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const map = getCityHolidayMap(year, cityObj);
    return map[key] || null;
  }

  window.MEUBUSAO_HOLIDAYS = {
    getBHHolidayForDateParts,
    getBHHolidayMap,
    getCityHolidayForDateParts,
    getCityHolidayMap,
  };

  /* ------------------------------------------------------------------------
     2. Atualização Silenciosa de Dados (GitHub Pages -> Cache API -> Offline)
     ------------------------------------------------------------------------ */

  const liveSyncState = {
    checked: false,
    usingRemote: false,
    remoteFeedVersion: null,
    lastCheckedAt: 0,
  };

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_LIVE_META) || "null");
    if (saved && saved.remoteFeedVersion) {
      liveSyncState.remoteFeedVersion = saved.remoteFeedVersion;
      liveSyncState.lastCheckedAt = Number(saved.lastCheckedAt || 0);
      liveSyncState.usingRemote = Boolean(saved.usingRemote);
    }
  } catch {
    // ignore
  }

  function saveLiveSyncMeta() {
    try {
      localStorage.setItem(
        STORAGE_LIVE_META,
        JSON.stringify({
          remoteFeedVersion: liveSyncState.remoteFeedVersion,
          lastCheckedAt: liveSyncState.lastCheckedAt,
          usingRemote: liveSyncState.usingRemote,
        })
      );
    } catch {
      // ignore
    }
  }

  async function fetchWithTimeout(url, timeoutMs = 6000) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await fetch(url, ctrl ? { signal: ctrl.signal, cache: "no-store" } : { cache: "no-store" });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function readFromLiveCache(relPath) {
    if (typeof caches === "undefined") return null;
    try {
      const cache = await caches.open(LIVE_CACHE_NAME);
      const hit = await cache.match(`${REMOTE_DATA_BASE}/${relPath}`);
      if (hit && hit.ok) {
        return await hit.json();
      }
    } catch {
      // ignore
    }
    return null;
  }

  async function writeToLiveCache(relPath, dataObj) {
    if (typeof caches === "undefined") return;
    try {
      const cache = await caches.open(LIVE_CACHE_NAME);
      const resp = new Response(JSON.stringify(dataObj), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
      await cache.put(`${REMOTE_DATA_BASE}/${relPath}`, resp);
    } catch {
      // ignore
    }
  }

  async function fetchStaticWithLiveFallback(relPath) {
    const cleanRel = String(relPath || "").replace(/^\/+/, "");
    // 0. Pacotes de cidades sob demanda (não embutidos no APK Android)
    if (cleanRel.startsWith("cities/")) {
      const cachedCity = await readFromLiveCache(cleanRel);
      if (cachedCity) return cachedCity;
      try {
        const localRes = await fetch(`./data/${cleanRel}`);
        if (localRes.ok) {
          const json = await localRes.json();
          writeToLiveCache(cleanRel, json);
          return json;
        }
      } catch {
        // segue para download remoto (APK Android)
      }
      if (navigator.onLine) {
        const r = await fetchWithTimeout(`${REMOTE_DATA_BASE}/${cleanRel}`, 10000);
        if (r.status === 404) throw new Error("NOT_FOUND");
        if (!r.ok) throw new Error(`HTTP_${r.status}`);
        const json = await r.json();
        writeToLiveCache(cleanRel, json);
        return json;
      }
      throw new Error("OFFLINE_CITY");
    }

    // 0b. Registro de cidades (cities.json): na web usa sempre o arquivo da própria origem;
    //     no APK Android embutido (file:/appassets) o v2-features.js já busca remoto primeiro.
    if (cleanRel === "cities.json") {
      const localRes = await fetch(`./data/${cleanRel}`, { cache: "no-store" });
      if (localRes.status === 404) throw new Error("NOT_FOUND");
      if (!localRes.ok) throw new Error(`HTTP_${localRes.status}`);
      return await localRes.json();
    }

    // 1. Se há base remota mais recente ativa, tenta Cache primeiro, depois remoto, depois local offline
    if (liveSyncState.usingRemote) {
      const cached = await readFromLiveCache(cleanRel);
      if (cached) return cached;
      if (navigator.onLine) {
        try {
          const r = await fetchWithTimeout(`${REMOTE_DATA_BASE}/${cleanRel}`, 6000);
          if (r.ok) {
            const json = await r.json();
            writeToLiveCache(cleanRel, json);
            return json;
          }
        } catch {
          // fallback para pacote local embutido
        }
      }
    }
    // 2. Fallback padrão: pacote local embutido no APK ou servidor estático atual
    const localRes = await fetch(`./data/${cleanRel}`);
    if (localRes.status === 404) throw new Error("NOT_FOUND");
    if (!localRes.ok) throw new Error(`HTTP_${localRes.status}`);
    return await localRes.json();
  }

  async function checkSilentUpdate(localFeedVersion, force = false) {
    if (!navigator.onLine) {
      return { updated: false, reason: "offline" };
    }
    // Evita consultar a cada minuto (respeita intervalo de 4h a menos que forçado)
    const now = Date.now();
    if (!force && now - liveSyncState.lastCheckedAt < 4 * 60 * 60 * 1000) {
      return { updated: false, reason: "recent" };
    }
    try {
      const res = await fetchWithTimeout(`${REMOTE_DATA_BASE}/status.json?t=${now}`, 5500);
      if (!res.ok) return { updated: false, reason: "http" };
      const remoteStatus = await res.json();
      const remoteVer = String((remoteStatus.meta && remoteStatus.meta.feed_version) || "").trim();
      const baseVer = String(liveSyncState.remoteFeedVersion || localFeedVersion || "").trim();

      liveSyncState.lastCheckedAt = now;
      if (remoteVer && (!baseVer || remoteVer > baseVer || force)) {
        // Limpa cache anterior de linhas se mudou a versão do quadro SUMOB
        if (typeof caches !== "undefined" && remoteVer !== liveSyncState.remoteFeedVersion) {
          await caches.delete(LIVE_CACHE_NAME).catch(() => {});
        }
        await writeToLiveCache("status.json", remoteStatus);
        // Pré-baixa em segundo plano os índices principais
        const [linesRes, exploreRes, stopsRes] = await Promise.all([
          fetchWithTimeout(`${REMOTE_DATA_BASE}/lines.json?t=${now}`, 8000).catch(() => null),
          fetchWithTimeout(`${REMOTE_DATA_BASE}/explore_bh.json?t=${now}`, 8000).catch(() => null),
          fetchWithTimeout(`${REMOTE_DATA_BASE}/stops_index.json?t=${now}`, 10000).catch(() => null),
        ]);
        if (linesRes && linesRes.ok) await writeToLiveCache("lines.json", await linesRes.json());
        if (exploreRes && exploreRes.ok) await writeToLiveCache("explore_bh.json", await exploreRes.json());
        if (stopsRes && stopsRes.ok) await writeToLiveCache("stops_index.json", await stopsRes.json());

        liveSyncState.remoteFeedVersion = remoteVer;
        liveSyncState.usingRemote = true;
        saveLiveSyncMeta();
        return { updated: true, feedVersion: remoteVer, status: remoteStatus };
      }
      saveLiveSyncMeta();
      return { updated: false, reason: "up_to_date", feedVersion: baseVer };
    } catch {
      return { updated: false, reason: "network" };
    }
  }

  window.MEUBUSAO_LIVE_SYNC = {
    state: liveSyncState,
    fetchStaticWithLiveFallback,
    checkSilentUpdate,
  };

  /* ------------------------------------------------------------------------
     3. Compartilhamento WhatsApp / Nativo Android (1 toque)
     ------------------------------------------------------------------------ */

  async function shareBusTime({ lineCode, modeLabel, nextTime, myStopName, myStopTime }) {
    const modeTxt = modeLabel && modeLabel !== "Principal" ? ` (${modeLabel})` : "";
    const myStopPart =
      myStopName && myStopTime
        ? ` (passa no ponto ${myStopName} às ${myStopTime})`
        : "";
    const text = `🚌 Próximo ${lineCode}${modeTxt} sai às ${nextTime}${myStopPart} — via Meu Busão: ${PLAY_STORE_URL}`;

    // 1. Ponte nativa Android (abre direto menu de compartilhamento do celular com WhatsApp)
    if (window.MeuBusaoShare && typeof window.MeuBusaoShare.shareText === "function") {
      try {
        window.MeuBusaoShare.shareText(text);
        return true;
      } catch {
        // fallback abaixo
      }
    }
    // 2. Web Share API nativa (mobile browsers)
    if (navigator.share) {
      try {
        await navigator.share({ title: `Meu Busão — Linha ${lineCode}`, text });
        return true;
      } catch {
        // usuário cancelou ou não suportado
      }
    }
    // 3. Fallback direto WhatsApp Web / App
    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
    return true;
  }

  function normalizeBrPhone(raw) {
    let digits = String(raw || "").replace(/\D/g, "");
    if (!digits) return "";
    if ((digits.length === 10 || digits.length === 11) && !digits.startsWith("55")) {
      digits = "55" + digits;
    }
    if (digits.length < 10 || digits.length > 13) {
      return "";
    }
    return digits;
  }

  async function shareTripStatus({ text, phone = "", preferWhatsApp = true } = {}) {
    const cleanText = String(text || "").trim();
    if (!cleanText) return false;
    const normPhone = normalizeBrPhone(phone);

    // Quando há contato de confiança salvo, abre direto a conversa dele no WhatsApp
    if (normPhone) {
      if (window.MeuBusaoShare && typeof window.MeuBusaoShare.openWhatsApp === "function") {
        try {
          window.MeuBusaoShare.openWhatsApp(normPhone, cleanText);
          return true;
        } catch {
          // fallback abaixo
        }
      }
      window.open(`https://wa.me/${normPhone}?text=${encodeURIComponent(cleanText)}`, "_blank", "noopener,noreferrer");
      return true;
    }

    // Sem número específico: usa ponte nativa Android ou WhatsApp / share sheet
    if (window.MeuBusaoShare && typeof window.MeuBusaoShare.shareText === "function") {
      try {
        window.MeuBusaoShare.shareText(cleanText);
        return true;
      } catch {
        // fallback abaixo
      }
    }
    if (!preferWhatsApp && navigator.share) {
      try {
        await navigator.share({ title: "Meu Busão — Estou a caminho", text: cleanText });
        return true;
      } catch {
        // usuário cancelou ou não suportado
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(cleanText)}`, "_blank", "noopener,noreferrer");
    return true;
  }

  function openPlayStore() {
    if (window.MeuBusaoShare && typeof window.MeuBusaoShare.openPlayStore === "function") {
      try {
        window.MeuBusaoShare.openPlayStore();
        return true;
      } catch {
        // fallback abaixo
      }
    }
    window.open(PLAY_STORE_URL, "_blank", "noopener,noreferrer");
    return true;
  }

  window.MEUBUSAO_SHARE = {
    shareBusTime,
    shareTripStatus,
    openPlayStore,
    normalizeBrPhone,
    PLAY_STORE_URL,
  };

  /* ------------------------------------------------------------------------
     4. Utilitários Geográficos + Motor "Perto de Mim" & "Como Chegar"
     ------------------------------------------------------------------------ */

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  }

  function walkMinutes(meters) {
    return Math.max(1, Math.round(meters / 75));
  }

  function requestUserLocation() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("Geolocalização não suportada neste dispositivo."));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          resolve({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy || 0),
          });
        },
        (err) => {
          if (err && err.code === 1) {
            reject(new Error("Permissão de localização negada. Ative o GPS para usar este recurso."));
          } else if (err && err.code === 3) {
            reject(new Error("Tempo esgotado ao buscar o sinal de GPS. Tente novamente."));
          } else {
            reject(new Error("Não foi possível obter sua localização GPS agora."));
          }
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
    });
  }

  /**
   * Encontra todas as paradas e linhas num raio (padrão 300 m) da coordenada (lat, lon).
   */
  function findNearbyStopsAndLines(stopsIndex, lat, lon, radiusM = 300) {
    if (!stopsIndex || !Array.isArray(stopsIndex.s)) return { stops: [], lines: [] };
    const dirs = stopsIndex.d || [];
    const stopsOut = [];
    const linesMap = new Map();

    // Filtro rápido por caixa (~0.005 grau ~ 550m)
    const latMargin = (radiusM / 111000) * 1.15;
    const lonMargin = (radiusM / 104000) * 1.15;

    for (let i = 0; i < stopsIndex.s.length; i++) {
      const s = stopsIndex.s[i];
      const slat = s[0];
      const slon = s[1];
      if (Math.abs(slat - lat) > latMargin || Math.abs(slon - lon) > lonMargin) continue;
      const dist = haversineMeters(lat, lon, slat, slon);
      if (dist > radiusM) continue;

      const distInt = Math.round(dist);
      const visits = s[3] || [];
      const stopLines = [];
      const seenCodes = new Set();

      for (let j = 0; j < visits.length; j++) {
        const d = dirs[visits[j][0]];
        if (!d) continue;
        const code = d[0];
        if (!seenCodes.has(code)) {
          seenCodes.add(code);
          stopLines.push({
            short_name: code,
            long_name: d[1],
            color: d[9],
            is_suplementar: d[10],
            is_metropolitano: String(code).startsWith("rmbh:") || d[9] === "B91C1C" ? 1 : 0,
          });
        }
        const prev = linesMap.get(code);
        if (!prev || distInt < prev.dist_m) {
          linesMap.set(code, {
            short_name: code,
            long_name: d[1],
            color: d[9],
            is_suplementar: d[10],
            is_metropolitano: String(code).startsWith("rmbh:") || d[9] === "B91C1C" ? 1 : 0,
            stop_name: s[2],
            dist_m: distInt,
            walk_min: walkMinutes(distInt),
          });
        }
      }

      if (stopLines.length > 0) {
        stopsOut.push({
          stop_name: s[2],
          lat: slat,
          lon: slon,
          dist_m: distInt,
          walk_min: walkMinutes(distInt),
          lines: stopLines,
        });
      }
    }

    stopsOut.sort((a, b) => a.dist_m - b.dist_m);
    const linesOut = Array.from(linesMap.values()).sort((a, b) => a.dist_m - b.dist_m);
    const maxStops = radiusM >= 750 ? 18 : 12;
    return { stops: stopsOut.slice(0, maxStops), lines: linesOut };
  }

  /**
   * Planejador de Rotas de Ônibus em BH (Origem -> Destino):
   * 1) Tenta primeiro em raio curto (500 m) e expande automaticamente até 1 km (1000 m)
   *    caso não encontre linhas diretas ou suficientes, garantindo rotas mesmo em bairros mais afastados.
   * 2) Se houver poucas opções diretas, calcula rotas com 1 baldeação (2 ônibus via paradas/estações compartilhadas).
   */
  function planBusRoutes(stopsIndex, origin, dest) {
    if (!stopsIndex || !Array.isArray(stopsIndex.s)) {
      return { direct: [], transfers: [], originRadius: 0, destRadius: 0 };
    }
    const dirs = stopsIndex.d || [];
    const stops = stopsIndex.s;

    function collectNearbyDirVisits(lat, lon, maxDist) {
      // dirIdx -> { stopIdx, stopName, lat, lon, seq, off, dist }
      const best = new Map();
      const latM = (maxDist / 111000) * 1.15;
      const lonM = (maxDist / 104000) * 1.15;

      for (let i = 0; i < stops.length; i++) {
        const s = stops[i];
        if (Math.abs(s[0] - lat) > latM || Math.abs(s[1] - lon) > lonM) continue;
        const dist = haversineMeters(lat, lon, s[0], s[1]);
        if (dist > maxDist) continue;

        const visits = s[3] || [];
        for (let j = 0; j < visits.length; j++) {
          const [didx, seq, off] = visits[j];
          const prev = best.get(didx);
          if (!prev || dist < prev.dist) {
            best.set(didx, {
              stopIdx: i,
              stopName: s[2],
              lat: s[0],
              lon: s[1],
              seq,
              off,
              dist: Math.round(dist),
            });
          }
        }
      }
      return best;
    }

    function computeRoutesForMaps(origMap, destMap, maxTransferWalkM, topCap) {
      // 1. ROTAS DIRETAS (1 ônibus)
      const directByLine = new Map();
      for (const [didx, ov] of origMap.entries()) {
        const dv = destMap.get(didx);
        if (!dv) continue;
        if (dv.seq <= ov.seq) continue;

        const d = dirs[didx];
        if (!d) continue;
        const shortName = d[0];
        const busMin = Math.max(2, dv.off - ov.off);
        const walkOrigMin = walkMinutes(ov.dist);
        const walkDestMin = walkMinutes(dv.dist);
        const totalMin = walkOrigMin + busMin + walkDestMin;
        const stopsBetween = dv.seq - ov.seq;
        const score = totalMin + (ov.dist + dv.dist) / 140 - (d[9] === "BED000" ? 2 : 0);

        const candidate = {
          type: "direct",
          short_name: shortName,
          long_name: d[1],
          direction_key: d[2],
          direction_name: d[3],
          mode_label: d[4],
          service_mode: d[5],
          color: d[9],
          is_suplementar: d[10],
          is_metropolitano: String(shortName).startsWith("rmbh:") || d[9] === "B91C1C" ? 1 : 0,
          board_stop: ov.stopName,
          board_dist_m: ov.dist,
          board_walk_min: walkOrigMin,
          board_seq: ov.seq,
          alight_stop: dv.stopName,
          alight_dist_m: dv.dist,
          alight_walk_min: walkDestMin,
          alight_seq: dv.seq,
          bus_min: busMin,
          total_min: totalMin,
          stops_between: stopsBetween,
          score,
        };

        const prev = directByLine.get(shortName);
        if (!prev || candidate.score < prev.score) {
          directByLine.set(shortName, candidate);
        }
      }

      const direct = Array.from(directByLine.values())
        .sort((a, b) => a.score - b.score)
        .slice(0, 12);

      // 2. ROTAS COM 1 BALDEAÇÃO (quando há menos de 3 diretas)
      const transfers = [];
      if (direct.length < 3 && origMap.size > 0 && destMap.size > 0) {
        const topOrig = Array.from(origMap.entries())
          .sort((a, b) => a[1].dist - b[1].dist)
          .slice(0, topCap);
        const topDest = Array.from(destMap.entries())
          .sort((a, b) => a[1].dist - b[1].dist)
          .slice(0, topCap);

        const origSet = new Map(topOrig);
        const destSet = new Map(topDest);

        const CELL_SIZE = 0.0025;
        const cellKey = (lat, lon) => `${Math.floor(lat / CELL_SIZE)},${Math.floor(lon / CELL_SIZE)}`;
        const gridA = new Map();
        const stopsB = [];

        for (let i = 0; i < stops.length; i++) {
          const s = stops[i];
          const visits = s[3];
          if (!visits || visits.length === 0) continue;

          let legAOptions = null;
          let legBOptions = null;

          for (let j = 0; j < visits.length; j++) {
            const [didx, seq, off] = visits[j];
            const ov = origSet.get(didx);
            if (ov && seq > ov.seq) {
              if (!legAOptions) legAOptions = [];
              legAOptions.push({ didx, ov, seq, off });
            }
            const dv = destSet.get(didx);
            if (dv && seq < dv.seq) {
              if (!legBOptions) legBOptions = [];
              legBOptions.push({ didx, dv, seq, off });
            }
          }

          if (legAOptions) {
            const ck = cellKey(s[0], s[1]);
            let bucket = gridA.get(ck);
            if (!bucket) {
              bucket = [];
              gridA.set(ck, bucket);
            }
            bucket.push({ stopIdx: i, lat: s[0], lon: s[1], stopName: s[2], legAOptions });
          }
          if (legBOptions) {
            stopsB.push({ stopIdx: i, lat: s[0], lon: s[1], stopName: s[2], legBOptions });
          }
        }

        const transferCandidates = new Map();

        for (let bi = 0; bi < stopsB.length; bi++) {
          const sb = stopsB[bi];
          const cx = Math.floor(sb.lat / CELL_SIZE);
          const cy = Math.floor(sb.lon / CELL_SIZE);

          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              const bucket = gridA.get(`${cx + dx},${cy + dy}`);
              if (!bucket) continue;

              for (let ai = 0; ai < bucket.length; ai++) {
                const sa = bucket[ai];
                const xferDist =
                  sa.stopIdx === sb.stopIdx ? 0 : Math.round(haversineMeters(sa.lat, sa.lon, sb.lat, sb.lon));
                if (xferDist > maxTransferWalkM) continue;

                const isStation = /esta[cç][aã]o|terminal|pra[cç]a sete|centro|afonso pena|amazonas/i.test(
                  `${sa.stopName} ${sb.stopName}`
                );
                const xferWalkMin = xferDist > 30 ? walkMinutes(xferDist) : 0;

                for (let a = 0; a < sa.legAOptions.length; a++) {
                  const la = sa.legAOptions[a];
                  const dA = dirs[la.didx];
                  if (directByLine.has(dA[0])) continue;

                  for (let b = 0; b < sb.legBOptions.length; b++) {
                    const lb = sb.legBOptions[b];
                    const dB = dirs[lb.didx];
                    if (dA[0] === dB[0] || directByLine.has(dB[0])) continue;

                    const bus1Min = Math.max(2, la.off - la.ov.off);
                    const bus2Min = Math.max(2, lb.dv.off - lb.off);
                    const walk1 = walkMinutes(la.ov.dist);
                    const walk2 = walkMinutes(lb.dv.dist);
                    const waitMin = isStation ? 6 : 9;
                    const totalMin = walk1 + bus1Min + xferWalkMin + waitMin + bus2Min + walk2;
                    const score =
                      totalMin +
                      (la.ov.dist + lb.dv.dist + xferDist * 2) / 140 -
                      (isStation ? 5 : 0) -
                      (xferDist === 0 ? 3 : 0);

                    const pairKey = `${dA[0]}|${dB[0]}`;
                    const prev = transferCandidates.get(pairKey);
                    if (!prev || score < prev.score) {
                      const transferLabel =
                        sa.stopIdx === sb.stopIdx || sa.stopName === sb.stopName
                          ? sa.stopName
                          : `${sa.stopName} → ${sb.stopName} (${xferDist} m a pé)`;
                      transferCandidates.set(pairKey, {
                        type: "transfer",
                        total_min: totalMin,
                        score,
                        transfer_stop: transferLabel,
                        is_station: isStation,
                        leg1: {
                          short_name: dA[0],
                          long_name: dA[1],
                          direction_key: dA[2],
                          direction_name: dA[3],
                          mode_label: dA[4],
                          color: dA[9],
                          is_suplementar: dA[10],
                          is_metropolitano: String(dA[0]).startsWith("rmbh:") || dA[9] === "B91C1C" ? 1 : 0,
                          board_stop: la.ov.stopName,
                          board_dist_m: la.ov.dist,
                          board_walk_min: walk1,
                          bus_min: bus1Min,
                        },
                        leg2: {
                          short_name: dB[0],
                          long_name: dB[1],
                          direction_key: dB[2],
                          direction_name: dB[3],
                          mode_label: dB[4],
                          color: dB[9],
                          is_suplementar: dB[10],
                          is_metropolitano: String(dB[0]).startsWith("rmbh:") || dB[9] === "B91C1C" ? 1 : 0,
                          alight_stop: lb.dv.stopName,
                          alight_dist_m: lb.dv.dist,
                          alight_walk_min: walk2,
                          bus_min: bus2Min,
                        },
                      });
                    }
                  }
                }
              }
            }
          }
        }

        transfers.push(
          ...Array.from(transferCandidates.values())
            .sort((a, b) => a.score - b.score)
            .slice(0, 6)
        );
      }

      return { direct, transfers };
    }

    // Passo 1: tenta raio curto (500 m) para priorizar caminhadas curtas
    let originRadius = 500;
    let destRadius = 500;
    let origMap = collectNearbyDirVisits(origin.lat, origin.lon, originRadius);
    let destMap = collectNearbyDirVisits(dest.lat, dest.lon, destRadius);
    let result = computeRoutesForMaps(origMap, destMap, 220, 42);

    // Passo 2: se não encontrou nenhuma linha direta (ou poucas opções), expande automaticamente até 1 km (1000 m)
    if (result.direct.length === 0 || (result.direct.length + result.transfers.length < 2)) {
      originRadius = 1000;
      destRadius = 1000;
      origMap = collectNearbyDirVisits(origin.lat, origin.lon, originRadius);
      destMap = collectNearbyDirVisits(dest.lat, dest.lon, destRadius);
      const wide = computeRoutesForMaps(origMap, destMap, 300, 65);
      if (wide.direct.length > result.direct.length || wide.transfers.length > result.transfers.length) {
        result = wide;
      }
    }

    return { direct: result.direct, transfers: result.transfers, originRadius, destRadius };
  }

  const GEO_CACHE_KEY = "meubusao_geo_cache_v1";
  const GEO_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

  function readLocalGeoCache(normKey) {
    try {
      const store = JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || "{}") || {};
      const entry = store[normKey];
      if (entry && entry.ts && Date.now() - entry.ts < GEO_CACHE_TTL_MS && Array.isArray(entry.items)) {
        return entry.items;
      }
    } catch {
      // ignore
    }
    return null;
  }

  function writeLocalGeoCache(normKey, items) {
    try {
      if (!Array.isArray(items) || !items.length) return;
      const store = JSON.parse(localStorage.getItem(GEO_CACHE_KEY) || "{}") || {};
      store[normKey] = { ts: Date.now(), items };
      const keys = Object.keys(store);
      if (keys.length > 80) {
        keys
          .sort((a, b) => (store[a].ts || 0) - (store[b].ts || 0))
          .slice(0, keys.length - 80)
          .forEach((k) => delete store[k]);
      }
      localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(store));
    } catch {
      // ignore
    }
  }

  /**
   * Geocodificação em Belo Horizonte com 3 camadas de cache:
   * 1. Cache local (14 dias) -> 0 ms
   * 2. Proxy compartilhado Cloudflare Edge + D1 (evita limite de 1 req/s do Nominatim)
   * 3. Fallback direto Nominatim OSM
   */
  const CITY_FALLBACK_GEO = {
    bh: { name: "Belo Horizonte", state: "MG", viewbox: "-44.30,-19.55,-43.75,-20.15" },
    rmbh: { name: "Região Metropolitana de Belo Horizonte", state: "MG", viewbox: "-44.45,-19.45,-43.65,-20.20" },
    contagem: { name: "Contagem", state: "MG", viewbox: "-44.18,-19.80,-43.96,-20.02" },
    juizdefora: { name: "Juiz de Fora", state: "MG", viewbox: "-43.48,-21.64,-43.24,-21.86" },
    betim: { name: "Betim", state: "MG", viewbox: "-44.32,-19.86,-44.07,-20.07" },
    montesclaros: { name: "Montes Claros", state: "MG", viewbox: "-43.96,-16.64,-43.76,-16.82" },
    uberaba: { name: "Uberaba", state: "MG", viewbox: "-48.06,-19.65,-47.82,-19.84" },
    governadorvaladares: { name: "Governador Valadares", state: "MG", viewbox: "-42.06,-18.76,-41.84,-18.95" },
    divinopolis: { name: "Divinópolis", state: "MG", viewbox: "-45.00,-20.04,-44.78,-20.24" },
    setelagoas: { name: "Sete Lagoas", state: "MG", viewbox: "-44.36,-19.37,-44.14,-19.56" },
    ipatinga: { name: "Ipatinga", state: "MG", viewbox: "-42.66,-19.37,-42.42,-19.57" },
    poa: { name: "Porto Alegre", state: "RS", viewbox: "-51.32,-29.93,-51.05,-30.26" },
    cwb: { name: "Curitiba", state: "PR", viewbox: "-49.40,-25.33,-49.17,-25.64" },
    rj: { name: "Rio de Janeiro", state: "RJ", viewbox: "-43.80,-22.74,-43.09,-23.09" },
  };

  async function geocodeAddressBH(query, cityId = "bh") {
    const q = String(query || "").trim();
    if (q.length < 3) return [];
    const cid = String(cityId || "bh").toLowerCase();
    const normRaw = q
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .slice(0, 80);
    const normKey = cid === "bh" ? normRaw : `${cid}:${normRaw}`;

    const localHit = readLocalGeoCache(normKey);
    if (localHit) return localHit;
    if (!navigator.onLine) return [];

    // Camada 2: Proxy compartilhado Cloudflare Workers + D1
    const cloudBase = String((window.MEUBUSAO_V2_CONFIG && window.MEUBUSAO_V2_CONFIG.apiBaseUrl) || "")
      .trim()
      .replace(/\/+$/, "");
    if (cloudBase) {
      try {
        const edgeRes = await fetchWithTimeout(
          `${cloudBase}/v2/geocode?city=${encodeURIComponent(cid)}&q=${encodeURIComponent(q)}`,
          4000
        );
        if (edgeRes.ok) {
          const data = await edgeRes.json();
          if (data && Array.isArray(data.items) && data.items.length > 0) {
            writeLocalGeoCache(normKey, data.items);
            return data.items;
          }
        }
      } catch {
        // segue para fallback direto Nominatim
      }
    }

    // Camada 3: Fallback direto Nominatim OSM
    const geo = CITY_FALLBACK_GEO[cid] || CITY_FALLBACK_GEO.bh;
    try {
      const url =
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=br` +
        `&viewbox=${geo.viewbox}&bounded=1&q=${encodeURIComponent(q + ", " + geo.name + ", " + (geo.state || "MG"))}`;
      const res = await fetchWithTimeout(url, 4500);
      if (!res.ok) return [];
      const arr = await res.json();
      if (!Array.isArray(arr)) return [];
      const mapped = arr
        .map((item) => ({
          label: (item.display_name || "").split(",").slice(0, 3).join(", "),
          sub: `Endereço em ${geo.name}`,
          lat: parseFloat(item.lat),
          lon: parseFloat(item.lon),
          kind: "address",
        }))
        .filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
      writeLocalGeoCache(normKey, mapped);
      return mapped;
    } catch {
      return [];
    }
  }

  window.MEUBUSAO_GEO = {
    haversineMeters,
    walkMinutes,
    requestUserLocation,
    findNearbyStopsAndLines,
    planBusRoutes,
    geocodeAddressBH,
  };
})();
