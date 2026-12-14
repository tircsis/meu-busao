/* ==========================================================================
   Meu Busão — Aplicação Mobile-First (SUMOB / BHTrans)
   ========================================================================== */

(function () {
  "use strict";

  const STORAGE_FAVS = "meubusao_favorites_v1";
  const STORAGE_RECENT = "meubusao_recent_v1";
  const STORAGE_GMAPS_KEY = "meubusao_gmaps_key_v1";

  const state = {
    allLines: [],
    category: "all",
    searchQuery: "",
    favorites: loadJSON(STORAGE_FAVS, []),
    recent: loadJSON(STORAGE_RECENT, []),

    currentView: "browser", // 'browser' | 'line'
    activeTab: "schedule", // 'schedule' | 'itinerary' | 'map'
    activeDay: null, // 'util' | 'sabado' | 'domingo'
    activeDirectionKey: null,
    selectedSlotIndex: null,

    lineData: null, // retorno de /api/lines/:code
    itineraryCache: {}, // direction_key -> retorno de /api/lines/:code/itinerary
    itinMode: "streets", // 'streets' | 'stops'
    itinFilter: "",

    mapMode: "interactive", // 'interactive' | 'gmaps-embed'
    mapLayer: "streets", // 'streets' | 'satellite'
    leafletMap: null,
    leafletLayers: { base: null, routeGroup: null },
    googleMap: null,
    googleOverlays: [],
    googleMapsApiKey: localStorage.getItem(STORAGE_GMAPS_KEY) || "",
    googleMapsLoaded: false,
    googleMapsFailed: false,

    simulatedMinutes: null, // null = tempo real BH
    serverMeta: null,
  };

  // DOM refs
  const $ = (id) => document.getElementById(id);

  const el = {
    btnHome: $("btn-home"),
    clockBox: $("live-clock-box"),
    clockTime: $("clock-time"),
    btnSettings: $("btn-settings"),

    searchInput: $("line-search-input"),
    btnClearSearch: $("btn-clear-search"),
    btnOpenList: $("btn-open-list"),
    searchDropdown: $("search-dropdown"),

    simBanner: $("sim-time-banner"),
    simTimeLabel: $("sim-time-label"),
    btnResetNow: $("btn-reset-now"),

    viewBrowser: $("view-browser"),
    viewLine: $("view-line"),

    quickSection: $("quick-access-section"),
    quickTitle: $("quick-access-title"),
    quickChips: $("quick-access-chips"),
    countAll: $("count-all"),
    linesResultLabel: $("lines-result-label"),
    feedBadgeInline: $("feed-badge-inline"),
    linesList: $("lines-list"),

    btnBackList: $("btn-back-list"),
    btnFavorite: $("btn-favorite"),
    btnSumobOfficial: $("btn-sumob-official"),
    detailLineBadge: $("detail-line-badge"),
    detailLineName: $("detail-line-name"),
    detailLineMeta: $("detail-line-meta"),
    directionTabs: $("direction-tabs"),

    panelSchedule: $("panel-schedule"),
    panelItinerary: $("panel-itinerary"),
    panelMap: $("panel-map"),

    nextBusCard: $("next-bus-card"),
    nextBusStatusLabel: $("next-bus-status-label"),
    nextBusCountdown: $("next-bus-countdown"),
    nextBusTime: $("next-bus-time"),
    nextBusSubinfo: $("next-bus-subinfo"),
    btnJumpCurrent: $("btn-jump-current"),
    intervalProgressWrap: $("interval-progress-wrap"),
    intervalProgressFill: $("interval-progress-fill"),
    nextBusNeighbors: $("next-bus-neighbors"),
    selectedSlotBanner: $("selected-slot-banner"),
    scheduleHeading: $("schedule-heading"),
    scheduleSummaryText: $("schedule-summary-text"),
    scheduleGrid: $("schedule-grid"),

    btnSeeRouteMap: $("btn-see-route-map"),
    itinFilterInput: $("itin-filter-input"),
    itineraryContent: $("itinerary-content"),

    interactiveLayerControls: $("interactive-layer-controls"),
    btnLayerToggle: $("btn-layer-toggle"),
    btnFitRoute: $("btn-fit-route"),
    interactiveMapWrap: $("interactive-map-wrap"),
    routeMap: $("route-map"),
    gmapsEmbedWrap: $("gmaps-embed-wrap"),
    gmapsIframe: $("gmaps-iframe"),
    mapRouteSummary: $("map-route-summary"),
    btnOpenGoogleMaps: $("btn-open-google-maps"),

    settingsModal: $("settings-modal"),
    btnCloseSettings: $("btn-close-settings"),
    settingsFeedInfo: $("settings-feed-info"),
    btnSyncNow: $("btn-sync-now"),
    syncFeedback: $("sync-feedback"),
    simTimeInput: $("sim-time-input"),
    btnApplySim: $("btn-apply-sim"),
    btnClearSim: $("btn-clear-sim"),
    gmapsKeyInput: $("gmaps-key-input"),
    btnSaveGmapsKey: $("btn-save-gmaps-key"),
  };

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore storage quota errors
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatFare(fare) {
    if (fare === null || fare === undefined) return "";
    if (Number(fare) === 0) return "Tarifa Gratuita";
    return "R$ " + Number(fare).toFixed(2).replace(".", ",");
  }

  function formatMinutesHHMM(totalMin) {
    const wrapped = ((totalMin % 1440) + 1440) % 1440;
    const h = Math.floor(wrapped / 60);
    const m = wrapped % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  function formatDurationDiff(diffMin) {
    if (diffMin <= 0) return "Saindo agora!";
    if (diffMin < 60) return `em ${diffMin} min`;
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    return m > 0 ? `em ${h}h ${String(m).padStart(2, "0")}min` : `em ${h}h`;
  }

  function getBHNow() {
    const now = new Date();
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/Sao_Paulo",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(now);

    const map = {};
    for (const p of parts) map[p.type] = p.value;

    const hour = parseInt(map.hour, 10) % 24;
    const minute = parseInt(map.minute, 10);
    const second = parseInt(map.second, 10);
    const weekday = map.weekday; // Mon, Tue, ..., Sat, Sun

    let todayType = "util";
    if (weekday === "Sat") todayType = "sabado";
    else if (weekday === "Sun") todayType = "domingo";

    const realMinutes = hour * 60 + minute;
    const activeMinutes = state.simulatedMinutes !== null ? state.simulatedMinutes : realMinutes;

    return {
      hour: Math.floor(activeMinutes / 60),
      minute: activeMinutes % 60,
      second: state.simulatedMinutes !== null ? 0 : second,
      minutes: activeMinutes,
      realMinutes,
      todayType,
      isSimulated: state.simulatedMinutes !== null,
      hhmm: formatMinutesHHMM(activeMinutes),
    };
  }

  function dayLabel(dayType) {
    if (dayType === "sabado") return "Sábado";
    if (dayType === "domingo") return "Domingo / Feriado";
    return "Dia Útil";
  }

  function formatFeedVersion(ver) {
    if (!ver || ver.length < 8) return "";
    return `${ver.slice(6, 8)}/${ver.slice(4, 6)}/${ver.slice(0, 4)}`;
  }

  /* ------------------------------------------------------------------------
     Clock & Periodic Live Refresh
     ------------------------------------------------------------------------ */

  function updateClockUI() {
    const bh = getBHNow();
    el.clockTime.textContent = bh.hhmm;
    el.clockBox.classList.toggle("simulated", bh.isSimulated);

    if (bh.isSimulated) {
      el.simBanner.classList.remove("hidden");
      el.simTimeLabel.textContent = `${bh.hhmm} (horário de teste)`;
    } else {
      el.simBanner.classList.add("hidden");
    }
  }

  function startLiveTimers() {
    updateClockUI();
    setInterval(() => {
      updateClockUI();
    }, 1000);

    // Atualiza o destaque do horário a cada 15 segundos
    setInterval(() => {
      if (state.currentView === "line" && state.activeTab === "schedule" && state.lineData) {
        renderSchedulePanel(false);
      }
    }, 15000);
  }

  /* ------------------------------------------------------------------------
     API Calls (Modo Híbrido: Servidor Python /api OU Pacote Estático & APK)
     ------------------------------------------------------------------------ */

  function safeLineFilename(shortName) {
    return String(shortName || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "_");
  }

  async function detectDataMode() {
    if (state.staticMode !== undefined) return state.staticMode;
    // No APK Android (appassets) usamos modo estático direto
    if (window.location.hostname === "appassets.androidplatform.net" || window.location.protocol === "file:") {
      state.staticMode = true;
      return true;
    }
    try {
      const res = await fetch("./api/status", { cache: "no-store" });
      if (res.ok) {
        const ct = res.headers.get("content-type") || "";
        if (ct.includes("application/json")) {
          const data = await res.json();
          if (data && data.ready !== undefined) {
            state.staticMode = false;
            state._initialStatus = data;
            return false;
          }
        }
      }
    } catch {
      // fallback para modo estático
    }
    state.staticMode = true;
    return true;
  }

  async function fetchStatus() {
    try {
      const isStatic = await detectDataMode();
      let data = state._initialStatus;
      if (!data) {
        const res = await fetch(isStatic ? "./data/status.json" : "./api/status");
        data = await res.json();
      }
      state.serverMeta = data.meta || {};
      if (!state.googleMapsApiKey && data.google_maps_api_key) {
        state.googleMapsApiKey = data.google_maps_api_key;
      }
      if (isStatic && el.btnSyncNow) {
        el.btnSyncNow.classList.add("hidden");
      }
      const feedDate = formatFeedVersion(state.serverMeta.feed_version);
      if (feedDate) {
        el.feedBadgeInline.textContent = `SUMOB ${feedDate}`;
      }
      updateSettingsModalMeta();
    } catch {
      // silently ignore
    }
  }

  async function fetchAllLines() {
    try {
      const isStatic = await detectDataMode();
      const res = await fetch(isStatic ? "./data/lines.json" : "./api/lines");
      const data = await res.json();
      state.allLines = data.lines || [];
      el.countAll.textContent = String(state.allLines.length);
      renderQuickAccess();
      renderLinesList();
    } catch (err) {
      el.linesList.innerHTML = `<div class="empty-state">Não foi possível carregar as linhas de ônibus. Tente recarregar a página.</div>`;
    }
  }

  async function openLine(shortName, pushHistory = true) {
    const code = String(shortName || "").trim();
    if (!code) return;

    state.currentView = "line";
    state.activeTab = "schedule";
    state.selectedSlotIndex = null;
    state.itinFilter = "";
    el.itinFilterInput.value = "";
    el.searchDropdown.classList.add("hidden");

    el.viewBrowser.classList.add("hidden");
    el.viewLine.classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "instant" });

    el.detailLineBadge.textContent = code;
    el.detailLineName.textContent = "Carregando quadro de horários...";
    el.detailLineMeta.innerHTML = "";
    el.directionTabs.innerHTML = "";
    el.scheduleGrid.innerHTML = `<div class="loading-box">Buscando horários oficiais da SUMOB/BHTrans...</div>`;

    if (pushHistory) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("linha", code);
        window.history.pushState({ linha: code }, "", url.toString());
      } catch {
        // ignore in restricted webviews
      }
    }

    try {
      const isStatic = await detectDataMode();
      const endpoint = isStatic
        ? `./data/lines/${encodeURIComponent(safeLineFilename(code))}.json`
        : `./api/lines/${encodeURIComponent(code)}`;

      let res = await fetch(endpoint);
      if (!res.ok && res.status !== 404) {
        await new Promise((r) => setTimeout(r, 250));
        res = await fetch(endpoint);
      }
      if (res.status === 404) throw new Error("NOT_FOUND");
      if (!res.ok) throw new Error(`HTTP_${res.status}`);
      const data = await res.json();

      state.lineData = data;
      state.itineraryCache = data.itineraries ? { ...data.itineraries } : {};
      const bh = getBHNow();

      // Seleciona primeiro sentido disponível
      state.activeDirectionKey = data.directions.length ? data.directions[0].direction_key : null;

      // Seleciona o tipo de dia de hoje (ou primeiro dia que tiver horários se a linha não rodar hoje)
      const dirSched = state.activeDirectionKey ? data.schedules[state.activeDirectionKey] : null;
      if (dirSched && dirSched[bh.todayType] && dirSched[bh.todayType].length > 0) {
        state.activeDay = bh.todayType;
      } else if (dirSched && dirSched.util.length > 0) {
        state.activeDay = "util";
      } else if (dirSched && dirSched.sabado.length > 0) {
        state.activeDay = "sabado";
      } else {
        state.activeDay = "domingo";
      }

      // Salva nas recentes
      addRecentLine(data.route);

      renderLineHeader();
      setActiveTab("schedule");
      renderSchedulePanel(true);

      // Pré-carrega o itinerário em segundo plano (se modo API)
      if (!isStatic && state.activeDirectionKey) {
        loadItinerary(state.activeDirectionKey);
      }
    } catch (err) {
      el.detailLineName.textContent = `Linha ${code} não encontrada`;
      el.scheduleGrid.innerHTML = `<div class="empty-state">Não encontramos a linha <strong>${escapeHtml(code)}</strong> na base da SUMOB/BHTrans. Tente selecionar pela lista.</div>`;
    }
  }

  async function loadItinerary(directionKey) {
    if (!state.lineData || !directionKey) return null;
    if (state.itineraryCache[directionKey]) {
      return state.itineraryCache[directionKey];
    }
    const isStatic = await detectDataMode();
    if (isStatic) return null;
    const code = state.lineData.route.short_name;
    const res = await fetch(
      `./api/lines/${encodeURIComponent(code)}/itinerary?direction_key=${encodeURIComponent(directionKey)}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    state.itineraryCache[directionKey] = data;
    return data;
  }

  /* ------------------------------------------------------------------------
     Browser View (Search + List + Favorites/Recents)
     ------------------------------------------------------------------------ */

  function showBrowserView(focusSearch = false) {
    state.currentView = "browser";
    el.viewLine.classList.add("hidden");
    el.viewBrowser.classList.remove("hidden");
    el.searchDropdown.classList.add("hidden");

    const url = new URL(window.location.href);
    url.searchParams.delete("linha");
    window.history.replaceState({}, "", url.toString());

    renderQuickAccess();
    renderLinesList();
    if (focusSearch) {
      el.searchInput.focus();
    }
  }

  function addRecentLine(route) {
    const item = {
      short_name: route.short_name,
      long_name: route.long_name,
      is_suplementar: route.is_suplementar,
    };
    state.recent = [item, ...state.recent.filter((r) => r.short_name !== item.short_name)].slice(0, 8);
    saveJSON(STORAGE_RECENT, state.recent);
  }

  function toggleFavorite(shortName) {
    const idx = state.favorites.indexOf(shortName);
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
    } else {
      state.favorites.unshift(shortName);
    }
    saveJSON(STORAGE_FAVS, state.favorites);
    updateFavoriteButton();
    renderQuickAccess();
  }

  function updateFavoriteButton() {
    if (!state.lineData) return;
    const isFav = state.favorites.includes(state.lineData.route.short_name);
    el.btnFavorite.classList.toggle("active", isFav);
    el.btnFavorite.setAttribute("aria-pressed", String(isFav));
  }

  function renderQuickAccess() {
    const byCode = new Map(state.allLines.map((l) => [l.short_name, l]));
    const items = [];
    const seen = new Set();

    for (const code of state.favorites) {
      const l = byCode.get(code);
      if (l && !seen.has(code)) {
        items.push({ ...l, isFav: true });
        seen.add(code);
      }
    }
    for (const rec of state.recent) {
      const l = byCode.get(rec.short_name);
      if (l && !seen.has(l.short_name)) {
        items.push({ ...l, isFav: false });
        seen.add(l.short_name);
      }
    }

    // Se usuário ainda não tem favoritas/recentes, sugere linhas icônicas de BH para acesso imediato
    let isSuggested = false;
    if (items.length === 0 && state.allLines.length > 0) {
      isSuggested = true;
      const popular = ["5102", "51", "63", "8106", "3050", "9211", "S50", "SC01A"];
      for (const code of popular) {
        const l = byCode.get(code);
        if (l) items.push({ ...l, isFav: false });
      }
    }

    if (items.length === 0) {
      el.quickSection.classList.add("hidden");
      return;
    }

    el.quickSection.classList.remove("hidden");
    el.quickTitle.textContent = isSuggested ? "Linhas populares em BH" : "Favoritas & Recentes";
    el.quickChips.innerHTML = items
      .map(
        (l) => `
        <button class="quick-chip" type="button" data-code="${escapeHtml(l.short_name)}">
          ${l.isFav ? '<span class="quick-chip-star">★</span>' : ""}
          <span class="quick-chip-code">${escapeHtml(l.short_name)}</span>
          <span class="quick-chip-name">${escapeHtml(l.long_name)}</span>
        </button>
      `
      )
      .join("");
  }

  function filterLines(query, category) {
    const q = (query || "").trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    let list = state.allLines.filter((l) => {
      if (category === "convencional" && l.is_suplementar) return false;
      if (category === "suplementar" && !l.is_suplementar) return false;
      if (category === "favorites" && !state.favorites.includes(l.short_name)) return false;

      if (tokens.length) {
        const hay = `${l.short_name} ${l.long_name}`.toLowerCase();
        for (const tok of tokens) {
          if (!hay.includes(tok)) return false;
        }
      }
      return true;
    });

    if (q) {
      list = list.slice().sort((a, b) => {
        const sa = a.short_name.toLowerCase();
        const sb = b.short_name.toLowerCase();
        const ra = sa === q ? 0 : sa.startsWith(q) ? 1 : sa.includes(q) ? 2 : 3;
        const rb = sb === q ? 0 : sb.startsWith(q) ? 1 : sb.includes(q) ? 2 : 3;
        return ra - rb;
      });
    }
    return list;
  }

  function renderLinesList() {
    const filtered = filterLines(state.searchQuery, state.category);
    const total = filtered.length;

    if (state.searchQuery) {
      el.linesResultLabel.textContent = `${total} ${total === 1 ? "linha encontrada" : "linhas encontradas"} para "${state.searchQuery}"`;
    } else if (state.category === "favorites") {
      el.linesResultLabel.textContent = `${total} ${total === 1 ? "linha favorita" : "linhas favoritas"}`;
    } else {
      el.linesResultLabel.textContent = `${total} linhas disponíveis — toque para ver horários`;
    }

    if (total === 0) {
      el.linesList.innerHTML =
        state.category === "favorites"
          ? `<div class="empty-state">Você ainda não favoritou nenhuma linha. Abra uma linha e toque na estrela ★ para salvá-la aqui.</div>`
          : `<div class="empty-state">Nenhuma linha encontrada para <strong>"${escapeHtml(state.searchQuery)}"</strong>. Tente outro número ou bairro.</div>`;
      return;
    }

    // Renderiza lista otimizada (até 400 linhas é super leve)
    el.linesList.innerHTML = filtered
      .map((l) => {
        const isFav = state.favorites.includes(l.short_name);
        const typeLabel = l.is_suplementar ? "Suplementar" : "Convencional / MOVE";
        const fareTxt = formatFare(l.fare);
        return `
          <button class="line-row-card" type="button" data-code="${escapeHtml(l.short_name)}" role="listitem">
            <span class="line-pill ${l.is_suplementar ? "suplementar" : ""}">${escapeHtml(l.short_name)}</span>
            <span class="line-row-info">
              <span class="line-row-name">${escapeHtml(l.long_name)}</span>
              <span class="line-row-sub">
                <span>${typeLabel}</span>
                ${fareTxt ? `<span>•</span><span class="line-row-fare">${fareTxt}</span>` : ""}
                ${isFav ? `<span>• ★</span>` : ""}
              </span>
            </span>
            <svg class="line-row-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
          </button>
        `;
      })
      .join("");
  }

  function renderSearchDropdown() {
    const q = state.searchQuery.trim();
    if (state.currentView !== "line" || !q) {
      el.searchDropdown.classList.add("hidden");
      return;
    }
    const matches = filterLines(q, "all").slice(0, 8);
    if (matches.length === 0) {
      el.searchDropdown.innerHTML = `<div class="loading-box">Nenhuma linha encontrada para "${escapeHtml(q)}"</div>`;
      el.searchDropdown.classList.remove("hidden");
      return;
    }
    el.searchDropdown.innerHTML = matches
      .map(
        (l) => `
        <button class="dropdown-item" type="button" data-code="${escapeHtml(l.short_name)}" role="option">
          <span class="line-pill ${l.is_suplementar ? "suplementar" : ""}">${escapeHtml(l.short_name)}</span>
          <span class="line-row-info">
            <span class="line-row-name">${escapeHtml(l.long_name)}</span>
            <span class="line-row-sub">${l.is_suplementar ? "Suplementar" : "Convencional"} ${l.fare ? "• " + formatFare(l.fare) : ""}</span>
          </span>
        </button>
      `
      )
      .join("");
    el.searchDropdown.classList.remove("hidden");
  }

  /* ------------------------------------------------------------------------
     Line Detail View — Header & Directions
     ------------------------------------------------------------------------ */

  function renderLineHeader() {
    const { route, directions } = state.lineData;

    el.detailLineBadge.textContent = route.short_name;
    el.detailLineBadge.classList.toggle("suplementar", Boolean(route.is_suplementar));
    el.detailLineName.textContent = route.long_name;
    el.btnSumobOfficial.href = route.sumob_url || "https://portalsumob.pbh.gov.br/quadrodehorario";

    const pills = [];
    pills.push(`<span class="meta-chip">${route.is_suplementar ? "Suplementar" : "Convencional / MOVE"}</span>`);
    if (route.fare !== null && route.fare !== undefined) {
      pills.push(`<span class="meta-chip fare">${formatFare(route.fare)}</span>`);
    }
    const activeDir = directions.find((d) => d.direction_key === state.activeDirectionKey);
    if (activeDir && activeDir.avg_duration_min > 0) {
      pills.push(`<span class="meta-chip">~${activeDir.avg_duration_min} min de viagem</span>`);
    }
    el.detailLineMeta.innerHTML = pills.join("");

    updateFavoriteButton();

    el.directionTabs.innerHTML = directions
      .map((d) => {
        const isActive = d.direction_key === state.activeDirectionKey;
        const dur = d.avg_duration_min ? `~${d.avg_duration_min} min` : "";
        const stopsTxt = d.stops_count ? `${d.stops_count} paradas` : "";
        const sub = [stopsTxt, dur].filter(Boolean).join(" • ");
        return `
          <button class="dir-tab-btn ${isActive ? "active" : ""}" type="button" data-dir-key="${escapeHtml(d.direction_key)}">
            <span class="dir-tab-title">${escapeHtml(d.direction_name)}</span>
            ${sub ? `<span class="dir-tab-sub">${escapeHtml(sub)}</span>` : ""}
          </button>
        `;
      })
      .join("");
  }

  function setActiveTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll(".main-tab").forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    el.panelSchedule.classList.toggle("hidden", tab !== "schedule");
    el.panelItinerary.classList.toggle("hidden", tab !== "itinerary");
    el.panelMap.classList.toggle("hidden", tab !== "map");

    if (tab === "itinerary") {
      renderItineraryPanel();
    } else if (tab === "map") {
      renderMapPanel();
    }
  }

  /* ------------------------------------------------------------------------
     Schedule Panel — Live Highlight of Current/Next Bus
     ------------------------------------------------------------------------ */

  function renderSchedulePanel(autoScrollToCurrent = false) {
    if (!state.lineData || !state.activeDirectionKey) return;
    const bh = getBHNow();
    const dirObj = state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey);
    const dirSched = state.lineData.schedules[state.activeDirectionKey] || { util: [], sabado: [], domingo: [] };

    // Atualiza botões de tipo de dia
    document.querySelectorAll(".day-btn").forEach((btn) => {
      const d = btn.dataset.day;
      const count = (dirSched[d] || []).length;
      const isToday = d === bh.todayType;
      btn.classList.toggle("active", d === state.activeDay);
      const baseTitle = d === "util" ? "Dia Útil" : d === "sabado" ? "Sábado" : "Dom / Fer.";
      btn.innerHTML = `${baseTitle}${isToday ? '<span class="today-tag">• HOJE</span>' : ""}`;
      btn.title = `${count} partidas`;
    });

    const slots = dirSched[state.activeDay] || [];
    const isViewingToday = state.activeDay === bh.todayType;

    el.scheduleHeading.textContent = `Quadro de Horários — ${dayLabel(state.activeDay)}`;
    el.scheduleSummaryText.textContent =
      slots.length > 0
        ? `${slots.length} partidas • ${dirObj ? dirObj.direction_name : ""}`
        : `Sem viagens programadas para ${dayLabel(state.activeDay)} neste sentido`;

    el.selectedSlotBanner.classList.add("hidden");

    if (slots.length === 0) {
      el.nextBusCard.classList.add("inactive-day");
      el.nextBusStatusLabel.textContent = `SEM OPERAÇÃO (${dayLabel(state.activeDay).toUpperCase()})`;
      el.nextBusCountdown.textContent = "—";
      el.nextBusTime.textContent = "--:--";
      el.nextBusSubinfo.textContent = "Esta linha não possui partidas cadastradas neste dia ou sentido.";
      el.intervalProgressWrap.classList.add("hidden");
      el.nextBusNeighbors.innerHTML = "";
      el.btnJumpCurrent.classList.add("hidden");
      el.scheduleGrid.innerHTML = `<div class="empty-state">Nenhuma partida programada para <strong>${dayLabel(state.activeDay)}</strong> neste ponto de controle. Experimente alternar o dia ou o sentido acima.</div>`;
      return;
    }

    // Encontrar o horário atual/próximo em relação a bh.minutes
    // Atenção: horários GTFS após meia-noite podem vir como >= 1440 (ex: 24:15 = 1455)
    let nextIdx = slots.findIndex((s) => s.minutes >= bh.minutes);
    let wrapsTomorrow = false;
    if (nextIdx === -1) {
      nextIdx = 0;
      wrapsTomorrow = true;
    }

    const nextSlot = slots[nextIdx];
    const prevSlot = nextIdx > 0 ? slots[nextIdx - 1] : null;
    const afterSlot = nextIdx + 1 < slots.length ? slots[nextIdx + 1] : null;

    let diffMin = wrapsTomorrow ? (1440 - bh.minutes) + nextSlot.minutes : nextSlot.minutes - bh.minutes;

    // Atualiza o Card Principal de Destaque
    el.nextBusCard.classList.toggle("inactive-day", !isViewingToday);
    el.btnJumpCurrent.classList.remove("hidden");

    if (isViewingToday) {
      if (wrapsTomorrow) {
        el.nextBusStatusLabel.textContent = "PRÓXIMA SAÍDA (AMANHÃ CEDO)";
        el.nextBusCountdown.textContent = formatDurationDiff(diffMin);
      } else if (diffMin === 0) {
        el.nextBusStatusLabel.textContent = "HORÁRIO EXATO AGORA";
        el.nextBusCountdown.textContent = "Saindo agora!";
      } else {
        el.nextBusStatusLabel.textContent = bh.isSimulated ? "PRÓXIMA SAÍDA (SIMULADO)" : "PRÓXIMA SAÍDA AGORA";
        el.nextBusCountdown.textContent = `Sai ${formatDurationDiff(diffMin)}`;
      }
    } else {
      el.nextBusStatusLabel.textContent = `PRÓXIMO HORÁRIO ÀS ${bh.hhmm} (${dayLabel(state.activeDay).toUpperCase()})`;
      el.nextBusCountdown.textContent = wrapsTomorrow ? "Primeiro do dia" : formatDurationDiff(diffMin);
    }

    el.nextBusTime.textContent = nextSlot.time;
    const arrivalEst =
      nextSlot.duration && nextSlot.duration > 0
        ? ` • Chegada est. ${formatMinutesHHMM(nextSlot.minutes + nextSlot.duration)} (~${nextSlot.duration} min)`
        : dirObj && dirObj.avg_duration_min
          ? ` • Viagem média ~${dirObj.avg_duration_min} min`
          : "";
    el.nextBusSubinfo.textContent = `${dirObj ? dirObj.direction_name : ""}${arrivalEst}`;

    // Barra de progresso do intervalo entre anterior e próximo
    if (prevSlot && !wrapsTomorrow && nextSlot.minutes > prevSlot.minutes) {
      const span = nextSlot.minutes - prevSlot.minutes;
      const elapsed = Math.max(0, Math.min(span, bh.minutes - prevSlot.minutes));
      const pct = Math.round((elapsed / span) * 100);
      el.intervalProgressWrap.classList.remove("hidden");
      el.intervalProgressFill.style.width = `${pct}%`;
    } else {
      el.intervalProgressWrap.classList.add("hidden");
    }

    // Vizinhos (anterior e depois)
    const prevHtml = prevSlot
      ? `<span class="neighbor-item">Anterior: <strong>${prevSlot.time}</strong> (${bh.minutes - prevSlot.minutes} min atrás)</span>`
      : `<span class="neighbor-item">Primeira saída do dia</span>`;
    const afterHtml = afterSlot
      ? `<span class="neighbor-item">Depois: <strong>${afterSlot.time}</strong></span>`
      : `<span class="neighbor-item">Última saída do dia</span>`;
    el.nextBusNeighbors.innerHTML = `${prevHtml}${afterHtml}`;

    // Agrupar grade por hora (00h..23h)
    const groups = new Map();
    slots.forEach((slot, idx) => {
      const hourNum = Math.floor(slot.minutes / 60) % 24;
      const hourKey = String(hourNum).padStart(2, "0");
      if (!groups.has(hourKey)) groups.set(hourKey, []);
      groups.get(hourKey).push({ slot, idx });
    });

    const gridParts = [];
    for (const [hourKey, items] of groups.entries()) {
      const hasCurrent = items.some((it) => it.idx === nextIdx);
      const buttonsHtml = items
        .map(({ slot, idx }) => {
          const isCurrent = idx === nextIdx;
          const isNextAfter = idx === nextIdx + 1 && !wrapsTomorrow;
          const isPast = !wrapsTomorrow && idx < nextIdx;
          const isSelected = idx === state.selectedSlotIndex;
          const badge = isCurrent ? (diffMin === 0 ? "AGORA" : "PRÓXIMO") : "";
          const classes = [
            "time-slot",
            isPast ? "past" : "",
            isCurrent ? "current-highlight" : "",
            isNextAfter ? "next-after" : "",
            isSelected ? "selected-slot" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return `<button class="${classes}" type="button" data-slot-idx="${idx}" ${isCurrent ? `id="current-time-slot" data-badge="${badge}"` : ""}>${slot.time}</button>`;
        })
        .join("");

      gridParts.push(`
        <div class="hour-group ${hasCurrent ? "has-current" : ""}">
          <div class="hour-label">${hourKey}h</div>
          <div class="hour-slots">${buttonsHtml}</div>
        </div>
      `);
    }

    el.scheduleGrid.innerHTML = gridParts.join("");

    if (autoScrollToCurrent) {
      // Mantém o card "Próxima Saída Agora" visível no topo sem rolar de forma brusca;
      // o usuário pode clicar em "Ver na grade ↓" para pular direto para a hora na tabela.
    }
  }

  function showSelectedSlotDetails(idx) {
    if (!state.lineData || !state.activeDirectionKey) return;
    const slots = state.lineData.schedules[state.activeDirectionKey][state.activeDay] || [];
    const slot = slots[idx];
    if (!slot) return;

    state.selectedSlotIndex = idx;
    const dirObj = state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey);
    const dur = slot.duration || (dirObj ? dirObj.avg_duration_min : 0);
    const arrivalStr = dur > 0 ? ` • Chegada prevista às <strong>${formatMinutesHHMM(slot.minutes + dur)}</strong> (~${dur} min)` : "";
    const subStr = slot.subline ? ` • Sublinha ${escapeHtml(slot.subline)}` : "";

    el.selectedSlotBanner.innerHTML = `
      <span>Saída <strong>${slot.time}</strong>${arrivalStr}${subStr}</span>
      <button type="button" id="btn-close-slot-banner" class="clear-btn" aria-label="Fechar">✕</button>
    `;
    el.selectedSlotBanner.classList.remove("hidden");

    document.querySelectorAll(".time-slot.selected-slot").forEach((b) => b.classList.remove("selected-slot"));
    const btn = el.scheduleGrid.querySelector(`[data-slot-idx="${idx}"]`);
    if (btn) btn.classList.add("selected-slot");

    const closeBtn = $("btn-close-slot-banner");
    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        state.selectedSlotIndex = null;
        el.selectedSlotBanner.classList.add("hidden");
        if (btn) btn.classList.remove("selected-slot");
      });
    }
  }

  /* ------------------------------------------------------------------------
     Itinerary Panel (Streets & Stops)
     ------------------------------------------------------------------------ */

  async function renderItineraryPanel() {
    if (!state.activeDirectionKey) return;
    el.itineraryContent.innerHTML = `<div class="loading-box">Carregando itinerário oficial...</div>`;

    const data = await loadItinerary(state.activeDirectionKey);
    if (!data) {
      el.itineraryContent.innerHTML = `<div class="empty-state">Itinerário não disponível para este sentido.</div>`;
      return;
    }

    const q = state.itinFilter.trim().toLowerCase();

    if (state.itinMode === "streets") {
      const streets = (data.streets || []).filter((s) => !q || s.toLowerCase().includes(q));
      if (streets.length === 0) {
        el.itineraryContent.innerHTML = `<div class="empty-state">Nenhuma rua encontrada para "${escapeHtml(state.itinFilter)}".</div>`;
        return;
      }

      const html = streets
        .map((street, i) => {
          const isFirst = i === 0 && !q;
          const isLast = i === streets.length - 1 && !q;
          // Encontrar primeira parada nesta rua para focar no mapa ao clicar
          const matchStop = (data.stops || []).find((st) => st.street_name.toLowerCase() === street.toLowerCase());
          const latAttr = matchStop ? `data-lat="${matchStop.lat}" data-lon="${matchStop.lon}" data-stop-name="${escapeHtml(matchStop.stop_name)}"` : "";
          const badge = isFirst ? "Ponto inicial" : isLast ? "Ponto final" : `Via ${i + 1}`;
          return `
            <li class="timeline-item ${isFirst ? "is-first" : ""} ${isLast ? "is-last" : ""}">
              <span class="timeline-dot"></span>
              <button class="timeline-btn" type="button" ${latAttr}>
                <span>
                  <span class="timeline-title">${escapeHtml(street)}</span>
                  <span class="timeline-sub">${badge} • toque para ver no mapa</span>
                </span>
                ${matchStop ? `<span class="timeline-offset">+${matchStop.time_offset_min} min</span>` : ""}
              </button>
            </li>
          `;
        })
        .join("");

      el.itineraryContent.innerHTML = `<ol class="timeline-list">${html}</ol>`;
    } else {
      const stops = (data.stops || []).filter(
        (s) => !q || s.stop_name.toLowerCase().includes(q) || s.street_name.toLowerCase().includes(q)
      );
      if (stops.length === 0) {
        el.itineraryContent.innerHTML = `<div class="empty-state">Nenhum ponto de parada encontrado para "${escapeHtml(state.itinFilter)}".</div>`;
        return;
      }

      const html = stops
        .map((st, i) => {
          const isFirst = st.seq === 1;
          const isLast = st.seq === data.stops.length;
          return `
            <li class="timeline-item ${isFirst ? "is-first" : ""} ${isLast ? "is-last" : ""}">
              <span class="timeline-dot"></span>
              <button class="timeline-btn" type="button" data-lat="${st.lat}" data-lon="${st.lon}" data-stop-name="${escapeHtml(st.stop_name)}">
                <span>
                  <span class="timeline-title">${escapeHtml(st.stop_name)}</span>
                  <span class="timeline-sub">Parada #${st.seq}${isFirst ? " • Partida" : isLast ? " • Ponto final" : ""}</span>
                </span>
                <span class="timeline-offset">+${st.time_offset_min} min</span>
              </button>
            </li>
          `;
        })
        .join("");

      el.itineraryContent.innerHTML = `<ol class="timeline-list">${html}</ol>`;
    }
  }

  /* ------------------------------------------------------------------------
     Map Panel (Interactive Route + Google Maps JS API / Embed / Deep Link)
     ------------------------------------------------------------------------ */

  async function renderMapPanel(focusPoint = null) {
    if (!state.activeDirectionKey) return;
    const data = await loadItinerary(state.activeDirectionKey);
    if (!data) return;

    // Atualiza resumo e link oficial do Google Maps Directions
    const gmaps = data.google_maps || {};
    el.btnOpenGoogleMaps.href = gmaps.directions_url || "https://www.google.com/maps";

    const firstStop = data.stops && data.stops[0] ? data.stops[0].stop_name : "Início";
    const lastStop = data.stops && data.stops.length ? data.stops[data.stops.length - 1].stop_name : "Fim";
    el.mapRouteSummary.innerHTML = `
      <span><strong>Origem:</strong> ${escapeHtml(firstStop)}</span>
      <span><strong>Destino:</strong> ${escapeHtml(lastStop)}</span>
      <span><strong>Paradas:</strong> ${data.stops ? data.stops.length : 0}</span>
    `;

    // Atualiza embed do Google Maps
    if (gmaps.embed_url) {
      if (el.gmapsIframe.dataset.loadedUrl !== gmaps.embed_url) {
        el.gmapsIframe.src = gmaps.embed_url;
        el.gmapsIframe.dataset.loadedUrl = gmaps.embed_url;
      }
    }

    // Alterna visibilidade entre modo Trajeto Interativo e Google Maps Embed
    const isInteractive = state.mapMode === "interactive";
    el.interactiveMapWrap.classList.toggle("hidden", !isInteractive);
    el.gmapsEmbedWrap.classList.toggle("hidden", isInteractive);
    el.interactiveLayerControls.classList.toggle("hidden", !isInteractive);

    document.querySelectorAll(".map-mode-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.mapMode === state.mapMode);
    });

    if (!isInteractive) return;

    // Se houver Google Maps API Key configurada, tenta usar o Google Maps JS SDK nativo
    if (state.googleMapsApiKey && !state.googleMapsFailed) {
      const ok = await ensureGoogleMapsSDK(state.googleMapsApiKey);
      if (ok) {
        renderGoogleMapsNative(data, focusPoint);
        return;
      }
    }

    // Padrão (sem precisar de chave): Leaflet interativo com polilinha oficial da SUMOB/BHTrans
    renderLeafletRoute(data, focusPoint);
  }

  function ensureGoogleMapsSDK(apiKey) {
    if (state.googleMapsLoaded && window.google && window.google.maps) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      window.gm_authFailure = () => {
        state.googleMapsFailed = true;
        resolve(false);
      };
      const cbName = "__meuBusaoGmapsInit";
      window[cbName] = () => {
        state.googleMapsLoaded = true;
        resolve(true);
      };
      const script = document.createElement("script");
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&language=pt-BR&region=BR&callback=${cbName}`;
      script.async = true;
      script.onerror = () => {
        state.googleMapsFailed = true;
        resolve(false);
      };
      document.head.appendChild(script);
    });
  }

  function renderGoogleMapsNative(data, focusPoint) {
    if (state.leafletMap) {
      state.leafletMap.remove();
      state.leafletMap = null;
    }

    const gm = window.google.maps;
    if (!state.googleMap) {
      state.googleMap = new gm.Map(el.routeMap, {
        center: { lat: -19.9191, lng: -43.9386 },
        zoom: 13,
        mapTypeId: state.mapLayer === "satellite" ? "hybrid" : "roadmap",
        streetViewControl: true,
        fullscreenControl: true,
        mapTypeControl: false,
      });
    } else {
      state.googleMap.setMapTypeId(state.mapLayer === "satellite" ? "hybrid" : "roadmap");
    }

    state.googleOverlays.forEach((ov) => ov.setMap(null));
    state.googleOverlays = [];

    const path = (data.shape && data.shape.length ? data.shape : (data.stops || []).map((s) => [s.lat, s.lon])).map(
      (p) => ({ lat: p[0], lng: p[1] })
    );

    const bounds = new gm.LatLngBounds();
    path.forEach((p) => bounds.extend(p));

    const poly = new gm.Polyline({
      path,
      geodesic: true,
      strokeColor: "#0F5C91",
      strokeOpacity: 0.92,
      strokeWeight: 5,
      map: state.googleMap,
    });
    state.googleOverlays.push(poly);

    const infoWindow = new gm.InfoWindow();
    const stops = data.stops || [];
    stops.forEach((st, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === stops.length - 1;
      const marker = new gm.Marker({
        position: { lat: st.lat, lng: st.lon },
        map: state.googleMap,
        title: st.stop_name,
        label: isFirst ? "A" : isLast ? "B" : undefined,
        icon: isFirst || isLast
          ? undefined
          : {
              path: gm.SymbolPath.CIRCLE,
              scale: 4.5,
              fillColor: "#FFFFFF",
              fillOpacity: 1,
              strokeColor: "#0B3D60",
              strokeWeight: 2,
            },
      });
      marker.addListener("click", () => {
        infoWindow.setContent(`<strong>${escapeHtml(st.stop_name)}</strong><br/>Parada #${st.seq} • +${st.time_offset_min} min`);
        infoWindow.open(state.googleMap, marker);
      });
      state.googleOverlays.push(marker);
    });

    if (focusPoint) {
      state.googleMap.setCenter({ lat: focusPoint.lat, lng: focusPoint.lon });
      state.googleMap.setZoom(16);
    } else if (!bounds.isEmpty()) {
      state.googleMap.fitBounds(bounds, 36);
    }
  }

  function getLeafletTileLayer(mode) {
    if (mode === "satellite") {
      return L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        {
          attribution: "Tiles © Esri",
          maxZoom: 19,
        }
      );
    }
    return L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    });
  }

  function renderLeafletRoute(data, focusPoint) {
    if (!window.L) return;

    if (!state.leafletMap) {
      state.leafletMap = L.map(el.routeMap, {
        zoomControl: true,
        attributionControl: true,
      }).setView([-19.9191, -43.9386], 13);

      state.leafletLayers.base = getLeafletTileLayer(state.mapLayer).addTo(state.leafletMap);
      state.leafletLayers.routeGroup = L.layerGroup().addTo(state.leafletMap);
    }

    const group = state.leafletLayers.routeGroup;
    group.clearLayers();

    const coords = data.shape && data.shape.length ? data.shape : (data.stops || []).map((s) => [s.lat, s.lon]);
    if (coords.length >= 2) {
      // Sombra da linha para contraste nítido
      L.polyline(coords, {
        color: "#072B44",
        weight: 8,
        opacity: 0.25,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(group);

      // Trajeto principal
      const routeLine = L.polyline(coords, {
        color: "#0F5C91",
        weight: 5,
        opacity: 0.95,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(group);

      if (!focusPoint) {
        setTimeout(() => {
          state.leafletMap.invalidateSize();
          state.leafletMap.fitBounds(routeLine.getBounds(), { padding: [30, 30] });
        }, 60);
      }
    }

    const stops = data.stops || [];
    stops.forEach((st, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === stops.length - 1;
      const popupHtml = `
        <div style="font-family:var(--font-sans);font-size:12.5px;line-height:1.35;">
          <strong>${escapeHtml(st.stop_name)}</strong><br/>
          <span style="color:#4B5D70;">Parada #${st.seq} • +${st.time_offset_min} min da partida</span><br/>
          <a href="https://www.google.com/maps/search/?api=1&query=${st.lat},${st.lon}" target="_blank" rel="noopener noreferrer" style="color:#1A73E8;font-weight:700;text-decoration:none;">Ver ponto no Google Maps ↗</a>
        </div>
      `;

      if (isFirst || isLast) {
        const icon = L.divIcon({
          className: "",
          html: `<div class="bus-pin ${isFirst ? "start" : "end"}">${isFirst ? "A" : "B"}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });
        L.marker([st.lat, st.lon], { icon }).bindPopup(popupHtml).addTo(group);
      } else {
        L.circleMarker([st.lat, st.lon], {
          radius: 4.5,
          color: "#0B3D60",
          weight: 2,
          fillColor: "#FFFFFF",
          fillOpacity: 1,
        })
          .bindPopup(popupHtml)
          .addTo(group);
      }
    });

    if (focusPoint) {
      setTimeout(() => {
        state.leafletMap.invalidateSize();
        state.leafletMap.setView([focusPoint.lat, focusPoint.lon], 16, { animate: true });
        L.popup()
          .setLatLng([focusPoint.lat, focusPoint.lon])
          .setContent(
            `<div style="font-family:var(--font-sans);font-size:12.5px;"><strong>${escapeHtml(focusPoint.name || "Parada selecionada")}</strong><br/><a href="https://www.google.com/maps/search/?api=1&query=${focusPoint.lat},${focusPoint.lon}" target="_blank" rel="noopener noreferrer" style="color:#1A73E8;font-weight:700;text-decoration:none;">Abrir no Google Maps ↗</a></div>`
          )
          .openOn(state.leafletMap);
      }, 90);
    } else {
      setTimeout(() => state.leafletMap.invalidateSize(), 60);
    }
  }

  /* ------------------------------------------------------------------------
     Settings Modal (Sync SUMOB, Time Simulator, Google Maps Key)
     ------------------------------------------------------------------------ */

  function updateSettingsModalMeta() {
    const m = state.serverMeta || {};
    const verDate = formatFeedVersion(m.feed_version) || "—";
    const routesCount = m.routes_count || state.allLines.length || "—";
    const depCount = m.departures_count ? Number(m.departures_count).toLocaleString("pt-BR") : "—";
    el.settingsFeedInfo.innerHTML = `
      Fonte: <strong>SUMOB / BHTrans (Prefeitura de BH)</strong><br/>
      Versão do quadro: <strong>${verDate}</strong> • <strong>${routesCount}</strong> linhas • <strong>${depCount}</strong> horários indexados.
    `;
  }

  function openSettingsModal() {
    updateSettingsModalMeta();
    const bh = getBHNow();
    el.simTimeInput.value = bh.hhmm;
    el.gmapsKeyInput.value = state.googleMapsApiKey || "";
    el.syncFeedback.classList.add("hidden");
    el.settingsModal.classList.remove("hidden");
  }

  function closeSettingsModal() {
    el.settingsModal.classList.add("hidden");
  }

  async function triggerSync() {
    el.btnSyncNow.disabled = true;
    el.syncFeedback.classList.remove("hidden");
    el.syncFeedback.textContent = "Sincronizando dados oficiais da SUMOB/BHTrans... isso leva ~25 segundos.";
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const data = await res.json();
      el.syncFeedback.textContent = data.message || "Sincronização iniciada.";

      // Poll até finalizar
      const poll = setInterval(async () => {
        const sres = await fetch("/api/status");
        const sdata = await sres.json();
        if (!sdata.syncing) {
          clearInterval(poll);
          el.btnSyncNow.disabled = false;
          if (sdata.last_error) {
            el.syncFeedback.textContent = `Aviso: ${sdata.last_error}`;
          } else {
            state.serverMeta = sdata.meta || {};
            updateSettingsModalMeta();
            await fetchAllLines();
            el.syncFeedback.textContent = "Quadro de horários atualizado com sucesso!";
          }
        }
      }, 3000);
    } catch {
      el.btnSyncNow.disabled = false;
      el.syncFeedback.textContent = "Não foi possível iniciar a sincronização.";
    }
  }

  /* ------------------------------------------------------------------------
     Event Listeners
     ------------------------------------------------------------------------ */

  function bindEvents() {
    el.btnHome.addEventListener("click", () => showBrowserView(false));
    el.btnBackList.addEventListener("click", () => showBrowserView(false));
    el.btnOpenList.addEventListener("click", () => {
      state.searchQuery = "";
      el.searchInput.value = "";
      el.btnClearSearch.classList.add("hidden");
      showBrowserView(false);
    });

    el.clockBox.addEventListener("click", openSettingsModal);
    el.btnSettings.addEventListener("click", openSettingsModal);
    el.btnCloseSettings.addEventListener("click", closeSettingsModal);
    el.settingsModal.addEventListener("click", (e) => {
      if (e.target === el.settingsModal) closeSettingsModal();
    });

    // Busca por digitação
    el.searchInput.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      el.btnClearSearch.classList.toggle("hidden", !state.searchQuery);
      if (state.currentView === "browser") {
        renderLinesList();
      } else {
        renderSearchDropdown();
      }
    });

    el.searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const matches = filterLines(state.searchQuery, "all");
        if (matches.length > 0) {
          openLine(matches[0].short_name);
          el.searchInput.blur();
        }
      } else if (e.key === "Escape") {
        el.searchDropdown.classList.add("hidden");
      }
    });

    el.btnClearSearch.addEventListener("click", () => {
      state.searchQuery = "";
      el.searchInput.value = "";
      el.btnClearSearch.classList.add("hidden");
      el.searchDropdown.classList.add("hidden");
      if (state.currentView === "browser") renderLinesList();
      el.searchInput.focus();
    });

    // Clique fora fecha dropdown
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-bar-wrap")) {
        el.searchDropdown.classList.add("hidden");
      }
    });

    // Seleção de linha (lista, chips rápidos, dropdown)
    el.linesList.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-code]");
      if (btn) openLine(btn.dataset.code);
    });

    el.quickChips.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-code]");
      if (btn) openLine(btn.dataset.code);
    });

    el.searchDropdown.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-code]");
      if (btn) {
        el.searchInput.value = "";
        state.searchQuery = "";
        el.btnClearSearch.classList.add("hidden");
        openLine(btn.dataset.code);
      }
    });

    // Filtros de categoria
    document.querySelectorAll(".filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        state.category = pill.dataset.cat;
        document.querySelectorAll(".filter-pill").forEach((p) => p.classList.toggle("active", p === pill));
        renderLinesList();
      });
    });

    // Favorito
    el.btnFavorite.addEventListener("click", () => {
      if (state.lineData) toggleFavorite(state.lineData.route.short_name);
    });

    // Sentido / Ponto de Controle
    el.directionTabs.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-dir-key]");
      if (!btn) return;
      state.activeDirectionKey = btn.dataset.dirKey;
      state.selectedSlotIndex = null;
      renderLineHeader();
      if (state.activeTab === "schedule") renderSchedulePanel(false);
      else if (state.activeTab === "itinerary") renderItineraryPanel();
      else if (state.activeTab === "map") renderMapPanel();
    });

    // Abas principais (Horários | Itinerário | Google Maps)
    document.querySelectorAll(".main-tab").forEach((btn) => {
      btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
    });

    // Tipo de dia (Útil / Sábado / Domingo)
    document.querySelectorAll(".day-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeDay = btn.dataset.day;
        state.selectedSlotIndex = null;
        renderSchedulePanel(false);
      });
    });

    // Pular para o horário atual na grade
    el.btnJumpCurrent.addEventListener("click", () => {
      const target = $("current-time-slot");
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });

    // Toque em um horário na grade
    el.scheduleGrid.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-slot-idx]");
      if (btn) showSelectedSlotDetails(Number(btn.dataset.slotIdx));
    });

    // Itinerário: alternar Ruas vs Paradas
    document.querySelectorAll("[data-itin-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.itinMode = btn.dataset.itinMode;
        document.querySelectorAll("[data-itin-mode]").forEach((b) => b.classList.toggle("active", b === btn));
        renderItineraryPanel();
      });
    });

    el.itinFilterInput.addEventListener("input", (e) => {
      state.itinFilter = e.target.value;
      renderItineraryPanel();
    });

    el.btnSeeRouteMap.addEventListener("click", () => setActiveTab("map"));

    // Clique em rua/parada no itinerário -> abre no mapa focado naquele ponto!
    el.itineraryContent.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-lat]");
      if (!btn) return;
      const lat = parseFloat(btn.dataset.lat);
      const lon = parseFloat(btn.dataset.lon);
      const name = btn.dataset.stopName || "";
      state.mapMode = "interactive";
      setActiveTab("map");
      renderMapPanel({ lat, lon, name });
    });

    // Mapa: alternar Trajeto Interativo vs Google Maps Embed
    document.querySelectorAll(".map-mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mapMode = btn.dataset.mapMode;
        renderMapPanel();
      });
    });

    // Mapa: alternar camada Ruas / Satélite
    el.btnLayerToggle.addEventListener("click", () => {
      state.mapLayer = state.mapLayer === "streets" ? "satellite" : "streets";
      el.btnLayerToggle.classList.toggle("active", state.mapLayer === "satellite");
      el.btnLayerToggle.textContent = state.mapLayer === "satellite" ? "Mapa" : "Satélite";

      if (state.googleMap && state.googleMapsLoaded && !state.googleMapsFailed) {
        state.googleMap.setMapTypeId(state.mapLayer === "satellite" ? "hybrid" : "roadmap");
      } else if (state.leafletMap) {
        if (state.leafletLayers.base) state.leafletMap.removeLayer(state.leafletLayers.base);
        state.leafletLayers.base = getLeafletTileLayer(state.mapLayer).addTo(state.leafletMap);
      }
    });

    // Mapa: ajustar zoom ao trajeto completo
    el.btnFitRoute.addEventListener("click", () => renderMapPanel(null));

    // Configurações: Sincronizar SUMOB
    el.btnSyncNow.addEventListener("click", triggerSync);

    // Configurações: Simular horário
    el.btnApplySim.addEventListener("click", () => {
      const val = el.simTimeInput.value;
      if (!val || !val.includes(":")) return;
      const [h, m] = val.split(":").map(Number);
      state.simulatedMinutes = h * 60 + m;
      updateClockUI();
      if (state.currentView === "line" && state.lineData) renderSchedulePanel(false);
      closeSettingsModal();
    });

    const resetNow = () => {
      state.simulatedMinutes = null;
      updateClockUI();
      if (state.currentView === "line" && state.lineData) renderSchedulePanel(false);
      closeSettingsModal();
    };
    el.btnClearSim.addEventListener("click", resetNow);
    el.btnResetNow.addEventListener("click", resetNow);

    // Configurações: Google Maps API Key
    el.btnSaveGmapsKey.addEventListener("click", () => {
      const key = el.gmapsKeyInput.value.trim();
      state.googleMapsApiKey = key;
      state.googleMapsFailed = false;
      if (key) localStorage.setItem(STORAGE_GMAPS_KEY, key);
      else localStorage.removeItem(STORAGE_GMAPS_KEY);
      closeSettingsModal();
      if (state.currentView === "line" && state.activeTab === "map") {
        renderMapPanel();
      }
    });

    // Botão Voltar do navegador/celular
    window.addEventListener("popstate", () => {
      const params = new URLSearchParams(window.location.search);
      const linha = params.get("linha");
      if (linha) openLine(linha, false);
      else showBrowserView(false);
    });
  }

  /* ------------------------------------------------------------------------
     Web AdSense Banner (somente navegador web — no Android usa AdMob nativo)
     ------------------------------------------------------------------------ */

  function initWebAdSenseBanner() {
    const isAndroidApp =
      window.location.hostname === "appassets.androidplatform.net" ||
      /MeuBusaoAndroid/i.test(navigator.userAgent || "");

    if (isAndroidApp) {
      // Dentro do app Android, o banner nativo AdMob já fica fixo no rodapé;
      // ocultamos o link de download do APK e nunca carregamos AdSense na WebView.
      const apkLink = $("footer-apk-link");
      if (apkLink) {
        if (apkLink.previousElementSibling) apkLink.previousElementSibling.style.display = "none";
        apkLink.style.display = "none";
      }
      return;
    }

    const cfg = window.MEUBUSAO_WEB_ADS || {};
    const client = (cfg.adsenseClient || "").trim();
    const slot = (cfg.adsenseBannerSlot || "").trim();
    if (!client || !slot) return;

    const footerWrap = $("web-ad-footer");
    const slotBox = $("web-ad-slot-container");
    if (!footerWrap || !slotBox) return;

    footerWrap.classList.remove("hidden");
    document.body.classList.add("has-web-ad");

    const script = document.createElement("script");
    script.async = true;
    script.crossOrigin = "anonymous";
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
    document.head.appendChild(script);

    const ins = document.createElement("ins");
    ins.className = "adsbygoogle";
    ins.style.display = "inline-block";
    ins.style.width = "100%";
    ins.style.height = "50px";
    ins.setAttribute("data-ad-client", client);
    ins.setAttribute("data-ad-slot", slot);
    slotBox.appendChild(ins);

    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // AdSense script carregará de forma assíncrona
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */

  async function init() {
    bindEvents();
    initWebAdSenseBanner();
    startLiveTimers();
    await Promise.all([fetchStatus(), fetchAllLines()]);

    // Se abriu com ?linha=5102 na URL, abre direto!
    const params = new URLSearchParams(window.location.search);
    const initialLine = params.get("linha");
    if (initialLine) {
      openLine(initialLine, false);
    }
  }

  init();
})();
