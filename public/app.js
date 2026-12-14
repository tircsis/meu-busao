/* ==========================================================================
   Meu Busão — Aplicação Mobile-First (SUMOB / BHTrans)
   ========================================================================== */

(function () {
  "use strict";

  const STORAGE_FAVS = "meubusao_favorites_v1";
  const STORAGE_STARTUP_LINES = "meubusao_startup_lines_v1";
  const STORAGE_RECENT = "meubusao_recent_v1";
  const STORAGE_GMAPS_KEY = "meubusao_gmaps_key_v1";
  const STORAGE_MY_STOPS = "meubusao_my_stops_v1";
  const STORAGE_ALARMS = "meubusao_alarms_v1";

  const state = {
    allLines: [],
    category: "all",
    searchQuery: "",
    favorites: loadJSON(STORAGE_FAVS, []),
    startupLines: loadJSON(STORAGE_STARTUP_LINES, []),
    recent: loadJSON(STORAGE_RECENT, []),
    myStops: loadJSON(STORAGE_MY_STOPS, {}), // direction_key -> { stop_name, street_name, seq, lat, lon, time_offset_min }
    alarms: loadJSON(STORAGE_ALARMS, []),
    firedAlarmsToday: {}, // alarmId + dateKey -> true

    currentView: "browser", // 'browser' | 'line'
    activeTab: "schedule", // 'schedule' | 'itinerary' | 'map'
    activeDay: null, // 'util' | 'sabado' | 'domingo'
    activeDirectionKey: null,
    directionMenuOpen: false,
    tripLeg: "ida", // 'ida' | 'retorno' (para linhas radiais de PC único)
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
    btnAlarmsHeader: $("btn-alarms-header"),
    headerAlarmCount: $("header-alarm-count"),
    btnSettings: $("btn-settings"),

    searchInput: $("line-search-input"),
    btnClearSearch: $("btn-clear-search"),
    btnOpenList: $("btn-open-list"),
    searchDropdown: $("search-dropdown"),

    simBanner: $("sim-time-banner"),
    simTimeLabel: $("sim-time-label"),
    btnResetNow: $("btn-reset-now"),

    alarmRingBanner: $("alarm-ring-banner"),
    alarmRingTitle: $("alarm-ring-title"),
    alarmRingBody: $("alarm-ring-body"),
    btnDismissRing: $("btn-dismiss-ring"),

    viewBrowser: $("view-browser"),
    viewLine: $("view-line"),

    quickSection: $("quick-access-section"),
    quickTitle: $("quick-access-title"),
    quickChips: $("quick-access-chips"),
    countAll: $("count-all"),
    linesResultLabel: $("lines-result-label"),
    feedBadgeInline: $("feed-badge-inline"),
    linesList: $("lines-list"),

    startupLinesBar: $("startup-lines-bar"),
    startupLinesChips: $("startup-lines-chips"),
    btnManageStartupBar: $("btn-manage-startup-bar"),
    favStartupPrompt: $("fav-startup-prompt"),
    favStartupPromptText: $("fav-startup-prompt-text"),
    btnPromptPinStartup: $("btn-prompt-pin-startup"),
    btnPromptPickStartup: $("btn-prompt-pick-startup"),
    btnPromptCloseStartup: $("btn-prompt-close-startup"),

    btnBackList: $("btn-back-list"),
    btnAlarmLine: $("btn-alarm-line"),
    btnFavorite: $("btn-favorite"),
    btnSumobOfficial: $("btn-sumob-official"),
    detailLineBadge: $("detail-line-badge"),
    detailLineName: $("detail-line-name"),
    detailLineMeta: $("detail-line-meta"),
    busFleetStrip: $("bus-fleet-strip"),
    directionDropdown: $("direction-dropdown"),
    directionDropdownTrigger: $("direction-dropdown-trigger"),
    directionCountHint: $("direction-count-hint"),
    directionTabs: $("direction-tabs"),
    tripLegSwitcher: $("trip-leg-switcher"),

    settingsStartupSummary: $("settings-startup-summary"),
    btnOpenStartupManager: $("btn-open-startup-manager"),
    startupModal: $("startup-modal"),
    btnCloseStartupModal: $("btn-close-startup-modal"),
    startupSearchInput: $("startup-search-input"),
    startupSearchResults: $("startup-search-results"),
    startupCandidatesList: $("startup-candidates-list"),
    btnClearStartupLines: $("btn-clear-startup-lines"),
    btnDoneStartupModal: $("btn-done-startup-modal"),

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
    myStopEtaCard: $("my-stop-eta-card"),
    btnPromptMyStop: $("btn-prompt-my-stop"),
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

    alarmModal: $("alarm-modal"),
    btnCloseAlarmModal: $("btn-close-alarm-modal"),
    alarmCreateBlock: $("alarm-create-block"),
    alarmFormHeading: $("alarm-form-heading"),
    alarmFormSub: $("alarm-form-sub"),
    alarmTimeSelect: $("alarm-time-select"),
    alarmRefField: $("alarm-ref-field"),
    alarmRefSelect: $("alarm-ref-select"),
    alarmLeadSelect: $("alarm-lead-select"),
    alarmRepeatSelect: $("alarm-repeat-select"),
    alarmPreviewBox: $("alarm-preview-box"),
    btnSaveAlarm: $("btn-save-alarm"),
    btnTestAlarmSound: $("btn-test-alarm-sound"),
    alarmFeedback: $("alarm-feedback"),
    alarmsListContainer: $("alarms-list-container"),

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
    billingPill: $("billing-pill"),
    billingActiveBadge: $("billing-active-badge"),
    billingDesc: $("billing-desc"),
    billingActionsRow: $("billing-actions-row"),
    btnBuyRemoveAds: $("btn-buy-remove-ads"),
    btnRestorePurchase: $("btn-restore-purchase"),
    billingWebNote: $("billing-web-note"),
    billingFeedback: $("billing-feedback"),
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
    state.tripLeg = "ida";
    state.directionMenuOpen = false;
    state.selectedSlotIndex = null;
    state.itinFilter = "";
    el.itinFilterInput.value = "";
    el.searchDropdown.classList.add("hidden");
    hideFavStartupPrompt();

    el.viewBrowser.classList.add("hidden");
    el.viewLine.classList.remove("hidden");
    renderStartupLinesBar(code);
    window.scrollTo({ top: 0, behavior: "instant" });

    el.detailLineBadge.textContent = code;
    el.detailLineName.textContent = "Carregando quadro de horários...";
    el.detailLineMeta.innerHTML = "";
    if (el.directionDropdownTrigger) {
      el.directionDropdownTrigger.innerHTML = "";
      el.directionDropdownTrigger.setAttribute("aria-expanded", "false");
    }
    el.directionTabs.innerHTML = "";
    el.directionTabs.classList.add("hidden");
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

  function saveStartupLines() {
    // Remove duplicatas mantendo ordem
    const seen = new Set();
    state.startupLines = state.startupLines.filter((c) => {
      const code = String(c || "").trim();
      if (!code || seen.has(code)) return false;
      seen.add(code);
      return true;
    });
    saveJSON(STORAGE_STARTUP_LINES, state.startupLines);
    renderStartupLinesBar();
    updateSettingsStartupSummary();
  }

  function pinStartupLine(shortName, makePrimary = false) {
    const code = String(shortName || "").trim();
    if (!code) return;
    if (!state.favorites.includes(code)) {
      state.favorites.unshift(code);
      saveJSON(STORAGE_FAVS, state.favorites);
      updateFavoriteButton();
      renderQuickAccess();
    }
    if (makePrimary) {
      state.startupLines = [code, ...state.startupLines.filter((c) => c !== code)];
    } else if (!state.startupLines.includes(code)) {
      state.startupLines.push(code);
    }
    saveStartupLines();
  }

  function unpinStartupLine(shortName) {
    const code = String(shortName || "").trim();
    state.startupLines = state.startupLines.filter((c) => c !== code);
    saveStartupLines();
  }

  function renderStartupLinesBar(forcedActiveCode) {
    if (!el.startupLinesBar || !el.startupLinesChips) return;
    if (!state.startupLines.length) {
      el.startupLinesBar.classList.add("hidden");
      return;
    }
    const activeCode =
      forcedActiveCode || (state.lineData && state.lineData.route && state.lineData.route.short_name) || "";
    el.startupLinesBar.classList.remove("hidden");
    el.startupLinesChips.innerHTML = state.startupLines
      .map((code) => {
        const isAct = code === activeCode;
        return `<button class="startup-line-chip ${isAct ? "active" : ""}" type="button" data-startup-open="${escapeHtml(code)}">${escapeHtml(code)}</button>`;
      })
      .join("");
  }

  function showFavStartupPrompt(shortName) {
    if (!el.favStartupPrompt || !el.favStartupPromptText) return;
    const alreadyPinned = state.startupLines.includes(shortName);
    if (alreadyPinned) {
      el.favStartupPromptText.textContent = `★ Linha ${shortName} já está marcada para abrir na tela principal!`;
      if (el.btnPromptPinStartup) el.btnPromptPinStartup.classList.add("hidden");
    } else {
      el.favStartupPromptText.textContent = `★ Linha ${shortName} favoritada! Deseja abrir esta linha direto na tela principal ao iniciar o app?`;
      if (el.btnPromptPinStartup) {
        el.btnPromptPinStartup.classList.remove("hidden");
        el.btnPromptPinStartup.dataset.code = shortName;
      }
    }
    el.favStartupPrompt.classList.remove("hidden");
  }

  function hideFavStartupPrompt() {
    if (el.favStartupPrompt) el.favStartupPrompt.classList.add("hidden");
  }

  function updateSettingsStartupSummary() {
    if (!el.settingsStartupSummary) return;
    if (!state.startupLines.length) {
      el.settingsStartupSummary.textContent =
        "Nenhuma linha fixada. O app abrirá na lista geral de linhas.";
      return;
    }
    const primary = state.startupLines[0];
    const others = state.startupLines.slice(1);
    el.settingsStartupSummary.innerHTML = others.length
      ? `Abre direto na linha <strong>${escapeHtml(primary)}</strong> (e acesso rápido para <strong>${others.map(escapeHtml).join(", ")}</strong>).`
      : `Abre automaticamente direto na linha <strong>${escapeHtml(primary)}</strong> ao iniciar o app.`;
  }

  function openStartupModal() {
    if (!el.startupModal) return;
    closeSettingsModal();
    if (el.startupSearchInput) el.startupSearchInput.value = "";
    if (el.startupSearchResults) el.startupSearchResults.classList.add("hidden");
    renderStartupModalList();
    el.startupModal.classList.remove("hidden");
  }

  function closeStartupModal() {
    if (el.startupModal) el.startupModal.classList.add("hidden");
  }

  function renderStartupModalList() {
    if (!el.startupCandidatesList) return;
    const byCode = new Map(state.allLines.map((l) => [l.short_name, l]));
    const codes = [];
    const seen = new Set();

    const addCode = (c) => {
      if (c && !seen.has(c)) {
        seen.add(c);
        codes.push(c);
      }
    };

    // 1. Linhas já fixadas (na ordem exata)
    state.startupLines.forEach(addCode);
    // 2. Linha aberta atualmente
    if (state.lineData && state.lineData.route) addCode(state.lineData.route.short_name);
    // 3. Demais favoritas
    state.favorites.forEach(addCode);

    if (!codes.length) {
      el.startupCandidatesList.innerHTML = `<div class="empty-state" style="padding:14px;">Use a busca acima para adicionar a linha que você costuma pegar.</div>`;
      return;
    }

    el.startupCandidatesList.innerHTML = codes
      .map((code) => {
        const line = byCode.get(code);
        const name = line ? line.long_name : `Linha ${code}`;
        const pinIdx = state.startupLines.indexOf(code);
        const isPinned = pinIdx >= 0;
        const isPrimary = pinIdx === 0;
        const rightHtml = isPrimary
          ? `<span class="startup-primary-badge">Abre 1ª</span>`
          : isPinned
            ? `<button class="startup-primary-btn" type="button" data-startup-primary="${escapeHtml(code)}">Definir 1ª</button>`
            : "";

        return `
          <div class="startup-candidate-row ${isPinned ? "is-pinned" : ""}">
            <input class="startup-candidate-check" type="checkbox" ${isPinned ? "checked" : ""} data-startup-toggle="${escapeHtml(code)}" aria-label="Marcar linha ${escapeHtml(code)} para tela principal" />
            <div class="startup-candidate-info" data-startup-toggle="${escapeHtml(code)}">
              <span class="startup-candidate-title">${escapeHtml(code)} — ${escapeHtml(name)}</span>
              <span class="startup-candidate-sub">${isPrimary ? "Abre automaticamente ao iniciar o app" : isPinned ? "Fixada no topo em 1 toque" : "Toque para fixar na tela principal"}</span>
            </div>
            ${rightHtml}
          </div>
        `;
      })
      .join("");
  }

  function renderStartupSearchResults(query) {
    if (!el.startupSearchResults) return;
    const q = normalizeText(query);
    if (!q) {
      el.startupSearchResults.classList.add("hidden");
      return;
    }
    const matches = state.allLines
      .filter((l) => normalizeText(`${l.short_name} ${l.long_name}`).includes(q))
      .slice(0, 8);
    if (!matches.length) {
      el.startupSearchResults.innerHTML = `<div style="padding:10px;font-size:0.78rem;color:#64748B;">Nenhuma linha encontrada para "${escapeHtml(query)}".</div>`;
      el.startupSearchResults.classList.remove("hidden");
      return;
    }
    el.startupSearchResults.innerHTML = matches
      .map((l) => {
        const pinned = state.startupLines.includes(l.short_name);
        return `
          <button class="startup-search-item" type="button" data-startup-add="${escapeHtml(l.short_name)}">
            <span class="startup-search-code">${escapeHtml(l.short_name)}</span>
            <span class="startup-search-name">${escapeHtml(l.long_name)}</span>
            <span style="font-size:0.72rem;font-weight:800;color:#0F5C91;">${pinned ? "✓ Fixada" : "+ Fixar"}</span>
          </button>
        `;
      })
      .join("");
    el.startupSearchResults.classList.remove("hidden");
  }

  function toggleFavorite(shortName) {
    const idx = state.favorites.indexOf(shortName);
    let added = false;
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
      if (state.startupLines.includes(shortName)) {
        unpinStartupLine(shortName);
      }
      hideFavStartupPrompt();
    } else {
      state.favorites.unshift(shortName);
      added = true;
    }
    saveJSON(STORAGE_FAVS, state.favorites);
    updateFavoriteButton();
    renderQuickAccess();
    if (added) {
      showFavStartupPrompt(shortName);
    }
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

  function isMoveRoute(route) {
    if (!route) return false;
    return String(route.color || "").replace("#", "").toUpperCase() === "BED000";
  }

  function routePillClass(route) {
    if (!route) return "";
    if (route.is_suplementar) return "suplementar";
    if (isMoveRoute(route)) return "move-bus";
    return "";
  }

  function routeFleetLabel(route) {
    if (!route) return "Convencional";
    if (route.is_suplementar) return "Suplementar";
    if (isMoveRoute(route)) return "MOVE";
    return "Alimentadora / Conv.";
  }

  function filterLines(query, category) {
    const q = (query || "").trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    let list = state.allLines.filter((l) => {
      if (category === "move" && !isMoveRoute(l)) return false;
      if (category === "convencional" && (l.is_suplementar || isMoveRoute(l))) return false;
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

    el.linesList.innerHTML = filtered
      .map((l) => {
        const isFav = state.favorites.includes(l.short_name);
        const typeLabel = routeFleetLabel(l);
        const fareTxt = formatFare(l.fare);
        return `
          <button class="line-row-card" type="button" data-code="${escapeHtml(l.short_name)}" role="listitem">
            <span class="line-pill ${routePillClass(l)}">${escapeHtml(l.short_name)}</span>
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
          <span class="line-pill ${routePillClass(l)}">${escapeHtml(l.short_name)}</span>
          <span class="line-row-info">
            <span class="line-row-name">${escapeHtml(l.long_name)}</span>
            <span class="line-row-sub">${routeFleetLabel(l)} ${l.fare ? "• " + formatFare(l.fare) : ""}</span>
          </span>
        </button>
      `
      )
      .join("");
    el.searchDropdown.classList.remove("hidden");
  }

  /* ------------------------------------------------------------------------
     Line Detail View — Header, Bus Artwork & Directions
     ------------------------------------------------------------------------ */

  function modeIconPrefix(serviceMode) {
    if (serviceMode === "direta" || serviceMode === "semi_expressa") return "⚡ ";
    if (serviceMode === "madrugao") return "🌙 ";
    if (serviceMode === "variante") return "↪ ";
    return "🚌 ";
  }

  function renderLineHeader() {
    const { route, directions } = state.lineData;

    el.detailLineBadge.textContent = route.short_name;
    el.detailLineBadge.classList.remove("suplementar", "move-bus");
    const pCls = routePillClass(route);
    if (pCls) el.detailLineBadge.classList.add(pCls);

    el.detailLineName.textContent = route.long_name;
    el.btnSumobOfficial.href = route.sumob_url || "https://portalsumob.pbh.gov.br/quadrodehorario";

    const activeDir = directions.find((d) => d.direction_key === state.activeDirectionKey);
    const pills = [];
    pills.push(`<span class="meta-chip">${routeFleetLabel(route)}</span>`);
    if (activeDir && activeDir.mode_label && activeDir.mode_label !== "Principal") {
      pills.push(`<span class="meta-chip">${modeIconPrefix(activeDir.service_mode)}${escapeHtml(activeDir.mode_label)}</span>`);
    }
    if (route.fare !== null && route.fare !== undefined) {
      pills.push(`<span class="meta-chip fare">${formatFare(route.fare)}</span>`);
    }
    el.detailLineMeta.innerHTML = pills.join("");

    // Renderiza a arte pequena do ônibus real da linha (MOVE / Alimentadora cinza e azul / Suplementar)
    if (el.busFleetStrip && window.MEUBUSAO_BUS_ART) {
      const fleet = window.MEUBUSAO_BUS_ART.getFleetMeta(route);
      el.busFleetStrip.className = `bus-fleet-strip ${fleet.cssClass}`;
      el.busFleetStrip.innerHTML = `
        ${window.MEUBUSAO_BUS_ART.renderBusSvg(route)}
        <div class="bus-fleet-info">
          <span class="bus-fleet-title">${escapeHtml(fleet.title)}</span>
          <span class="bus-fleet-desc">${escapeHtml(fleet.desc)}</span>
        </div>
      `;
    }

    updateFavoriteButton();
    renderStartupLinesBar(route.short_name);

    const showModePill = directions.length > 1 || (activeDir && activeDir.service_mode !== "paradora");
    const hasMultipleDirs = directions.length > 1;
    const renderDirInner = (d) => {
      const mode = d.service_mode || "paradora";
      const modeLbl = d.mode_label || "Principal";
      const dur = d.avg_duration_min ? `~${d.avg_duration_min} min` : "";
      const stopsTxt = d.stops_count ? `${d.stops_count} paradas` : "";
      const hasMyStop = Boolean(state.myStops[d.direction_key]);
      const sub = [stopsTxt, dur, hasMyStop ? "📍 Meu Ponto" : ""].filter(Boolean).join(" • ");
      const pillHtml = showModePill
        ? `<span class="mode-pill mode-${escapeHtml(mode)}">${modeIconPrefix(mode)}${escapeHtml(modeLbl)}</span>`
        : "";
      return `
        ${pillHtml}
        <span class="dir-tab-title">${escapeHtml(d.direction_name)}</span>
        ${sub ? `<span class="dir-tab-sub">${escapeHtml(sub)}</span>` : ""}
      `;
    };

    if (el.directionCountHint) {
      if (hasMultipleDirs) {
        el.directionCountHint.textContent = `${directions.length} opções`;
        el.directionCountHint.classList.remove("hidden");
      } else {
        el.directionCountHint.classList.add("hidden");
      }
    }

    if (el.directionDropdownTrigger && activeDir) {
      const isOpen = hasMultipleDirs && state.directionMenuOpen;
      el.directionDropdownTrigger.classList.toggle("is-single", !hasMultipleDirs);
      el.directionDropdownTrigger.setAttribute("aria-expanded", String(isOpen));
      el.directionDropdownTrigger.innerHTML = `
        <div class="dir-dropdown-trigger-main">
          ${renderDirInner(activeDir)}
        </div>
        ${
          hasMultipleDirs
            ? `<span class="dir-dropdown-chevron">
                 <span>${isOpen ? "Fechar" : "Trocar"}</span>
                 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
               </span>`
            : ""
        }
      `;
    }

    if (hasMultipleDirs) {
      el.directionTabs.innerHTML = directions
        .map((d) => {
          const isActive = d.direction_key === state.activeDirectionKey;
          return `
            <button class="dir-tab-btn ${isActive ? "active" : ""}" role="option" aria-selected="${String(isActive)}" type="button" data-dir-key="${escapeHtml(d.direction_key)}">
              <div class="dir-option-body">
                ${renderDirInner(d)}
              </div>
              ${isActive ? `<span class="dir-option-check">✓</span>` : ""}
            </button>
          `;
        })
        .join("");
      el.directionTabs.classList.toggle("hidden", !state.directionMenuOpen);
    } else {
      el.directionTabs.innerHTML = "";
      el.directionTabs.classList.add("hidden");
    }

    // Alternador Ida vs Retorno (Centro -> Estação) para linhas radiais de PC único
    if (el.tripLegSwitcher) {
      if (activeDir && activeDir.is_round_trip && activeDir.return_offset_min > 0) {
        el.tripLegSwitcher.classList.remove("hidden");
        const pcShort = (activeDir.direction_name || "Estação").replace(/^PC\d+\s*-\s*/i, "");
        const idaBtn = el.tripLegSwitcher.querySelector('[data-leg="ida"]');
        const retBtn = el.tripLegSwitcher.querySelector('[data-leg="retorno"]');
        if (idaBtn) {
          idaBtn.textContent = `➡️ Ida (${pcShort})`;
          idaBtn.classList.toggle("active", state.tripLeg !== "retorno");
        }
        if (retBtn) {
          retBtn.textContent = `↩️ Retorno (Centro → ${pcShort})`;
          retBtn.classList.toggle("active", state.tripLeg === "retorno");
        }
      } else {
        state.tripLeg = "ida";
        el.tripLegSwitcher.classList.add("hidden");
      }
    }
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

    if (tab === "schedule") {
      renderSchedulePanel(false);
    } else if (tab === "itinerary") {
      renderItineraryPanel();
    } else if (tab === "map") {
      renderMapPanel();
    }
  }

  /* ------------------------------------------------------------------------
     My Stop ("Meu Ponto") — Previsão média de chegada no ponto do usuário
     ------------------------------------------------------------------------ */

  function getActiveMyStop() {
    if (!state.activeDirectionKey) return null;
    return state.myStops[state.activeDirectionKey] || null;
  }

  function setMyStopForActiveDirection(stopData) {
    if (!state.activeDirectionKey) return;
    if (!stopData) {
      delete state.myStops[state.activeDirectionKey];
    } else {
      state.myStops[state.activeDirectionKey] = {
        stop_name: stopData.stop_name,
        street_name: stopData.street_name || stopData.stop_name,
        seq: Number(stopData.seq || 1),
        lat: Number(stopData.lat),
        lon: Number(stopData.lon),
        time_offset_min: Number(stopData.time_offset_min || 0),
      };
    }
    saveJSON(STORAGE_MY_STOPS, state.myStops);
    renderLineHeader();
    if (state.activeTab === "schedule") renderSchedulePanel(false);
    else if (state.activeTab === "itinerary") renderItineraryPanel();
  }

  function renderMyStopEtaCard(slots, dirObj, bh) {
    const myStop = getActiveMyStop();
    if (!myStop || !slots || slots.length === 0) {
      el.myStopEtaCard.classList.add("hidden");
      if (slots && slots.length > 0) {
        el.btnPromptMyStop.classList.remove("hidden");
      } else {
        el.btnPromptMyStop.classList.add("hidden");
      }
      return;
    }

    el.btnPromptMyStop.classList.add("hidden");
    el.myStopEtaCard.classList.remove("hidden");

    const offset = Number(myStop.time_offset_min || 0);
    const isViewingToday = state.activeDay === bh.todayType;

    // Encontra o primeiro ônibus cujo horário de passagem NO SEU PONTO ainda não passou!
    // (Isso inclui ônibus que já saíram do ponto inicial e estão a caminho do seu ponto!)
    let nextIdx = slots.findIndex((s) => s.minutes + offset >= bh.minutes);
    let wrapsTomorrow = false;
    if (nextIdx === -1) {
      nextIdx = 0;
      wrapsTomorrow = true;
    }

    const bus = slots[nextIdx];
    const afterBus = nextIdx + 1 < slots.length ? slots[nextIdx + 1] : null;
    const etaTotalMin = bus.minutes + offset;
    const etaHHMM = formatMinutesHHMM(etaTotalMin);
    const waitMin = wrapsTomorrow ? (1440 - bh.minutes) + etaTotalMin : etaTotalMin - bh.minutes;
    const alreadyDepartedPC = !wrapsTomorrow && bus.minutes <= bh.minutes && isViewingToday;

    const statusBadge = alreadyDepartedPC
      ? "📍 SEU PONTO • ÔNIBUS A CAMINHO"
      : wrapsTomorrow
        ? "📍 SEU PONTO • AMANHÃ CEDO"
        : "📍 PREVISÃO NO SEU PONTO";

    const countdownTxt = waitMin <= 0 ? "Chegando agora!" : `Chega ${formatDurationDiff(waitMin)}`;
    const afterTxt = afterBus
      ? ` • Próximo no ponto: <strong>${formatMinutesHHMM(afterBus.minutes + offset)}</strong>`
      : "";

    el.myStopEtaCard.innerHTML = `
      <div class="my-stop-eta-head">
        <span class="my-stop-badge">${statusBadge}</span>
      </div>
      <div class="my-stop-name">${escapeHtml(myStop.stop_name)}</div>
      <div class="my-stop-eta-main">
        <span class="my-stop-eta-time">${etaHHMM}</span>
        <span class="my-stop-eta-countdown">${countdownTxt}</span>
      </div>
      <div class="my-stop-eta-detail">
        Saída do ponto inicial às <strong>${bus.time}</strong> + tempo médio de <strong>${offset} min</strong> até o seu ponto${afterTxt}.
      </div>
      <div class="my-stop-actions">
        <button type="button" class="my-stop-action-btn primary" id="btn-mystop-alarm" data-slot-idx="${nextIdx}">🔔 Alarme p/ este ponto</button>
        <button type="button" class="my-stop-action-btn" id="btn-mystop-map">Ver no mapa</button>
        <button type="button" class="my-stop-action-btn" id="btn-mystop-change">Trocar ponto</button>
        <button type="button" class="my-stop-action-btn danger" id="btn-mystop-remove">Remover</button>
      </div>
    `;

    const btnAlarm = $("btn-mystop-alarm");
    if (btnAlarm) {
      btnAlarm.addEventListener("click", () => openAlarmModal(nextIdx, "stop"));
    }
    const btnMap = $("btn-mystop-map");
    if (btnMap) {
      btnMap.addEventListener("click", () => {
        state.mapMode = "interactive";
        setActiveTab("map");
        renderMapPanel({ lat: myStop.lat, lon: myStop.lon, name: `Meu Ponto: ${myStop.stop_name}` });
      });
    }
    const btnChange = $("btn-mystop-change");
    if (btnChange) {
      btnChange.addEventListener("click", () => setActiveTab("itinerary"));
    }
    const btnRemove = $("btn-mystop-remove");
    if (btnRemove) {
      btnRemove.addEventListener("click", () => setMyStopForActiveDirection(null));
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

    const rawSlots = dirSched[state.activeDay] || [];
    const isReturnLeg = Boolean(dirObj && dirObj.is_round_trip && state.tripLeg === "retorno" && dirObj.return_offset_min > 0);
    const legOffset = isReturnLeg ? Number(dirObj.return_offset_min) : 0;

    // Quando o usuário seleciona "Retorno (Centro -> Estação)", projetamos os horários a partir do ponto de retorno
    const slots = rawSlots.map((s) => ({
      ...s,
      pcTime: s.time,
      pcMinutes: s.minutes,
      minutes: s.minutes + legOffset,
      time: legOffset > 0 ? formatMinutesHHMM(s.minutes + legOffset) : s.time,
    }));

    const isViewingToday = state.activeDay === bh.todayType;
    const modeTag =
      dirObj && dirObj.mode_label && dirObj.mode_label !== "Principal"
        ? ` • ${modeIconPrefix(dirObj.service_mode)}${dirObj.mode_label}`
        : "";

    el.scheduleHeading.textContent = isReturnLeg
      ? `Retorno Estimado (Centro → Estação) — ${dayLabel(state.activeDay)}`
      : `Quadro de Horários — ${dayLabel(state.activeDay)}`;

    el.scheduleSummaryText.textContent =
      slots.length > 0
        ? isReturnLeg
          ? `${slots.length} viagens${modeTag} • Ref. retorno: ${dirObj.return_stop_name} (~+${legOffset} min da saída)`
          : `${slots.length} partidas${modeTag} • ${dirObj ? dirObj.direction_name : ""}`
        : `Sem viagens programadas para ${dayLabel(state.activeDay)} nesta modalidade`;

    el.selectedSlotBanner.classList.add("hidden");

    if (slots.length === 0) {
      el.nextBusCard.classList.add("inactive-day");
      el.nextBusStatusLabel.textContent = `SEM OPERAÇÃO (${dayLabel(state.activeDay).toUpperCase()})`;
      el.nextBusCountdown.textContent = "—";
      el.nextBusTime.textContent = "--:--";
      el.nextBusSubinfo.textContent = "Esta modalidade não possui partidas cadastradas neste dia. Experimente alternar o dia ou a modalidade acima.";
      el.intervalProgressWrap.classList.add("hidden");
      el.nextBusNeighbors.innerHTML = "";
      el.btnJumpCurrent.classList.add("hidden");
      el.myStopEtaCard.classList.add("hidden");
      el.btnPromptMyStop.classList.add("hidden");
      el.scheduleGrid.innerHTML = `<div class="empty-state">Nenhuma partida programada para <strong>${dayLabel(state.activeDay)}</strong> nesta modalidade. Experimente alternar o dia ou escolher outra modalidade acima (ex.: Paradora / Direta).</div>`;
      return;
    }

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

    const actionVerb = isReturnLeg ? "RETORNO DO CENTRO" : "PRÓXIMA SAÍDA";
    if (isViewingToday) {
      if (wrapsTomorrow) {
        el.nextBusStatusLabel.textContent = `${actionVerb} (AMANHÃ CEDO)`;
        el.nextBusCountdown.textContent = formatDurationDiff(diffMin);
      } else if (diffMin === 0) {
        el.nextBusStatusLabel.textContent = isReturnLeg ? "PASSANDO NO RETORNO AGORA" : "HORÁRIO EXATO AGORA";
        el.nextBusCountdown.textContent = isReturnLeg ? "Passando agora!" : "Saindo agora!";
      } else {
        el.nextBusStatusLabel.textContent = bh.isSimulated ? `${actionVerb} (SIMULADO)` : `${actionVerb} AGORA`;
        el.nextBusCountdown.textContent = `${isReturnLeg ? "Passa" : "Sai"} ${formatDurationDiff(diffMin)}`;
      }
    } else {
      el.nextBusStatusLabel.textContent = `${actionVerb} ÀS ${bh.hhmm} (${dayLabel(state.activeDay).toUpperCase()})`;
      el.nextBusCountdown.textContent = wrapsTomorrow ? "Primeiro do dia" : formatDurationDiff(diffMin);
    }

    el.nextBusTime.textContent = nextSlot.time;
    const modeDesc =
      dirObj && dirObj.service_mode === "direta"
        ? `⚡ ${dirObj.mode_label} (${dirObj.stops_count} paradas)`
        : dirObj && dirObj.service_mode === "semi_expressa"
          ? `⚡ Semi-Expressa (${dirObj.stops_count} paradas)`
          : dirObj && dirObj.mode_label && dirObj.mode_label !== "Principal"
            ? `${modeIconPrefix(dirObj.service_mode)}${dirObj.mode_label} (${dirObj.stops_count} paradas)`
            : "";

    if (isReturnLeg) {
      el.nextBusSubinfo.textContent = `${modeDesc ? modeDesc + " • " : ""}Retorno em ${dirObj.return_stop_name} (saiu da estação às ${nextSlot.pcTime})`;
    } else {
      const arrivalEst =
        nextSlot.duration && nextSlot.duration > 0
          ? ` • Volta est. ${formatMinutesHHMM(nextSlot.minutes + nextSlot.duration)} (~${nextSlot.duration} min)`
          : dirObj && dirObj.avg_duration_min
            ? ` • Viagem média ~${dirObj.avg_duration_min} min`
            : "";
      el.nextBusSubinfo.textContent = `${modeDesc ? modeDesc + " • " : ""}${dirObj ? dirObj.direction_name : ""}${arrivalEst}`;
    }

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

    const prevHtml = prevSlot
      ? `<span class="neighbor-item">Anterior: <strong>${prevSlot.time}</strong> (${bh.minutes - prevSlot.minutes} min atrás)</span>`
      : `<span class="neighbor-item">Primeira viagem do dia</span>`;
    const afterHtml = afterSlot
      ? `<span class="neighbor-item">Depois: <strong>${afterSlot.time}</strong></span>`
      : `<span class="neighbor-item">Última viagem do dia</span>`;
    el.nextBusNeighbors.innerHTML = `${prevHtml}${afterHtml}`;

    // Card "Meu Ponto" sempre usa rawSlots (offset a partir do PC1)
    renderMyStopEtaCard(rawSlots, dirObj, bh);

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
  }

  function showSelectedSlotDetails(idx) {
    if (!state.lineData || !state.activeDirectionKey) return;
    const rawSlots = state.lineData.schedules[state.activeDirectionKey][state.activeDay] || [];
    const slot = rawSlots[idx];
    if (!slot) return;

    state.selectedSlotIndex = idx;
    const dirObj = state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey);
    const myStop = getActiveMyStop();
    const isReturnLeg = Boolean(dirObj && dirObj.is_round_trip && state.tripLeg === "retorno" && dirObj.return_offset_min > 0);
    const dur = slot.duration || (dirObj ? dirObj.avg_duration_min : 0);

    let mainTxt = `Saída <strong>${slot.time}</strong>`;
    let extraStr = "";
    if (isReturnLeg) {
      const retHHMM = formatMinutesHHMM(slot.minutes + dirObj.return_offset_min);
      mainTxt = `Retorno est. <strong>${retHHMM}</strong> (saiu da estação às ${slot.time})`;
    }
    if (myStop) {
      extraStr = ` • No seu ponto: <strong>${formatMinutesHHMM(slot.minutes + myStop.time_offset_min)}</strong> (+${myStop.time_offset_min} min)`;
    } else if (!isReturnLeg && dur > 0) {
      extraStr = ` • Volta est. <strong>${formatMinutesHHMM(slot.minutes + dur)}</strong> (~${dur} min)`;
    }

    el.selectedSlotBanner.innerHTML = `
      <span>${mainTxt}${extraStr}</span>
      <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
        <button type="button" id="btn-slot-create-alarm" class="slot-alarm-mini">🔔 Alarme</button>
        <button type="button" id="btn-close-slot-banner" class="clear-btn" aria-label="Fechar">✕</button>
      </div>
    `;
    el.selectedSlotBanner.classList.remove("hidden");

    document.querySelectorAll(".time-slot.selected-slot").forEach((b) => b.classList.remove("selected-slot"));
    const btn = el.scheduleGrid.querySelector(`[data-slot-idx="${idx}"]`);
    if (btn) btn.classList.add("selected-slot");

    const alarmBtn = $("btn-slot-create-alarm");
    if (alarmBtn) {
      alarmBtn.addEventListener("click", () => openAlarmModal(idx, myStop ? "stop" : "pc"));
    }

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
     Itinerary Panel (Streets & Stops + Ida / Retorno + "Meu Ponto")
     ------------------------------------------------------------------------ */

  async function renderItineraryPanel() {
    if (!state.activeDirectionKey) return;
    el.itineraryContent.innerHTML = `<div class="loading-box">Carregando itinerário oficial...</div>`;

    const data = await loadItinerary(state.activeDirectionKey);
    if (!data) {
      el.itineraryContent.innerHTML = `<div class="empty-state">Itinerário não disponível para este sentido.</div>`;
      return;
    }

    const dirObj = state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey);
    const isRoundTrip = Boolean(dirObj && dirObj.is_round_trip && dirObj.return_seq > 0);
    const isReturnLeg = Boolean(isRoundTrip && state.tripLeg === "retorno");
    const retSeq = isRoundTrip ? Number(dirObj.return_seq) : 0;
    const retOffset = isRoundTrip ? Number(dirObj.return_offset_min || 0) : 0;

    // Filtra paradas pelo trecho (Ida ou Retorno Centro -> Estação) em linhas radiais de PC único
    const allStops = data.stops || [];
    const legStops = isRoundTrip
      ? isReturnLeg
        ? allStops.filter((st) => st.seq >= retSeq)
        : allStops.filter((st) => st.seq <= retSeq)
      : allStops;

    const q = state.itinFilter.trim().toLowerCase();
    const myStop = getActiveMyStop();

    if (state.itinMode === "streets") {
      // Deriva sequência limpa de ruas a partir das paradas do trecho ativo (Ida ou Retorno)
      const legStreets = [];
      let lastSt = "";
      legStops.forEach((st) => {
        if (st.street_name && st.street_name.toLowerCase() !== lastSt) {
          legStreets.push({ street: st.street_name, stop: st });
          lastSt = st.street_name.toLowerCase();
        }
      });

      const filteredStreets = legStreets.filter((item) => !q || item.street.toLowerCase().includes(q));
      if (filteredStreets.length === 0) {
        el.itineraryContent.innerHTML = `<div class="empty-state">Nenhuma rua encontrada para "${escapeHtml(state.itinFilter)}".</div>`;
        return;
      }

      const headerBanner = isRoundTrip
        ? `<li class="return-divider-item">${
            isReturnLeg
              ? `↩️ Trecho de Retorno (Centro → Estação) • saindo de ${escapeHtml(dirObj.return_stop_name)}`
              : `➡️ Trecho de Ida até o ponto de retorno (${escapeHtml(dirObj.return_stop_name)} • ~+${retOffset} min)`
          }</li>`
        : "";

      const html = filteredStreets
        .map(({ street, stop: matchStop }, i) => {
          const isFirst = i === 0 && !q;
          const isLast = i === filteredStreets.length - 1 && !q;
          const isMine =
            myStop &&
            (myStop.seq === matchStop.seq ||
              (myStop.street_name.toLowerCase() === street.toLowerCase() &&
                Math.abs(myStop.seq - matchStop.seq) <= 3));
          const latAttr = `data-lat="${matchStop.lat}" data-lon="${matchStop.lon}" data-stop-name="${escapeHtml(matchStop.stop_name)}"`;
          const markAttrs = `data-mark-stop="1" data-seq="${matchStop.seq}" data-stop-name="${escapeHtml(matchStop.stop_name)}" data-street-name="${escapeHtml(street)}" data-lat="${matchStop.lat}" data-lon="${matchStop.lon}" data-offset="${matchStop.time_offset_min}"`;
          const relOffset = isReturnLeg ? Math.max(0, matchStop.time_offset_min - retOffset) : matchStop.time_offset_min;
          const badge = isFirst
            ? isReturnLeg
              ? "Início do retorno (Centro)"
              : "Ponto inicial"
            : isLast
              ? isReturnLeg
                ? "Chegada na Estação"
                : isRoundTrip
                  ? "Ponto de retorno (Centro)"
                  : "Ponto final"
              : `Via ${i + 1}`;
          return `
            <li class="timeline-item ${isFirst ? "is-first" : ""} ${isLast ? "is-last" : ""} ${isMine ? "is-my-stop-item" : ""}">
              <span class="timeline-dot"></span>
              <div class="timeline-row-wrap">
                <button class="timeline-btn" type="button" ${latAttr}>
                  <span>
                    <span class="timeline-title">${escapeHtml(street)}</span>
                    <span class="timeline-sub">${badge} • +${relOffset} min${isReturnLeg ? " do retorno" : " da saída"}</span>
                  </span>
                </button>
                <button class="mark-stop-btn ${isMine ? "is-my-stop" : ""}" type="button" ${markAttrs}>${isMine ? "★ Seu Ponto" : "📍 Meu Ponto"}</button>
              </div>
            </li>
          `;
        })
        .join("");

      el.itineraryContent.innerHTML = `<ol class="timeline-list">${headerBanner}${html}</ol>`;
    } else {
      const stops = legStops.filter(
        (s) => !q || s.stop_name.toLowerCase().includes(q) || s.street_name.toLowerCase().includes(q)
      );
      if (stops.length === 0) {
        el.itineraryContent.innerHTML = `<div class="empty-state">Nenhum ponto de parada encontrado para "${escapeHtml(state.itinFilter)}".</div>`;
        return;
      }

      const headerBanner = isRoundTrip
        ? `<li class="return-divider-item">${
            isReturnLeg
              ? `↩️ Paradas do Retorno (Centro → Estação) • ${stops.length} pontos`
              : `➡️ Paradas da Ida (Estação → Centro) • ${stops.length} pontos`
          }</li>`
        : "";

      const html = stops
        .map((st, idx) => {
          const isFirst = idx === 0 && !q;
          const isLast = idx === stops.length - 1 && !q;
          const isMine = myStop && myStop.seq === st.seq;
          const relOffset = isReturnLeg ? Math.max(0, st.time_offset_min - retOffset) : st.time_offset_min;
          const markAttrs = `data-mark-stop="1" data-seq="${st.seq}" data-stop-name="${escapeHtml(st.stop_name)}" data-street-name="${escapeHtml(st.street_name)}" data-lat="${st.lat}" data-lon="${st.lon}" data-offset="${st.time_offset_min}"`;
          return `
            <li class="timeline-item ${isFirst ? "is-first" : ""} ${isLast ? "is-last" : ""} ${isMine ? "is-my-stop-item" : ""}">
              <span class="timeline-dot"></span>
              <div class="timeline-row-wrap">
                <button class="timeline-btn" type="button" data-lat="${st.lat}" data-lon="${st.lon}" data-stop-name="${escapeHtml(st.stop_name)}">
                  <span>
                    <span class="timeline-title">${escapeHtml(st.stop_name)}</span>
                    <span class="timeline-sub">Parada #${st.seq} • +${relOffset} min${isReturnLeg ? " do retorno" : " da saída"}</span>
                  </span>
                </button>
                <button class="mark-stop-btn ${isMine ? "is-my-stop" : ""}" type="button" ${markAttrs}>${isMine ? "★ Seu Ponto" : "📍 Meu Ponto"}</button>
              </div>
            </li>
          `;
        })
        .join("");

      el.itineraryContent.innerHTML = `<ol class="timeline-list">${headerBanner}${html}</ol>`;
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
    updateSettingsStartupSummary();
    syncBillingFromNative();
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

    // Clique fora fecha dropdown de busca e menu de sentido/modalidade
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-bar-wrap")) {
        el.searchDropdown.classList.add("hidden");
      }
      if (state.directionMenuOpen && !e.target.closest("#direction-dropdown")) {
        state.directionMenuOpen = false;
        renderLineHeader();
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

    // Prompt rápido ao favoritar: fixar na tela principal ou escolher outras linhas
    if (el.btnPromptPinStartup) {
      el.btnPromptPinStartup.addEventListener("click", () => {
        const code = el.btnPromptPinStartup.dataset.code || (state.lineData && state.lineData.route.short_name);
        if (code) {
          pinStartupLine(code, true);
          el.favStartupPromptText.textContent = `📌 Pronto! A linha ${code} agora abre direto na tela principal ao iniciar o app.`;
          el.btnPromptPinStartup.classList.add("hidden");
        }
      });
    }
    if (el.btnPromptPickStartup) {
      el.btnPromptPickStartup.addEventListener("click", () => {
        hideFavStartupPrompt();
        openStartupModal();
      });
    }
    if (el.btnPromptCloseStartup) {
      el.btnPromptCloseStartup.addEventListener("click", hideFavStartupPrompt);
    }

    // Barra rápida de linhas fixadas no topo da tela da linha
    if (el.startupLinesChips) {
      el.startupLinesChips.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-startup-open]");
        if (!btn) return;
        const code = btn.dataset.startupOpen;
        if (!state.lineData || state.lineData.route.short_name !== code) {
          openLine(code);
        }
      });
    }
    if (el.btnManageStartupBar) {
      el.btnManageStartupBar.addEventListener("click", openStartupModal);
    }
    if (el.btnOpenStartupManager) {
      el.btnOpenStartupManager.addEventListener("click", openStartupModal);
    }

    // Modal "Abrir na Tela Principal"
    if (el.btnCloseStartupModal) {
      el.btnCloseStartupModal.addEventListener("click", closeStartupModal);
    }
    if (el.btnDoneStartupModal) {
      el.btnDoneStartupModal.addEventListener("click", closeStartupModal);
    }
    if (el.startupModal) {
      el.startupModal.addEventListener("click", (e) => {
        if (e.target === el.startupModal) closeStartupModal();
      });
    }
    if (el.btnClearStartupLines) {
      el.btnClearStartupLines.addEventListener("click", () => {
        state.startupLines = [];
        saveStartupLines();
        renderStartupModalList();
      });
    }
    if (el.startupSearchInput) {
      el.startupSearchInput.addEventListener("input", (e) => {
        renderStartupSearchResults(e.target.value);
      });
    }
    if (el.startupSearchResults) {
      el.startupSearchResults.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-startup-add]");
        if (!btn) return;
        const code = btn.dataset.startupAdd;
        pinStartupLine(code, state.startupLines.length === 0);
        if (el.startupSearchInput) el.startupSearchInput.value = "";
        el.startupSearchResults.classList.add("hidden");
        renderStartupModalList();
      });
    }
    if (el.startupCandidatesList) {
      el.startupCandidatesList.addEventListener("click", (e) => {
        const primaryBtn = e.target.closest("[data-startup-primary]");
        if (primaryBtn) {
          pinStartupLine(primaryBtn.dataset.startupPrimary, true);
          renderStartupModalList();
          return;
        }
        const toggleEl = e.target.closest("[data-startup-toggle]");
        if (!toggleEl) return;
        const code = toggleEl.dataset.startupToggle;
        if (state.startupLines.includes(code)) {
          unpinStartupLine(code);
        } else {
          pinStartupLine(code, state.startupLines.length === 0);
        }
        renderStartupModalList();
      });
    }

    // Menu dropdown de Sentido / Modalidade (Paradora, Direta, PC1/PC2)
    if (el.directionDropdownTrigger) {
      el.directionDropdownTrigger.addEventListener("click", (e) => {
        e.stopPropagation();
        const dirs = (state.lineData && state.lineData.directions) || [];
        if (dirs.length <= 1) return;
        state.directionMenuOpen = !state.directionMenuOpen;
        renderLineHeader();
      });
    }

    el.directionTabs.addEventListener("click", (e) => {
      e.stopPropagation();
      const btn = e.target.closest("[data-dir-key]");
      if (!btn) return;
      state.activeDirectionKey = btn.dataset.dirKey;
      state.directionMenuOpen = false;
      state.tripLeg = "ida";
      state.selectedSlotIndex = null;
      // Se o dia ativo não tem partidas nessa modalidade (ex.: Direta só roda em Dia Útil), alterna para o primeiro dia com partidas
      const sched = (state.lineData && state.lineData.schedules[state.activeDirectionKey]) || {};
      if ((sched[state.activeDay] || []).length === 0) {
        if ((sched.util || []).length > 0) state.activeDay = "util";
        else if ((sched.sabado || []).length > 0) state.activeDay = "sabado";
        else if ((sched.domingo || []).length > 0) state.activeDay = "domingo";
      }
      renderLineHeader();
      if (state.activeTab === "schedule") renderSchedulePanel(false);
      else if (state.activeTab === "itinerary") renderItineraryPanel();
      else if (state.activeTab === "map") renderMapPanel();
    });

    // Alternador Ida vs Retorno (Centro -> Estação) em linhas radiais de PC único
    if (el.tripLegSwitcher) {
      el.tripLegSwitcher.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-leg]");
        if (!btn) return;
        state.tripLeg = btn.dataset.leg === "retorno" ? "retorno" : "ida";
        state.selectedSlotIndex = null;
        renderLineHeader();
        if (state.activeTab === "schedule") renderSchedulePanel(false);
        else if (state.activeTab === "itinerary") renderItineraryPanel();
      });
    }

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

    // Clique no itinerário: marcar "Meu Ponto" OU abrir o ponto no mapa
    el.itineraryContent.addEventListener("click", (e) => {
      const markBtn = e.target.closest("[data-mark-stop]");
      if (markBtn) {
        e.stopPropagation();
        const cur = getActiveMyStop();
        const seq = Number(markBtn.dataset.seq);
        if (cur && cur.seq === seq) {
          setMyStopForActiveDirection(null);
        } else {
          setMyStopForActiveDirection({
            seq,
            stop_name: markBtn.dataset.stopName,
            street_name: markBtn.dataset.streetName,
            lat: parseFloat(markBtn.dataset.lat),
            lon: parseFloat(markBtn.dataset.lon),
            time_offset_min: Number(markBtn.dataset.offset || 0),
          });
        }
        return;
      }
      const btn = e.target.closest("[data-lat]");
      if (!btn) return;
      const lat = parseFloat(btn.dataset.lat);
      const lon = parseFloat(btn.dataset.lon);
      const name = btn.dataset.stopName || "";
      state.mapMode = "interactive";
      setActiveTab("map");
      renderMapPanel({ lat, lon, name });
    });

    // Atalho "Marque seu ponto no Itinerário"
    if (el.btnPromptMyStop) {
      el.btnPromptMyStop.addEventListener("click", () => setActiveTab("itinerary"));
    }

    // Alarmes: abrir modal pelo cabeçalho ou pela linha
    if (el.btnAlarmsHeader) {
      el.btnAlarmsHeader.addEventListener("click", () => openAlarmModal(null));
    }
    if (el.btnAlarmLine) {
      el.btnAlarmLine.addEventListener("click", () => openAlarmModal(null));
    }
    if (el.btnCloseAlarmModal) {
      el.btnCloseAlarmModal.addEventListener("click", closeAlarmModal);
    }
    if (el.alarmModal) {
      el.alarmModal.addEventListener("click", (e) => {
        if (e.target === el.alarmModal) closeAlarmModal();
      });
    }
    if (el.alarmTimeSelect) el.alarmTimeSelect.addEventListener("change", updateAlarmPreview);
    if (el.alarmRefSelect) el.alarmRefSelect.addEventListener("change", updateAlarmPreview);
    if (el.alarmLeadSelect) el.alarmLeadSelect.addEventListener("change", updateAlarmPreview);
    if (el.alarmRepeatSelect) el.alarmRepeatSelect.addEventListener("change", updateAlarmPreview);
    if (el.btnSaveAlarm) el.btnSaveAlarm.addEventListener("click", saveNewAlarm);
    if (el.btnTestAlarmSound) el.btnTestAlarmSound.addEventListener("click", testAlarmNow);
    if (el.btnDismissRing) {
      el.btnDismissRing.addEventListener("click", () => el.alarmRingBanner.classList.add("hidden"));
    }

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
     Alarmes de Ônibus Favorito + Sinal Sonoro + Push Notification (Web & Android)
     ------------------------------------------------------------------------ */

  function hasNativeAndroidAlarm() {
    return Boolean(window.MeuBusaoAlarm && typeof window.MeuBusaoAlarm.scheduleAlarm === "function");
  }

  function playBusAlertSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [880, 1174.66, 1318.51];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        const start = ctx.currentTime + i * 0.18;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.26, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.34);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.36);
      });
    } catch {
      // ignora restrição de autoplay
    }
  }

  function updateAlarmHeaderBadge() {
    const count = state.alarms.length;
    if (!el.headerAlarmCount) return;
    if (count > 0) {
      el.headerAlarmCount.textContent = String(count);
      el.headerAlarmCount.classList.remove("hidden");
    } else {
      el.headerAlarmCount.classList.add("hidden");
    }
  }

  function computeNextTriggerTimestamp(triggerMinutes, repeatMode) {
    // Calcula próximo instante em UTC millis correspondente a triggerMinutes no fuso de BH (UTC-3)
    const now = new Date();
    const bh = getBHNow();
    const currentRealMin = bh.realMinutes;
    let deltaDays = 0;
    if (triggerMinutes <= currentRealMin) {
      deltaDays = 1;
    }

    const baseMs = now.getTime() + (triggerMinutes - currentRealMin) * 60000 - now.getSeconds() * 1000 - now.getMilliseconds();
    let targetMs = baseMs + deltaDays * 86400000;

    if (repeatMode === "weekdays") {
      // Garante que caia entre segunda e sexta no fuso de BH
      for (let guard = 0; guard < 4; guard++) {
        const wd = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(new Date(targetMs));
        if (wd !== "Sat" && wd !== "Sun") break;
        targetMs += 86400000;
      }
    }
    return Math.max(Date.now() + 5000, targetMs);
  }

  function openAlarmModal(prefillSlotIdx = null, prefillRef = null) {
    el.alarmFeedback.classList.add("hidden");

    const hasLineOpen = state.currentView === "line" && state.lineData && state.activeDirectionKey;
    if (hasLineOpen) {
      el.alarmCreateBlock.classList.remove("hidden");
      const route = state.lineData.route;
      const dirObj = state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey);
      const slots = (state.lineData.schedules[state.activeDirectionKey] || {})[state.activeDay] || [];
      const myStop = getActiveMyStop();

      el.alarmFormHeading.textContent = `Alarme — Linha ${route.short_name}`;
      el.alarmFormSub.textContent = `${route.long_name} (${dirObj ? dirObj.direction_name : ""})`;

      if (myStop) {
        el.alarmRefField.classList.remove("hidden");
        el.alarmRefSelect.value = prefillRef || "stop";
      } else {
        el.alarmRefField.classList.add("hidden");
        el.alarmRefSelect.value = "pc";
      }

      const bh = getBHNow();
      let defaultIdx = prefillSlotIdx;
      if (defaultIdx === null || defaultIdx === undefined || !slots[defaultIdx]) {
        const offset = myStop && el.alarmRefSelect.value === "stop" ? Number(myStop.time_offset_min || 0) : 0;
        const found = slots.findIndex((s) => s.minutes + offset >= bh.minutes);
        defaultIdx = found >= 0 ? found : 0;
      }

      el.alarmTimeSelect.innerHTML = slots
        .map((s, idx) => {
          const stopSuffix = myStop ? ` (no seu ponto ~${formatMinutesHHMM(s.minutes + myStop.time_offset_min)})` : "";
          return `<option value="${idx}" ${idx === defaultIdx ? "selected" : ""}>${s.time}${stopSuffix}</option>`;
        })
        .join("");

      if (slots.length === 0) {
        el.alarmCreateBlock.classList.add("hidden");
      } else {
        updateAlarmPreview();
      }
    } else {
      el.alarmCreateBlock.classList.add("hidden");
    }

    renderAlarmsList();
    el.alarmModal.classList.remove("hidden");
  }

  function closeAlarmModal() {
    el.alarmModal.classList.add("hidden");
  }

  function getSelectedAlarmDetails() {
    if (!state.lineData || !state.activeDirectionKey) return null;
    const slots = (state.lineData.schedules[state.activeDirectionKey] || {})[state.activeDay] || [];
    const idx = Number(el.alarmTimeSelect.value || 0);
    const slot = slots[idx];
    if (!slot) return null;

    const route = state.lineData.route;
    const dirObj = state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey);
    const myStop = getActiveMyStop();
    const useStop = Boolean(myStop && el.alarmRefSelect.value === "stop");
    const offset = useStop ? Number(myStop.time_offset_min || 0) : 0;
    const busMinutes = (slot.minutes + offset) % 1440;
    const leadMin = Number(el.alarmLeadSelect.value || 10);
    const triggerMinutes = ((busMinutes - leadMin) % 1440 + 1440) % 1440;
    const repeat = el.alarmRepeatSelect.value || "once";

    return {
      routeCode: route.short_name,
      routeName: route.long_name,
      directionName: dirObj ? dirObj.direction_name : "",
      departureTime: slot.time,
      targetTime: formatMinutesHHMM(busMinutes),
      triggerTime: formatMinutesHHMM(triggerMinutes),
      triggerMinutes,
      leadMin,
      repeat,
      useStop,
      stopName: useStop ? myStop.stop_name : "",
      offset,
    };
  }

  function updateAlarmPreview() {
    const info = getSelectedAlarmDetails();
    if (!info || !el.alarmPreviewBox) return;
    const whereTxt = info.useStop
      ? `chegada prevista no seu ponto (<strong>${escapeHtml(info.stopName)}</strong>) às <strong>${info.targetTime}</strong>`
      : `saída às <strong>${info.targetTime}</strong>`;
    const leadTxt = info.leadMin === 0 ? "na hora exata" : `${info.leadMin} min antes`;
    el.alarmPreviewBox.innerHTML = `
      🔔 O sinal e a notificação tocarão às <strong>${info.triggerTime}</strong> (${leadTxt} da ${whereTxt}).
    `;
  }

  async function requestWebNotificationPermission() {
    if (hasNativeAndroidAlarm()) return true;
    if (!("Notification" in window)) return false;
    if (Notification.permission === "granted") return true;
    if (Notification.permission !== "denied") {
      try {
        const res = await Notification.requestPermission();
        return res === "granted";
      } catch {
        return false;
      }
    }
    return false;
  }

  async function saveNewAlarm() {
    const info = getSelectedAlarmDetails();
    if (!info) return;

    await requestWebNotificationPermission();

    // Favorita automaticamente a linha se ainda não estiver nos favoritos
    if (!state.favorites.includes(info.routeCode)) {
      state.favorites.unshift(info.routeCode);
      saveJSON(STORAGE_FAVS, state.favorites);
      updateFavoriteButton();
    }

    const id = Math.floor(Date.now() % 2000000000);
    const title = `🚌 Meu Busão — Linha ${info.routeCode} (${info.targetTime})`;
    const body = info.useStop
      ? `Hora de sair! Ônibus ${info.routeCode} chega em ${info.stopName} às ${info.targetTime} (saída ${info.departureTime}).`
      : `Hora de sair! Ônibus ${info.routeCode} (${info.directionName}) sai às ${info.targetTime}.`;

    const triggerAtMs = computeNextTriggerTimestamp(info.triggerMinutes, info.repeat);
    const alarmObj = {
      id,
      ...info,
      title,
      body,
      triggerAtMs,
    };

    state.alarms.unshift(alarmObj);
    saveJSON(STORAGE_ALARMS, state.alarms);
    updateAlarmHeaderBadge();
    renderAlarmsList();

    if (hasNativeAndroidAlarm()) {
      try {
        window.MeuBusaoAlarm.scheduleAlarm(
          id,
          info.routeCode,
          info.routeName,
          info.directionName,
          info.targetTime,
          triggerAtMs,
          title,
          body,
          info.repeat
        );
      } catch {
        // fallback silencioso
      }
    }

    el.alarmFeedback.textContent = hasNativeAndroidAlarm()
      ? `Alarme salvo! O celular tocará e exibirá notificação às ${info.triggerTime} (mesmo com a tela bloqueada).`
      : `Alarme salvo para às ${info.triggerTime}! Mantenha o app/aba aberto para tocar no navegador (no App Android toca mesmo fechado).`;
    el.alarmFeedback.classList.remove("hidden");
  }

  function deleteAlarm(alarmId) {
    state.alarms = state.alarms.filter((a) => a.id !== alarmId);
    saveJSON(STORAGE_ALARMS, state.alarms);
    if (hasNativeAndroidAlarm() && typeof window.MeuBusaoAlarm.cancelAlarm === "function") {
      try {
        window.MeuBusaoAlarm.cancelAlarm(alarmId);
      } catch {
        // ignore
      }
    }
    updateAlarmHeaderBadge();
    renderAlarmsList();
  }

  async function testAlarmNow() {
    const info = getSelectedAlarmDetails();
    const title = info ? `🚌 Teste — Linha ${info.routeCode} (${info.targetTime})` : "🚌 Teste de Alarme — Meu Busão";
    const body = info
      ? `Sinal funcionando! Seu aviso tocará às ${info.triggerTime} para pegar o ônibus ${info.routeCode}.`
      : "Sinal sonoro e notificação do Meu Busão funcionando corretamente!";

    playBusAlertSound();
    showInAppAlarmBanner(title, body);

    if (hasNativeAndroidAlarm() && typeof window.MeuBusaoAlarm.testNotification === "function") {
      try {
        window.MeuBusaoAlarm.testNotification(title, body);
      } catch {
        // ignore
      }
    } else if (await requestWebNotificationPermission()) {
      try {
        new Notification(title, { body, icon: "./icon.svg" });
      } catch {
        // ignore
      }
    }
  }

  function showInAppAlarmBanner(title, body) {
    if (!el.alarmRingBanner) return;
    el.alarmRingTitle.textContent = title;
    el.alarmRingBody.textContent = body;
    el.alarmRingBanner.classList.remove("hidden");
  }

  function checkWebAlarmsTick() {
    if (state.alarms.length === 0 || hasNativeAndroidAlarm()) return;
    const bh = getBHNow();
    const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

    state.alarms.forEach((alarm) => {
      if (alarm.repeat === "weekdays" && bh.todayType !== "util") return;
      if (alarm.triggerMinutes !== bh.minutes) return;
      const fireKey = `${alarm.id}_${todayKey}_${bh.minutes}`;
      if (state.firedAlarmsToday[fireKey]) return;
      state.firedAlarmsToday[fireKey] = true;

      playBusAlertSound();
      showInAppAlarmBanner(alarm.title, alarm.body);
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          new Notification(alarm.title, { body: alarm.body, icon: "./icon.svg" });
        } catch {
          // ignore
        }
      }
      if (alarm.repeat === "once") {
        deleteAlarm(alarm.id);
      }
    });
  }

  function renderAlarmsList() {
    if (!el.alarmsListContainer) return;
    if (state.alarms.length === 0) {
      el.alarmsListContainer.innerHTML = `<div class="empty-state" style="padding:16px;">Nenhum alarme ativo. Abra a linha do seu ônibus favorito e toque em <strong>🔔 Alarme</strong>.</div>`;
      return;
    }

    const repLabel = { once: "Uma vez", weekdays: "Dias úteis", daily: "Todos os dias" };
    el.alarmsListContainer.innerHTML = state.alarms
      .map(
        (a) => `
        <div class="alarm-item-card">
          <div class="alarm-item-info">
            <span class="alarm-item-title">🔔 ${escapeHtml(a.triggerTime)} • Linha ${escapeHtml(a.routeCode)} (${escapeHtml(a.targetTime)})</span>
            <span class="alarm-item-sub">${a.useStop ? `📍 ${escapeHtml(a.stopName)} • ` : ""}${repLabel[a.repeat] || "Uma vez"} • ${a.leadMin > 0 ? `${a.leadMin} min antes` : "Na hora"}</span>
          </div>
          <button type="button" class="alarm-del-btn" data-del-alarm="${a.id}">Remover</button>
        </div>
      `
      )
      .join("");

    el.alarmsListContainer.querySelectorAll("[data-del-alarm]").forEach((btn) => {
      btn.addEventListener("click", () => deleteAlarm(Number(btn.dataset.delAlarm)));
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
     Google Play Billing — Versão Sem Anúncios (Compra Única: remove_ads)
     ------------------------------------------------------------------------ */

  function hasNativeBillingBridge() {
    return !!(window.MeuBusaoBilling && typeof window.MeuBusaoBilling.purchaseRemoveAds === "function");
  }

  function updateBillingUI(adFree, formattedPrice, statusMessage) {
    if (!el.btnBuyRemoveAds) return;

    const nativeAvailable = hasNativeBillingBridge();
    const isAdFree = !!adFree;

    if (!nativeAvailable) {
      if (el.billingActiveBadge) el.billingActiveBadge.classList.add("hidden");
      if (el.billingActionsRow) el.billingActionsRow.classList.add("hidden");
      if (el.billingWebNote) el.billingWebNote.classList.remove("hidden");
      if (el.billingPill) el.billingPill.textContent = "App Android";
      return;
    }

    if (el.billingWebNote) el.billingWebNote.classList.add("hidden");

    if (isAdFree) {
      if (el.billingActiveBadge) el.billingActiveBadge.classList.remove("hidden");
      if (el.billingActionsRow) el.billingActionsRow.classList.add("hidden");
      if (el.billingPill) el.billingPill.textContent = "Ativo";
      if (el.billingDesc) {
        el.billingDesc.textContent =
          "Obrigado por apoiar o Meu Busão! O banner de propaganda foi removido permanentemente.";
      }
      const webAdFooter = $("web-ad-footer");
      if (webAdFooter) webAdFooter.classList.add("hidden");
      document.body.classList.remove("has-web-ad");
    } else {
      if (el.billingActiveBadge) el.billingActiveBadge.classList.add("hidden");
      if (el.billingActionsRow) el.billingActionsRow.classList.remove("hidden");
      if (el.billingPill) el.billingPill.textContent = "Compra única";
      if (el.billingDesc) {
        el.billingDesc.textContent =
          "Remova permanentemente o banner de propaganda do rodapé com um pagamento único pela Google Play.";
      }
      const priceStr = (formattedPrice || "").trim();
      el.btnBuyRemoveAds.textContent = priceStr
        ? `Remover anúncios — ${priceStr}`
        : "Remover anúncios";
    }

    if (el.billingFeedback) {
      const msg = (statusMessage || "").trim();
      if (msg) {
        el.billingFeedback.textContent = msg;
        el.billingFeedback.classList.remove("hidden");
        el.billingFeedback.classList.toggle("is-success", isAdFree);
      } else if (!statusMessage) {
        // Mantém oculto se não houver nova mensagem de status
      }
    }
  }

  function syncBillingFromNative() {
    if (!hasNativeBillingBridge()) {
      updateBillingUI(false, "", "");
      return;
    }
    try {
      const adFree = !!window.MeuBusaoBilling.isAdFree();
      const price = String(window.MeuBusaoBilling.getPrice() || "");
      updateBillingUI(adFree, price, "");
    } catch {
      updateBillingUI(false, "", "");
    }
  }

  function bindBillingEvents() {
    if (el.btnBuyRemoveAds) {
      el.btnBuyRemoveAds.addEventListener("click", () => {
        if (!hasNativeBillingBridge()) return;
        if (el.billingFeedback) {
          el.billingFeedback.textContent = "Abrindo pagamento seguro da Google Play...";
          el.billingFeedback.classList.remove("hidden", "is-success");
        }
        try {
          window.MeuBusaoBilling.purchaseRemoveAds();
        } catch {
          if (el.billingFeedback) {
            el.billingFeedback.textContent = "Não foi possível iniciar a compra agora.";
          }
        }
      });
    }
    if (el.btnRestorePurchase) {
      el.btnRestorePurchase.addEventListener("click", () => {
        if (!hasNativeBillingBridge()) return;
        if (el.billingFeedback) {
          el.billingFeedback.textContent = "Verificando compras na sua conta Google Play...";
          el.billingFeedback.classList.remove("hidden", "is-success");
        }
        try {
          window.MeuBusaoBilling.restorePurchases();
        } catch {
          if (el.billingFeedback) {
            el.billingFeedback.textContent = "Não foi possível consultar a Google Play agora.";
          }
        }
      });
    }
  }

  window.onMeuBusaoBillingUpdate = function (adFree, formattedPrice, statusMessage) {
    updateBillingUI(adFree, formattedPrice, statusMessage);
  };

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */

  async function init() {
    bindEvents();
    bindBillingEvents();
    syncBillingFromNative();
    initWebAdSenseBanner();
    updateAlarmHeaderBadge();
    startLiveTimers();
    setInterval(checkWebAlarmsTick, 10000);
    await Promise.all([fetchStatus(), fetchAllLines()]);

    // Se abriu com ?linha=51 na URL (ou via clique na notificação push do Android!), abre direto!
    // Caso contrário, se o usuário fixou linha(s) para a tela principal, abre direto a 1ª linha marcada!
    const params = new URLSearchParams(window.location.search);
    const initialLine = params.get("linha");
    if (initialLine) {
      openLine(initialLine, false);
    } else if (state.startupLines && state.startupLines.length > 0) {
      openLine(state.startupLines[0], false);
    }
  }

  init();
})();
