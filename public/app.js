/* ==========================================================================
   Meu Busão — Aplicação Mobile-First (SUMOB / BHTrans)
   ========================================================================== */

(function () {
  "use strict";

  const STORAGE_FAVS = "meubusao_favorites_v1";
  const STORAGE_FAV_DIRECTIONS = "meubusao_fav_directions_v1";
  const STORAGE_STARTUP_LINES = "meubusao_startup_lines_v1";
  const STORAGE_RECENT = "meubusao_recent_v1";
  const STORAGE_GMAPS_KEY = "meubusao_gmaps_key_v1";
  const STORAGE_MY_STOPS = "meubusao_my_stops_v1";
  const STORAGE_ALARMS = "meubusao_alarms_v1";
  const STORAGE_REVIEW_PROMPT = "meubusao_review_prompt_v1";
  const STORAGE_TRUSTED_CONTACT = "meubusao_trusted_contact_v1";
  const STORAGE_ACTIVE_TRIP = "meubusao_active_trip_v1";
  const PLAY_STORE_APP_URL = "https://play.google.com/store/apps/details?id=br.com.meubusao.bh";
  const WEB_APP_URL = "https://meubusao.app";

  function storageKeyForCity(baseKey, cityId) {
    const cid = String(cityId || state.cityId || "bh").toLowerCase();
    return cid === "bh" ? baseKey : `${baseKey}_${cid}`;
  }

  function cityDataPath(relPath) {
    const clean = String(relPath || "").replace(/^\/+/, "");
    const cid = String(state.cityId || "bh").toLowerCase();
    return cid === "bh" ? clean : `cities/${cid}/${clean}`;
  }

  const STORAGE_WEB_HERO_COLLAPSED = "meubusao_web_hero_collapsed_v1";

  function isAndroidAppEnv() {
    return (
      window.location.hostname === "appassets.androidplatform.net" ||
      /MeuBusaoAndroid/i.test(navigator.userAgent || "")
    );
  }

  function isDesktopSplit() {
    return typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1024px)").matches;
  }

  function parseLineRef(rawRef) {
    const raw = String(rawRef || "").trim();
    if (/^rmbh:/i.test(raw)) {
      const code = raw.slice(5).trim();
      return { code, sourceCity: "rmbh", key: `rmbh:${code}`, isMetro: true };
    }
    const cid = String(state.cityId || "bh").toLowerCase();
    return { code: raw, sourceCity: cid, key: raw, isMetro: cid === "rmbh" };
  }

  function isMetroRoute(route) {
    if (!route) return false;
    return Boolean(
      route.is_metropolitano ||
        route.source_city === "rmbh" ||
        String(route.color || "").replace("#", "").toUpperCase() === "B91C1C"
    );
  }

  function lineKeyOf(route) {
    if (!route) return "";
    if (route.line_key) return String(route.line_key);
    const code = String(route.short_name || "").trim();
    if (!code) return "";
    if (state.cityId === "bh" && isMetroRoute(route)) {
      return `rmbh:${code}`;
    }
    return code;
  }

  function lineDisplayCode(ref) {
    const s = String(ref || "").trim();
    return /^rmbh:/i.test(s) ? s.slice(5).trim() : s;
  }

  function activeLineCityId() {
    const r = state.lineData && state.lineData.route;
    if (r && r.source_city) return String(r.source_city).toLowerCase();
    if (r && state.cityId === "bh" && isMetroRoute(r)) return "rmbh";
    return String(state.cityId || "bh").toLowerCase();
  }

  function getCombinedLines() {
    return state.cityId === "bh" && state.metroLines.length
      ? state.allLines.concat(state.metroLines)
      : state.allLines;
  }

  const state = {
    allLines: [],
    metroLines: [],
    metroLinesLoaded: false,
    metroLinesLoading: null,
    metroListLimit: 120,
    category: "all",
    searchQuery: "",
    favorites: loadJSON(STORAGE_FAVS, []),
    favoriteDirections: loadJSON(STORAGE_FAV_DIRECTIONS, {}), // line_key -> { direction_key, mode_label, pc_label }
    startupLines: loadJSON(STORAGE_STARTUP_LINES, []),
    recent: loadJSON(STORAGE_RECENT, []),
    myStops: loadJSON(STORAGE_MY_STOPS, {}), // direction_key -> { stop_name, street_name, seq, lat, lon, time_offset_min }
    alarms: loadJSON(STORAGE_ALARMS, []),
    firedAlarmsToday: {}, // alarmId + dateKey -> true

    currentView: "browser", // 'browser' | 'line' | 'route' | 'nearby' | 'explore'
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
    expandedStreetGroups: {},
    nearestStopResult: null,

    mapMode: "interactive", // 'interactive' | 'gmaps-embed'
    mapLayer: "streets", // 'streets' | 'satellite'
    leafletMap: null,
    leafletLayers: { base: null, routeGroup: null, liveBusGroup: null },
    googleMap: null,
    googleOverlays: [],
    googleMapsApiKey: localStorage.getItem(STORAGE_GMAPS_KEY) || "",
    googleMapsLoaded: false,
    googleMapsFailed: false,

    // v1.5.0 — Como Chegar, Perto de Mim, Explore BH, Share e Tempo Real PBH
    exploreData: null,
    stopsIndex: null,
    metroStopsIndex: null,
    mergedStopsIndex: null,
    includeMetroInRouting: true,
    stopsCatalog: null,
    routeOrigin: null,
    routeDest: null,
    nearbyRadius: 300,
    nearbyCoords: null,
    exploreFilter: { query: "", type: "all", region: "all" },
    liveBusEnabled: false,
    liveBusTimer: null,
    liveVehiclesCache: null,
    liveVehiclesInFlight: null,
    liveBusFetching: false,
    liveBusMarkers: new Map(),
    liveVisibilityBound: false,
    myStopGpsTimer: null,
    lastNextBusShare: null,

    // v2.0 — Reportes Colaborativos, Notícias Oficiais, Ouvidoria e Multi-Cidades
    cityId: "bh",
    sessionLineOpens: 0,
    citiesRegistry: null,
    activeCity: null,
    newsData: null,
    urgentNewsDismissed: false,
    lineReports: null,
    reportModalSlotTime: "",
    reportVehicleNumber: "",
    selectedReportTags: [],
    reportEncourageIdx: 0,

    simulatedMinutes: null, // null = tempo real BH
    serverMeta: null,

    // Avaliação Google Play & "Estou a caminho."
    tripShare: {
      statusKey: "ongoing",
      gps: null,
      nearestStop: null,
      nearestStopIdx: -1,
      loadingGps: false,
      gpsError: "",
      stops: [],
    },
    activeTrip: loadJSON(STORAGE_ACTIVE_TRIP, null),
    isFirstVisitCityPending: false,
  };

  function loadCityScopedUserState(cityId) {
    const cid = String(cityId || "bh").toLowerCase();
    state.favorites = loadJSON(storageKeyForCity(STORAGE_FAVS, cid), []);
    state.favoriteDirections = loadJSON(storageKeyForCity(STORAGE_FAV_DIRECTIONS, cid), {});
    state.startupLines = loadJSON(storageKeyForCity(STORAGE_STARTUP_LINES, cid), []);
    state.recent = loadJSON(storageKeyForCity(STORAGE_RECENT, cid), []);
    state.myStops = loadJSON(storageKeyForCity(STORAGE_MY_STOPS, cid), {});
    state.alarms = loadJSON(storageKeyForCity(STORAGE_ALARMS, cid), []);
    state.firedAlarmsToday = {};
  }

  // DOM refs
  const $ = (id) => document.getElementById(id);

  const el = {
    btnHome: $("btn-home"),
    headerCitySubtitle: $("header-city-subtitle"),
    clockBox: $("live-clock-box"),
    clockTime: $("clock-time"),
    btnAlarmsHeader: $("btn-alarms-header"),
    headerAlarmCount: $("header-alarm-count"),
    btnSettings: $("btn-settings"),

    searchInput: $("line-search-input"),
    btnClearSearch: $("btn-clear-search"),
    btnOpenList: $("btn-open-list"),
    searchDropdown: $("search-dropdown"),
    appModeNav: $("app-mode-nav"),
    navNewsDot: $("nav-news-dot"),

    urgentNewsBanner: $("urgent-news-banner"),
    btnOpenUrgentNews: $("btn-open-urgent-news"),
    urgentNewsText: $("urgent-news-text"),
    btnDismissUrgentNews: $("btn-dismiss-urgent-news"),

    simBanner: $("sim-time-banner"),
    simTimeLabel: $("sim-time-label"),
    btnResetNow: $("btn-reset-now"),

    alarmRingBanner: $("alarm-ring-banner"),
    alarmRingTitle: $("alarm-ring-title"),
    alarmRingBody: $("alarm-ring-body"),
    btnDismissRing: $("btn-dismiss-ring"),

    viewBrowser: $("view-browser"),
    viewLine: $("view-line"),
    viewRoutePlanner: $("view-route-planner"),
    viewNearby: $("view-nearby"),
    viewExplore: $("view-explore"),
    viewNews: $("view-news"),

    quickSection: $("quick-access-section"),
    quickTitle: $("quick-access-title"),
    quickChips: $("quick-access-chips"),
    countAll: $("count-all"),
    countMetro: $("count-metro"),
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

    settingsCitySummary: $("settings-city-summary"),
    btnOpenCityModal: $("btn-open-city-modal"),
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

    holidayBanner: $("holiday-banner"),
    nextBusCard: $("next-bus-card"),
    nextBusStatusLabel: $("next-bus-status-label"),
    nextBusCountdown: $("next-bus-countdown"),
    nextBusTime: $("next-bus-time"),
    nextBusSubinfo: $("next-bus-subinfo"),
    btnJumpCurrent: $("btn-jump-current"),
    btnShareNextBus: $("btn-share-next-bus"),
    intervalProgressWrap: $("interval-progress-wrap"),
    intervalProgressFill: $("interval-progress-fill"),
    nextBusNeighbors: $("next-bus-neighbors"),
    myStopEtaCard: $("my-stop-eta-card"),
    btnPromptMyStop: $("btn-prompt-my-stop"),
    liveReportsBox: $("live-reports-box"),
    liveReportsSub: $("live-reports-sub"),
    btnOpenReportModal: $("btn-open-report-modal"),
    liveReportsList: $("live-reports-list"),
    liveReportsStats: $("live-reports-stats"),
    selectedSlotBanner: $("selected-slot-banner"),
    scheduleHeading: $("schedule-heading"),
    scheduleSummaryText: $("schedule-summary-text"),
    scheduleGrid: $("schedule-grid"),
    btnOfficialComplaint: $("btn-official-complaint"),
    btnOfficialOmbudsman: $("btn-official-ombudsman"),

    btnSeeRouteMap: $("btn-see-route-map"),
    itinFilterInput: $("itin-filter-input"),
    btnNearestStopItin: $("btn-nearest-stop-itin"),
    itinNearestBanner: $("itin-nearest-banner"),
    itineraryContent: $("itinerary-content"),

    interactiveLayerControls: $("interactive-layer-controls"),
    btnLiveBusGps: $("btn-live-bus-gps"),
    liveBusStatus: $("live-bus-status"),
    mlegMyStopWrap: $("mleg-mystop-wrap"),
    mlegLiveWrap: $("mleg-live-wrap"),
    btnLayerToggle: $("btn-layer-toggle"),
    btnFitRoute: $("btn-fit-route"),
    interactiveMapWrap: $("interactive-map-wrap"),
    routeMap: $("route-map"),
    gmapsEmbedWrap: $("gmaps-embed-wrap"),
    gmapsIframe: $("gmaps-iframe"),
    mapRouteSummary: $("map-route-summary"),
    btnOpenGoogleMaps: $("btn-open-google-maps"),

    // v1.5.0 — Como Chegar
    routeOriginInput: $("route-origin-input"),
    routeOriginResults: $("route-origin-results"),
    btnRouteUseGps: $("btn-route-use-gps"),
    btnRouteSwap: $("btn-route-swap"),
    routeDestInput: $("route-dest-input"),
    routeDestResults: $("route-dest-results"),
    routeQuickDests: $("route-quick-dests"),
    routeMetroToggleWrap: $("route-metro-toggle-wrap"),
    routeIncludeMetro: $("route-include-metro"),
    btnPlanRoute: $("btn-plan-route"),
    routeResults: $("route-results"),

    // v1.5.0 — Perto de Mim
    nearbyMetroToggleWrap: $("nearby-metro-toggle-wrap"),
    nearbyIncludeMetro: $("nearby-include-metro"),
    nearbyPresetRow: $("nearby-preset-row"),
    btnNearbyLocate: $("btn-nearby-locate"),
    nearbyResults: $("nearby-results"),

    // v1.5.0 — Explore (Multi-Cidades)
    exploreTitle: $("explore-title"),
    exploreIntroSub: $("explore-intro-sub"),
    exploreSearchInput: $("explore-search-input"),
    exploreCountAll: $("explore-count-all"),
    exploreCountTurismo: $("explore-count-turismo"),
    exploreCountBars: $("explore-count-bars"),
    exploreCountRestaurants: $("explore-count-restaurants"),
    exploreRegionSelect: $("explore-region-select"),
    exploreList: $("explore-list"),

    // v2.0 — Notícias Oficiais, Modal de Reportes e Modal Multi-Cidades
    newsTitle: $("news-title"),
    newsIntroSub: $("news-intro-sub"),
    newsSourceLabel: $("news-source-label"),
    btnRefreshNews: $("btn-refresh-news"),
    btnOpenNewsPortal: $("btn-open-news-portal"),
    newsList: $("news-list"),

    reportModal: $("report-modal"),
    reportModalContext: $("report-modal-context"),
    btnCloseReportModal: $("btn-close-report-modal"),
    reportEncouragementBox: $("report-encouragement-box"),
    reportVehicleRuleBadge: $("report-vehicle-rule-badge"),
    reportLiveVehiclesWrap: $("report-live-vehicles-wrap"),
    reportLiveVehiclesChips: $("report-live-vehicles-chips"),
    reportVehicleInput: $("report-vehicle-input"),
    btnClearReportVehicle: $("btn-clear-report-vehicle"),
    reportCategoriesContainer: $("report-categories-container"),
    reportModalFeedback: $("report-modal-feedback"),
    reportSelectedCount: $("report-selected-count"),
    btnSubmitReport: $("btn-submit-report"),

    cityModal: $("city-modal"),
    btnCloseCityModal: $("btn-close-city-modal"),
    cityListContainer: $("city-list-container"),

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

  function normalizeText(str) {
    return String(str ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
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
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(now);

    const map = {};
    for (const p of parts) map[p.type] = p.value;

    const year = parseInt(map.year, 10);
    const month = parseInt(map.month, 10);
    const day = parseInt(map.day, 10);
    const hour = parseInt(map.hour, 10) % 24;
    const minute = parseInt(map.minute, 10);
    const second = parseInt(map.second, 10);
    const weekday = map.weekday; // Mon, Tue, ..., Sat, Sun

    const activeCityObj = getActiveCityObj();
    const holidayName =
      window.MEUBUSAO_HOLIDAYS && typeof window.MEUBUSAO_HOLIDAYS.getCityHolidayForDateParts === "function"
        ? window.MEUBUSAO_HOLIDAYS.getCityHolidayForDateParts(year, month, day, activeCityObj)
        : window.MEUBUSAO_HOLIDAYS && typeof window.MEUBUSAO_HOLIDAYS.getBHHolidayForDateParts === "function"
          ? window.MEUBUSAO_HOLIDAYS.getBHHolidayForDateParts(year, month, day)
          : null;

    let todayType = "util";
    if (holidayName || weekday === "Sun") todayType = "domingo";
    else if (weekday === "Sat") todayType = "sabado";

    const realMinutes = hour * 60 + minute;
    const activeMinutes = state.simulatedMinutes !== null ? state.simulatedMinutes : realMinutes;

    return {
      year,
      month,
      day,
      holidayName,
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

  async function fetchStaticJSON(relPath) {
    if (window.MEUBUSAO_LIVE_SYNC && typeof window.MEUBUSAO_LIVE_SYNC.fetchStaticWithLiveFallback === "function") {
      return await window.MEUBUSAO_LIVE_SYNC.fetchStaticWithLiveFallback(relPath);
    }
    const res = await fetch(`./data/${relPath}`);
    if (res.status === 404) throw new Error("NOT_FOUND");
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    return await res.json();
  }

  async function fetchStatus() {
    try {
      const isStatic = await detectDataMode();
      const isBH = state.cityId === "bh";
      let data = isBH ? state._initialStatus : null;
      if (!data) {
        data = isStatic || !isBH ? await fetchStaticJSON(cityDataPath("status.json")) : await (await fetch("./api/status")).json();
      }
      state.serverMeta = data.meta || {};
      if (!state.googleMapsApiKey && data.google_maps_api_key) {
        state.googleMapsApiKey = data.google_maps_api_key;
      }
      if (el.btnSyncNow) {
        el.btnSyncNow.classList.toggle("hidden", !isBH);
      }
      const feedDate = formatFeedVersion(state.serverMeta.feed_version);
      const agencyShort = String((getActiveCityObj().agency || "SUMOB")).split("/")[0].trim();
      if (el.feedBadgeInline) {
        el.feedBadgeInline.textContent = feedDate ? `${agencyShort} ${feedDate}` : agencyShort;
      }
      updateSettingsModalMeta();
    } catch {
      // silently ignore
    }
  }

  async function fetchMetroLinesForBH() {
    if (state.cityId !== "bh") return [];
    if (state.metroLinesLoaded) return state.metroLines;
    if (state.metroLinesLoading) return state.metroLinesLoading;
    state.metroLinesLoading = (async () => {
      try {
        const data = await fetchStaticJSON("cities/rmbh/lines.json");
        if (state.cityId !== "bh") return [];
        const raw = (data && data.lines) || [];
        state.metroLines = raw.map((l) => ({
          ...l,
          source_city: "rmbh",
          is_metropolitano: 1,
          line_key: `rmbh:${l.short_name}`,
        }));
        state.metroLinesLoaded = true;
        if (el.countMetro) {
          el.countMetro.textContent = String(state.metroLines.length);
        }
        updateDesktopSidebarSummary();
        renderQuickAccess();
        if (state.currentView === "browser" && (state.searchQuery || state.category === "metropolitano" || state.category === "favorites")) {
          renderLinesList();
        } else if (state.searchQuery) {
          renderSearchDropdown();
        }
        return state.metroLines;
      } catch {
        return [];
      } finally {
        state.metroLinesLoading = null;
      }
    })();
    return state.metroLinesLoading;
  }

  async function fetchAllLines() {
    try {
      const isStatic = await detectDataMode();
      const isBH = state.cityId === "bh";
      const data = isStatic || !isBH ? await fetchStaticJSON(cityDataPath("lines.json")) : await (await fetch("./api/lines")).json();
      state.allLines = data.lines || [];
      el.countAll.textContent = String(state.allLines.length);
      updateDesktopSidebarSummary();
      renderQuickAccess();
      renderLinesList();
      if (isBH) {
        // Carrega linhas metropolitanas da RMBH em segundo plano sem atrasar a abertura de BH
        fetchMetroLinesForBH().catch(() => null);
      }
    } catch (err) {
      el.linesList.innerHTML = `<div class="empty-state">Não foi possível carregar as linhas de ônibus. Tente recarregar a página.</div>`;
    }
  }

  function populateExploreRegions(data) {
    if (!el.exploreRegionSelect) return;
    const city = getActiveCityObj();
    const places = (data && data.places) || [];
    const regions = Array.isArray(data && data.regions) && data.regions.length
      ? data.regions
      : Array.from(new Set(places.map((p) => p.region).filter(Boolean)));
    const prev = state.exploreFilter.region || "all";
    const opts = [`<option value="all">Todas as regiões (${escapeHtml(city.name)})</option>`].concat(
      regions.map((r) => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`)
    );
    el.exploreRegionSelect.innerHTML = opts.join("");
    if (prev !== "all" && regions.includes(prev)) {
      el.exploreRegionSelect.value = prev;
    } else {
      state.exploreFilter.region = "all";
      el.exploreRegionSelect.value = "all";
    }
  }

  const BH_QUICK_DESTS = [
    { id: "tur-praca-liberdade", label: "Praça da Liberdade" },
    { id: "tur-mercado-central", label: "Mercado Central" },
    { id: "tur-igreja-pampulha", label: "Igrejinha Pampulha" },
    { id: "tur-praca-savassi", label: "Savassi" },
    { id: "tur-mineirao", label: "Mineirão" },
    { id: "tur-mercado-novo", label: "Mercado Novo" },
  ];

  const BH_NEARBY_PRESETS = [
    { lat: -19.9191, lon: -43.9386, label: "Praça Sete (Centro)", short: "Praça Sete" },
    { lat: -19.93975, lon: -43.93452, label: "Praça da Savassi", short: "Savassi" },
    { lat: -19.85842, lon: -43.97901, label: "Lagoa da Pampulha", short: "Pampulha" },
    { lat: -19.97429, lon: -44.02171, label: "Estação Barreiro", short: "Barreiro" },
  ];

  function updateCityQuickDestinations(data) {
    const city = getActiveCityObj();
    const isBH = city.id === "bh";
    const places = (data && data.places) || [];

    if (el.routeQuickDests) {
      const chips = isBH
        ? BH_QUICK_DESTS
        : places
            .filter((p) => p.type === "turismo")
            .slice(0, 6)
            .map((p) => ({
              id: p.id,
              label: String(p.name || "").split("(")[0].trim().slice(0, 26),
            }));
      if (chips.length) {
        el.routeQuickDests.innerHTML =
          `<span class="quick-dest-label">Destinos populares:</span>` +
          chips
            .map(
              (c) =>
                `<button class="quick-dest-chip" type="button" data-quick-dest="${escapeHtml(c.id)}">${escapeHtml(c.label)}</button>`
            )
            .join("");
      }
    }

    if (el.nearbyPresetRow && city.has_stops_index !== false) {
      const presets = isBH
        ? BH_NEARBY_PRESETS
        : places
            .filter((p) => p.type === "turismo" && p.lat && p.lon)
            .slice(0, 4)
            .map((p) => ({
              lat: p.lat,
              lon: p.lon,
              label: p.name,
              short: String(p.name || "").split("(")[0].trim().slice(0, 22),
            }));
      if (presets.length) {
        const heading = isBH
          ? "Ou simule um ponto de BH:"
          : `Ou simule um ponto em ${escapeHtml(city.name)}:`;
        el.nearbyPresetRow.innerHTML =
          `<span class="quick-dest-label">${heading}</span>` +
          presets
            .map(
              (pr) =>
                `<button class="quick-dest-chip" type="button" data-nearby-preset="${pr.lat},${pr.lon},${escapeHtml(pr.label)}">${escapeHtml(pr.short)}</button>`
            )
            .join("");
      }
    }
  }

  async function loadExploreData() {
    const cid = String(state.cityId || "bh").toLowerCase();
    if (state.exploreData && state.exploreData._cityId === cid) return state.exploreData;
    const isStatic = await detectDataMode();
    let data = null;
    if (isStatic) {
      const relPath = cid === "bh" ? "explore_bh.json" : cityDataPath(`explore_${cid}.json`);
      data = await fetchStaticJSON(relPath);
    } else {
      try {
        const res = await fetch(`./api/explore?city=${encodeURIComponent(cid)}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
      } catch {
        const relPath = cid === "bh" ? "explore_bh.json" : cityDataPath(`explore_${cid}.json`);
        data = await fetchStaticJSON(relPath);
      }
    }
    if (!data) return null;
    data._cityId = cid;
    state.exploreData = data;
    const places = data.places || [];
    const totalN = typeof data.count === "number" ? data.count : places.length;
    const turN = typeof data.tourism_count === "number" ? data.tourism_count : places.filter((p) => p.type === "turismo").length;
    const barsN = typeof data.bars_count === "number" ? data.bars_count : places.filter((p) => p.type === "bar").length;
    const restN = typeof data.restaurants_count === "number" ? data.restaurants_count : places.filter((p) => p.type === "restaurante").length;
    if (el.exploreCountAll) el.exploreCountAll.textContent = String(totalN);
    if (el.exploreCountTurismo) el.exploreCountTurismo.textContent = String(turN);
    if (el.exploreCountBars) el.exploreCountBars.textContent = String(barsN);
    if (el.exploreCountRestaurants) el.exploreCountRestaurants.textContent = String(restN);
    populateExploreRegions(data);
    updateCityQuickDestinations(data);
    return data;
  }

  function mergeStopsIndexes(bhIdx, rmbhIdx) {
    const bhD = (bhIdx && bhIdx.d) || [];
    const bhS = (bhIdx && bhIdx.s) || [];
    const mD = (rmbhIdx && rmbhIdx.d) || [];
    const mS = (rmbhIdx && rmbhIdx.s) || [];
    const offset = bhD.length;
    const mergedD = bhD.concat(
      mD.map((d) => {
        const copy = d.slice();
        copy[0] = `rmbh:${copy[0]}`;
        copy[9] = "B91C1C";
        return copy;
      })
    );
    const mergedS = bhS.concat(
      mS.map((s) => {
        const visits = (s[3] || []).map((v) => [v[0] + offset, v[1], v[2]]);
        return [s[0], s[1], s[2], visits];
      })
    );
    return { d: mergedD, s: mergedS };
  }

  async function loadStopsIndex() {
    const isStatic = await detectDataMode();
    const isBH = state.cityId === "bh";
    const city = getActiveCityObj();
    if (city.has_stops_index === false) {
      state.stopsIndex = { d: [], s: [] };
      state.stopsCatalog = [];
      return state.stopsIndex;
    }
    if (!state.stopsIndex) {
      const data = isStatic || !isBH ? await fetchStaticJSON(cityDataPath("stops_index.json")) : await (await fetch("./api/stops-index")).json();
      state.stopsIndex = data;
      buildStopsCatalog();
    }
    if (isBH && state.includeMetroInRouting) {
      if (state.mergedStopsIndex) return state.mergedStopsIndex;
      try {
        if (!state.metroStopsIndex) {
          state.metroStopsIndex = await fetchStaticJSON("cities/rmbh/stops_index.json");
        }
        if (state.metroStopsIndex && Array.isArray(state.metroStopsIndex.s)) {
          state.mergedStopsIndex = mergeStopsIndexes(state.stopsIndex, state.metroStopsIndex);
          buildStopsCatalog(state.mergedStopsIndex);
          return state.mergedStopsIndex;
        }
      } catch {
        // Sem cache/rede para RMBH: mantém operação normal com base municipal de BH
      }
    }
    return state.stopsIndex;
  }

  function buildStopsCatalog(sourceIndex = null) {
    const idx = sourceIndex || state.stopsIndex;
    if (!idx || !Array.isArray(idx.s)) return;
    // Cria catálogo compacto de estações, praças e avenidas principais para autocomplete instantâneo offline
    const seen = new Map();
    const stops = idx.s;
    const cityName = getActiveCityObj().name || "BH";
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      const name = String(s[2] || "").trim();
      if (!name) continue;
      const cleanStreet = name.replace(/\s+\d+[A-Za-z]?$/, "").trim();
      const key = normalizeText(cleanStreet);
      if (!key || key.length < 4) continue;
      const prev = seen.get(key);
      const visitsLen = (s[3] || []).length;
      const isTerminal = /terminal|esta[cç][aã]o/i.test(cleanStreet);
      if (!prev || visitsLen > prev.score) {
        seen.set(key, {
          label: cleanStreet,
          sub: isTerminal && state.cityId === "bh"
            ? `Terminal / Estação (BH e RMBH • ${visitsLen} ${visitsLen === 1 ? "sentido" : "sentidos"})`
            : `Ponto de ônibus em ${cityName} (${visitsLen} ${visitsLen === 1 ? "sentido" : "sentidos"})`,
          lat: s[0],
          lon: s[1],
          score: visitsLen + (isTerminal ? 12 : 0),
          norm: key,
          kind: "stop",
        });
      }
    }
    state.stopsCatalog = Array.from(seen.values()).sort((a, b) => b.score - a.score);
  }

  function updateAppModeNavUI(activeMode) {
    if (!el.appModeNav) return;
    const target = activeMode === "line" ? "browser" : activeMode;
    el.appModeNav.querySelectorAll("[data-app-mode]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.appMode === target);
    });
  }

  function hideAllViews() {
    if (el.viewBrowser) el.viewBrowser.classList.add("hidden");
    if (el.viewLine) el.viewLine.classList.add("hidden");
    if (el.viewRoutePlanner) el.viewRoutePlanner.classList.add("hidden");
    if (el.viewNearby) el.viewNearby.classList.add("hidden");
    if (el.viewExplore) el.viewExplore.classList.add("hidden");
    if (el.viewNews) el.viewNews.classList.add("hidden");
  }

  function preloadNativeInterstitial() {
    try {
      if (state.adFree) return;
      if (window.MeuBusaoAds && typeof window.MeuBusaoAds.preloadInterstitial === "function") {
        window.MeuBusaoAds.preloadInterstitial();
      }
    } catch {
      // Ignora em navegadores web sem ponte Android nativa
    }
  }

  function triggerNativeInterstitial(trigger) {
    try {
      if (state.adFree) return;
      if (window.MeuBusaoAds && typeof window.MeuBusaoAds.maybeShowInterstitial === "function") {
        window.MeuBusaoAds.maybeShowInterstitial(String(trigger || ""));
      }
    } catch {
      // Ignora em navegadores web sem ponte Android nativa
    }
  }

  async function showAppMode(mode) {
    const previousView = state.currentView;
    stopLiveBusPolling(false);
    el.searchDropdown.classList.add("hidden");
    hideAllViews();

    if (mode === "route") {
      state.currentView = "route";
      el.viewRoutePlanner.classList.remove("hidden");
      updateAppModeNavUI("route");
      window.scrollTo({ top: 0, behavior: "instant" });
      if (previousView !== "route") {
        triggerNativeInterstitial("route");
      }
      await Promise.all([loadExploreData().catch(() => null), loadStopsIndex().catch(() => null)]);
      return;
    }

    if (mode === "nearby") {
      state.currentView = "nearby";
      el.viewNearby.classList.remove("hidden");
      updateAppModeNavUI("nearby");
      window.scrollTo({ top: 0, behavior: "instant" });
      preloadNativeInterstitial();
      await loadStopsIndex().catch(() => null);
      if (state.nearbyCoords) {
        renderNearbyResults(state.nearbyCoords.lat, state.nearbyCoords.lon, state.nearbyCoords.label);
      }
      return;
    }

    if (mode === "explore") {
      state.currentView = "explore";
      el.viewExplore.classList.remove("hidden");
      updateAppModeNavUI("explore");
      window.scrollTo({ top: 0, behavior: "instant" });
      const city = getActiveCityObj();
      if ((!state.exploreData || state.exploreData._cityId !== city.id) && el.exploreList) {
        el.exploreList.innerHTML = `<div class="loading-box">Carregando pontos turísticos, bares e restaurantes de ${escapeHtml(city.name)}...</div>`;
      }
      if (previousView !== "explore") {
        triggerNativeInterstitial("explore");
      }
      await loadExploreData().catch(() => null);
      if (!state.exploreData || state.exploreData._cityId !== city.id) {
        if (el.exploreList) {
          el.exploreList.innerHTML = `<div class="empty-state">Não foi possível carregar os pontos turísticos, bares e restaurantes de ${escapeHtml(city.name)} agora. Verifique sua conexão e tente novamente.</div>`;
        }
        return;
      }
      renderExploreList();
      return;
    }

    if (mode === "news") {
      state.currentView = "news";
      el.viewNews.classList.remove("hidden");
      updateAppModeNavUI("news");
      if (state.newsData) {
        markCurrentUrgentNewsSeen();
      }
      renderUrgentNewsBanner();
      window.scrollTo({ top: 0, behavior: "instant" });
      if (previousView !== "news") {
        triggerNativeInterstitial("news");
      }
      await loadAndRenderNews(false);
      return;
    }

    showBrowserView(false);
  }

  async function openLine(shortName, pushHistory = true, preferredDirKey = null) {
    const ref = parseLineRef(shortName);
    const code = ref.code;
    const lineKey = ref.key;
    if (!code) return;

    if (pushHistory) {
      state.sessionLineOpens = (state.sessionLineOpens || 0) + 1;
      if (state.sessionLineOpens === 1) {
        preloadNativeInterstitial();
      } else if (state.sessionLineOpens >= 3) {
        triggerNativeInterstitial("line_switch");
      }
    }

    stopLiveBusPolling(true);
    state.currentView = "line";
    state.activeTab = "schedule";
    state.tripLeg = "ida";
    state.directionMenuOpen = false;
    state.selectedSlotIndex = null;
    state.itinFilter = "";
    state.expandedStreetGroups = {};
    clearNearestStopBanner();
    el.itinFilterInput.value = "";
    el.searchDropdown.classList.add("hidden");
    hideFavStartupPrompt();

    hideAllViews();
    el.viewLine.classList.remove("hidden");
    updateAppModeNavUI("line");
    renderStartupLinesBar(lineKey);
    window.scrollTo({ top: 0, behavior: "instant" });

    el.detailLineBadge.textContent = code;
    el.detailLineBadge.classList.remove("suplementar", "move-bus", "metropolitano");
    if (ref.isMetro) el.detailLineBadge.classList.add("metropolitano");
    el.detailLineName.textContent = "Carregando quadro de horários...";
    el.detailLineMeta.innerHTML = "";
    if (el.directionDropdownTrigger) {
      el.directionDropdownTrigger.innerHTML = "";
      el.directionDropdownTrigger.setAttribute("aria-expanded", "false");
    }
    el.directionTabs.innerHTML = "";
    el.directionTabs.classList.add("hidden");
    const loadingAgency = ref.sourceCity === "rmbh"
      ? "SEINFRA / DER-MG (RMBH)"
      : getActiveCityObj().agency || "SUMOB/BHTrans";
    el.scheduleGrid.innerHTML = `<div class="loading-box">Buscando horários oficiais (${escapeHtml(loadingAgency)})...</div>`;

    if (pushHistory) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("linha", lineKey);
        window.history.pushState({ linha: lineKey }, "", url.toString());
      } catch {
        // ignore in restricted webviews
      }
    }

    try {
      const isStatic = await detectDataMode();
      const isBH = state.cityId === "bh";
      const isMetroLoad = ref.sourceCity === "rmbh";
      let data;
      if (isMetroLoad) {
        data = await fetchStaticJSON(`cities/rmbh/lines/${encodeURIComponent(safeLineFilename(code))}.json`);
      } else if (isStatic || !isBH) {
        data = await fetchStaticJSON(cityDataPath(`lines/${encodeURIComponent(safeLineFilename(code))}.json`));
      } else {
        const endpoint = `./api/lines/${encodeURIComponent(code)}`;
        let res = await fetch(endpoint);
        if (!res.ok && res.status !== 404) {
          await new Promise((r) => setTimeout(r, 250));
          res = await fetch(endpoint);
        }
        if (res.status === 404) throw new Error("NOT_FOUND");
        if (!res.ok) throw new Error(`HTTP_${res.status}`);
        data = await res.json();
      }

      if (data && data.route) {
        if (isMetroLoad) {
          data.route.source_city = "rmbh";
          data.route.is_metropolitano = 1;
          data.route.line_key = state.cityId === "bh" ? `rmbh:${data.route.short_name}` : data.route.short_name;
        } else {
          data.route.line_key = data.route.short_name;
        }
      }

      state.lineData = data;
      state.itineraryCache = data.itineraries ? { ...data.itineraries } : {};
      const bh = getBHNow();

      // Seleciona sentido preferido (se veio do Como Chegar), modalidade salva da linha favorita ou primeiro disponível
      const resolvedKey = lineKeyOf(data.route);
      const savedFavDir = resolveSavedFavoriteDirection(resolvedKey, data.directions || []);
      if (preferredDirKey && data.directions.some((d) => d.direction_key === preferredDirKey)) {
        state.activeDirectionKey = preferredDirKey;
      } else if (savedFavDir) {
        state.activeDirectionKey = savedFavDir;
      } else {
        state.activeDirectionKey = data.directions.length ? data.directions[0].direction_key : null;
      }

      // Seleciona o tipo de dia de hoje (já considerando feriados de BH!) ou primeiro dia com horários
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

      // No desktop landscape, exibe o mapa lateral simultaneamente (split-view)
      if (isDesktopSplit()) {
        renderMapPanel();
      }

      // Carrega relatos em tempo real dos passageiros para esta linha
      refreshLineReports();

      // Pré-carrega o itinerário em segundo plano (se modo API de BH e linha municipal)
      if (!isStatic && isBH && !isMetroLoad && !isDesktopSplit() && state.activeDirectionKey) {
        loadItinerary(state.activeDirectionKey);
      }
    } catch (err) {
      state.lineData = null;
      if (el.btnLiveBusGps && ref.isMetro) {
        el.btnLiveBusGps.classList.add("hidden");
      }
      if (ref.sourceCity === "rmbh") {
        if (el.btnSumobOfficial) {
          el.btnSumobOfficial.href = "https://www.der.mg.gov.br/servicos/informacoes-sobre-horarios-e-tarifas-de-onibus-da-regiao-metropolitana-de-belo-horizonte";
          el.btnSumobOfficial.title = "Conferir no portal oficial SEINFRA / DER-MG (RMBH)";
          const sp = el.btnSumobOfficial.querySelector("span");
          if (sp) sp.textContent = "DER-MG";
        }
        if (el.btnOfficialComplaint) {
          el.btnOfficialComplaint.href = "https://www.der.mg.gov.br/institucional/legislacao/13-servicos/1311-obter-informacoes-sobre-transporte-coletivo-metropolitano";
          el.btnOfficialComplaint.textContent = "🏛️ Registrar reclamação ou sugestão (DER-MG / 162) ↗";
        }
        if (el.btnOfficialOmbudsman) {
          el.btnOfficialOmbudsman.href = "https://www.ouvidoriageral.mg.gov.br/";
          el.btnOfficialOmbudsman.textContent = "Ouvidoria MG (162) ↗";
        }
      }
      el.detailLineName.textContent = `Linha ${code} não encontrada`;
      el.scheduleGrid.innerHTML = `<div class="empty-state">Não encontramos a linha <strong>${escapeHtml(code)}</strong> na base de <strong>${escapeHtml(ref.sourceCity === "rmbh" ? "Grande BH / Metropolitano" : getActiveCityObj().name || "Belo Horizonte")}</strong> (${escapeHtml(loadingAgency)}). Tente selecionar pela lista.</div>`;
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
    stopLiveBusPolling(false);
    state.currentView = "browser";
    hideAllViews();
    el.viewBrowser.classList.remove("hidden");
    el.searchDropdown.classList.add("hidden");
    updateAppModeNavUI("browser");

    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("linha");
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore
    }

    renderQuickAccess();
    renderLinesList();
    if (focusSearch) {
      el.searchInput.focus();
    }
  }

  function addRecentLine(route) {
    const key = lineKeyOf(route);
    const item = {
      short_name: route.short_name,
      line_key: key,
      long_name: route.long_name,
      is_suplementar: route.is_suplementar,
      is_metropolitano: isMetroRoute(route) ? 1 : 0,
      source_city: route.source_city || (isMetroRoute(route) ? "rmbh" : state.cityId),
    };
    state.recent = [item, ...state.recent.filter((r) => (r.line_key || r.short_name) !== key)].slice(0, 8);
    saveJSON(storageKeyForCity(STORAGE_RECENT, state.cityId), state.recent);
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
    saveJSON(storageKeyForCity(STORAGE_STARTUP_LINES, state.cityId), state.startupLines);
    renderStartupLinesBar();
    updateSettingsStartupSummary();
  }

  function pinStartupLine(shortName, makePrimary = false) {
    const code = String(shortName || "").trim();
    if (!code) return;
    if (!state.favorites.includes(code)) {
      state.favorites.unshift(code);
      saveJSON(storageKeyForCity(STORAGE_FAVS, state.cityId), state.favorites);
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
      forcedActiveCode || (state.lineData && state.lineData.route && lineKeyOf(state.lineData.route)) || "";
    el.startupLinesBar.classList.remove("hidden");
    el.startupLinesChips.innerHTML = state.startupLines
      .map((code) => {
        const isAct = code === activeCode;
        const isMetro = /^rmbh:/i.test(code);
        const label = lineDisplayCode(code);
        return `<button class="startup-line-chip ${isAct ? "active" : ""}" type="button" data-startup-open="${escapeHtml(code)}">${escapeHtml(label)}${isMetro ? ' <span class="metro-tag-mini">RMBH</span>' : ""}</button>`;
      })
      .join("");
  }

  function showFavStartupPrompt(shortName) {
    if (!el.favStartupPrompt || !el.favStartupPromptText) return;
    const disp = lineDisplayCode(shortName);
    const alreadyPinned = state.startupLines.includes(shortName);
    if (alreadyPinned) {
      el.favStartupPromptText.textContent = `★ Linha ${disp} já está marcada para abrir na tela principal!`;
      if (el.btnPromptPinStartup) el.btnPromptPinStartup.classList.add("hidden");
    } else {
      el.favStartupPromptText.textContent = `★ Linha ${disp} favoritada! Deseja abrir esta linha direto na tela principal ao iniciar o app?`;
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
    const fmt = (c) => (/^rmbh:/i.test(c) ? `${lineDisplayCode(c)} RMBH` : c);
    const primary = fmt(state.startupLines[0]);
    const others = state.startupLines.slice(1).map(fmt);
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
    const byCode = new Map(getCombinedLines().map((l) => [lineKeyOf(l), l]));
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
    if (state.lineData && state.lineData.route) addCode(lineKeyOf(state.lineData.route));
    // 3. Demais favoritas
    state.favorites.forEach(addCode);

    if (!codes.length) {
      el.startupCandidatesList.innerHTML = `<div class="empty-state" style="padding:14px;">Use a busca acima para adicionar a linha que você costuma pegar.</div>`;
      return;
    }

    el.startupCandidatesList.innerHTML = codes
      .map((code) => {
        const line = byCode.get(code);
        const disp = lineDisplayCode(code);
        const isMetro = /^rmbh:/i.test(code) || isMetroRoute(line);
        const name = line ? line.long_name : `Linha ${disp}`;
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
            <input class="startup-candidate-check" type="checkbox" ${isPinned ? "checked" : ""} data-startup-toggle="${escapeHtml(code)}" aria-label="Marcar linha ${escapeHtml(disp)} para tela principal" />
            <div class="startup-candidate-info" data-startup-toggle="${escapeHtml(code)}">
              <span class="startup-candidate-title">${escapeHtml(disp)}${isMetro ? ' <span class="metro-tag-mini">RMBH</span>' : ""} — ${escapeHtml(name)}</span>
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
    const matches = getCombinedLines()
      .filter((l) => normalizeText(`${l.short_name} ${l.long_name}`).includes(q))
      .slice(0, 8);
    if (!matches.length) {
      el.startupSearchResults.innerHTML = `<div style="padding:10px;font-size:0.78rem;color:#64748B;">Nenhuma linha encontrada para "${escapeHtml(query)}".</div>`;
      el.startupSearchResults.classList.remove("hidden");
      return;
    }
    el.startupSearchResults.innerHTML = matches
      .map((l) => {
        const key = lineKeyOf(l);
        const isMetro = isMetroRoute(l);
        const pinned = state.startupLines.includes(key);
        return `
          <button class="startup-search-item" type="button" data-startup-add="${escapeHtml(key)}">
            <span class="startup-search-code">${escapeHtml(l.short_name)}</span>
            <span class="startup-search-name">${isMetro ? '<span class="metro-tag-mini">RMBH</span> ' : ""}${escapeHtml(l.long_name)}</span>
            <span style="font-size:0.72rem;font-weight:800;color:#0F5C91;">${pinned ? "✓ Fixada" : "+ Fixar"}</span>
          </button>
        `;
      })
      .join("");
    el.startupSearchResults.classList.remove("hidden");
  }

  function saveFavoriteDirection(shortName, dirKey) {
    const code = String(shortName || "").trim();
    if (!code || !dirKey) return;
    if (!state.favorites.includes(code) && !state.startupLines.includes(code)) return;
    const dirs = (state.lineData && state.lineData.route && lineKeyOf(state.lineData.route) === code && state.lineData.directions) || [];
    const dirObj = dirs.find((d) => d.direction_key === dirKey) || null;
    state.favoriteDirections[code] = {
      direction_key: dirKey,
      mode_label: dirObj ? String(dirObj.mode_label || "") : "",
      pc_label: dirObj ? String(dirObj.pc_label || "") : "",
    };
    saveJSON(storageKeyForCity(STORAGE_FAV_DIRECTIONS, state.cityId), state.favoriteDirections);
  }

  function resolveSavedFavoriteDirection(shortName, directions) {
    const code = String(shortName || "").trim();
    if (!code || (!state.favorites.includes(code) && !state.startupLines.includes(code))) return null;
    const saved = state.favoriteDirections && state.favoriteDirections[code];
    if (!saved || !Array.isArray(directions) || !directions.length) return null;
    // 1. Correspondência exata por direction_key
    if (saved.direction_key && directions.some((d) => d.direction_key === saved.direction_key)) {
      return saved.direction_key;
    }
    // 2. Fallback resiliente caso a SUMOB mude o ID interno (casa por modalidade + PC)
    if (saved.mode_label) {
      const byModeAndPc = directions.find(
        (d) =>
          String(d.mode_label || "") === saved.mode_label &&
          (!saved.pc_label || String(d.pc_label || "") === saved.pc_label)
      );
      if (byModeAndPc) return byModeAndPc.direction_key;
      const byMode = directions.find((d) => String(d.mode_label || "") === saved.mode_label);
      if (byMode) return byMode.direction_key;
    }
    return null;
  }

  function toggleFavorite(shortName) {
    const key = String(shortName || "").trim();
    if (!key) return;
    const idx = state.favorites.indexOf(key);
    let added = false;
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
      if (state.favoriteDirections && state.favoriteDirections[key]) {
        delete state.favoriteDirections[key];
        saveJSON(storageKeyForCity(STORAGE_FAV_DIRECTIONS, state.cityId), state.favoriteDirections);
      }
      if (state.startupLines.includes(key)) {
        unpinStartupLine(key);
      }
      hideFavStartupPrompt();
    } else {
      state.favorites.unshift(key);
      added = true;
      // Já salva o sentido / modalidade atualmente selecionado na tela para esta linha favorita
      if (
        state.lineData &&
        state.lineData.route &&
        lineKeyOf(state.lineData.route) === key &&
        state.activeDirectionKey
      ) {
        saveFavoriteDirection(key, state.activeDirectionKey);
      }
    }
    saveJSON(storageKeyForCity(STORAGE_FAVS, state.cityId), state.favorites);
    updateFavoriteButton();
    renderQuickAccess();
    if (added) {
      showFavStartupPrompt(key);
    }
  }

  function updateFavoriteButton() {
    if (!state.lineData) return;
    const isFav = state.favorites.includes(lineKeyOf(state.lineData.route));
    el.btnFavorite.classList.toggle("active", isFav);
    el.btnFavorite.setAttribute("aria-pressed", String(isFav));
  }

  function renderQuickAccess() {
    const byCode = new Map(getCombinedLines().map((l) => [lineKeyOf(l), l]));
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
      const rKey = rec.line_key || rec.short_name;
      const l = byCode.get(rKey);
      if (l && !seen.has(rKey)) {
        items.push({ ...l, isFav: false });
        seen.add(rKey);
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
      .map((l) => {
        const key = lineKeyOf(l);
        const isMetro = isMetroRoute(l);
        return `
        <button class="quick-chip" type="button" data-code="${escapeHtml(key)}">
          ${l.isFav ? '<span class="quick-chip-star">★</span>' : ""}
          <span class="quick-chip-code">${escapeHtml(l.short_name)}</span>
          ${isMetro ? '<span class="metro-tag-mini">RMBH</span>' : ""}
          <span class="quick-chip-name">${escapeHtml(l.long_name)}</span>
        </button>
      `;
      })
      .join("");
  }

  function isMoveRoute(route) {
    if (!route) return false;
    return String(route.color || "").replace("#", "").toUpperCase() === "BED000";
  }

  function routePillClass(route) {
    if (!route) return "";
    if (isMetroRoute(route)) return "metropolitano";
    if (route.is_suplementar) return "suplementar";
    if (isMoveRoute(route)) return "move-bus";
    return "";
  }

  function routeFleetLabel(route) {
    if (!route) return "Convencional";
    if (isMetroRoute(route)) {
      return route.is_integration ? "Metropolitano • Integração" : "Metropolitano RMBH";
    }
    if (route.is_suplementar) return "Suplementar";
    if (isMoveRoute(route)) return "MOVE";
    return state.cityId && state.cityId !== "bh" ? "Ônibus Urbano" : "Alimentadora / Conv.";
  }

  function filterLines(query, category) {
    const q = (query || "").trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const isBH = state.cityId === "bh";

    let source;
    if (category === "metropolitano") {
      source = state.metroLines;
    } else if (category === "favorites") {
      source = getCombinedLines();
    } else if (tokens.length > 0 && category === "all" && isBH && state.metroLines.length) {
      source = getCombinedLines();
    } else {
      source = state.allLines;
    }

    let list = source.filter((l) => {
      const metro = isMetroRoute(l);
      if (category === "move" && (metro || !isMoveRoute(l))) return false;
      if (category === "convencional" && (metro || l.is_suplementar || isMoveRoute(l))) return false;
      if (category === "suplementar" && (metro || !l.is_suplementar)) return false;
      if (category === "metropolitano" && !metro) return false;
      if (category === "favorites" && !state.favorites.includes(lineKeyOf(l))) return false;

      if (tokens.length) {
        const hay = `${l.short_name} ${l.long_name} ${l.operator_name || ""} ${metro ? "metropolitano rmbh integracao" : ""}`.toLowerCase();
        for (const tok of tokens) {
          if (!hay.includes(tok)) return false;
        }
      }
      return true;
    });

    if (q) {
      list = list.slice().sort((a, b) => {
        const sa = String(a.short_name || "").toLowerCase();
        const sb = String(b.short_name || "").toLowerCase();
        const ra = sa === q ? 0 : sa.startsWith(q) ? 1 : sa.includes(q) ? 2 : 3;
        const rb = sb === q ? 0 : sb.startsWith(q) ? 1 : sb.includes(q) ? 2 : 3;
        if (ra !== rb) return ra - rb;
        const ca = isMetroRoute(a) ? (a.is_integration ? 1 : 2) : 0;
        const cb = isMetroRoute(b) ? (b.is_integration ? 1 : 2) : 0;
        return ca - cb;
      });
    } else if (category === "metropolitano") {
      list = list.slice().sort((a, b) => {
        const ia = a.is_integration ? 0 : 1;
        const ib = b.is_integration ? 0 : 1;
        return ia - ib;
      });
    }
    return list;
  }

  function renderLinesList() {
    if (state.category === "metropolitano" && state.cityId === "bh" && !state.metroLinesLoaded) {
      el.linesResultLabel.textContent = "Carregando linhas metropolitanas da RMBH...";
      el.linesList.innerHTML = `<div class="loading-box">Baixando índice oficial das linhas metropolitanas (SEINFRA / DER-MG)...</div>`;
      fetchMetroLinesForBH().catch(() => null);
      return;
    }

    const filtered = filterLines(state.searchQuery, state.category);
    const total = filtered.length;

    if (state.searchQuery) {
      el.linesResultLabel.textContent = `${total} ${total === 1 ? "linha encontrada" : "linhas encontradas"} para "${state.searchQuery}"`;
    } else if (state.category === "favorites") {
      el.linesResultLabel.textContent = `${total} ${total === 1 ? "linha favorita" : "linhas favoritas"}`;
    } else if (state.category === "metropolitano") {
      el.linesResultLabel.textContent = `${total} linhas metropolitanas da RMBH — integração primeiro`;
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

    const shouldPaginate = state.category === "metropolitano" && !state.searchQuery && total > state.metroListLimit;
    const visible = shouldPaginate ? filtered.slice(0, state.metroListLimit) : filtered;

    const cardsHtml = visible
      .map((l) => {
        const key = lineKeyOf(l);
        const isFav = state.favorites.includes(key);
        const isMetro = isMetroRoute(l);
        const typeLabel = routeFleetLabel(l);
        const fareTxt = isMetro && Number(l.fare || 0) <= 0 ? "" : formatFare(l.fare);
        return `
          <button class="line-row-card" type="button" data-code="${escapeHtml(key)}" role="listitem">
            <span class="line-pill ${routePillClass(l)}">${escapeHtml(l.short_name)}</span>
            <span class="line-row-info">
              <span class="line-row-name">${escapeHtml(l.long_name)}</span>
              <span class="line-row-sub">
                ${isMetro ? '<span class="metro-tag-mini">RMBH</span>' : ""}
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

    const moreHtml = shouldPaginate
      ? `<button class="btn-load-more-metro" type="button" data-load-more-metro="1">Mostrar mais linhas metropolitanas (${total - visible.length} restantes)</button>`
      : "";

    el.linesList.innerHTML = cardsHtml + moreHtml;
  }

  function renderSearchDropdown() {
    const q = state.searchQuery.trim();
    if (state.currentView === "browser" || !q) {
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
      .map((l) => {
        const key = lineKeyOf(l);
        const isMetro = isMetroRoute(l);
        const fareTxt = isMetro && Number(l.fare || 0) <= 0 ? "" : formatFare(l.fare);
        return `
        <button class="dropdown-item" type="button" data-code="${escapeHtml(key)}" role="option">
          <span class="line-pill ${routePillClass(l)}">${escapeHtml(l.short_name)}</span>
          <span class="line-row-info">
            <span class="line-row-name">${escapeHtml(l.long_name)}</span>
            <span class="line-row-sub">${isMetro ? '<span class="metro-tag-mini">RMBH</span> ' : ""}${routeFleetLabel(l)} ${fareTxt ? "• " + fareTxt : ""}</span>
          </span>
        </button>
      `;
      })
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
    const isMetroLine = isMetroRoute(route);
    const city = getActiveCityObj();

    el.detailLineBadge.textContent = route.short_name;
    el.detailLineBadge.classList.remove("suplementar", "move-bus", "metropolitano");
    const pCls = routePillClass(route);
    if (pCls) el.detailLineBadge.classList.add(pCls);

    el.detailLineName.textContent = route.long_name;
    el.btnSumobOfficial.href = isMetroLine
      ? route.sumob_url || "https://www.der.mg.gov.br/servicos/informacoes-sobre-horarios-e-tarifas-de-onibus-da-regiao-metropolitana-de-belo-horizonte"
      : route.sumob_url || city.official_portal_url || "https://portalsumob.pbh.gov.br/quadrodehorario";
    const officialShort = isMetroLine
      ? "DER-MG"
      : String(city.agency || "SUMOB").split("/")[0].trim() || "SUMOB";
    const officialSpan = el.btnSumobOfficial.querySelector("span");
    if (officialSpan) officialSpan.textContent = officialShort;
    el.btnSumobOfficial.title = isMetroLine
      ? "Conferir no portal oficial SEINFRA / DER-MG (RMBH)"
      : `Conferir no portal oficial ${city.agency || "SUMOB/BHTrans"}`;

    // Ajusta disponibilidade de GPS ao vivo e canais de ouvidoria conforme a linha aberta (BH vs RMBH)
    if (el.btnLiveBusGps) {
      el.btnLiveBusGps.classList.toggle("hidden", isMetroLine || !city.has_realtime_gps);
    }
    if (isMetroLine && el.liveBusStatus) {
      el.liveBusStatus.classList.add("hidden");
    }
    if (el.btnOfficialComplaint) {
      el.btnOfficialComplaint.href = isMetroLine
        ? "https://www.der.mg.gov.br/institucional/legislacao/13-servicos/1311-obter-informacoes-sobre-transporte-coletivo-metropolitano"
        : city.complaint_url || "https://servicos.pbh.gov.br/";
      el.btnOfficialComplaint.textContent = isMetroLine
        ? "🏛️ Registrar reclamação ou sugestão (DER-MG / 162) ↗"
        : `🏛️ ${city.complaint_label || "Registrar reclamação ou sugestão"} ↗`;
    }
    if (el.btnOfficialOmbudsman) {
      el.btnOfficialOmbudsman.href = isMetroLine
        ? "https://www.ouvidoriageral.mg.gov.br/"
        : city.ombudsman_url || "https://prefeitura.pbh.gov.br/ouvidoria";
      el.btnOfficialOmbudsman.textContent = isMetroLine
        ? "Ouvidoria MG (162) ↗"
        : `${city.ombudsman_label || "Ouvidoria"} ↗`;
    }

    const activeDir = directions.find((d) => d.direction_key === state.activeDirectionKey);
    const pills = [];
    pills.push(`<span class="meta-chip">${routeFleetLabel(route)}</span>`);
    if (activeDir && activeDir.mode_label && activeDir.mode_label !== "Principal") {
      pills.push(`<span class="meta-chip">${modeIconPrefix(activeDir.service_mode)}${escapeHtml(activeDir.mode_label)}</span>`);
    }
    if (route.fare !== null && route.fare !== undefined && Number(route.fare) > 0) {
      pills.push(`<span class="meta-chip fare">${formatFare(route.fare)}</span>`);
    }
    el.detailLineMeta.innerHTML = pills.join("");

    // Renderiza a arte pequena do ônibus da linha (BH mantém arte MOVE/Alimentadora/Suplementar/RMBH)
    if (el.busFleetStrip && window.MEUBUSAO_BUS_ART) {
      const fleet = window.MEUBUSAO_BUS_ART.getFleetMeta(route, city);
      el.busFleetStrip.className = `bus-fleet-strip ${fleet.cssClass}`;
      el.busFleetStrip.innerHTML = `
        ${window.MEUBUSAO_BUS_ART.renderBusSvg(route, city)}
        <div class="bus-fleet-info">
          <span class="bus-fleet-title">${escapeHtml(fleet.title)}</span>
          <span class="bus-fleet-desc">${escapeHtml(fleet.desc)}</span>
        </div>
      `;
    }

    updateFavoriteButton();
    renderStartupLinesBar(lineKeyOf(route));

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
    const split = isDesktopSplit();
    const resolvedTab = split && tab === "map" ? "schedule" : tab;
    state.activeTab = resolvedTab;
    document.querySelectorAll(".main-tab").forEach((btn) => {
      const active = btn.dataset.tab === resolvedTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    el.panelSchedule.classList.toggle("hidden", resolvedTab !== "schedule");
    el.panelItinerary.classList.toggle("hidden", resolvedTab !== "itinerary");
    el.panelMap.classList.toggle("hidden", !split && resolvedTab !== "map");

    if (!split && resolvedTab !== "map") {
      stopLiveBusPolling(false);
    }

    if (resolvedTab === "schedule") {
      renderSchedulePanel(false);
    } else if (resolvedTab === "itinerary") {
      renderItineraryPanel();
    } else if (resolvedTab === "map") {
      renderMapPanel();
      if (state.liveBusEnabled) {
        startLiveBusPolling();
      }
    }
    if (split && state.lineData && state.leafletMap) {
      setTimeout(() => {
        try { state.leafletMap.invalidateSize(); } catch {}
      }, 60);
    }
  }

  /* ------------------------------------------------------------------------
     My Stop ("Meu Ponto") — Previsão média de chegada no ponto do usuário
     ------------------------------------------------------------------------ */

  function getActiveMyStop() {
    if (!state.activeDirectionKey) return null;
    return state.myStops[state.activeDirectionKey] || null;
  }

  function setMyStopForActiveDirection(stopData, opts = {}) {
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
    saveJSON(storageKeyForCity(STORAGE_MY_STOPS, state.cityId), state.myStops);
    renderLineHeader();
    if (state.nearestStopResult) renderNearestStopBanner();
    if (state.activeTab === "schedule") renderSchedulePanel(false);
    else if (state.activeTab === "itinerary") renderItineraryPanel();
    if (state.activeTab === "map" || isDesktopSplit()) {
      if (opts && opts.focusMapOnStop && stopData) {
        const curZoom =
          state.leafletMap && typeof state.leafletMap.getZoom === "function"
            ? Math.max(state.leafletMap.getZoom(), 15)
            : 16;
        renderMapPanel({
          lat: Number(stopData.lat),
          lon: Number(stopData.lon),
          zoom: curZoom,
          name: stopData.stop_name,
          isMyStop: true,
        });
      } else if (opts && opts.keepMapView && state.leafletMap && state.mapMode === "interactive") {
        const c = state.leafletMap.getCenter();
        const z = state.leafletMap.getZoom();
        renderMapPanel({ lat: c.lat, lon: c.lng, zoom: z });
      } else {
        renderMapPanel();
      }
    }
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
      <div id="my-stop-live-gps-slot"></div>
      <div class="my-stop-eta-detail">
        Estimativa do quadro oficial: saída às <strong>${bus.time}</strong> + tempo médio de <strong>${offset} min</strong> até o seu ponto${afterTxt}.
      </div>
      <div class="my-stop-actions">
        <button type="button" class="my-stop-action-btn primary" id="btn-mystop-alarm" data-slot-idx="${nextIdx}">🔔 Alarme p/ este ponto</button>
        <button type="button" class="my-stop-action-btn" id="btn-mystop-map">🛰️ Ver no mapa</button>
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
        state.liveBusEnabled = true;
        if (el.btnLiveBusGps) el.btnLiveBusGps.classList.add("active");
        if (el.mlegLiveWrap) el.mlegLiveWrap.classList.remove("hidden");
        setActiveTab("map");
        renderMapPanel({ lat: myStop.lat, lon: myStop.lon, name: myStop.stop_name, isMyStop: true });
      });
    }
    const btnChange = $("btn-mystop-change");
    if (btnChange) {
      btnChange.addEventListener("click", () => setActiveTab("itinerary"));
    }
    const btnRemove = $("btn-mystop-remove");
    if (btnRemove) {
      btnRemove.addEventListener("click", () => {
        stopMyStopGpsPolling();
        setMyStopForActiveDirection(null);
      });
    }

    if (isViewingToday && state.simulatedMinutes === null) {
      startMyStopLiveGps(myStop);
    } else {
      stopMyStopGpsPolling();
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

    // Banner automático de feriado nacional ou municipal em Belo Horizonte
    if (el.holidayBanner) {
      if (bh.holidayName) {
        el.holidayBanner.textContent = `📅 Feriado em BH: ${bh.holidayName} — tabela de Domingo / Feriado ativada automaticamente.`;
        el.holidayBanner.classList.remove("hidden");
      } else {
        el.holidayBanner.classList.add("hidden");
      }
    }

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
      state.lastNextBusShare = null;
      if (el.btnShareNextBus) el.btnShareNextBus.classList.add("hidden");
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
    if (el.btnShareNextBus) el.btnShareNextBus.classList.remove("hidden");

    // Prepara payload de compartilhamento 1 toque no WhatsApp
    const myStop = getActiveMyStop();
    let shareMyStopName = "";
    let shareMyStopTime = "";
    if (myStop && rawSlots.length > 0) {
      const off = Number(myStop.time_offset_min || 0);
      const stopIdx = rawSlots.findIndex((s) => s.minutes + off >= bh.minutes);
      const stopBus = rawSlots[stopIdx >= 0 ? stopIdx : 0];
      if (stopBus) {
        shareMyStopName = myStop.stop_name;
        shareMyStopTime = formatMinutesHHMM(stopBus.minutes + off);
      }
    }
    state.lastNextBusShare = {
      lineCode: state.lineData.route.short_name,
      modeLabel: dirObj ? dirObj.mode_label : "",
      nextTime: nextSlot.time,
      myStopName: shareMyStopName,
      myStopTime: shareMyStopTime,
    };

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
        <button type="button" id="btn-slot-report" class="slot-alarm-mini" style="background:#0B3D60;color:#fff;border-color:#0B3D60;">📣 Reportar</button>
        <button type="button" id="btn-slot-create-alarm" class="slot-alarm-mini">🔔 Alarme</button>
        <button type="button" id="btn-close-slot-banner" class="clear-btn" aria-label="Fechar">✕</button>
      </div>
    `;
    el.selectedSlotBanner.classList.remove("hidden");

    document.querySelectorAll(".time-slot.selected-slot").forEach((b) => b.classList.remove("selected-slot"));
    const btn = el.scheduleGrid.querySelector(`[data-slot-idx="${idx}"]`);
    if (btn) btn.classList.add("selected-slot");

    const reportSlotBtn = $("btn-slot-report");
    if (reportSlotBtn) {
      reportSlotBtn.addEventListener("click", () => openReportModal(slot.time));
    }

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

  function clearNearestStopBanner() {
    state.nearestStopResult = null;
    if (el.itinNearestBanner) {
      el.itinNearestBanner.classList.add("hidden");
      el.itinNearestBanner.classList.remove("is-error");
      el.itinNearestBanner.innerHTML = "";
    }
  }

  function formatDistanceMeters(meters) {
    const d = Number(meters);
    if (!Number.isFinite(d) || d < 0) return "";
    if (d < 1000) return `${Math.round(d)} m`;
    return `${(d / 1000).toFixed(1).replace(".", ",")} km`;
  }

  function groupConsecutiveStopsByStreet(legStops) {
    const groups = [];
    let lastKey = "";
    (legStops || []).forEach((st) => {
      const streetName = String(st.street_name || st.stop_name || "Via").trim();
      const key = streetName.toLowerCase();
      if (groups.length > 0 && key === lastKey) {
        groups[groups.length - 1].stops.push(st);
      } else {
        groups.push({ street: streetName, stops: [st] });
        lastKey = key;
      }
    });
    return groups;
  }

  function renderNearestStopBanner() {
    if (!el.itinNearestBanner) return;
    const res = state.nearestStopResult;
    if (!res) {
      el.itinNearestBanner.classList.add("hidden");
      el.itinNearestBanner.classList.remove("is-error");
      el.itinNearestBanner.innerHTML = "";
      return;
    }
    if (res.error) {
      el.itinNearestBanner.classList.remove("hidden");
      el.itinNearestBanner.classList.add("is-error");
      el.itinNearestBanner.innerHTML = `
        <div class="nearest-banner-head">
          <div class="nearest-banner-title">📍 ${escapeHtml(res.error)}</div>
          <button class="nearest-banner-close" type="button" data-close-nearest="1" aria-label="Fechar aviso">✕</button>
        </div>
      `;
      return;
    }

    const st = res.stop;
    const myStop = getActiveMyStop();
    const isMine = isStopMatchingMyStop(st, myStop);
    const distLabel = formatDistanceMeters(res.distM);
    const relOffset = Number.isFinite(Number(res.relOffset)) ? Number(res.relOffset) : Number(st.time_offset_min || 0);
    const markAttrs = `data-mark-stop="1" data-seq="${st.seq}" data-stop-name="${escapeHtml(st.stop_name)}" data-street-name="${escapeHtml(st.street_name || st.stop_name)}" data-lat="${st.lat}" data-lon="${st.lon}" data-offset="${st.time_offset_min}"`;

    el.itinNearestBanner.classList.remove("hidden", "is-error");
    el.itinNearestBanner.innerHTML = `
      <div class="nearest-banner-head">
        <div class="nearest-banner-title">
          <span>Ponto mais próximo: ${escapeHtml(st.stop_name)}</span>
          ${distLabel ? `<span class="nearest-dist-badge">${escapeHtml(distLabel)}</span>` : ""}
        </div>
        <button class="nearest-banner-close" type="button" data-close-nearest="1" aria-label="Fechar sugestão">✕</button>
      </div>
      <div class="nearest-banner-sub">Parada #${st.seq} • +${relOffset} min${res.isReturnLeg ? " do retorno" : " da saída"}</div>
      <div class="nearest-banner-actions">
        <button class="mark-stop-btn ${isMine ? "is-my-stop" : ""}" type="button" ${markAttrs}>${isMine ? "★ Seu Ponto" : "📍 Definir como Meu Ponto"}</button>
        <button class="nearest-map-btn" type="button" data-lat="${st.lat}" data-lon="${st.lon}" data-stop-name="${escapeHtml(st.stop_name)}" data-seq="${st.seq}">Ver no mapa →</button>
      </div>
    `;
  }

  async function findNearestStopInActiveItinerary() {
    if (!state.activeDirectionKey || !el.btnNearestStopItin) return;
    const geo = window.MEUBUSAO_GEO;
    if (!geo || typeof geo.requestUserLocation !== "function" || typeof geo.haversineMeters !== "function") {
      state.nearestStopResult = { error: "Localização GPS não disponível neste dispositivo." };
      renderNearestStopBanner();
      return;
    }

    const origLabel = el.btnNearestStopItin.textContent;
    el.btnNearestStopItin.disabled = true;
    el.btnNearestStopItin.textContent = "⏳ Buscando...";

    try {
      const coords = await geo.requestUserLocation();
      const data = await loadItinerary(state.activeDirectionKey);
      if (!data || !Array.isArray(data.stops) || data.stops.length === 0) {
        state.nearestStopResult = { error: "Itinerário sem coordenadas disponíveis para busca por GPS." };
        renderNearestStopBanner();
        return;
      }

      const dirObj = state.lineData && state.lineData.directions
        ? state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey)
        : null;
      const isRoundTrip = Boolean(dirObj && dirObj.is_round_trip && dirObj.return_seq > 0);
      const isReturnLeg = Boolean(isRoundTrip && state.tripLeg === "retorno");
      const retSeq = isRoundTrip ? Number(dirObj.return_seq) : 0;
      const retOffset = isRoundTrip ? Number(dirObj.return_offset_min || 0) : 0;
      const legStops = isRoundTrip
        ? isReturnLeg
          ? data.stops.filter((st) => st.seq >= retSeq)
          : data.stops.filter((st) => st.seq <= retSeq)
        : data.stops;

      let bestStop = null;
      let bestDist = Infinity;
      legStops.forEach((st) => {
        const sLat = Number(st.lat);
        const sLon = Number(st.lon);
        if (!Number.isFinite(sLat) || !Number.isFinite(sLon)) return;
        const dist = geo.haversineMeters(coords.lat, coords.lon, sLat, sLon);
        if (dist < bestDist) {
          bestDist = dist;
          bestStop = st;
        }
      });

      if (!bestStop) {
        state.nearestStopResult = { error: "Não foi possível localizar uma parada com coordenadas nesta linha." };
        renderNearestStopBanner();
        return;
      }

      const relOffset = isReturnLeg ? Math.max(0, bestStop.time_offset_min - retOffset) : bestStop.time_offset_min;
      state.nearestStopResult = { stop: bestStop, distM: bestDist, relOffset, isReturnLeg };

      // Auto-expande o grupo da rua se o ponto mais próximo estiver em uma rua com múltiplos pontos
      if (state.itinMode === "streets") {
        const groups = groupConsecutiveStopsByStreet(legStops);
        groups.forEach((grp, i) => {
          if (grp.stops.length > 1 && grp.stops.some((s) => s.seq === bestStop.seq)) {
            const gKey = `${state.activeDirectionKey}:${state.tripLeg}:${i}:${grp.street.toLowerCase()}`;
            state.expandedStreetGroups[gKey] = true;
          }
        });
        renderItineraryPanel();
      }
      renderNearestStopBanner();
    } catch {
      state.nearestStopResult = {
        error: "Não foi possível obter sua localização. Verifique a permissão de GPS ou toque em qualquer ponto abaixo.",
      };
      renderNearestStopBanner();
    } finally {
      el.btnNearestStopItin.disabled = false;
      el.btnNearestStopItin.textContent = origLabel;
    }
  }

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
      // Agrupa paradas consecutivas da mesma rua mantendo TODOS os pontos acessíveis
      const legGroups = groupConsecutiveStopsByStreet(legStops);
      const indexedGroups = legGroups.map((grp, origIdx) => ({ ...grp, origIdx }));
      const filteredGroups = indexedGroups.filter(
        (grp) =>
          !q ||
          grp.street.toLowerCase().includes(q) ||
          grp.stops.some((s) => String(s.stop_name || "").toLowerCase().includes(q))
      );

      if (filteredGroups.length === 0) {
        el.itineraryContent.innerHTML = `<div class="empty-state">Nenhuma rua ou ponto encontrado para "${escapeHtml(state.itinFilter)}".</div>`;
        return;
      }

      const headerBanner = isRoundTrip
        ? `<li class="return-divider-item">${
            isReturnLeg
              ? `↩️ Trecho de Retorno (Centro → Estação) • saindo de ${escapeHtml(dirObj.return_stop_name)}`
              : `➡️ Trecho de Ida até o ponto de retorno (${escapeHtml(dirObj.return_stop_name)} • ~+${retOffset} min)`
          }</li>`
        : "";

      const html = filteredGroups
        .map(({ street, stops, origIdx }, i) => {
          const isFirst = i === 0 && !q;
          const isLast = i === filteredGroups.length - 1 && !q;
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
              : `Via ${origIdx + 1}`;

          if (stops.length === 1) {
            const matchStop = stops[0];
            const isMine = isStopMatchingMyStop(matchStop, myStop);
            const latAttr = `data-lat="${matchStop.lat}" data-lon="${matchStop.lon}" data-stop-name="${escapeHtml(matchStop.stop_name)}" data-seq="${matchStop.seq}"`;
            const markAttrs = `data-mark-stop="1" data-seq="${matchStop.seq}" data-stop-name="${escapeHtml(matchStop.stop_name)}" data-street-name="${escapeHtml(street)}" data-lat="${matchStop.lat}" data-lon="${matchStop.lon}" data-offset="${matchStop.time_offset_min}"`;
            const relOffset = isReturnLeg ? Math.max(0, matchStop.time_offset_min - retOffset) : matchStop.time_offset_min;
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
          }

          const groupKey = `${state.activeDirectionKey}:${state.tripLeg}:${origIdx}:${street.toLowerCase()}`;
          const matchedMyStop = myStop ? stops.find((s) => isStopMatchingMyStop(s, myStop)) : null;
          const isMine = Boolean(matchedMyStop);
          const hasStopQueryMatch = Boolean(q && !street.toLowerCase().includes(q));
          const isExpanded = Boolean(state.expandedStreetGroups[groupKey] || hasStopQueryMatch);
          const relOffsets = stops.map((s) =>
            isReturnLeg ? Math.max(0, s.time_offset_min - retOffset) : s.time_offset_min
          );
          const minOff = Math.min(...relOffsets);
          const maxOff = Math.max(...relOffsets);
          const offsetRangeTxt = minOff === maxOff ? `+${minOff} min` : `+${minOff} a +${maxOff} min`;
          const subLine = isMine
            ? `${badge} • ${stops.length} pontos • ★ ${escapeHtml(matchedMyStop.stop_name)}`
            : `${badge} • ${stops.length} pontos • ${offsetRangeTxt}${isReturnLeg ? " do retorno" : " da saída"}`;
          const visibleStops = hasStopQueryMatch
            ? stops.filter((s) => String(s.stop_name || "").toLowerCase().includes(q))
            : stops;
          const toggleAttr = `data-toggle-street-group="${escapeHtml(groupKey)}"`;

          const subListHtml = isExpanded
            ? `<ul class="street-sub-stops">
                ${visibleStops
                  .map((st) => {
                    const stMine = isStopMatchingMyStop(st, myStop);
                    const relOff = isReturnLeg ? Math.max(0, st.time_offset_min - retOffset) : st.time_offset_min;
                    const stMarkAttrs = `data-mark-stop="1" data-seq="${st.seq}" data-stop-name="${escapeHtml(st.stop_name)}" data-street-name="${escapeHtml(street)}" data-lat="${st.lat}" data-lon="${st.lon}" data-offset="${st.time_offset_min}"`;
                    return `
                      <li class="street-sub-stop-row ${stMine ? "is-my-stop-sub" : ""}">
                        <button class="street-sub-stop-btn" type="button" data-lat="${st.lat}" data-lon="${st.lon}" data-stop-name="${escapeHtml(st.stop_name)}" data-seq="${st.seq}">
                          <span class="street-sub-stop-name">${escapeHtml(st.stop_name)}</span>
                          <span class="street-sub-stop-meta">Parada #${st.seq} • +${relOff} min${isReturnLeg ? " do retorno" : " da saída"}</span>
                        </button>
                        <button class="mark-stop-btn ${stMine ? "is-my-stop" : ""}" type="button" ${stMarkAttrs}>${stMine ? "★ Seu Ponto" : "📍 Meu Ponto"}</button>
                      </li>
                    `;
                  })
                  .join("")}
              </ul>`
            : "";

          return `
            <li class="timeline-item ${isFirst ? "is-first" : ""} ${isLast ? "is-last" : ""} ${isMine ? "is-my-stop-item" : ""}">
              <span class="timeline-dot"></span>
              <div class="timeline-row-wrap">
                <button class="timeline-btn" type="button" ${toggleAttr} aria-expanded="${String(isExpanded)}">
                  <span>
                    <span class="timeline-title">${escapeHtml(street)}</span>
                    <span class="timeline-sub">${subLine}</span>
                  </span>
                </button>
                <button class="mark-stop-btn ${isMine ? "is-my-stop" : "is-multi"}" type="button" ${toggleAttr} aria-expanded="${String(isExpanded)}">${isMine ? `★ Seu Ponto ${isExpanded ? "▴" : "▾"}` : `📍 ${stops.length} pontos ${isExpanded ? "▴" : "▾"}`}</button>
              </div>
              ${subListHtml}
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
          const isMine = isStopMatchingMyStop(st, myStop);
          const relOffset = isReturnLeg ? Math.max(0, st.time_offset_min - retOffset) : st.time_offset_min;
          const markAttrs = `data-mark-stop="1" data-seq="${st.seq}" data-stop-name="${escapeHtml(st.stop_name)}" data-street-name="${escapeHtml(st.street_name)}" data-lat="${st.lat}" data-lon="${st.lon}" data-offset="${st.time_offset_min}"`;
          return `
            <li class="timeline-item ${isFirst ? "is-first" : ""} ${isLast ? "is-last" : ""} ${isMine ? "is-my-stop-item" : ""}">
              <span class="timeline-dot"></span>
              <div class="timeline-row-wrap">
                <button class="timeline-btn" type="button" data-lat="${st.lat}" data-lon="${st.lon}" data-stop-name="${escapeHtml(st.stop_name)}" data-seq="${st.seq}">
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
    const activeCity = getActiveCityObj();
    const hasCoords = Boolean((data.shape && data.shape.length) || (data.stops && data.stops.length));
    el.btnOpenGoogleMaps.href = gmaps.directions_url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((state.lineData && state.lineData.route ? "ônibus " + state.lineData.route.short_name + " " : "") + (activeCity.name || ""))}`;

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

    // Atualiza visibilidade do item "Meu Ponto" na legenda do mapa
    const activeMyStop = getActiveMyStop();
    const hasMyStopCoords = Boolean(
      activeMyStop &&
      Number.isFinite(Number(activeMyStop.lat)) &&
      Number.isFinite(Number(activeMyStop.lon))
    );
    if (el.mlegMyStopWrap) {
      el.mlegMyStopWrap.classList.toggle("hidden", !hasMyStopCoords);
    }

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

  function isStopMatchingMyStop(st, myStop) {
    if (!st || !myStop) return false;
    if (Number.isFinite(Number(myStop.seq)) && Number(st.seq) === Number(myStop.seq)) {
      return true;
    }
    const sLat = Number(st.lat);
    const sLon = Number(st.lon);
    const mLat = Number(myStop.lat);
    const mLon = Number(myStop.lon);
    if (
      Number.isFinite(sLat) &&
      Number.isFinite(sLon) &&
      Number.isFinite(mLat) &&
      Number.isFinite(mLon) &&
      Math.abs(sLat - mLat) < 0.00025 &&
      Math.abs(sLon - mLon) < 0.00025
    ) {
      return true;
    }
    return false;
  }

  function buildMyStopPopupHtml(stopName, streetName, seq, offsetMin, lat, lon) {
    const cleanName = String(stopName || "Parada selecionada").trim();
    const cleanStreet = String(streetName || "").trim();
    const showExtraStreet =
      cleanStreet &&
      cleanStreet.toLowerCase() !== cleanName.toLowerCase() &&
      !cleanName.toLowerCase().includes(cleanStreet.toLowerCase());
    const metaParts = [];
    if (Number.isFinite(Number(seq)) && Number(seq) > 0) metaParts.push(`Parada #${Number(seq)}`);
    if (Number.isFinite(Number(offsetMin))) metaParts.push(`+${Number(offsetMin)} min da partida`);
    const metaLine = metaParts.length
      ? `<span style="color:var(--text-secondary);">${metaParts.join(" • ")}</span><br/>`
      : "";
    return `
      <div style="font-family:var(--font-sans);font-size:12.5px;line-height:1.4;">
        <div style="color:var(--brand-amber);font-weight:800;font-size:11.5px;letter-spacing:0.02em;margin-bottom:2px;">📍 Meu Ponto</div>
        <strong style="color:var(--text-primary);">${escapeHtml(cleanName)}</strong><br/>
        ${showExtraStreet ? `<span style="color:var(--text-secondary);">${escapeHtml(cleanStreet)}</span><br/>` : ""}
        ${metaLine}
        <div class="map-popup-actions">
          <button type="button" class="map-popup-unmark-btn" data-map-unmark-stop="1">Remover Meu Ponto</button>
          <a href="https://www.google.com/maps/search/?api=1&query=${Number(lat)},${Number(lon)}" target="_blank" rel="noopener noreferrer" style="color:var(--brand-blue);font-weight:700;text-decoration:none;">Abrir no Google Maps ↗</a>
        </div>
      </div>
    `;
  }

  function buildStopPopupHtml(st, isMine) {
    if (isMine) {
      return buildMyStopPopupHtml(st.stop_name, st.street_name, st.seq, st.time_offset_min, st.lat, st.lon);
    }
    const cleanName = String(st.stop_name || "Parada").trim();
    const cleanStreet = String(st.street_name || cleanName).trim();
    const lat = Number(st.lat);
    const lon = Number(st.lon);
    const seq = Number(st.seq || 1);
    const offset = Number(st.time_offset_min || 0);
    return `
      <div style="font-family:var(--font-sans);font-size:12.5px;line-height:1.38;">
        <strong style="color:var(--text-primary);">${escapeHtml(cleanName)}</strong><br/>
        <span style="color:var(--text-secondary);">Parada #${seq} • +${offset} min da partida</span>
        <div class="map-popup-actions">
          <button type="button" class="map-popup-mark-btn" data-map-mark-stop="1" data-seq="${seq}" data-stop-name="${escapeHtml(cleanName)}" data-street-name="${escapeHtml(cleanStreet)}" data-lat="${lat}" data-lon="${lon}" data-offset="${offset}">📍 Definir como Meu Ponto</button>
          <a href="https://www.google.com/maps/search/?api=1&query=${lat},${lon}" target="_blank" rel="noopener noreferrer" style="color:var(--brand-blue);font-weight:700;text-decoration:none;">Abrir no Google Maps ↗</a>
        </div>
      </div>
    `;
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
    const myStop = getActiveMyStop();
    let myStopMatched = false;
    const stops = data.stops || [];
    stops.forEach((st, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === stops.length - 1;
      const isMine = isStopMatchingMyStop(st, myStop);
      if (isMine) myStopMatched = true;
      const marker = new gm.Marker({
        position: { lat: st.lat, lng: st.lon },
        map: state.googleMap,
        title: isMine ? `Meu Ponto: ${st.stop_name}` : st.stop_name,
        label: isMine ? "★" : isFirst ? "A" : isLast ? "B" : undefined,
        zIndex: isMine ? 700 : undefined,
        icon: isMine
          ? {
              path: gm.SymbolPath.CIRCLE,
              scale: 11,
              fillColor: "#E87722",
              fillOpacity: 1,
              strokeColor: "#FFFFFF",
              strokeWeight: 2.5,
            }
          : isFirst || isLast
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
        const html = buildStopPopupHtml(st, isMine);
        infoWindow.setContent(html);
        infoWindow.open(state.googleMap, marker);
      });
      state.googleOverlays.push(marker);
    });

    if (myStop && !myStopMatched && Number.isFinite(Number(myStop.lat)) && Number.isFinite(Number(myStop.lon))) {
      const mLat = Number(myStop.lat);
      const mLon = Number(myStop.lon);
      const myMarker = new gm.Marker({
        position: { lat: mLat, lng: mLon },
        map: state.googleMap,
        title: `Meu Ponto: ${myStop.stop_name || ""}`,
        label: "★",
        zIndex: 700,
        icon: {
          path: gm.SymbolPath.CIRCLE,
          scale: 11,
          fillColor: "#E87722",
          fillOpacity: 1,
          strokeColor: "#FFFFFF",
          strokeWeight: 2.5,
        },
      });
      myMarker.addListener("click", () => {
        infoWindow.setContent(
          buildMyStopPopupHtml(myStop.stop_name, myStop.street_name, myStop.seq, myStop.time_offset_min, mLat, mLon)
        );
        infoWindow.open(state.googleMap, myMarker);
      });
      state.googleOverlays.push(myMarker);
    }

    if (focusPoint) {
      state.googleMap.setCenter({ lat: focusPoint.lat, lng: focusPoint.lon });
      state.googleMap.setZoom(Number(focusPoint.zoom) || 16);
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

    const cCenter = (getActiveCityObj().center && getActiveCityObj().center.length === 2)
      ? getActiveCityObj().center
      : [-19.9191, -43.9386];
    if (!state.leafletMap) {
      state.leafletMap = L.map(el.routeMap, {
        zoomControl: true,
        attributionControl: true,
      }).setView(cCenter, 13);

      state.leafletLayers.base = getLeafletTileLayer(state.mapLayer).addTo(state.leafletMap);
      state.leafletLayers.routeGroup = L.layerGroup().addTo(state.leafletMap);
      state.leafletLayers.liveBusGroup = L.layerGroup().addTo(state.leafletMap);
    }

    const group = state.leafletLayers.routeGroup;
    group.clearLayers();

    const coords = data.shape && data.shape.length ? data.shape : (data.stops || []).map((s) => [s.lat, s.lon]);
    if (coords.length === 0) {
      state.leafletMap.setView(cCenter, 13);
      setTimeout(() => state.leafletMap.invalidateSize(), 60);
      el.mapRouteSummary.innerHTML = `<span>ℹ️ Esta cidade ainda não disponibiliza coordenadas de paradas em dados abertos. Consulte a lista completa de ruas na aba <strong>Itinerário</strong>.</span>`;
      return;
    }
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

    const myStop = getActiveMyStop();
    const myStopIcon = L.divIcon({
      className: "",
      html: `<div class="bus-pin my-stop" title="Meu Ponto">★</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
    let myStopMatched = false;

    const stops = data.stops || [];
    stops.forEach((st, idx) => {
      const isFirst = idx === 0;
      const isLast = idx === stops.length - 1;
      const isMine = isStopMatchingMyStop(st, myStop);
      if (isMine) myStopMatched = true;
      const popupHtml = buildStopPopupHtml(st, isMine);

      if (isFirst || isLast) {
        const icon = L.divIcon({
          className: "",
          html: `<div class="bus-pin ${isFirst ? "start" : "end"}">${isFirst ? "A" : "B"}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });
        L.marker([st.lat, st.lon], { icon }).bindPopup(popupHtml).addTo(group);
        if (isMine) {
          L.marker([st.lat, st.lon], { icon: myStopIcon, zIndexOffset: 700 })
            .bindPopup(popupHtml)
            .addTo(group);
        }
      } else if (isMine) {
        L.marker([st.lat, st.lon], { icon: myStopIcon, zIndexOffset: 700 })
          .bindPopup(popupHtml)
          .addTo(group);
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

    if (
      myStop &&
      !myStopMatched &&
      Number.isFinite(Number(myStop.lat)) &&
      Number.isFinite(Number(myStop.lon))
    ) {
      const mLat = Number(myStop.lat);
      const mLon = Number(myStop.lon);
      L.marker([mLat, mLon], { icon: myStopIcon, zIndexOffset: 700 })
        .bindPopup(
          buildMyStopPopupHtml(
            myStop.stop_name,
            myStop.street_name,
            myStop.seq,
            myStop.time_offset_min,
            mLat,
            mLon
          )
        )
        .addTo(group);
    }

    if (focusPoint) {
      setTimeout(() => {
        state.leafletMap.invalidateSize();
        state.leafletMap.setView([focusPoint.lat, focusPoint.lon], Number(focusPoint.zoom) || 16, { animate: true });
      }, 90);
    } else {
      setTimeout(() => state.leafletMap.invalidateSize(), 60);
    }
  }

  /* ------------------------------------------------------------------------
     Tempo Real GPS da Frota (Dados Abertos PBH / SUMOB) + ETA no "Meu Ponto"
     ------------------------------------------------------------------------ */

  function stopMyStopGpsPolling() {
    if (state.myStopGpsTimer) {
      clearInterval(state.myStopGpsTimer);
      state.myStopGpsTimer = null;
    }
  }

  function ensureLiveVisibilityListener() {
    if (state.liveVisibilityBound || typeof document === "undefined") return;
    state.liveVisibilityBound = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      if (state.liveBusEnabled && state.currentView === "line" && state.activeTab === "map") {
        fetchAndRenderLiveBuses(false);
      } else if (state.currentView === "line" && state.activeTab === "schedule") {
        const myStop = getActiveMyStop();
        if (myStop) startMyStopLiveGps(myStop);
      }
    });
  }

  function stopLiveBusPolling(resetToggle = false) {
    if (state.liveBusTimer) {
      clearInterval(state.liveBusTimer);
      state.liveBusTimer = null;
    }
    if (resetToggle || state.currentView !== "line") {
      stopMyStopGpsPolling();
    }
    if (resetToggle) {
      state.liveBusEnabled = false;
      if (el.btnLiveBusGps) el.btnLiveBusGps.classList.remove("active");
      if (el.liveBusStatus) el.liveBusStatus.classList.add("hidden");
      if (el.mlegLiveWrap) el.mlegLiveWrap.classList.add("hidden");
      if (state.leafletLayers.liveBusGroup) state.leafletLayers.liveBusGroup.clearLayers();
      state.liveBusMarkers.clear();
    }
  }

  async function fetchLiveVehiclesForLine(code, isSup, forceFresh = false) {
    const clean = String(code || "").trim().toUpperCase();
    const cid = String(state.cityId || "bh").toLowerCase();
    const sup = isSup ? "1" : "0";
    if (!clean) return { available: false, vehicles: [], reason: "Linha inválida." };

    const reqKey = `${cid}:${clean}:${sup}`;
    const cached = state.liveVehiclesCache;
    if (!forceFresh && cached && cached.city === cid && cached.code === clean && cached.sup === sup && Date.now() - cached.ts < 20000) {
      return cached.data;
    }

    if (!forceFresh && state.liveVehiclesInFlight && state.liveVehiclesInFlight.key === reqKey) {
      return state.liveVehiclesInFlight.promise;
    }

    const promise = (async () => {
      let data = null;
      const cloudBase = String((window.MEUBUSAO_V2_CONFIG && window.MEUBUSAO_V2_CONFIG.apiBaseUrl) || "")
        .trim()
        .replace(/\/+$/, "");

      // 1. Proxy compartilhado de borda (cache 20s na Cloudflare)
      if (cloudBase) {
        try {
          const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
          const timer = ctrl ? setTimeout(() => ctrl.abort(), 11000) : null;
          const edgeRes = await fetch(
            `${cloudBase}/v2/realtime?city=${encodeURIComponent(cid)}&linha=${encodeURIComponent(clean)}&suplementar=${sup}`,
            { signal: ctrl ? ctrl.signal : undefined }
          );
          if (timer) clearTimeout(timer);
          if (edgeRes.ok) {
            const candidate = await edgeRes.json();
            if (candidate && candidate.available) {
              data = candidate;
            }
          }
        } catch {
          // fallback para proxy nativo Android / servidor local
        }
      }

      // 2. Fallback (apenas BH): proxy nativo Android WebView ou servidor local Python
      if (!data && cid === "bh") {
        try {
          const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
          const timer = ctrl ? setTimeout(() => ctrl.abort(), 10000) : null;
          const res = await fetch(`./api/realtime?linha=${encodeURIComponent(clean)}&suplementar=${sup}`, {
            cache: "no-store",
            signal: ctrl ? ctrl.signal : undefined,
          });
          if (timer) clearTimeout(timer);
          if (res.ok) {
            data = await res.json();
          }
        } catch {
          data = null;
        }
      }

      const agency = (getActiveCityObj() && getActiveCityObj().agency) || "PBH";
      const result = data || {
        available: false,
        vehicles: [],
        reason: `GPS ao vivo (${agency}) temporariamente indisponível nesta rede.`,
      };
      state.liveVehiclesCache = { city: cid, code: clean, sup, ts: Date.now(), data: result };
      return result;
    })();

    state.liveVehiclesInFlight = { key: reqKey, promise };
    try {
      return await promise;
    } finally {
      if (state.liveVehiclesInFlight && state.liveVehiclesInFlight.promise === promise) {
        state.liveVehiclesInFlight = null;
      }
    }
  }

  function filterActiveVehiclesOnItinerary(vehicles, itinerary) {
    const list = Array.isArray(vehicles) ? vehicles : [];
    const geo = window.MEUBUSAO_GEO;
    const stops = itinerary && Array.isArray(itinerary.stops) ? itinerary.stops : [];
    const hasRoute = Boolean(geo && stops.length >= 2);

    let refPoints = [];
    let firstStop = null;
    let lastStop = null;
    if (hasRoute) {
      firstStop = stops[0];
      lastStop = stops[stops.length - 1];
      refPoints = stops.map((s) => [s.lat, s.lon]);
      if (Array.isArray(itinerary.shape) && itinerary.shape.length > 0) {
        const shape = itinerary.shape;
        const step = Math.max(1, Math.floor(shape.length / 60));
        for (let i = 0; i < shape.length; i += step) {
          const pt = shape[i];
          if (Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
            refPoints.push(pt);
          }
        }
      }
    }

    const out = [];
    for (const v of list) {
      if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) continue;
      const dir = String(v.direction == null ? "" : v.direction).trim();
      const speed = Number(v.speed || 0);
      if (dir === "0" || dir === "3" || (dir === "" && speed < 5)) continue;

      if (hasRoute) {
        const distToFirst = geo.haversineMeters(v.lat, v.lon, firstStop.lat, firstStop.lon);
        const distToLast = geo.haversineMeters(v.lat, v.lon, lastStop.lat, lastStop.lon);
        // Descarta ônibus parados no ponto final/inicial
        if ((distToFirst <= 220 || distToLast <= 220) && speed <= 5) continue;

        let minRouteDist = Infinity;
        for (let i = 0; i < refPoints.length; i++) {
          const d = geo.haversineMeters(v.lat, v.lon, refPoints[i][0], refPoints[i][1]);
          if (d < minRouteDist) minRouteDist = d;
        }
        // Descarta veículos fora do corredor do itinerário (ex.: garagem/outra sublinha)
        if (minRouteDist > 450) continue;
      }

      out.push(v);
    }
    return out;
  }

  function computeLiveGpsEtaForMyStop(myStop, vehicles, itinerary) {
    if (!myStop || !Number.isFinite(myStop.lat) || !Number.isFinite(myStop.lon)) {
      return { approaching: null, totalOnline: 0 };
    }
    const list = Array.isArray(vehicles) ? vehicles : [];
    const geo = window.MEUBUSAO_GEO;
    if (!geo || !list.length) return { approaching: null, totalOnline: list.length };

    const stops = itinerary && Array.isArray(itinerary.stops) ? itinerary.stops : [];
    let best = null;

    if (stops.length >= 2) {
      // Localiza o índice do "Meu Ponto" no itinerário ativo
      let myIdx = stops.findIndex((s) => Number(s.seq) === Number(myStop.seq));
      if (myIdx < 0) {
        let bestStopD = Infinity;
        stops.forEach((s, idx) => {
          const d = geo.haversineMeters(myStop.lat, myStop.lon, s.lat, s.lon);
          if (d < bestStopD) {
            bestStopD = d;
            myIdx = idx;
          }
        });
      }

      if (myIdx >= 0) {
        for (const v of list) {
          if (!Number.isFinite(v.lat) || !Number.isFinite(v.lon)) continue;
          let vehIdx = -1;
          let minRouteDist = Infinity;
          for (let i = 0; i < stops.length; i++) {
            const d = geo.haversineMeters(v.lat, v.lon, stops[i].lat, stops[i].lon);
            if (d < minRouteDist) {
              minRouteDist = d;
              vehIdx = i;
            }
          }
          // Ignora ônibus fora do corredor da linha (> 650 m) ou que já passaram do ponto do usuário
          if (vehIdx < 0 || minRouteDist > 650 || vehIdx > myIdx) continue;

          let routeDistM = 0;
          if (vehIdx === myIdx) {
            routeDistM = geo.haversineMeters(v.lat, v.lon, myStop.lat, myStop.lon);
          } else {
            routeDistM = geo.haversineMeters(v.lat, v.lon, stops[vehIdx].lat, stops[vehIdx].lon);
            for (let i = vehIdx; i < myIdx; i++) {
              routeDistM += geo.haversineMeters(stops[i].lat, stops[i].lon, stops[i + 1].lat, stops[i + 1].lon);
            }
          }

          const rawKmh = Number(v.speed || 0);
          const blendedKmh = rawKmh >= 8 && rawKmh <= 55 ? 0.5 * rawKmh + 0.5 * 22 : 20;
          const effKmh = Math.max(14, Math.min(34, blendedKmh));
          const etaMin = routeDistM < 130 ? 0 : Math.max(1, Math.round(((routeDistM / 1000) / effKmh) * 60));

          if (!best || etaMin < best.etaMin || (etaMin === best.etaMin && routeDistM < best.distMeters)) {
            best = { vehicle: v, etaMin, distMeters: Math.round(routeDistM), speedKmh: Math.round(rawKmh) };
          }
        }
      }
    } else {
      // Fallback caso o itinerário ainda esteja carregando: distância urbana estimada (× 1,28)
      for (const v of list) {
        if (!Number.isFinite(v.lat) || !Number.isFinite(v.lon)) continue;
        const straightM = geo.haversineMeters(v.lat, v.lon, myStop.lat, myStop.lon);
        if (straightM > 6000) continue;
        const routeDistM = straightM * 1.28;
        const rawKmh = Number(v.speed || 0);
        const effKmh = Math.max(14, Math.min(34, rawKmh >= 8 && rawKmh <= 55 ? 0.5 * rawKmh + 0.5 * 22 : 20));
        const etaMin = routeDistM < 130 ? 0 : Math.max(1, Math.round(((routeDistM / 1000) / effKmh) * 60));
        if (!best || etaMin < best.etaMin) {
          best = { vehicle: v, etaMin, distMeters: Math.round(routeDistM), speedKmh: Math.round(rawKmh) };
        }
      }
    }

    return { approaching: best, totalOnline: list.length };
  }

  function renderMyStopLiveGpsStrip(myStop, liveData) {
    const slot = $("my-stop-live-gps-slot");
    if (!slot || !liveData || !liveData.available) {
      if (slot) slot.innerHTML = "";
      return;
    }

    const itinerary = state.itineraryCache[state.activeDirectionKey] || null;
    const activeVehicles = filterActiveVehiclesOnItinerary(liveData.vehicles || [], itinerary);
    const calc = computeLiveGpsEtaForMyStop(myStop, activeVehicles, itinerary);

    if (calc.approaching) {
      const a = calc.approaching;
      const vehId = String((a.vehicle && a.vehicle.id) || "").replace(/\D/g, "");
      const vehLabel = vehId ? `Ônibus nº ${escapeHtml(vehId)}` : "Ônibus da linha";
      const distLabel = a.distMeters >= 1000 ? `${(a.distMeters / 1000).toFixed(1).replace(".", ",")} km` : `${a.distMeters} m`;
      const speedPart = a.speedKmh > 0 ? ` • ${a.speedKmh} km/h` : "";
      const etaTxt = a.etaMin <= 0 ? "chegando agora (< 1 min)" : `a ~${a.etaMin} min do seu ponto`;
      slot.innerHTML = `
        <div class="my-stop-live-gps">
          <span class="my-stop-live-gps-main">🟢 GPS ao vivo: ${vehLabel} ${etaTxt}</span>
          <span class="my-stop-live-gps-sub">Aprox. ${distLabel} de distância${speedPart} • Dados Abertos PBH</span>
        </div>
      `;
    } else if (calc.totalOnline > 0) {
      const plural = calc.totalOnline === 1 ? "ônibus circulando" : "ônibus circulando";
      slot.innerHTML = `
        <div class="my-stop-live-gps is-info">
          <span class="my-stop-live-gps-main">🛰️ GPS PBH ativo: ${calc.totalOnline} ${plural} nesta linha agora</span>
          <span class="my-stop-live-gps-sub">Toque em "🛰️ Ver no mapa" para acompanhar a posição real da frota.</span>
        </div>
      `;
    } else {
      slot.innerHTML = "";
    }
  }

  function startMyStopLiveGps(myStop) {
    stopMyStopGpsPolling();
    const isMetroLine = Boolean(state.lineData && isMetroRoute(state.lineData.route));
    if (!getActiveCityObj().has_realtime_gps || isMetroLine) {
      const slot = $("my-stop-live-gps-slot");
      if (slot) slot.innerHTML = "";
      return;
    }
    ensureLiveVisibilityListener();
    if (!state.lineData || !myStop || state.currentView !== "line") return;
    const route = state.lineData.route;
    const code = route.short_name;
    const isSup = Boolean(route.is_suplementar);

    const run = async (forceFresh) => {
      if (state.currentView !== "line" || !state.lineData || state.lineData.route.short_name !== code) {
        stopMyStopGpsPolling();
        return;
      }
      // Garante o itinerário carregado para calcular distância real ao longo do trajeto
      if (state.activeDirectionKey && !state.itineraryCache[state.activeDirectionKey]) {
        await loadItinerary(state.activeDirectionKey).catch(() => null);
      }
      const liveData = await fetchLiveVehiclesForLine(code, isSup, forceFresh);
      if (state.currentView === "line" && state.lineData && state.lineData.route.short_name === code) {
        renderMyStopLiveGpsStrip(myStop, liveData);
      }
    };

    run(false);
    state.myStopGpsTimer = setInterval(() => {
      if (document.hidden) return;
      if (state.currentView === "line" && state.activeTab === "schedule" && getActiveMyStop()) {
        run(true);
      } else if (state.currentView !== "line") {
        stopMyStopGpsPolling();
      }
    }, 35000);
  }

  function startLiveBusPolling() {
    stopLiveBusPolling(false);
    if (!getActiveCityObj().has_realtime_gps || (state.lineData && isMetroRoute(state.lineData.route))) return;
    ensureLiveVisibilityListener();
    const mapVisible = state.activeTab === "map" || isDesktopSplit();
    if (!state.liveBusEnabled || state.currentView !== "line" || !mapVisible) return;
    fetchAndRenderLiveBuses(false);
    state.liveBusTimer = setInterval(() => {
      if (document.hidden) return;
      if (state.liveBusEnabled && state.currentView === "line" && (state.activeTab === "map" || isDesktopSplit())) {
        fetchAndRenderLiveBuses(true);
      } else {
        stopLiveBusPolling(false);
      }
    }, 30000);
  }

  function toggleLiveBusGps() {
    if (!state.lineData || !getActiveCityObj().has_realtime_gps || isMetroRoute(state.lineData.route)) return;
    state.liveBusEnabled = !state.liveBusEnabled;
    if (el.btnLiveBusGps) el.btnLiveBusGps.classList.toggle("active", state.liveBusEnabled);
    if (state.liveBusEnabled) {
      if (el.mlegLiveWrap) el.mlegLiveWrap.classList.remove("hidden");
      startLiveBusPolling();
    } else {
      stopLiveBusPolling(true);
    }
  }

  async function fetchAndRenderLiveBuses(forceFresh = true) {
    if (!state.lineData || !el.liveBusStatus || state.liveBusFetching) return;
    const route = state.lineData.route;
    const code = route.short_name;

    state.liveBusFetching = true;
    el.liveBusStatus.classList.remove("hidden", "is-warn");
    if (state.liveBusMarkers.size === 0) {
      el.liveBusStatus.textContent = `🛰️ Buscando ônibus circulando na linha ${code} (Dados Abertos PBH)...`;
    }

    try {
      if (state.activeDirectionKey && !state.itineraryCache[state.activeDirectionKey]) {
        await loadItinerary(state.activeDirectionKey).catch(() => null);
      }
      const data = await fetchLiveVehiclesForLine(code, Boolean(route.is_suplementar), forceFresh);

      if (!state.lineData || state.lineData.route.short_name !== code || !state.liveBusEnabled) {
        return;
      }

      if (!data.available) {
        if (state.leafletLayers.liveBusGroup) state.leafletLayers.liveBusGroup.clearLayers();
        state.liveBusMarkers.clear();
        el.liveBusStatus.classList.add("is-warn");
        el.liveBusStatus.textContent = `🛰️ ${data.reason || "GPS ao vivo da PBH temporariamente indisponível nesta rede."}`;
        return;
      }

      const rawVehicles = Array.isArray(data.vehicles) ? data.vehicles : [];
      const itinerary = state.itineraryCache[state.activeDirectionKey] || null;
      const vehicles = filterActiveVehiclesOnItinerary(rawVehicles, itinerary);
      const bh = getBHNow();

      if (vehicles.length === 0) {
        if (state.leafletLayers.liveBusGroup) state.leafletLayers.liveBusGroup.clearLayers();
        state.liveBusMarkers.clear();
        el.liveBusStatus.classList.add("is-warn");
        el.liveBusStatus.textContent = data.notice
          ? `🛰️ ${data.notice} (${bh.hhmm})`
          : `🛰️ Nenhum ônibus da linha ${code} circulando no itinerário agora (${bh.hhmm}). Atualizando a cada 30s...`;
        return;
      }

      el.liveBusStatus.classList.remove("is-warn");
      el.liveBusStatus.textContent = `🟢 ${vehicles.length} ônibus circulando no itinerário da linha ${code} agora (${bh.hhmm}) — GPS oficial PBH.`;

      if (window.L && state.leafletMap && state.leafletLayers.liveBusGroup) {
        const activeIds = new Set();
        vehicles.forEach((v) => {
          const key = String(v.id || `${v.lat.toFixed(4)},${v.lon.toFixed(4)}`);
          activeIds.add(key);
          const speedTxt = Number.isFinite(v.speed) ? `${Math.round(v.speed)} km/h` : "—";
          const popupHtml = `
            <div style="font-family:var(--font-sans);font-size:12.5px;line-height:1.4;">
              <strong>🚌 Linha ${escapeHtml(code)} (Ao vivo)</strong><br/>
              Veículo: <strong>${escapeHtml(v.id || "—")}</strong> • Velocidade: <strong>${speedTxt}</strong><br/>
              <span style="color:#047857;font-weight:700;">Dados Abertos PBH / SUMOB</span>
            </div>
          `;
          const existing = state.liveBusMarkers.get(key);
          if (existing) {
            existing.setLatLng([v.lat, v.lon]);
            existing.setPopupContent(popupHtml);
          } else {
            const icon = L.divIcon({
              className: "",
              html: `<div class="live-bus-pin" title="Linha ${escapeHtml(code)}">🚌</div>`,
              iconSize: [30, 30],
              iconAnchor: [15, 15],
            });
            const marker = L.marker([v.lat, v.lon], { icon, zIndexOffset: 500 })
              .bindPopup(popupHtml)
              .addTo(state.leafletLayers.liveBusGroup);
            state.liveBusMarkers.set(key, marker);
          }
        });

        for (const [key, marker] of state.liveBusMarkers.entries()) {
          if (!activeIds.has(key)) {
            state.leafletLayers.liveBusGroup.removeLayer(marker);
            state.liveBusMarkers.delete(key);
          }
        }
      }
    } catch {
      el.liveBusStatus.classList.add("is-warn");
      el.liveBusStatus.textContent =
        "🛰️ GPS ao vivo da PBH funciona diretamente pelo App Android no Brasil ou quando o servidor local consegue consultar temporeal.pbh.gov.br.";
    } finally {
      state.liveBusFetching = false;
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
    const liveNote =
      window.MEUBUSAO_LIVE_SYNC && window.MEUBUSAO_LIVE_SYNC.state && window.MEUBUSAO_LIVE_SYNC.state.usingRemote
        ? `<br/><span style="color:#047857;font-weight:700;">✓ Atualização silenciosa ativa (horários mais recentes em cache offline)</span>`
        : "";
    el.settingsFeedInfo.innerHTML = `
      Fonte: <strong>${escapeHtml(getActiveCityObj().agency || "SUMOB / BHTrans")} (${escapeHtml(getActiveCityObj().label || "Belo Horizonte (MG)")})</strong><br/>
      Versão do quadro: <strong>${verDate}</strong> • <strong>${routesCount}</strong> linhas • <strong>${depCount}</strong> horários indexados.${liveNote}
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

    const isStatic = await detectDataMode();
    if (isStatic && window.MEUBUSAO_LIVE_SYNC) {
      el.syncFeedback.textContent = "Verificando quadro SUMOB mais recente na nuvem...";
      try {
        const curVer = state.serverMeta && state.serverMeta.feed_version;
        const result = await window.MEUBUSAO_LIVE_SYNC.checkSilentUpdate(curVer, true);
        el.btnSyncNow.disabled = false;
        if (result.updated) {
          state._initialStatus = null;
          state.exploreData = null;
          state.stopsIndex = null;
          await Promise.all([fetchStatus(), fetchAllLines()]);
          el.syncFeedback.textContent = `✓ Horários atualizados para a versão ${formatFeedVersion(result.feedVersion) || result.feedVersion} (salvos para uso offline)!`;
        } else if (result.reason === "offline") {
          el.syncFeedback.textContent = "Sem internet no momento. O app continua funcionando normalmente com os horários offline.";
        } else {
          el.syncFeedback.textContent = "Seus horários já estão na versão mais recente da SUMOB/BHTrans.";
        }
      } catch {
        el.btnSyncNow.disabled = false;
        el.syncFeedback.textContent = "Não foi possível verificar agora. O modo offline segue ativo.";
      }
      return;
    }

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
      const moreBtn = e.target.closest("[data-load-more-metro]");
      if (moreBtn) {
        state.metroListLimit += 120;
        renderLinesList();
        return;
      }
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
        if (state.category === "metropolitano") {
          state.metroListLimit = 120;
        }
        document.querySelectorAll(".filter-pill").forEach((p) => p.classList.toggle("active", p === pill));
        renderLinesList();
      });
    });

    // Favorito
    el.btnFavorite.addEventListener("click", () => {
      if (state.lineData) toggleFavorite(lineKeyOf(state.lineData.route));
    });

    // Prompt rápido ao favoritar: fixar na tela principal ou escolher outras linhas
    if (el.btnPromptPinStartup) {
      el.btnPromptPinStartup.addEventListener("click", () => {
        const code = el.btnPromptPinStartup.dataset.code || (state.lineData && lineKeyOf(state.lineData.route));
        if (code) {
          pinStartupLine(code, true);
          el.favStartupPromptText.textContent = `📌 Pronto! A linha ${lineDisplayCode(code)} agora abre direto na tela principal ao iniciar o app.`;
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
      state.expandedStreetGroups = {};
      clearNearestStopBanner();
      if (state.lineData && state.lineData.route) {
        saveFavoriteDirection(lineKeyOf(state.lineData.route), state.activeDirectionKey);
      }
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
      if (isDesktopSplit() && state.activeTab !== "map") {
        renderMapPanel();
      }
    });

    // Alternador Ida vs Retorno (Centro -> Estação) em linhas radiais de PC único
    if (el.tripLegSwitcher) {
      el.tripLegSwitcher.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-leg]");
        if (!btn) return;
        state.tripLeg = btn.dataset.leg === "retorno" ? "retorno" : "ida";
        state.selectedSlotIndex = null;
        state.expandedStreetGroups = {};
        clearNearestStopBanner();
        renderLineHeader();
        if (state.activeTab === "schedule") renderSchedulePanel(false);
        else if (state.activeTab === "itinerary") renderItineraryPanel();
        if (isDesktopSplit()) renderMapPanel();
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

    // Clique no itinerário: marcar "Meu Ponto", expandir rua com vários pontos OU abrir o ponto no mapa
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
      const toggleBtn = e.target.closest("[data-toggle-street-group]");
      if (toggleBtn) {
        e.stopPropagation();
        const gKey = toggleBtn.dataset.toggleStreetGroup;
        if (gKey) {
          state.expandedStreetGroups[gKey] = !state.expandedStreetGroups[gKey];
          renderItineraryPanel();
        }
        return;
      }
      const btn = e.target.closest("[data-lat]");
      if (!btn) return;
      const lat = parseFloat(btn.dataset.lat);
      const lon = parseFloat(btn.dataset.lon);
      const name = btn.dataset.stopName || "";
      const seq = btn.dataset.seq ? Number(btn.dataset.seq) : null;
      const isMyStop = isStopMatchingMyStop({ seq, lat, lon }, getActiveMyStop());
      state.mapMode = "interactive";
      setActiveTab("map");
      renderMapPanel({ lat, lon, name, isMyStop });
    });

    // Atalho GPS "Mais perto" dentro do itinerário
    if (el.btnNearestStopItin) {
      el.btnNearestStopItin.addEventListener("click", findNearestStopInActiveItinerary);
    }

    if (el.itinNearestBanner) {
      el.itinNearestBanner.addEventListener("click", (e) => {
        if (e.target.closest("[data-close-nearest]")) {
          clearNearestStopBanner();
          return;
        }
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
        const mapBtn = e.target.closest("[data-lat]");
        if (mapBtn) {
          const lat = parseFloat(mapBtn.dataset.lat);
          const lon = parseFloat(mapBtn.dataset.lon);
          const name = mapBtn.dataset.stopName || "";
          const seq = mapBtn.dataset.seq ? Number(mapBtn.dataset.seq) : null;
          const isMyStop = isStopMatchingMyStop({ seq, lat, lon }, getActiveMyStop());
          state.mapMode = "interactive";
          setActiveTab("map");
          renderMapPanel({ lat, lon, name, isMyStop });
        }
      });
    }

    // Cliques nos popups do mapa (capture phase intercepta popups Leaflet e Google Maps InfoWindow)
    if (el.routeMap) {
      el.routeMap.addEventListener(
        "click",
        (e) => {
          const markBtn = e.target.closest("[data-map-mark-stop]");
          if (markBtn) {
            e.preventDefault();
            e.stopPropagation();
            const stopData = {
              seq: Number(markBtn.dataset.seq),
              stop_name: markBtn.dataset.stopName,
              street_name: markBtn.dataset.streetName,
              lat: parseFloat(markBtn.dataset.lat),
              lon: parseFloat(markBtn.dataset.lon),
              time_offset_min: Number(markBtn.dataset.offset || 0),
            };
            if (state.leafletMap && typeof state.leafletMap.closePopup === "function") {
              state.leafletMap.closePopup();
            }
            setMyStopForActiveDirection(stopData, { focusMapOnStop: true });
            return;
          }
          const unmarkBtn = e.target.closest("[data-map-unmark-stop]");
          if (unmarkBtn) {
            e.preventDefault();
            e.stopPropagation();
            if (state.leafletMap && typeof state.leafletMap.closePopup === "function") {
              state.leafletMap.closePopup();
            }
            setMyStopForActiveDirection(null, { keepMapView: true });
          }
        },
        true
      );
    }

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
      saveJSON(storageKeyForCity(STORAGE_FAVS, state.cityId), state.favorites);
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
    saveJSON(storageKeyForCity(STORAGE_ALARMS, state.cityId), state.alarms);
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
    saveJSON(storageKeyForCity(STORAGE_ALARMS, state.cityId), state.alarms);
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

    const host = window.location.hostname || "";
    const isLocalDev =
      host === "localhost" ||
      host === "127.0.0.1" ||
      window.location.protocol === "file:";
    if (isLocalDev) return;

    const cfg = window.MEUBUSAO_WEB_ADS || {};
    const client = (cfg.adsenseClient || "").trim();
    const enableAutoAds = Boolean(cfg.enableAutoAds);
    const slot = (cfg.adsenseBannerSlot || "").trim();
    if (!client || (!enableAutoAds && !slot)) return;

    if (!document.querySelector('script[data-meubusao-adsense="1"]')) {
      const script = document.createElement("script");
      script.async = true;
      script.crossOrigin = "anonymous";
      script.dataset.meubusaoAdsense = "1";
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
      document.head.appendChild(script);
    }

    if (!slot) return;

    const footerWrap = $("web-ad-footer");
    const slotBox = $("web-ad-slot-container");
    if (!footerWrap || !slotBox) return;

    footerWrap.classList.remove("hidden");
    document.body.classList.add("has-web-ad");

    const ins = document.createElement("ins");
    ins.className = "adsbygoogle";
    ins.style.display = "inline-block";
    ins.style.width = "100%";
    ins.style.height = "50px";
    ins.setAttribute("data-ad-client", client);
    ins.setAttribute("data-ad-slot", slot);
    slotBox.appendChild(ins);

    const setFooterVisible = (visible) => {
      footerWrap.classList.toggle("hidden", !visible);
      document.body.classList.toggle("has-web-ad", visible);
    };

    const syncAdStatus = () => {
      const status = ins.getAttribute("data-ad-status");
      if (status === "filled") {
        setFooterVisible(true);
      } else if (status === "unfilled") {
        setFooterVisible(false);
      }
    };

    if (typeof MutationObserver === "function") {
      const observer = new MutationObserver(syncAdStatus);
      observer.observe(ins, { attributes: true, attributeFilter: ["data-ad-status"] });
    }

    setTimeout(() => {
      if (ins.getAttribute("data-ad-status") !== "filled") {
        setFooterVisible(false);
      }
    }, 5000);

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
     v1.5.0 — Como Chegar (GPS -> Destino), Perto de Mim (300m) & Explore BH
     ------------------------------------------------------------------------ */

  const BH_LANDMARKS = [
    { label: "Praça Sete (Centro)", sub: "Marco Zero • Centro de BH", lat: -19.9191, lon: -43.9386, kind: "landmark" },
    { label: "Rodoviária de Belo Horizonte", sub: "Centro • Terminal Rodoviário", lat: -19.91361, lon: -43.94158, kind: "landmark" },
    { label: "Estação Barreiro (BHBus)", sub: "Terminal MOVE • Barreiro", lat: -19.97429, lon: -44.02171, kind: "landmark" },
    { label: "Estação Pampulha (MOVE)", sub: "Terminal MOVE • Av. Antônio Carlos", lat: -19.84355, lon: -43.96732, kind: "landmark" },
    { label: "Estação Venda Nova (MOVE)", sub: "Terminal MOVE • Venda Nova", lat: -19.81412, lon: -43.96095, kind: "landmark" },
    { label: "Estação Vilarinho (MOVE / Metrô)", sub: "Terminal Integrado • Venda Nova", lat: -19.82195, lon: -43.94692, kind: "landmark" },
    { label: "Estação São Gabriel (MOVE / Metrô)", sub: "Terminal Integrado • Nordeste", lat: -19.86552, lon: -43.92882, kind: "landmark" },
    { label: "Estação Diamante (BHBus)", sub: "Terminal Integrado • Barreiro", lat: -19.99275, lon: -44.01851, kind: "landmark" },
    { label: "BH Shopping", sub: "Belvedere • BR-356", lat: -19.97412, lon: -43.94565, kind: "landmark" },
    { label: "UFMG — Campus Pampulha", sub: "Av. Antônio Carlos • Pampulha", lat: -19.86912, lon: -43.96658, kind: "landmark" },
    { label: "Hospital João XXIII / Santa Efigênia", sub: "Av. Prof. Alfredo Balena • Área Hospitalar", lat: -19.92425, lon: -43.92615, kind: "landmark" },
    { label: "Praça da Estação (Metrô Central)", sub: "Centro • Av. dos Andradas", lat: -19.91638, lon: -43.93448, kind: "landmark" },
  ];

  let routeGeocodeTimer = null;

  function searchLocalPlaces(query) {
    const q = normalizeText(query);
    if (!q || q.length < 2) return [];
    const results = [];
    const seen = new Set();

    const pushItem = (item) => {
      const k = normalizeText(item.label);
      if (seen.has(k)) return;
      seen.add(k);
      results.push(item);
    };

    // 1. Marcos e estações de BH
    for (const lm of BH_LANDMARKS) {
      if (normalizeText(`${lm.label} ${lm.sub}`).includes(q)) {
        pushItem(lm);
      }
    }

    // 2. Catálogo Explore BH (18 turismo + 50 bares/restaurantes)
    if (state.exploreData && Array.isArray(state.exploreData.places)) {
      for (const p of state.exploreData.places) {
        const hay = normalizeText(`${p.name} ${p.neighborhood} ${p.region} ${p.address} ${p.category}`);
        if (hay.includes(q)) {
          const icon = p.type === "turismo" ? "🏛️" : p.type === "bar" ? "🍻" : "🍽️";
          pushItem({
            label: p.name,
            sub: `${icon} ${p.neighborhood} • ${p.address}`,
            lat: p.lat,
            lon: p.lon,
            kind: p.type,
          });
        }
        if (results.length >= 10) break;
      }
    }

    // 3. Ruas e pontos do índice SUMOB/BHTrans (offline!)
    if (state.stopsCatalog && results.length < 10) {
      for (let i = 0; i < state.stopsCatalog.length; i++) {
        const s = state.stopsCatalog[i];
        if (s.norm.includes(q)) {
          pushItem(s);
          if (results.length >= 10) break;
        }
      }
    }

    return results.slice(0, 8);
  }

  function renderRouteAutocomplete(containerEl, items, targetField) {
    if (!containerEl) return;
    if (!items.length) {
      containerEl.classList.add("hidden");
      containerEl.innerHTML = "";
      return;
    }
    containerEl.innerHTML = items
      .map(
        (it, idx) => `
        <button class="route-ac-item" type="button" data-ac-field="${targetField}" data-ac-idx="${idx}">
          <span class="route-ac-title">${escapeHtml(it.label)}</span>
          <span class="route-ac-sub">${escapeHtml(it.sub || "")}</span>
        </button>
      `
      )
      .join("");
    containerEl._acItems = items;
    containerEl.classList.remove("hidden");
  }

  function handleRouteInput(field, rawValue) {
    const container = field === "origin" ? el.routeOriginResults : el.routeDestResults;
    if (field === "origin") state.routeOrigin = null;
    else state.routeDest = null;

    const localItems = searchLocalPlaces(rawValue);
    renderRouteAutocomplete(container, localItems, field);

    if (routeGeocodeTimer) clearTimeout(routeGeocodeTimer);
    if (String(rawValue || "").trim().length >= 4 && window.MEUBUSAO_GEO) {
      routeGeocodeTimer = setTimeout(async () => {
        const remote = await window.MEUBUSAO_GEO.geocodeAddressBH(rawValue, state.cityId);
        if (!remote.length) return;
        const inputEl = field === "origin" ? el.routeOriginInput : el.routeDestInput;
        if (!inputEl || inputEl.value !== rawValue) return;
        const merged = [...localItems];
        const seen = new Set(merged.map((m) => normalizeText(m.label)));
        for (const r of remote) {
          if (!seen.has(normalizeText(r.label))) {
            merged.push(r);
            seen.add(normalizeText(r.label));
          }
        }
        renderRouteAutocomplete(container, merged.slice(0, 8), field);
      }, 450);
    }
  }

  async function resolvePlaceFromInput(field) {
    const existing = field === "origin" ? state.routeOrigin : state.routeDest;
    if (existing && Number.isFinite(existing.lat) && Number.isFinite(existing.lon)) {
      return existing;
    }
    const inputEl = field === "origin" ? el.routeOriginInput : el.routeDestInput;
    const raw = inputEl ? inputEl.value.trim() : "";
    if (!raw) return null;

    const local = searchLocalPlaces(raw);
    if (local.length > 0) {
      const picked = local[0];
      if (field === "origin") state.routeOrigin = picked;
      else state.routeDest = picked;
      inputEl.value = picked.label;
      return picked;
    }
    if (window.MEUBUSAO_GEO) {
      const remote = await window.MEUBUSAO_GEO.geocodeAddressBH(raw, state.cityId);
      if (remote.length > 0) {
        const picked = remote[0];
        if (field === "origin") state.routeOrigin = picked;
        else state.routeDest = picked;
        inputEl.value = picked.label;
        return picked;
      }
    }
    return null;
  }

  async function captureOriginGps(autoPlanIfDestReady = true) {
    if (!window.MEUBUSAO_GEO || !el.btnRouteUseGps) return false;
    el.btnRouteUseGps.disabled = true;
    el.btnRouteUseGps.textContent = "🛰️...";
    try {
      const pos = await window.MEUBUSAO_GEO.requestUserLocation();
      state.routeOrigin = {
        label: "📍 Minha localização atual (GPS)",
        lat: pos.lat,
        lon: pos.lon,
      };
      if (el.routeOriginInput) el.routeOriginInput.value = state.routeOrigin.label;
      if (el.routeOriginResults) el.routeOriginResults.classList.add("hidden");
      if (autoPlanIfDestReady && state.routeDest) {
        await runRoutePlanner();
      }
      return true;
    } catch (err) {
      if (el.routeResults) {
        el.routeResults.innerHTML = `<div class="empty-state">${escapeHtml(err.message || "GPS indisponível.")}<br/><small>Você também pode digitar sua rua, bairro ou estação no campo <strong>Origem</strong> acima (ex: Praça Sete, Estação Barreiro).</small></div>`;
      }
      return false;
    } finally {
      el.btnRouteUseGps.disabled = false;
      el.btnRouteUseGps.textContent = "📍 Meu GPS";
    }
  }

  async function runRoutePlanner() {
    if (!el.routeResults || !window.MEUBUSAO_GEO) return;
    el.routeOriginResults.classList.add("hidden");
    el.routeDestResults.classList.add("hidden");

    if (el.btnPlanRoute) {
      el.btnPlanRoute.disabled = true;
      el.btnPlanRoute.textContent = "Calculando melhores linhas...";
    }
    el.routeResults.innerHTML = `<div class="loading-box">Analisando linhas e pontos de ${escapeHtml(getActiveCityObj().name || "Belo Horizonte")} (${escapeHtml(getActiveCityObj().agency || "SUMOB/BHTrans")})...</div>`;

    try {
      const [, stopsIdx] = await Promise.all([loadExploreData().catch(() => null), loadStopsIndex()]);
      const origin = await resolvePlaceFromInput("origin");
      const dest = await resolvePlaceFromInput("dest");

      if (!origin) {
        el.routeResults.innerHTML = `<div class="empty-state">Informe a <strong>Origem</strong> (toque em <strong>📍 Meu GPS</strong> ou digite uma rua, bairro ou estação de BH).</div>`;
        return;
      }
      if (!dest) {
        el.routeResults.innerHTML = `<div class="empty-state">Informe o <strong>Destino</strong> (ex.: Praça da Liberdade, Mercado Central, um bar ou endereço em BH).</div>`;
        return;
      }

      const plan = window.MEUBUSAO_GEO.planBusRoutes(stopsIdx, origin, dest);
      const gmapsTransitUrl = `https://www.google.com/maps/dir/?api=1&origin=${origin.lat},${origin.lon}&destination=${dest.lat},${dest.lon}&travelmode=transit`;

      if (!plan.direct.length && !plan.transfers.length) {
        el.routeResults.innerHTML = `
          <div class="empty-state">
            Não encontramos rota direta ou com 1 baldeação a pé (até ${formatRadiusLabel(plan.originRadius)}) entre <strong>${escapeHtml(origin.label)}</strong> e <strong>${escapeHtml(dest.label)}</strong>.
            <div style="margin-top:10px;">
              <a class="btn-route-gmaps" href="${gmapsTransitUrl}" target="_blank" rel="noopener noreferrer">🗺️ Ver rotas alternativas no Google Maps ↗</a>
            </div>
          </div>
        `;
        return;
      }

      const parts = [];
      const routePillMeta = (opt) => {
        const isMetro = Boolean(opt && (opt.is_metropolitano || /^rmbh:/i.test(String(opt.short_name || ""))));
        const pillCls = isMetro ? "metropolitano" : opt.is_suplementar ? "suplementar" : opt.color === "BED000" ? "move-bus" : "";
        const disp = lineDisplayCode(opt.short_name);
        return { isMetro, pillCls, disp, badgeHtml: isMetro ? ' <span class="metro-tag-mini">RMBH</span>' : "" };
      };

      if (plan.direct.length > 0) {
        parts.push(`<div class="route-section-title">🟢 Ônibus Diretos (${plan.direct.length} ${plan.direct.length === 1 ? "opção" : "opções"} — sem baldeação)</div>`);
        plan.direct.forEach((opt) => {
          const pm = routePillMeta(opt);
          const modeTxt = opt.mode_label && opt.mode_label !== "Principal" ? ` • ${opt.mode_label}` : "";
          parts.push(`
            <div class="route-result-card is-direct">
              <div class="route-result-head">
                <div class="route-badges-row">
                  <span class="line-pill ${pm.pillCls}">${escapeHtml(pm.disp)}</span>${pm.badgeHtml}
                  <span class="route-type-tag direct">1 ônibus direto</span>
                </div>
                <span class="route-time-pill">~${opt.total_min} min</span>
              </div>
              <div style="font-size:0.84rem;font-weight:800;color:var(--text-primary);margin-bottom:6px;">
                ${escapeHtml(opt.long_name)}${escapeHtml(modeTxt)}
              </div>
              <div class="route-steps-list">
                <div class="route-step">
                  <span class="route-step-ico">🚶</span>
                  <span>Caminhe <strong>${opt.board_dist_m} m</strong> (~${opt.board_walk_min} min) até <strong>${escapeHtml(opt.board_stop)}</strong></span>
                </div>
                <div class="route-step">
                  <span class="route-step-ico">🚌</span>
                  <span>Pegue a linha <strong>${escapeHtml(pm.disp)}</strong>${pm.badgeHtml} (${opt.stops_between} paradas, ~${opt.bus_min} min de viagem)</span>
                </div>
                <div class="route-step">
                  <span class="route-step-ico">📍</span>
                  <span>Desça em <strong>${escapeHtml(opt.alight_stop)}</strong> e caminhe <strong>${opt.alight_dist_m} m</strong> (~${opt.alight_walk_min} min) até o destino</span>
                </div>
              </div>
              <div class="route-card-actions">
                <button class="btn-route-open-line" type="button" data-open-line-code="${escapeHtml(opt.short_name)}" data-open-line-dir="${escapeHtml(opt.direction_key)}">
                  Ver horários da ${escapeHtml(pm.disp)}${pm.isMetro ? " (RMBH)" : ""} agora
                </button>
                <a class="btn-route-gmaps" href="${gmapsTransitUrl}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a>
              </div>
            </div>
          `);
        });
      }

      if (plan.transfers.length > 0) {
        parts.push(`<div class="route-section-title">🟠 Com 1 Baldeação (${plan.transfers.length} ${plan.transfers.length === 1 ? "combinação" : "combinações"})</div>`);
        plan.transfers.forEach((tr) => {
          const pm1 = routePillMeta(tr.leg1);
          const pm2 = routePillMeta(tr.leg2);
          parts.push(`
            <div class="route-result-card is-transfer">
              <div class="route-result-head">
                <div class="route-badges-row">
                  <span class="line-pill ${pm1.pillCls}">${escapeHtml(pm1.disp)}</span>${pm1.badgeHtml}
                  <span style="font-weight:800;color:#64748B;">→</span>
                  <span class="line-pill ${pm2.pillCls}">${escapeHtml(pm2.disp)}</span>${pm2.badgeHtml}
                  <span class="route-type-tag transfer">1 baldeação</span>
                </div>
                <span class="route-time-pill">~${tr.total_min} min</span>
              </div>
              <div class="route-steps-list">
                <div class="route-step">
                  <span class="route-step-ico">1️⃣</span>
                  <span>Embarque na linha <strong>${escapeHtml(pm1.disp)}</strong>${pm1.badgeHtml} em <strong>${escapeHtml(tr.leg1.board_stop)}</strong> (${tr.leg1.board_dist_m} m a pé • ~${tr.leg1.bus_min} min)</span>
                </div>
                <div class="transfer-connector">
                  🔄 Faça baldeação em: ${escapeHtml(tr.transfer_stop)}
                </div>
                <div class="route-step">
                  <span class="route-step-ico">2️⃣</span>
                  <span>Pegue a linha <strong>${escapeHtml(pm2.disp)}</strong>${pm2.badgeHtml} até <strong>${escapeHtml(tr.leg2.alight_stop)}</strong> (~${tr.leg2.bus_min} min • ${tr.leg2.alight_dist_m} m até o destino)</span>
                </div>
              </div>
              <div class="route-card-actions">
                <button class="btn-route-open-line" type="button" data-open-line-code="${escapeHtml(tr.leg1.short_name)}" data-open-line-dir="${escapeHtml(tr.leg1.direction_key)}">
                  Horários ${escapeHtml(pm1.disp)}${pm1.isMetro ? " (RMBH)" : ""}
                </button>
                <button class="btn-route-open-line" type="button" data-open-line-code="${escapeHtml(tr.leg2.short_name)}" data-open-line-dir="${escapeHtml(tr.leg2.direction_key)}">
                  Horários ${escapeHtml(pm2.disp)}${pm2.isMetro ? " (RMBH)" : ""}
                </button>
                <a class="btn-route-gmaps" href="${gmapsTransitUrl}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a>
              </div>
            </div>
          `);
        });
      }

      el.routeResults.innerHTML = parts.join("");
    } catch {
      el.routeResults.innerHTML = `<div class="empty-state">Não foi possível calcular a rota agora. Tente novamente em instantes.</div>`;
    } finally {
      if (el.btnPlanRoute) {
        el.btnPlanRoute.disabled = false;
        el.btnPlanRoute.textContent = "🚌 Descobrir quais ônibus pegar";
      }
    }
  }

  /* ---- Perto de Mim (GPS 300 m / 500 m / 750 m / 1 km) ---- */

  function formatRadiusLabel(radiusMeters) {
    const r = Number(radiusMeters || 300);
    return r >= 1000 ? `${(r / 1000).toFixed(r % 1000 === 0 ? 0 : 1).replace(".", ",")} km` : `${r} m`;
  }

  async function renderNearbyResults(lat, lon, locationLabel) {
    if (!el.nearbyResults || !window.MEUBUSAO_GEO) return;
    const radiusTxt = formatRadiusLabel(state.nearbyRadius);
    el.nearbyResults.innerHTML = `<div class="loading-box">Procurando pontos e linhas a até ${radiusTxt}...</div>`;
    try {
      const stopsIdx = await loadStopsIndex();
      state.nearbyCoords = { lat, lon, label: locationLabel };
      const { stops, lines } = window.MEUBUSAO_GEO.findNearbyStopsAndLines(
        stopsIdx,
        lat,
        lon,
        state.nearbyRadius
      );

      if (!stops.length) {
        el.nearbyResults.innerHTML = `
          <div class="empty-state">
            Nenhum ponto de ônibus de <strong>${escapeHtml(getActiveCityObj().name || "Belo Horizonte")}</strong> encontrado em um raio de <strong>${radiusTxt}</strong> de <strong>${escapeHtml(locationLabel)}</strong>.<br/>
            <small>Experimente aumentar o raio (até <strong>1 km</strong>) acima ou buscar outro endereço.</small>
          </div>
        `;
        return;
      }

      const nearbyChipHtml = (l, showDist = false) => {
        const isMetro = Boolean(l.is_metropolitano || /^rmbh:/i.test(String(l.short_name || "")));
        const cls = isMetro ? "is-metro" : l.is_suplementar ? "is-sup" : l.color === "BED000" ? "is-move" : "";
        const disp = lineDisplayCode(l.short_name);
        const metroTag = isMetro ? ' <span class="metro-tag-mini">RMBH</span>' : "";
        const distPart = showDist ? ` <span style="font-weight:600;opacity:0.75;">(${l.dist_m}m)</span>` : "";
        return `<button class="nearby-line-chip ${cls}" type="button" data-open-line-code="${escapeHtml(l.short_name)}">${escapeHtml(disp)}${metroTag}${distPart}</button>`;
      };

      const summaryChips = lines
        .slice(0, 30)
        .map((l) => nearbyChipHtml(l, true))
        .join("");

      const stopsHtml = stops
        .map((st) => {
          const chips = st.lines.map((l) => nearbyChipHtml(l, false)).join("");
          return `
            <div class="nearby-stop-card">
              <div class="nearby-stop-head">
                <div class="nearby-stop-title">🚏 ${escapeHtml(st.stop_name)}</div>
                <span class="nearby-dist-pill">${st.dist_m} m • ~${st.walk_min} min</span>
              </div>
              <div class="nearby-line-chips">${chips}</div>
            </div>
          `;
        })
        .join("");

      el.nearbyResults.innerHTML = `
        <div class="nearby-stop-card" style="border-left:4px solid #0E9F6E;">
          <div class="nearby-stop-head">
            <div class="nearby-stop-title">📍 ${escapeHtml(locationLabel)}</div>
            <span class="nearby-dist-pill">${lines.length} linhas</span>
          </div>
          <div style="font-size:0.76rem;color:var(--text-secondary);margin-bottom:8px;">
            Toque em qualquer linha abaixo para abrir o próximo horário agora:
          </div>
          <div class="nearby-line-chips">${summaryChips}</div>
        </div>
        <div class="route-section-title">Pontos de ônibus mais próximos (${stops.length})</div>
        ${stopsHtml}
      `;
    } catch {
      el.nearbyResults.innerHTML = `<div class="empty-state">Erro ao carregar índice de paradas. Tente novamente.</div>`;
    }
  }

  /* ---- Explore BH de Ônibus (18 pontos turísticos + 320+ bares e restaurantes) ---- */

  const EXPLORE_PAGE_SIZE = 30;

  function renderExploreList() {
    if (!el.exploreList || !state.exploreData) return;
    const places = state.exploreData.places || [];
    const q = normalizeText(state.exploreFilter.query);
    const typeF = state.exploreFilter.type;
    const regionF = state.exploreFilter.region;
    const limit = state.exploreFilter.limit || EXPLORE_PAGE_SIZE;

    const filtered = places.filter((p) => {
      if (typeF !== "all" && p.type !== typeF) return false;
      if (regionF !== "all" && p.region !== regionF) return false;
      if (q) {
        const hay = normalizeText(
          `${p.name} ${p.neighborhood} ${p.region} ${p.category} ${p.specialty} ${p.description} ${p.address}`
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      el.exploreList.innerHTML = `<div class="empty-state">Nenhum local encontrado com esses filtros. Tente limpar a busca ou mudar a região.</div>`;
      return;
    }

    const typeLabel = {
      turismo: "🏛️ Turismo",
      bar: "🍻 Bar / Boteco",
      restaurante: "🍽️ Restaurante",
    };

    const visible = filtered.slice(0, limit);
    const remaining = filtered.length - visible.length;
    const summaryBar = `<div class="route-section-title" style="margin-top:0;">Mostrando ${visible.length} de ${filtered.length} ${filtered.length === 1 ? "local" : "locais"}</div>`;

    const city = getActiveCityObj();
    const isMetroCity = city.id === "rmbh";
    const hasStopsIdx = city.has_stops_index !== false;

    const cardsHtml = visible
      .map((p) => {
        const nearbyLines = p.nearby_lines || [];
        const linesHtml = nearbyLines
          .slice(0, 8)
          .map((l) => {
            const isStreetMatch = l.match_type === "street" || Number(l.dist_m || 0) === 0;
            const cls = isMetroCity || l.is_metropolitano
              ? "is-metro"
              : l.is_suplementar
                ? "is-sup"
                : l.color === "BED000"
                  ? "is-move"
                  : "";
            const distTag = isStreetMatch
              ? ""
              : ` <span style="opacity:0.7;font-weight:600;">(${l.dist_m}m)</span>`;
            const titleText = isStreetMatch
              ? `${l.long_name} — passa por ${l.stop_name}`
              : `${l.long_name} — descer em ${l.stop_name} (${l.dist_m}m)`;
            return `<button class="nearby-line-chip ${cls}" type="button" data-open-line-code="${escapeHtml(l.short_name)}" data-open-line-dir="${escapeHtml(l.direction_key || "")}" title="${escapeHtml(titleText)}">🚌 ${escapeHtml(l.short_name)}${distTag}</button>`;
          })
          .join("");
        const linesSectionHtml = nearbyLines.length
          ? `<div class="explore-lines-title">${hasStopsIdx ? "Linhas que passam pertinho (toque para ver horários):" : "Linhas que atendem a região / via (toque para ver horários):"}</div>
             <div class="nearby-line-chips">${linesHtml}</div>`
          : `<div class="explore-lines-title" style="opacity:0.75;">Consulte a rota no mapa para ver as linhas de acesso.</div>`;
        const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`;
        const transitDirUrl = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=transit`;
        const routeBtnHtml = hasStopsIdx
          ? `<button class="btn-explore-route" type="button" data-explore-go="${escapeHtml(p.id)}">
               🧭 Como chegar da minha localização
             </button>`
          : `<a class="btn-explore-route" style="text-align:center;text-decoration:none;" href="${transitDirUrl}" target="_blank" rel="noopener noreferrer">
               🧭 Traçar rota de ônibus (Maps) ↗
             </a>`;
        return `
          <article class="explore-card">
            <div class="explore-card-top">
              <span class="explore-badge ${escapeHtml(p.type)}">${typeLabel[p.type] || p.category}</span>
              <span class="explore-neighborhood">${escapeHtml(p.neighborhood)} • ${escapeHtml(p.price_tier || "")}</span>
            </div>
            <h3 class="explore-title">${escapeHtml(p.name)}</h3>
            <p class="explore-desc">${escapeHtml(p.description)}</p>
            <div class="explore-meta-line">
              <strong>Destaque:</strong> ${escapeHtml(p.specialty)}<br/>
              <strong>Horário:</strong> ${escapeHtml(p.hours)} • ${escapeHtml(p.address)}
            </div>
            ${linesSectionHtml}
            <div class="explore-actions">
              ${routeBtnHtml}
              <a class="btn-route-gmaps" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">Mapa ↗</a>
            </div>
          </article>
        `;
      })
      .join("");

    const loadMoreHtml =
      remaining > 0
        ? `<button class="btn-primary-action" type="button" data-explore-more="1" style="margin-top:4px;">➕ Mostrar mais locais (+${Math.min(EXPLORE_PAGE_SIZE, remaining)} de ${remaining} restantes)</button>`
        : "";

    el.exploreList.innerHTML = summaryBar + cardsHtml + loadMoreHtml;
  }

  async function openRouteToExplorePlace(placeId) {
    await Promise.all([loadExploreData().catch(() => null), loadStopsIndex().catch(() => null)]);
    const places = (state.exploreData && state.exploreData.places) || [];
    const place = places.find((p) => p.id === placeId);
    if (!place) return;

    await showAppMode("route");
    state.routeDest = {
      label: place.name,
      sub: `${place.neighborhood} • ${place.address}`,
      lat: place.lat,
      lon: place.lon,
    };
    if (el.routeDestInput) el.routeDestInput.value = place.name;

    if (state.routeOrigin) {
      await runRoutePlanner();
    } else {
      const ok = await captureOriginGps(true);
      if (!ok && el.routeOriginInput) {
        el.routeOriginInput.focus();
      }
    }
  }

  function bindV15Events() {
    // Barra de modos no topo (Linhas | Como Chegar | Perto 300m | Explore BH)
    if (el.appModeNav) {
      el.appModeNav.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-app-mode]");
        if (!btn) return;
        showAppMode(btn.dataset.appMode);
      });
    }

    // Botão Compartilhar 1 toque no WhatsApp / Android Share
    if (el.btnShareNextBus) {
      el.btnShareNextBus.addEventListener("click", () => {
        if (!state.lastNextBusShare || !window.MEUBUSAO_SHARE) return;
        window.MEUBUSAO_SHARE.shareBusTime(state.lastNextBusShare);
      });
    }

    // Botão GPS Ao Vivo da Frota PBH no Mapa
    if (el.btnLiveBusGps) {
      el.btnLiveBusGps.addEventListener("click", toggleLiveBusGps);
    }

    // Como Chegar — inputs, GPS, inverter, chips rápidos e botão calcular
    if (el.routeOriginInput) {
      el.routeOriginInput.addEventListener("input", (e) => handleRouteInput("origin", e.target.value));
    }
    if (el.routeDestInput) {
      el.routeDestInput.addEventListener("input", (e) => handleRouteInput("dest", e.target.value));
    }

    const bindAcClick = (containerEl, field) => {
      if (!containerEl) return;
      containerEl.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-ac-idx]");
        if (!btn || !containerEl._acItems) return;
        const picked = containerEl._acItems[Number(btn.dataset.acIdx)];
        if (!picked) return;
        if (field === "origin") {
          state.routeOrigin = picked;
          if (el.routeOriginInput) el.routeOriginInput.value = picked.label;
        } else {
          state.routeDest = picked;
          if (el.routeDestInput) el.routeDestInput.value = picked.label;
        }
        containerEl.classList.add("hidden");
      });
    };
    bindAcClick(el.routeOriginResults, "origin");
    bindAcClick(el.routeDestResults, "dest");

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".route-field-group")) {
        if (el.routeOriginResults) el.routeOriginResults.classList.add("hidden");
        if (el.routeDestResults) el.routeDestResults.classList.add("hidden");
      }
    });

    if (el.btnRouteUseGps) {
      el.btnRouteUseGps.addEventListener("click", () => captureOriginGps(true));
    }
    if (el.btnRouteSwap) {
      el.btnRouteSwap.addEventListener("click", () => {
        const tmp = state.routeOrigin;
        state.routeOrigin = state.routeDest;
        state.routeDest = tmp;
        const origTxt = el.routeOriginInput ? el.routeOriginInput.value : "";
        const destTxt = el.routeDestInput ? el.routeDestInput.value : "";
        if (el.routeOriginInput) el.routeOriginInput.value = destTxt;
        if (el.routeDestInput) el.routeDestInput.value = origTxt;
      });
    }
    if (el.btnPlanRoute) {
      el.btnPlanRoute.addEventListener("click", runRoutePlanner);
    }
    if (el.routeQuickDests) {
      el.routeQuickDests.addEventListener("click", async (e) => {
        const chip = e.target.closest("[data-quick-dest]");
        if (!chip) return;
        await Promise.all([loadExploreData().catch(() => null), loadStopsIndex().catch(() => null)]);
        const place = ((state.exploreData && state.exploreData.places) || []).find(
          (p) => p.id === chip.dataset.quickDest
        );
        if (!place) return;
        state.routeDest = { label: place.name, lat: place.lat, lon: place.lon };
        if (el.routeDestInput) el.routeDestInput.value = place.name;
        if (state.routeOrigin) runRoutePlanner();
      });
    }
    if (el.routeResults) {
      el.routeResults.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-open-line-code]");
        if (!btn) return;
        openLine(btn.dataset.openLineCode, true, btn.dataset.openLineDir || null);
      });
    }

    // Perto de Mim — GPS, raio 300m/500m/750m/1km, presets de BH e clique nas linhas
    if (el.btnNearbyLocate) {
      el.btnNearbyLocate.addEventListener("click", async () => {
        if (!window.MEUBUSAO_GEO) return;
        el.btnNearbyLocate.disabled = true;
        el.btnNearbyLocate.textContent = "🛰️ Buscando sua localização GPS...";
        try {
          const pos = await window.MEUBUSAO_GEO.requestUserLocation();
          await renderNearbyResults(pos.lat, pos.lon, "Minha localização atual (GPS)");
        } catch (err) {
          if (el.nearbyResults) {
            el.nearbyResults.innerHTML = `<div class="empty-state">${escapeHtml(err.message || "Não foi possível obter GPS.")}<br/><small>Você também pode tocar em um ponto de BH acima (Praça Sete, Savassi, Pampulha ou Barreiro) para testar.</small></div>`;
          }
        } finally {
          el.btnNearbyLocate.disabled = false;
          el.btnNearbyLocate.textContent = `📍 Usar meu GPS agora (${formatRadiusLabel(state.nearbyRadius)})`;
        }
      });
    }

    document.querySelectorAll("[data-radius]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.nearbyRadius = Number(btn.dataset.radius || 300);
        document.querySelectorAll("[data-radius]").forEach((b) => b.classList.toggle("active", b === btn));
        if (el.btnNearbyLocate) {
          el.btnNearbyLocate.textContent = `📍 Usar meu GPS agora (${formatRadiusLabel(state.nearbyRadius)})`;
        }
        if (state.nearbyCoords) {
          renderNearbyResults(state.nearbyCoords.lat, state.nearbyCoords.lon, state.nearbyCoords.label);
        }
      });
    });

    if (el.nearbyPresetRow) {
      el.nearbyPresetRow.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-nearby-preset]");
        if (!btn) return;
        const parts = String(btn.dataset.nearbyPreset || "").split(",");
        if (parts.length < 3) return;
        const lat = parseFloat(parts[0]);
        const lon = parseFloat(parts[1]);
        const label = parts.slice(2).join(",");
        renderNearbyResults(lat, lon, label);
      });
    }

    if (el.nearbyResults) {
      el.nearbyResults.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-open-line-code]");
        if (!btn) return;
        openLine(btn.dataset.openLineCode, true);
      });
    }

    const onToggleMetroRouting = async (checked) => {
      state.includeMetroInRouting = Boolean(checked);
      if (el.routeIncludeMetro) el.routeIncludeMetro.checked = state.includeMetroInRouting;
      if (el.nearbyIncludeMetro) el.nearbyIncludeMetro.checked = state.includeMetroInRouting;
      const idx = await loadStopsIndex().catch(() => state.stopsIndex);
      if (idx) buildStopsCatalog(idx);
      if (state.currentView === "route" && state.routeOrigin && state.routeDest) {
        runRoutePlanner();
      } else if (state.currentView === "nearby" && state.nearbyCoords) {
        renderNearbyResults(state.nearbyCoords.lat, state.nearbyCoords.lon, state.nearbyCoords.label);
      }
    };
    if (el.routeIncludeMetro) {
      el.routeIncludeMetro.addEventListener("change", (e) => onToggleMetroRouting(e.target.checked));
    }
    if (el.nearbyIncludeMetro) {
      el.nearbyIncludeMetro.addEventListener("change", (e) => onToggleMetroRouting(e.target.checked));
    }

    // Explore BH — busca, tipo, região, paginação, clique nas linhas e botão "Como chegar"
    if (el.exploreSearchInput) {
      el.exploreSearchInput.addEventListener("input", (e) => {
        state.exploreFilter.query = e.target.value;
        state.exploreFilter.limit = EXPLORE_PAGE_SIZE;
        renderExploreList();
      });
    }
    document.querySelectorAll("[data-explore-type]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.exploreFilter.type = btn.dataset.exploreType || "all";
        state.exploreFilter.limit = EXPLORE_PAGE_SIZE;
        document.querySelectorAll("[data-explore-type]").forEach((b) => b.classList.toggle("active", b === btn));
        renderExploreList();
      });
    });
    if (el.exploreRegionSelect) {
      el.exploreRegionSelect.addEventListener("change", (e) => {
        state.exploreFilter.region = e.target.value || "all";
        state.exploreFilter.limit = EXPLORE_PAGE_SIZE;
        renderExploreList();
      });
    }
    if (el.exploreList) {
      el.exploreList.addEventListener("click", (e) => {
        const moreBtn = e.target.closest("[data-explore-more]");
        if (moreBtn) {
          state.exploreFilter.limit = (state.exploreFilter.limit || EXPLORE_PAGE_SIZE) + EXPLORE_PAGE_SIZE;
          renderExploreList();
          return;
        }
        const goBtn = e.target.closest("[data-explore-go]");
        if (goBtn) {
          openRouteToExplorePlace(goBtn.dataset.exploreGo);
          return;
        }
        const lineBtn = e.target.closest("[data-open-line-code]");
        if (lineBtn) {
          openLine(lineBtn.dataset.openLineCode, true, lineBtn.dataset.openLineDir || null);
        }
      });
    }
  }

  /* ------------------------------------------------------------------------
     v2.0 — Reportes Colaborativos, Notícias Oficiais, Ouvidoria e Multi-Cidades
     ------------------------------------------------------------------------ */

  function getActiveCityObj() {
    const v2 = window.MEUBUSAO_V2;
    if (state.activeCity) return state.activeCity;
    return (v2 && v2.DEFAULT_BH_CITY) || {
      id: "bh",
      name: "Belo Horizonte",
      state: "MG",
      label: "Belo Horizonte (MG)",
      agency: "SUMOB / BHTrans",
      complaint_label: "Registrar reclamação ou sugestão (PBH / SUMOB)",
      complaint_url: "https://servicos.pbh.gov.br/",
      ombudsman_label: "Ouvidoria PBH (156)",
      ombudsman_url: "https://prefeitura.pbh.gov.br/ouvidoria",
      news_source_name: "PBH / SUMOB / BHTrans",
      news_source_url: "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito",
    };
  }

  function applyActiveCityUI() {
    const city = getActiveCityObj();
    const isBH = city.id === "bh";
    if (el.headerCitySubtitle) {
      el.headerCitySubtitle.textContent = `${city.name} • ${city.agency} ▾`;
    }
    if (el.searchInput) {
      el.searchInput.placeholder = isBH
        ? "Linha, bairro ou cidade da RMBH (ex: 5102, 5882, Vilarinho)..."
        : `Buscar linha ou bairro em ${city.name}...`;
    }
    const heroP = document.querySelector(".hero-compact p");
    if (heroP) {
      heroP.textContent = city.has_realtime_gps
        ? `Horários oficiais (${city.agency}) com próximo ônibus agora, GPS em tempo real, seu ponto, alarmes e trajeto no mapa.`
        : city.has_stops_index !== false
          ? `Horários oficiais (${city.agency}) com próximo ônibus agora, seu ponto, alarmes, mapa do itinerário e relatos dos passageiros.`
          : `Horários oficiais (${city.agency}) com próximo ônibus agora, itinerário por ruas, alarmes e relatos dos passageiros.`;
    }
    // Adapta barra de navegação conforme recursos da cidade
    const navExplore = document.querySelector('[data-app-mode="explore"]');
    const navRoute = document.querySelector('[data-app-mode="route"]');
    const navNearby = document.querySelector('[data-app-mode="nearby"]');
    if (navExplore) navExplore.classList.toggle("hidden", city.has_explore === false);
    if (navRoute) navRoute.classList.toggle("hidden", city.has_stops_index === false);
    if (navNearby) navNearby.classList.toggle("hidden", city.has_stops_index === false);
    // Adapta filtros MOVE / Suplementar / Metropolitano (exclusivos de BH)
    document.querySelectorAll('.filter-pill[data-cat="move"], .filter-pill[data-cat="suplementar"], .filter-pill[data-cat="metropolitano"]').forEach((btn) => {
      btn.classList.toggle("hidden", !isBH);
    });
    if (el.routeMetroToggleWrap) el.routeMetroToggleWrap.classList.toggle("hidden", !isBH);
    if (el.nearbyMetroToggleWrap) el.nearbyMetroToggleWrap.classList.toggle("hidden", !isBH);
    if (!isBH && (state.category === "move" || state.category === "suplementar" || state.category === "metropolitano")) {
      state.category = "all";
      document.querySelectorAll(".filter-pill").forEach((b) => b.classList.toggle("active", b.dataset.cat === "all"));
    }
    if (el.btnLiveBusGps) {
      el.btnLiveBusGps.classList.toggle("hidden", !city.has_realtime_gps);
    }
    if (!city.has_realtime_gps && el.liveBusStatus) {
      el.liveBusStatus.classList.add("hidden");
    }
    if (el.settingsCitySummary) {
      el.settingsCitySummary.innerHTML = `Cidade atual: <strong>${escapeHtml(city.label)}</strong> — ${escapeHtml(city.agency)}.`;
    }
    if (el.btnOfficialComplaint) {
      el.btnOfficialComplaint.href = city.complaint_url || "https://servicos.pbh.gov.br/";
      el.btnOfficialComplaint.textContent = `🏛️ ${city.complaint_label || "Registrar reclamação ou sugestão"} ↗`;
    }
    if (el.btnOfficialOmbudsman) {
      el.btnOfficialOmbudsman.href = city.ombudsman_url || "https://prefeitura.pbh.gov.br/ouvidoria";
      el.btnOfficialOmbudsman.textContent = `${city.ombudsman_label || "Ouvidoria"} ↗`;
    }
    if (el.exploreTitle) {
      el.exploreTitle.textContent = isBH
        ? "🗺️ Explore BH de Ônibus"
        : `🗺️ Explore ${city.name} de Ônibus`;
    }
    if (el.exploreIntroSub) {
      el.exploreIntroSub.textContent = isBH
        ? "Pontos turísticos e mais de 320 bares e restaurantes conhecidos de Belo Horizonte com as linhas exatas para chegar de ônibus."
        : city.has_stops_index !== false
          ? `Pontos turísticos, bares e restaurantes de ${city.name} com as linhas mais próximas (${city.agency}) para chegar de ônibus.`
          : `Pontos turísticos, bares e restaurantes de ${city.name} com as linhas da região (${city.agency}) e rota direta no mapa.`;
    }
    if (el.exploreSearchInput) {
      el.exploreSearchInput.placeholder = isBH
        ? "Buscar bar, restaurante, bairro ou ponto turístico..."
        : `Buscar bar, restaurante, bairro ou ponto turístico em ${city.name}...`;
    }
    if (el.routeDestInput) {
      el.routeDestInput.placeholder = isBH
        ? "Digite rua, bairro, bar ou ponto turístico de BH..."
        : `Digite rua, bairro, bar ou ponto turístico em ${city.name}...`;
    }
    if (el.newsTitle) {
      el.newsTitle.textContent = `📰 Notícias Oficiais — ${city.agency || city.name}`;
    }
    if (el.newsIntroSub) {
      el.newsIntroSub.textContent = `Comunicados oficiais (${city.news_source_name || city.agency}) sobre desvios, alterações de horários, tarifas e operação em ${city.name}.`;
    }
    if (el.newsSourceLabel) {
      el.newsSourceLabel.textContent = `Fonte: ${city.news_source_name || city.agency}`;
    }
    if (el.btnOpenNewsPortal && city.news_source_url) {
      el.btnOpenNewsPortal.href = city.news_source_url;
    }
    updateDesktopSidebarSummary();
  }

  async function initCities() {
    const v2 = window.MEUBUSAO_V2;
    if (!v2) return;
    const isStatic = await detectDataMode();
    state.citiesRegistry = await v2.loadCitiesRegistry(isStatic, fetchStaticJSON);
    const saved = v2.getSavedCityId();
    const list = (state.citiesRegistry && state.citiesRegistry.cities) || [v2.DEFAULT_BH_CITY];

    const params = new URLSearchParams(window.location.search);
    const paramCity = (params.get("cidade") || params.get("city") || "").trim().toLowerCase();
    const hasValidParamCity = Boolean(paramCity && list.some((c) => c.id === paramCity && c.status === "active"));

    const chosenId = hasValidParamCity
      ? paramCity
      : (saved && list.some((c) => c.id === saved && c.status === "active") ? saved : "bh");
    state.cityId = chosenId;
    state.activeCity = list.find((c) => c.id === chosenId) || v2.DEFAULT_BH_CITY;
    loadCityScopedUserState(chosenId);
    applyActiveCityUI();

    // No primeiro acesso de um usuário novo (sem cidade salva e sem favoritos/linhas iniciais prévias),
    // exibe a tela de escolha de cidade (salva persistentemente ao escolher ou fechar)
    if (!saved) {
      if (hasValidParamCity || params.get("linha")) {
        v2.saveCityId(chosenId);
      } else if (state.favorites.length === 0 && state.startupLines.length === 0) {
        state.isFirstVisitCityPending = true;
        openCityModal();
      } else {
        v2.saveCityId("bh");
      }
    }
  }

  function maybeLaunchFirstVisitOnboarding(force = false) {
    const ob = window.MEUBUSAO_ONBOARDING;
    if (!ob || typeof ob.open !== "function") return;
    if (!force && (!state.isFirstVisitCityPending || ob.hasCompleted())) return;
    state.isFirstVisitCityPending = false;
    const city = getActiveCityObj();
    const firstLine = (state.allLines && state.allLines[0]) || null;
    const sampleCode =
      state.cityId === "bh"
        ? "5102"
        : (firstLine && firstLine.short_name) || "101";
    const sampleName =
      state.cityId === "bh"
        ? "UFMG / Santo Antônio"
        : (firstLine && firstLine.long_name) || `Linha principal — ${city.name || "Centro"}`;
    ob.open({
      cityName: (city && city.name) || "Belo Horizonte",
      sampleCode,
      sampleName,
    });
  }

  function openCityModal() {
    if (!el.cityModal || !el.cityListContainer) return;
    closeSettingsModal();
    const v2 = window.MEUBUSAO_V2;
    const list = (state.citiesRegistry && state.citiesRegistry.cities) || [v2.DEFAULT_BH_CITY];
    const sortedList = [...list].sort((a, b) => {
      const aRank = a && a.status === "active" ? 0 : 1;
      const bRank = b && b.status === "active" ? 0 : 1;
      return aRank - bRank;
    });
    el.cityListContainer.innerHTML = sortedList
      .map((c) => {
        const isCurrent = c.id === state.cityId;
        const isActive = c.status === "active";
        const pillHtml = isCurrent
          ? `<span class="city-status-pill active">✓ Ativa</span>`
          : isActive
            ? `<span class="city-status-pill active">Selecionar</span>`
            : `<span class="city-status-pill soon">Em breve</span>`;
        const sourceHint = c.bundled
          ? "Base offline embutida"
          : isActive
            ? (c.has_stops_index !== false ? "Download sob demanda • Horários e Mapa" : "Download sob demanda • Horários e Ruas")
            : "Em breve";
        return `
          <button class="city-option-card ${isCurrent ? "is-active" : ""} ${!isActive ? "is-soon" : ""}" type="button" data-city-pick="${escapeHtml(c.id)}" ${!isActive ? "disabled" : ""}>
            <span>
              <span class="city-option-name">📍 ${escapeHtml(c.label)}</span>
              <span class="city-option-agency">${escapeHtml(c.agency)} • ${sourceHint}</span>
            </span>
            ${pillHtml}
          </button>
        `;
      })
      .join("");
    el.cityModal.classList.remove("hidden");
  }

  async function switchCity(cityObj) {
    if (!cityObj || !cityObj.id) return;
    stopLiveBusPolling(true);
    state.cityId = cityObj.id;
    state.activeCity = cityObj;
    if (window.MEUBUSAO_V2) window.MEUBUSAO_V2.saveCityId(cityObj.id);
    state.allLines = [];
    state.metroLines = [];
    state.metroLinesLoaded = false;
    state.metroLinesLoading = null;
    state.metroListLimit = 120;
    if (el.countMetro) el.countMetro.textContent = "";
    state.lineData = null;
    state.itineraryCache = {};
    state.expandedStreetGroups = {};
    clearNearestStopBanner();
    state.stopsIndex = null;
    state.metroStopsIndex = null;
    state.mergedStopsIndex = null;
    state.stopsCatalog = null;
    state.exploreData = null;
    state.exploreFilter = { query: "", type: "all", region: "all", limit: EXPLORE_PAGE_SIZE };
    if (el.exploreSearchInput) el.exploreSearchInput.value = "";
    if (el.exploreCountAll) el.exploreCountAll.textContent = "—";
    if (el.exploreCountTurismo) el.exploreCountTurismo.textContent = "—";
    if (el.exploreCountBars) el.exploreCountBars.textContent = "—";
    if (el.exploreCountRestaurants) el.exploreCountRestaurants.textContent = "—";
    if (el.exploreRegionSelect) {
      el.exploreRegionSelect.innerHTML = `<option value="all">Todas as regiões (${escapeHtml(cityObj.name)})</option>`;
      el.exploreRegionSelect.value = "all";
    }
    document.querySelectorAll("[data-explore-type]").forEach((b) => b.classList.toggle("active", b.dataset.exploreType === "all"));
    if (el.exploreList) el.exploreList.innerHTML = "";
    state.newsData = null;
    state.urgentNewsDismissed = false;
    state.lineReports = null;
    state.liveVehiclesCache = null;
    state._initialStatus = null;
    state.routeOrigin = null;
    state.routeDest = null;
    state.nearbyCoords = null;
    state.searchQuery = "";
    if (el.searchInput) el.searchInput.value = "";
    loadCityScopedUserState(cityObj.id);
    updateAlarmHeaderBadge();
    applyActiveCityUI();
    closeCityModal(true);
    if (state.leafletMap) {
      try { state.leafletMap.remove(); } catch {}
      state.leafletMap = null;
      state.leafletLayers = { base: null, routeGroup: null, liveBusGroup: null };
    }
    showBrowserView(false);
    if (el.linesList) {
      el.linesList.innerHTML = `<div class="loading-box">Carregando linhas de ${escapeHtml(cityObj.name)} (${escapeHtml(cityObj.agency)})...</div>`;
    }
    await Promise.all([fetchStatus(), fetchAllLines()]);
    loadAndRenderNews(false).catch(() => null);
    maybeLaunchFirstVisitOnboarding(false);
  }

  function closeCityModal(fromSwitch = false) {
    if (window.MEUBUSAO_V2 && !window.MEUBUSAO_V2.getSavedCityId()) {
      window.MEUBUSAO_V2.saveCityId(state.cityId || "bh");
    }
    if (el.cityModal) el.cityModal.classList.add("hidden");
    if (!fromSwitch) {
      maybeLaunchFirstVisitOnboarding(false);
    }
  }

  /* ---- Notícias Oficiais em Tempo Real ---- */

  const STORAGE_SEEN_URGENT_NEWS = "meubusao_seen_urgent_news_v1";

  function urgentNewsFingerprint(item) {
    return String((item && (item.id || item.url || item.title)) || "").trim().toLowerCase();
  }

  function getSeenUrgentNewsSet(cityId = state.cityId) {
    try {
      const raw = localStorage.getItem(storageKeyForCity(STORAGE_SEEN_URGENT_NEWS, cityId));
      if (!raw) return new Set();
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? new Set(arr.filter(Boolean).map((s) => String(s).toLowerCase())) : new Set();
    } catch {
      return new Set();
    }
  }

  function markCurrentUrgentNewsSeen() {
    const items = (state.newsData && state.newsData.items) || [];
    const urgentKeys = items
      .filter((i) => i && i.urgent)
      .map(urgentNewsFingerprint)
      .filter(Boolean);
    if (!urgentKeys.length) return;
    try {
      const key = storageKeyForCity(STORAGE_SEEN_URGENT_NEWS, state.cityId);
      const raw = localStorage.getItem(key);
      const prev = raw ? JSON.parse(raw) : [];
      const merged = Array.isArray(prev) ? prev.filter(Boolean).map((s) => String(s).toLowerCase()) : [];
      const seenSet = new Set(merged);
      for (const uk of urgentKeys) {
        if (!seenSet.has(uk)) {
          seenSet.add(uk);
          merged.push(uk);
        }
      }
      localStorage.setItem(key, JSON.stringify(merged.slice(-50)));
    } catch {
      // ignore
    }
  }

  function renderUrgentNewsBanner() {
    if (!el.urgentNewsBanner) return;
    if (!state.newsData) {
      el.urgentNewsBanner.classList.add("hidden");
      if (el.navNewsDot) el.navNewsDot.classList.add("hidden");
      return;
    }
    if (state.currentView === "news") {
      markCurrentUrgentNewsSeen();
      el.urgentNewsBanner.classList.add("hidden");
      if (el.navNewsDot) el.navNewsDot.classList.add("hidden");
      return;
    }
    const items = state.newsData.items || [];
    const seen = getSeenUrgentNewsSet(state.cityId);
    const unseenUrgent = items.find((i) => i && i.urgent && !seen.has(urgentNewsFingerprint(i)));
    if (el.navNewsDot) {
      el.navNewsDot.classList.toggle("hidden", !unseenUrgent);
    }
    if (unseenUrgent && !state.urgentNewsDismissed) {
      if (el.urgentNewsText) el.urgentNewsText.textContent = unseenUrgent.title;
      el.urgentNewsBanner.classList.remove("hidden");
    } else {
      el.urgentNewsBanner.classList.add("hidden");
    }
  }

  async function loadAndRenderNews(forceRefresh = false) {
    const v2 = window.MEUBUSAO_V2;
    if (!v2) return;
    const city = getActiveCityObj();
    if (el.newsList && (!state.newsData || forceRefresh)) {
      el.newsList.innerHTML = `<div class="loading-box">Buscando comunicados oficiais de ${escapeHtml(city.name)}...</div>`;
    }
    if (!state.newsData || forceRefresh) {
      const isStatic = await detectDataMode();
      state.newsData = await v2.loadOfficialNews(state.cityId, isStatic, fetchStaticJSON, forceRefresh);
    }
    if (state.newsData && state.newsData.source_name && el.newsSourceLabel) {
      el.newsSourceLabel.textContent = `Fonte: ${state.newsData.source_name}`;
    }
    if (state.newsData && state.newsData.source_url && el.btnOpenNewsPortal) {
      el.btnOpenNewsPortal.href = state.newsData.source_url;
    }
    if (state.currentView === "news") {
      markCurrentUrgentNewsSeen();
    }
    renderUrgentNewsBanner();

    if (!el.newsList) return;
    const items = (state.newsData && state.newsData.items) || [];
    if (!items.length) {
      const city = getActiveCityObj();
      el.newsList.innerHTML = `
        <div class="empty-state">
          Nenhum comunicado carregado no momento. Você pode consultar diretamente o portal oficial:
          <div style="margin-top:10px;">
            <a class="btn-route-gmaps" href="${escapeHtml(city.news_source_url || "https://prefeitura.pbh.gov.br/noticias/transporte-e-transito")}" target="_blank" rel="noopener noreferrer">Abrir portal oficial ↗</a>
          </div>
        </div>
      `;
      return;
    }

    el.newsList.innerHTML = items
      .map(
        (n) => `
        <article class="news-card ${n.urgent ? "is-urgent" : ""}">
          <div class="news-card-meta">
            <span class="news-cat-badge ${n.urgent ? "urgent" : ""}">${n.urgent ? "⚠️ DESTAQUE • " : ""}${escapeHtml(n.category || "Comunicado Oficial")}</span>
            <span class="news-date">${escapeHtml(n.published_label || "")}</span>
          </div>
          <h3 class="news-title">${escapeHtml(n.title)}</h3>
          <p class="news-summary">${escapeHtml(n.summary || "")}</p>
          <div class="news-card-footer">
            <span class="news-source-tag">🏛️ ${escapeHtml(n.source || "Fonte Oficial")}</span>
            <a class="btn-route-gmaps" href="${escapeHtml(n.url)}" target="_blank" rel="noopener noreferrer">Ler comunicado oficial ↗</a>
          </div>
        </article>
      `
      )
      .join("");
  }

  /* ---- Reportes em Tempo Real dos Passageiros (Zero Texto Livre + TTL Dinâmico) ---- */

  async function refreshLineReports(forceRefresh = false) {
    const v2 = window.MEUBUSAO_V2;
    if (!v2 || !state.lineData || !el.liveReportsList) return;
    const lineCode = state.lineData.route.short_name;
    const isStatic = await detectDataMode();

    el.liveReportsList.innerHTML = `<div class="reports-empty-hint">Carregando relatos ativos da linha ${escapeHtml(lineCode)}...</div>`;
    const data = await v2.fetchLineReports(activeLineCityId(), lineCode, isStatic, forceRefresh);
    state.lineReports = data;
    renderLineReports();
  }

  function renderLineReports() {
    const v2 = window.MEUBUSAO_V2;
    if (!v2 || !el.liveReportsList || !state.lineReports) return;
    const { active = [], stats_7d = [], server_now, source } = state.lineReports;
    const lineCode = state.lineData && state.lineData.route ? state.lineData.route.short_name : "";

    if (el.liveReportsSub) {
      if (source === "cloud") {
        el.liveReportsSub.textContent = "Conectado em tempo real com outros passageiros";
      } else if (source === "local_server") {
        el.liveReportsSub.textContent = "Relatos ao vivo dos passageiros nesta linha";
      } else {
        el.liveReportsSub.textContent = "Relatos estruturados (modo local offline ativo)";
      }
    }

    const sortedActive = active
      .filter((r) => Boolean(v2.TAG_BY_ID[r.tag_id]))
      .slice()
      .sort((a, b) => {
        const confDiff = Number(b.confirmations || 1) - Number(a.confirmations || 1);
        if (confDiff !== 0) return confDiff;
        return Number(b.updated_at || b.created_at || 0) - Number(a.updated_at || a.created_at || 0);
      });

    if (!sortedActive.length) {
      el.liveReportsList.innerHTML = `
        <div class="reports-empty-hint">
          Nenhum relato ativo na linha <strong>${escapeHtml(lineCode)}</strong> agora. Está no ônibus ou no ponto? Toque em <strong>📣 Reportar</strong> para avisar outros passageiros!
        </div>
      `;
    } else {
      const topActive = sortedActive.slice(0, 5);
      const moreHint =
        sortedActive.length > 5
          ? `<div class="reports-empty-hint" style="margin-top:6px;">Exibindo os 5 relatos mais sinalizados (de ${sortedActive.length} ativos).</div>`
          : "";
      el.liveReportsList.innerHTML =
        topActive
          .map((r) => {
            const tag = v2.TAG_BY_ID[r.tag_id];
            if (!tag) return "";
            const fresh = v2.formatAgoAndFreshness(r, server_now);
            const slotPart = r.slot_time ? ` • Ônibus das ${escapeHtml(r.slot_time)}` : "";
            const vehDigits = String(r.vehicle_number || "").replace(/\D/g, "");
            const vehBadge = vehDigits
              ? `<span class="report-veh-badge">🚌 Veículo ${escapeHtml(vehDigits)}</span>`
              : "";
            const conf = Number(r.confirmations || 1);
            const confLabel = conf === 1 ? "1 relato" : `${conf} confirmações`;
            const alreadyConfirmed = v2.hasVotedLocal(r.id, "confirm");
            return `
              <div class="report-item tone-${escapeHtml(tag.tone)} ${fresh.freshnessClass}">
                <div class="report-item-main">
                  <div class="report-item-label">${tag.icon} ${escapeHtml(tag.label)} ${vehBadge}</div>
                  <div class="report-item-meta">${escapeHtml(fresh.agoLabel)} • ${confLabel}${slotPart} • expira em ~${fresh.remainingMin} min</div>
                </div>
                <div class="report-item-actions">
                  <button class="btn-confirm-report ${alreadyConfirmed ? "is-voted" : ""}" type="button" data-confirm-report="${r.id}" title="Confirmar que ainda está assim (renova o tempo)">
                    ✓ Ainda está (${conf})
                  </button>
                  <button class="btn-flag-report" type="button" data-flag-report="${r.id}" title="Sinalizar alerta incorreto" aria-label="Sinalizar alerta incorreto">⚑</button>
                </div>
              </div>
            `;
          })
          .join("") + moreHint;
    }

    if (el.liveReportsStats) {
      if (stats_7d && stats_7d.length > 0) {
        const topSummary = stats_7d
          .slice(0, 3)
          .map((s) => {
            const t = v2.TAG_BY_ID[s.tag_id];
            return t ? `<strong>${escapeHtml(t.label)}</strong> (${s.total_confirmations}×)` : "";
          })
          .filter(Boolean)
          .join(" • ");
        if (topSummary) {
          el.liveReportsStats.innerHTML = `📊 <strong>Histórico (7 dias):</strong> ${topSummary}`;
          el.liveReportsStats.classList.remove("hidden");
        } else {
          el.liveReportsStats.classList.add("hidden");
        }
      } else {
        el.liveReportsStats.classList.add("hidden");
      }
    }
  }

  function syncReportVehicleUI(val) {
    const isSup = Boolean(state.lineData && state.lineData.route && state.lineData.route.is_suplementar);
    const maxLen = isSup ? 4 : 5;
    const digits = String(val || "").replace(/\D/g, "").slice(0, maxLen);
    state.reportVehicleNumber = digits;
    if (el.reportVehicleInput && el.reportVehicleInput.value !== digits) {
      el.reportVehicleInput.value = digits;
    }
    if (el.btnClearReportVehicle) {
      el.btnClearReportVehicle.classList.toggle("hidden", !digits);
    }
    if (el.reportLiveVehiclesChips) {
      el.reportLiveVehiclesChips.querySelectorAll("[data-live-veh]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.liveVeh === digits && Boolean(digits));
      });
    }
  }

  function renderReportLiveVehicleChips(vehicles, isSup) {
    if (!el.reportLiveVehiclesWrap || !el.reportLiveVehiclesChips) return;
    const maxLen = isSup ? 4 : 5;
    const seen = new Set();
    const ids = [];
    (Array.isArray(vehicles) ? vehicles : []).forEach((v) => {
      const d = String((v && v.id) || "").replace(/\D/g, "").slice(0, maxLen);
      if (d && !seen.has(d)) {
        seen.add(d);
        ids.push(d);
      }
    });
    if (!ids.length) {
      el.reportLiveVehiclesWrap.classList.add("hidden");
      el.reportLiveVehiclesChips.innerHTML = "";
      return;
    }
    el.reportLiveVehiclesWrap.classList.remove("hidden");
    el.reportLiveVehiclesChips.innerHTML = ids
      .slice(0, 8)
      .map(
        (id) =>
          `<button class="report-live-veh-chip ${state.reportVehicleNumber === id ? "active" : ""}" type="button" data-live-veh="${escapeHtml(id)}">🚌 ${escapeHtml(id)}</button>`
      )
      .join("");
  }

  function openReportModal(slotTime = "") {
    const v2 = window.MEUBUSAO_V2;
    if (!v2 || !el.reportModal || !state.lineData) return;

    state.reportModalSlotTime = slotTime || "";
    state.reportVehicleNumber = "";
    state.selectedReportTags = [];

    const route = state.lineData.route;
    const isSup = Boolean(route.is_suplementar);
    const dirObj = state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey);
    if (el.reportModalContext) {
      const slotTxt = slotTime ? ` • Horário ${slotTime}` : " • Viagem atual";
      el.reportModalContext.textContent = `Linha ${route.short_name}${slotTxt}${dirObj ? ` (${dirObj.mode_label})` : ""}`;
    }

    // Configura regra numérica conforme tipo da linha (5 dígitos Convencional/MOVE | até 4 Suplementar)
    if (el.reportVehicleRuleBadge) {
      el.reportVehicleRuleBadge.textContent = isSup
        ? "Até 4 dígitos • Suplementar"
        : "5 dígitos • Convencional/MOVE";
    }
    if (el.reportVehicleInput) {
      el.reportVehicleInput.maxLength = isSup ? 4 : 5;
      el.reportVehicleInput.placeholder = isSup
        ? "Ex.: 1234 (até 4 dígitos)"
        : "Ex.: 40821 (5 dígitos)";
      el.reportVehicleInput.value = "";
    }
    syncReportVehicleUI("");

    // Carrega chips dos veículos ao vivo (se disponíveis via GPS PBH) para seleção com 1 toque
    if (el.reportLiveVehiclesWrap) el.reportLiveVehiclesWrap.classList.add("hidden");
    const modalLineCode = route.short_name;
    fetchLiveVehiclesForLine(modalLineCode, isSup, false)
      .then((liveData) => {
        if (
          el.reportModal &&
          !el.reportModal.classList.contains("hidden") &&
          state.lineData &&
          state.lineData.route.short_name === modalLineCode &&
          liveData &&
          liveData.available
        ) {
          renderReportLiveVehicleChips(liveData.vehicles || [], isSup);
        }
      })
      .catch(() => null);

    // Alterna entre as duas mensagens de incentivo ao feedback
    const msg = v2.ENCOURAGEMENT_MESSAGES[state.reportEncourageIdx % v2.ENCOURAGEMENT_MESSAGES.length];
    state.reportEncourageIdx += 1;
    if (el.reportEncouragementBox) {
      el.reportEncouragementBox.textContent = `💚 ${msg}`;
    }

    if (el.reportModalFeedback) {
      el.reportModalFeedback.classList.add("hidden");
    }

    renderReportCategoryChips();
    updateReportSubmitState();
    el.reportModal.classList.remove("hidden");
  }

  function closeReportModal() {
    if (el.reportModal) el.reportModal.classList.add("hidden");
  }

  function renderReportCategoryChips() {
    const v2 = window.MEUBUSAO_V2;
    if (!v2 || !el.reportCategoriesContainer) return;
    el.reportCategoriesContainer.innerHTML = v2.REPORT_CATEGORIES.map((cat) => {
      const chipsHtml = cat.tags
        .map((t) => {
          const isSel = state.selectedReportTags.includes(t.id);
          return `<button class="report-tag-chip ${isSel ? "selected" : ""}" type="button" data-report-tag="${escapeHtml(t.id)}">${t.icon} ${escapeHtml(t.label)}</button>`;
        })
        .join("");
      return `
        <div class="report-cat-block">
          <div class="report-cat-head">
            <span class="report-cat-title">${escapeHtml(cat.title)}</span>
            <span class="report-cat-ttl">${escapeHtml(cat.ttlHint)}</span>
          </div>
          <div class="report-chips-grid">${chipsHtml}</div>
        </div>
      `;
    }).join("");
  }

  function updateReportSubmitState() {
    const count = state.selectedReportTags.length;
    if (el.reportSelectedCount) {
      el.reportSelectedCount.textContent = `${count} de 4 selecionada(s)`;
    }
    if (el.btnSubmitReport) {
      el.btnSubmitReport.disabled = count === 0;
    }
  }

  async function submitSelectedReports() {
    const v2 = window.MEUBUSAO_V2;
    if (!v2 || !state.lineData || state.selectedReportTags.length === 0) return;

    const route = state.lineData.route;
    const isSup = Boolean(route.is_suplementar);
    const vehNum = String((el.reportVehicleInput && el.reportVehicleInput.value) || state.reportVehicleNumber || "")
      .replace(/\D/g, "");

    if (vehNum) {
      if (!isSup && vehNum.length !== 5) {
        if (el.reportModalFeedback) {
          el.reportModalFeedback.textContent =
            "Para linha Convencional ou MOVE, informe os 5 dígitos do veículo (ou deixe em branco).";
          el.reportModalFeedback.classList.remove("hidden");
        }
        return;
      }
      if (isSup && (vehNum.length < 1 || vehNum.length > 4)) {
        if (el.reportModalFeedback) {
          el.reportModalFeedback.textContent =
            "Para linha Suplementar, informe até 4 dígitos do veículo (ou deixe em branco).";
          el.reportModalFeedback.classList.remove("hidden");
        }
        return;
      }
    }

    if (el.reportModalFeedback) el.reportModalFeedback.classList.add("hidden");
    el.btnSubmitReport.disabled = true;
    el.btnSubmitReport.textContent = "Enviando...";
    const dirObj = state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey);
    const isStatic = await detectDataMode();

    const res = await v2.submitLineReports(
      {
        city_id: activeLineCityId(),
        line_code: route.short_name,
        direction_key: state.activeDirectionKey || "",
        slot_time: state.reportModalSlotTime || "",
        vehicle_number: vehNum,
        avg_duration_min: dirObj ? Number(dirObj.avg_duration_min || 0) : 0,
        tags: state.selectedReportTags.slice(0, 4),
      },
      isStatic
    );

    el.btnSubmitReport.textContent = "Enviar relato agora";
    if (!res || !res.ok) {
      if (el.reportModalFeedback) {
        el.reportModalFeedback.textContent = (res && res.error) || "Não foi possível enviar agora.";
        el.reportModalFeedback.classList.remove("hidden");
      }
      el.btnSubmitReport.disabled = false;
      return;
    }

    closeReportModal();
    await refreshLineReports(true);
  }

  function bindV2Events() {
    // Banner de aviso oficial urgente
    if (el.btnOpenUrgentNews) {
      el.btnOpenUrgentNews.addEventListener("click", () => showAppMode("news"));
    }
    if (el.btnDismissUrgentNews) {
      el.btnDismissUrgentNews.addEventListener("click", () => {
        markCurrentUrgentNewsSeen();
        state.urgentNewsDismissed = true;
        if (el.urgentNewsBanner) el.urgentNewsBanner.classList.add("hidden");
        if (el.navNewsDot) el.navNewsDot.classList.add("hidden");
      });
    }

    // Notícias: atualizar manualmente
    if (el.btnRefreshNews) {
      el.btnRefreshNews.addEventListener("click", () => loadAndRenderNews(true));
    }

    // Relatos dos passageiros: abrir modal, número do veículo (apenas dígitos), confirmar e sinalizar
    if (el.btnOpenReportModal) {
      el.btnOpenReportModal.addEventListener("click", () => openReportModal(""));
    }
    if (el.btnCloseReportModal) {
      el.btnCloseReportModal.addEventListener("click", closeReportModal);
    }
    if (el.reportModal) {
      el.reportModal.addEventListener("click", (e) => {
        if (e.target === el.reportModal) closeReportModal();
      });
    }
    if (el.reportVehicleInput) {
      el.reportVehicleInput.addEventListener("input", (e) => {
        syncReportVehicleUI(e.target.value);
        if (el.reportModalFeedback) el.reportModalFeedback.classList.add("hidden");
      });
    }
    if (el.btnClearReportVehicle) {
      el.btnClearReportVehicle.addEventListener("click", () => {
        syncReportVehicleUI("");
        if (el.reportModalFeedback) el.reportModalFeedback.classList.add("hidden");
      });
    }
    if (el.reportLiveVehiclesChips) {
      el.reportLiveVehiclesChips.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-live-veh]");
        if (!chip) return;
        const val = chip.dataset.liveVeh;
        syncReportVehicleUI(state.reportVehicleNumber === val ? "" : val);
        if (el.reportModalFeedback) el.reportModalFeedback.classList.add("hidden");
      });
    }
    if (el.reportCategoriesContainer) {
      el.reportCategoriesContainer.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-report-tag]");
        if (!chip) return;
        const tagId = chip.dataset.reportTag;
        const idx = state.selectedReportTags.indexOf(tagId);
        if (idx >= 0) {
          state.selectedReportTags.splice(idx, 1);
          chip.classList.remove("selected");
        } else if (state.selectedReportTags.length < 4) {
          state.selectedReportTags.push(tagId);
          chip.classList.add("selected");
        }
        updateReportSubmitState();
      });
    }
    if (el.btnSubmitReport) {
      el.btnSubmitReport.addEventListener("click", submitSelectedReports);
    }
    if (el.liveReportsList) {
      el.liveReportsList.addEventListener("click", async (e) => {
        const confirmBtn = e.target.closest("[data-confirm-report]");
        if (confirmBtn && window.MEUBUSAO_V2) {
          confirmBtn.disabled = true;
          const isStatic = await detectDataMode();
          await window.MEUBUSAO_V2.voteReport(Number(confirmBtn.dataset.confirmReport), "confirm", isStatic);
          await refreshLineReports(true);
          return;
        }
        const flagBtn = e.target.closest("[data-flag-report]");
        if (flagBtn && window.MEUBUSAO_V2) {
          flagBtn.disabled = true;
          const isStatic = await detectDataMode();
          await window.MEUBUSAO_V2.voteReport(Number(flagBtn.dataset.flagReport), "flag", isStatic);
          await refreshLineReports(true);
        }
      });
    }

    // Modal Multi-Cidades (via Configurações)
    if (el.btnOpenCityModal) {
      el.btnOpenCityModal.addEventListener("click", openCityModal);
    }
    if (el.btnCloseCityModal) {
      el.btnCloseCityModal.addEventListener("click", closeCityModal);
    }
    if (el.cityModal) {
      el.cityModal.addEventListener("click", (e) => {
        if (e.target === el.cityModal) closeCityModal();
      });
    }
    if (el.headerCitySubtitle) {
      el.headerCitySubtitle.addEventListener("click", (e) => {
        e.stopPropagation();
        openCityModal();
      });
      el.headerCitySubtitle.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          openCityModal();
        }
      });
    }
    if (el.cityListContainer) {
      el.cityListContainer.addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-city-pick]");
        if (!btn || btn.disabled) return;
        const pickedId = btn.dataset.cityPick;
        const list = (state.citiesRegistry && state.citiesRegistry.cities) || [];
        const found = list.find((c) => c.id === pickedId && c.status === "active");
        if (!found) return;
        await switchCity(found);
      });
    }
  }

  /* ------------------------------------------------------------------------
     Desktop Split-View, Apresentação Web & Guia de Ajuda Animado
     ------------------------------------------------------------------------ */

  function updateDesktopSidebarSummary() {
    const city = getActiveCityObj();
    const isBH = city.id === "bh";
    const nm = $("desktop-city-name");
    const ag = $("desktop-city-agency");
    const stLines = $("desktop-stat-lines");
    const stMetroWrap = $("desktop-stat-metro-wrap");
    const stMetro = $("desktop-stat-metro");
    if (nm) nm.textContent = city.label || city.name || "Belo Horizonte (MG)";
    if (ag) ag.textContent = city.agency || "SUMOB / BHTrans";
    if (stLines) stLines.textContent = state.allLines.length ? String(state.allLines.length) : "--";
    if (stMetroWrap) stMetroWrap.classList.toggle("hidden", !isBH);
    if (stMetro) stMetro.textContent = state.metroLines.length ? String(state.metroLines.length) : "--";
  }

  function applyWebHeroState(collapsed) {
    const hero = $("web-intro-hero");
    const restoreBtn = $("btn-restore-web-hero");
    if (!hero) return;
    hero.classList.toggle("hidden", Boolean(collapsed));
    if (restoreBtn) restoreBtn.classList.toggle("hidden", !collapsed);
  }

  function handleHelpAction(action) {
    if (action === "focus_search") {
      showBrowserView(true);
      if (el.searchInput) {
        el.searchInput.focus();
        el.searchInput.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }
    if (action === "open_sample_line") {
      if (state.lineData && state.lineData.route) {
        setActiveTab("schedule");
      } else {
        const sample = state.cityId === "bh" ? "5102" : (state.allLines[0] && state.allLines[0].short_name);
        if (sample) openLine(sample);
        else showBrowserView(false);
      }
      return;
    }
    if (action === "open_itinerary") {
      if (state.lineData && state.lineData.route) {
        setActiveTab("itinerary");
      } else {
        const sample = state.cityId === "bh" ? "5102" : (state.allLines[0] && state.allLines[0].short_name);
        if (sample) {
          openLine(sample).then(() => setActiveTab("itinerary"));
        }
      }
      return;
    }
    if (action === "open_map") {
      if (state.lineData && state.lineData.route) {
        if (!isDesktopSplit()) setActiveTab("map");
        else renderMapPanel();
      } else if (state.cityId === "bh") {
        openLine("5102").then(() => {
          if (!isDesktopSplit()) setActiveTab("map");
        });
      } else {
        showBrowserView(false);
      }
      return;
    }
    if (action === "mode_route") {
      showAppMode("route");
      return;
    }
    if (action === "mode_nearby") {
      showAppMode("nearby");
      return;
    }
    if (action === "open_alarms") {
      openAlarmModal();
      return;
    }
    if (action === "open_cities") {
      openCityModal();
      return;
    }
    if (action === "open_trip_share") {
      if (state.lineData && state.lineData.route) {
        openTripShareModal();
      } else {
        const sample = state.cityId === "bh" ? "5102" : (state.allLines[0] && state.allLines[0].short_name);
        if (sample) {
          openLine(sample).then(() => openTripShareModal());
        } else {
          showBrowserView(false);
        }
      }
    }
  }

  function bindDesktopAndHelpEvents() {
    // Marca se estamos no app Android ou no navegador web
    const isApp = isAndroidAppEnv();
    document.body.classList.toggle("is-android-app", isApp);
    document.body.classList.toggle("is-web-browser", !isApp);

    // Estado recolhido do Hero de Apresentação Web
    if (!isApp) {
      let heroCollapsed = false;
      try {
        heroCollapsed = localStorage.getItem(STORAGE_WEB_HERO_COLLAPSED) === "1";
      } catch {
        heroCollapsed = false;
      }
      applyWebHeroState(heroCollapsed);

      const dismissHero = $("btn-dismiss-web-hero");
      const restoreHero = $("btn-restore-web-hero");
      if (dismissHero) {
        dismissHero.addEventListener("click", () => {
          try { localStorage.setItem(STORAGE_WEB_HERO_COLLAPSED, "1"); } catch {}
          applyWebHeroState(true);
        });
      }
      if (restoreHero) {
        restoreHero.addEventListener("click", () => {
          try { localStorage.removeItem(STORAGE_WEB_HERO_COLLAPSED); } catch {}
          applyWebHeroState(false);
          showBrowserView(false);
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      }
    }

    // Sidebar Desktop
    const btnSideCity = $("btn-side-switch-city");
    if (btnSideCity) btnSideCity.addEventListener("click", openCityModal);
    document.querySelectorAll("[data-side-mode]").forEach((btn) => {
      btn.addEventListener("click", () => showAppMode(btn.dataset.sideMode));
    });

    // Central de Ajuda Interativa e Animada
    if (window.MEUBUSAO_HELP && typeof window.MEUBUSAO_HELP.init === "function") {
      window.MEUBUSAO_HELP.init({ onAction: handleHelpAction });
    }
    document.addEventListener("click", (e) => {
      const trigger = e.target.closest("[data-open-help]");
      if (!trigger || !window.MEUBUSAO_HELP) return;
      closeSettingsModal();
      window.MEUBUSAO_HELP.open(trigger.dataset.openHelp || "search");
    });

    // Tour Interativo de Boas-Vindas (Novos Usuários + Replay nas Configurações)
    if (window.MEUBUSAO_ONBOARDING && typeof window.MEUBUSAO_ONBOARDING.init === "function") {
      window.MEUBUSAO_ONBOARDING.init({
        onFinish: () => {
          if (el.searchInput) el.searchInput.focus();
        },
        onOpenHelp: () => {
          if (window.MEUBUSAO_HELP) window.MEUBUSAO_HELP.open("search");
        },
      });
    }
    const btnReplayOnboarding = $("btn-replay-onboarding");
    if (btnReplayOnboarding) {
      btnReplayOnboarding.addEventListener("click", () => {
        closeSettingsModal();
        maybeLaunchFirstVisitOnboarding(true);
      });
    }

    // Resize: mantém split-view e Leaflet sempre ajustados ao cruzar 1024px
    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.currentView === "line" && state.lineData) {
          if (isDesktopSplit()) {
            el.panelMap.classList.remove("hidden");
            if (state.activeTab === "map") {
              setActiveTab("schedule");
            }
            if (!state.leafletMap) {
              renderMapPanel();
            } else {
              try { state.leafletMap.invalidateSize(); } catch {}
            }
          } else {
            el.panelMap.classList.toggle("hidden", state.activeTab !== "map");
          }
        }
      }, 180);
    });
  }

  /* ------------------------------------------------------------------------
     Avaliação Google Play (3 dias ou 6 aberturas; trava definitiva em Avaliar / Não, obrigado!)
     ------------------------------------------------------------------------ */

  const REVIEW_TRIGGER_DAYS = 3;
  const REVIEW_TRIGGER_OPENS = 6;
  const REVIEW_OPEN_DEBOUNCE_MS = 30 * 60 * 1000;
  const REVIEW_SNOOZE_MS = 7 * 86400000;

  function loadReviewState() {
    const raw = loadJSON(STORAGE_REVIEW_PROMPT, null);
    return raw && typeof raw === "object" ? raw : {};
  }

  function saveReviewState(data) {
    saveJSON(STORAGE_REVIEW_PROMPT, data || {});
  }

  function trackAppOpenForReview() {
    const now = Date.now();
    const data = loadReviewState();
    let changed = false;
    if (!Number.isFinite(data.firstSeenAt) || data.firstSeenAt <= 0) {
      data.firstSeenAt = now;
      changed = true;
    }
    if (!Number.isFinite(data.lastOpenAt) || now - data.lastOpenAt >= REVIEW_OPEN_DEBOUNCE_MS) {
      data.openCount = (Number(data.openCount) || 0) + 1;
      data.lastOpenAt = now;
      changed = true;
    }
    if (changed) saveReviewState(data);
  }

  function isReviewPromptBlocked(data) {
    return Boolean(
      data &&
        (data.neverAskAgain === true ||
          data.status === "rated" ||
          data.status === "declined")
    );
  }

  function shouldShowReviewPrompt() {
    const data = loadReviewState();
    // Trava absoluta: após avaliar ou clicar em "Não, obrigado!", nunca mais importuna.
    if (isReviewPromptBlocked(data)) return false;

    const params = new URLSearchParams(window.location.search);
    const forceTest = params.get("testReview") === "1";

    const isAndroid = isAndroidAppEnv() || /Android/i.test(navigator.userAgent || "");
    if (!forceTest && !isAndroid) return false;

    const now = Date.now();
    if (!forceTest && Number.isFinite(data.snoozeUntil) && now < data.snoozeUntil) {
      return false;
    }

    const firstSeen = Number(data.firstSeenAt) || now;
    const elapsedDays = (now - firstSeen) / 86400000;
    const opens = Number(data.openCount) || 0;
    return elapsedDays >= REVIEW_TRIGGER_DAYS || opens >= REVIEW_TRIGGER_OPENS;
  }

  function openReviewModal() {
    const modal = $("review-modal");
    if (!modal) return;
    modal.classList.remove("hidden");
  }

  function closeReviewModal() {
    const modal = $("review-modal");
    if (modal) modal.classList.add("hidden");
  }

  function handleReviewRate() {
    const data = loadReviewState();
    data.neverAskAgain = true;
    data.status = "rated";
    data.ratedAt = Date.now();
    saveReviewState(data);
    closeReviewModal();
    if (window.MEUBUSAO_SHARE && typeof window.MEUBUSAO_SHARE.openPlayStore === "function") {
      window.MEUBUSAO_SHARE.openPlayStore();
    } else {
      window.open(PLAY_STORE_APP_URL, "_blank", "noopener,noreferrer");
    }
  }

  function handleReviewDecline() {
    const data = loadReviewState();
    data.neverAskAgain = true;
    data.status = "declined";
    data.declinedAt = Date.now();
    saveReviewState(data);
    closeReviewModal();
  }

  function handleReviewLater() {
    const data = loadReviewState();
    if (isReviewPromptBlocked(data)) {
      closeReviewModal();
      return;
    }
    data.dismissCount = (Number(data.dismissCount) || 0) + 1;
    data.snoozeUntil = Date.now() + REVIEW_SNOOZE_MS;
    saveReviewState(data);
    closeReviewModal();
  }

  function scheduleReviewPromptCheck() {
    setTimeout(() => {
      if (!shouldShowReviewPrompt()) return;
      if (document.querySelector(".modal-backdrop:not(.hidden)")) return;
      openReviewModal();
    }, 2500);
  }

  /* ------------------------------------------------------------------------
     "Estou a caminho." — Compartilhar viagem no WhatsApp
     ------------------------------------------------------------------------ */

  const ACTIVE_TRIP_MAX_AGE_MS = 3 * 60 * 60 * 1000;
  const TRIP_STATUS_HEADERS = {
    ongoing: "🚌 *Estou a caminho.*",
    soon: "⏱️ *Faltam poucos minutos para eu chegar!*",
    delay: "⚠️ *Estou no ônibus, mas há trânsito/atraso.*",
    arriving: "📍 *Estou chegando no ponto!*",
  };

  function getActiveDirectionObj() {
    if (!state.lineData || !Array.isArray(state.lineData.directions)) return null;
    return (
      state.lineData.directions.find((d) => d.direction_key === state.activeDirectionKey) ||
      state.lineData.directions[0] ||
      null
    );
  }

  function getRecentDepartureTime() {
    if (!state.lineData || !state.activeDirectionKey || !state.lineData.schedules) return "";
    const bh = getBHNow();
    const dayKey = state.activeDay || bh.todayType || "util";
    const sched = state.lineData.schedules[state.activeDirectionKey];
    const slots = (sched && Array.isArray(sched[dayKey]) && sched[dayKey]) || [];
    if (!slots.length) return "";
    // Busca a última saída nos últimos 90 min (provável ônibus em que o usuário embarcou)
    let latest = null;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (!s || !Number.isFinite(s.minutes)) continue;
      if (s.minutes <= bh.minutes && bh.minutes - s.minutes <= 90) {
        latest = s;
      }
    }
    return latest && latest.time ? String(latest.time) : "";
  }

  function findNearestStopOnDirection(lat, lon, stops) {
    if (!Array.isArray(stops) || !stops.length) return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const haversine =
      window.MEUBUSAO_GEO && typeof window.MEUBUSAO_GEO.haversineMeters === "function"
        ? window.MEUBUSAO_GEO.haversineMeters
        : null;
    if (!haversine) return null;

    let best = null;
    for (let i = 0; i < stops.length; i++) {
      const st = stops[i];
      if (!st || !Number.isFinite(Number(st.lat)) || !Number.isFinite(Number(st.lon))) continue;
      const distM = haversine(lat, lon, Number(st.lat), Number(st.lon));
      if (!best || distM < best.distM) {
        best = { stop: st, index: i, distM };
      }
    }
    if (!best || best.distM > 1500) return null;
    return best;
  }

  function getTripDestinationInfo() {
    const sel = $("trip-dest-select");
    const customInput = $("trip-dest-custom");
    const customVal = customInput ? customInput.value.trim() : "";
    const stops = state.tripShare.stops || [];
    if (!sel || !sel.value || sel.value === "__custom__") {
      return { label: customVal, stopSeq: null, stopIdx: -1 };
    }
    const seq = Number(sel.value);
    const idx = stops.findIndex((s) => Number(s.seq) === seq);
    if (idx >= 0) {
      const st = stops[idx];
      const lbl = st.stop_name || st.street_name || customVal || "Destino";
      return { label: lbl, stopSeq: seq, stopIdx: idx };
    }
    return { label: customVal, stopSeq: null, stopIdx: -1 };
  }

  function computeTripEta(stops, nearestIdx, destIdx) {
    if (!Array.isArray(stops) || nearestIdx < 0 || destIdx <= nearestIdx) return null;
    const cur = stops[nearestIdx];
    const dest = stops[destIdx];
    if (!cur || !dest) return null;
    const curOff = Number(cur.time_offset_min);
    const destOff = Number(dest.time_offset_min);
    if (!Number.isFinite(curOff) || !Number.isFinite(destOff) || destOff < curOff) return null;
    const etaMin = Math.max(1, Math.round(destOff - curOff));
    const bh = getBHNow();
    return {
      etaMin,
      etaClock: formatMinutesHHMM(bh.minutes + etaMin),
      stopsLeft: destIdx - nearestIdx,
    };
  }

  function getTripPromoFooter() {
    return (
      `📲 Acompanhe horários e trajetos de ônibus grátis no *Meu Busão*:\n` +
      `${PLAY_STORE_APP_URL}\n` +
      `🌐 ${WEB_APP_URL}`
    );
  }

  function buildTripShareMessage(mode = "status", overrideTrip = null) {
    const bh = getBHNow();
    const trip = overrideTrip || null;
    const lineCode = trip
      ? trip.lineCode
      : (state.lineData && state.lineData.route && state.lineData.route.short_name) || "";
    const lineName = trip
      ? trip.lineName
      : (state.lineData && state.lineData.route && (state.lineData.route.long_name || state.lineData.route.short_name)) || "";
    const dirObj = trip ? null : getActiveDirectionObj();
    const dirLabel = trip
      ? trip.dirLabel || ""
      : dirObj && dirObj.mode_label && dirObj.mode_label !== "Principal"
        ? dirObj.mode_label
        : (dirObj && dirObj.headsign) || "";

    if (mode === "arrived") {
      return (
        `✅ *Cheguei bem!*\n` +
        `📍 Já desembarquei da linha *${lineCode}* (${lineName}) às ${bh.hhmm}.\n\n` +
        getTripPromoFooter()
      );
    }

    const statusKey = (trip && trip.statusKey) || state.tripShare.statusKey || "ongoing";
    const header = TRIP_STATUS_HEADERS[statusKey] || TRIP_STATUS_HEADERS.ongoing;
    const depTime = trip ? trip.depTime || "" : getRecentDepartureTime();
    const vehicleInput = $("trip-vehicle-input");
    const vehicleNo = trip ? trip.vehicleNo || "" : vehicleInput ? vehicleInput.value.trim() : "";
    const destInfo = trip
      ? { label: trip.destLabel || "", stopIdx: -1 }
      : getTripDestinationInfo();
    const gps = trip ? trip.gps || null : state.tripShare.gps;
    const nearest = trip ? trip.nearestStop || null : state.tripShare.nearestStop;
    const eta = trip
      ? trip.eta || null
      : computeTripEta(state.tripShare.stops, state.tripShare.nearestStopIdx, destInfo.stopIdx);

    const lines = [header, ""];
    lines.push(`🚌 *Linha:* ${lineCode} — ${lineName}${dirLabel ? ` (${dirLabel})` : ""}`);
    lines.push(`🕒 *Horário:* ${bh.hhmm}${depTime ? ` (saída das ${depTime})` : ""}`);
    if (eta) {
      lines.push(
        `⏱️ *Previsão de chegada:* ~${eta.etaMin} min (por volta das ${eta.etaClock} — ${eta.stopsLeft} parada${eta.stopsLeft > 1 ? "s" : ""})`
      );
    }
    if (nearest && (nearest.stop_name || nearest.street_name)) {
      lines.push(`📍 *Perto de:* ${nearest.stop_name || nearest.street_name}`);
    }
    if (destInfo.label) {
      lines.push(`🎯 *Destino:* ${destInfo.label}`);
    }
    if (vehicleNo) {
      lines.push(`🚍 *Veículo:* ${vehicleNo}`);
    }
    if (gps && Number.isFinite(gps.lat) && Number.isFinite(gps.lon)) {
      lines.push(`🗺️ *Minha localização agora:* https://maps.google.com/?q=${gps.lat.toFixed(5)},${gps.lon.toFixed(5)}`);
    }
    lines.push("");
    lines.push(getTripPromoFooter());
    return lines.join("\n");
  }

  function showTripFeedback(msg, isError = false) {
    const fb = $("trip-share-feedback");
    if (!fb) return;
    if (!msg) {
      fb.classList.add("hidden");
      fb.textContent = "";
      return;
    }
    fb.textContent = msg;
    fb.classList.remove("hidden");
    fb.classList.toggle("is-error", Boolean(isError));
  }

  function updateTripGpsUI() {
    const dot = $("trip-gps-dot");
    const status = $("trip-gps-status");
    const box = $("trip-gps-box");
    if (!dot || !status || !box) return;

    box.classList.remove("is-ready", "is-loading", "is-error");
    if (state.tripShare.loadingGps) {
      box.classList.add("is-loading");
      status.textContent = "Obtendo sua localização GPS...";
      return;
    }
    if (state.tripShare.gps) {
      box.classList.add("is-ready");
      const acc = state.tripShare.gps.accuracy ? ` (±${state.tripShare.gps.accuracy}m)` : "";
      if (state.tripShare.nearestStop) {
        const nm = state.tripShare.nearestStop.stop_name || state.tripShare.nearestStop.street_name;
        status.textContent = `GPS ativo${acc} • Perto de: ${nm}`;
      } else {
        status.textContent = `GPS ativo${acc} • Link do mapa incluído`;
      }
      return;
    }
    box.classList.add("is-error");
    status.textContent =
      state.tripShare.gpsError ||
      "GPS indisponível no momento — você ainda pode enviar linha, horário e destino.";
  }

  function updateTripPreviewAndEta() {
    const preview = $("trip-message-preview");
    const etaBadge = $("trip-eta-badge");
    const destInfo = getTripDestinationInfo();
    const eta = computeTripEta(state.tripShare.stops, state.tripShare.nearestStopIdx, destInfo.stopIdx);
    if (etaBadge) {
      if (eta) {
        etaBadge.textContent = `⏱️ Previsão estimada: ~${eta.etaMin} min (chegada ~${eta.etaClock} • ${eta.stopsLeft} parada${eta.stopsLeft > 1 ? "s" : ""})`;
        etaBadge.classList.remove("hidden");
      } else {
        etaBadge.classList.add("hidden");
        etaBadge.textContent = "";
      }
    }
    if (preview) {
      preview.textContent = buildTripShareMessage("status");
    }
  }

  function syncTripDestCustomVisibility() {
    const sel = $("trip-dest-select");
    const customInput = $("trip-dest-custom");
    if (!sel || !customInput) return;
    const isCustom = !sel.value || sel.value === "__custom__";
    customInput.classList.toggle("hidden", !isCustom);
  }

  function populateTripDestSelect() {
    const sel = $("trip-dest-select");
    const customInput = $("trip-dest-custom");
    if (!sel) return;
    const stops = (state.tripShare.stops || []).filter(
      (s) => s && (s.stop_name || s.street_name)
    );
    const myStop = getActiveMyStop();
    const opts = [
      `<option value="__custom__">✍️ Digitar destino (opcional — ex: Casa, Trabalho)</option>`,
    ];
    stops.forEach((st) => {
      const label = st.stop_name || st.street_name;
      const seq = Number(st.seq);
      const isMine = myStop && Number(myStop.seq) === seq;
      opts.push(
        `<option value="${escapeHtml(String(seq))}">${isMine ? "📍 " : ""}${escapeHtml(label)}${isMine ? " (Meu Ponto)" : ""}</option>`
      );
    });
    sel.innerHTML = opts.join("");
    if (myStop && stops.some((s) => Number(s.seq) === Number(myStop.seq))) {
      sel.value = String(myStop.seq);
    } else {
      sel.value = "__custom__";
    }
    syncTripDestCustomVisibility();
  }

  async function refreshTripGps() {
    if (!window.MEUBUSAO_GEO || typeof window.MEUBUSAO_GEO.requestUserLocation !== "function") {
      state.tripShare.loadingGps = false;
      state.tripShare.gpsError = "GPS não suportado neste navegador.";
      updateTripGpsUI();
      updateTripPreviewAndEta();
      return null;
    }
    state.tripShare.loadingGps = true;
    state.tripShare.gpsError = "";
    updateTripGpsUI();
    try {
      const coords = await window.MEUBUSAO_GEO.requestUserLocation();
      state.tripShare.gps = coords;
      const near = findNearestStopOnDirection(coords.lat, coords.lon, state.tripShare.stops);
      state.tripShare.nearestStop = near ? near.stop : null;
      state.tripShare.nearestStopIdx = near ? near.index : -1;
      state.tripShare.gpsError = "";
      return coords;
    } catch (err) {
      state.tripShare.gpsError = (err && err.message) || "Não foi possível obter o GPS agora.";
      return null;
    } finally {
      state.tripShare.loadingGps = false;
      updateTripGpsUI();
      updateTripPreviewAndEta();
    }
  }

  async function openTripShareModal() {
    if (!state.lineData || !state.lineData.route) return;
    const modal = $("trip-share-modal");
    if (!modal) return;

    const route = state.lineData.route;
    const dirObj = getActiveDirectionObj();
    const city = getActiveCityObj();
    const ctx = $("trip-share-context");
    if (ctx) {
      const parts = [`Linha ${route.short_name} — ${route.long_name || ""}`];
      if (dirObj && dirObj.mode_label && dirObj.mode_label !== "Principal") parts.push(dirObj.mode_label);
      if (city && city.name) parts.push(city.name);
      ctx.textContent = parts.filter(Boolean).join(" • ");
    }

    // Reset de status e feedback
    state.tripShare.statusKey = "ongoing";
    state.tripShare.nearestStop = null;
    state.tripShare.nearestStopIdx = -1;
    state.tripShare.stops = [];
    document.querySelectorAll("#trip-status-chips .trip-chip").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.status === "ongoing");
    });
    showTripFeedback("");

    // Carrega contato de confiança salvo
    const savedContact = loadJSON(STORAGE_TRUSTED_CONTACT, null);
    const nameEl = $("trip-contact-name");
    const phoneEl = $("trip-contact-phone");
    const saveChk = $("trip-save-contact");
    if (nameEl) nameEl.value = (savedContact && savedContact.name) || "";
    if (phoneEl) phoneEl.value = (savedContact && savedContact.phone) || "";
    if (saveChk) saveChk.checked = true;

    // Popula paradas se já estiverem em cache (ou busca em segundo plano)
    const cachedItin = state.activeDirectionKey ? state.itineraryCache[state.activeDirectionKey] : null;
    state.tripShare.stops = (cachedItin && Array.isArray(cachedItin.stops) && cachedItin.stops) || [];
    populateTripDestSelect();
    updateTripGpsUI();
    updateTripPreviewAndEta();
    modal.classList.remove("hidden");

    if (!state.tripShare.stops.length && state.activeDirectionKey) {
      loadItinerary(state.activeDirectionKey)
        .then((itin) => {
          if (modal.classList.contains("hidden")) return;
          state.tripShare.stops = (itin && Array.isArray(itin.stops) && itin.stops) || [];
          populateTripDestSelect();
          if (state.tripShare.gps) {
            const near = findNearestStopOnDirection(
              state.tripShare.gps.lat,
              state.tripShare.gps.lon,
              state.tripShare.stops
            );
            state.tripShare.nearestStop = near ? near.stop : null;
            state.tripShare.nearestStopIdx = near ? near.index : -1;
          }
          updateTripGpsUI();
          updateTripPreviewAndEta();
        })
        .catch(() => null);
    }

    refreshTripGps();
  }

  function closeTripShareModal() {
    const modal = $("trip-share-modal");
    if (modal) modal.classList.add("hidden");
  }

  function getValidActiveTrip() {
    const t = state.activeTrip;
    if (!t || typeof t !== "object" || !t.lineCode) return null;
    if (Date.now() - Number(t.updatedAt || 0) > ACTIVE_TRIP_MAX_AGE_MS) {
      state.activeTrip = null;
      saveJSON(STORAGE_ACTIVE_TRIP, null);
      return null;
    }
    return t;
  }

  function renderActiveTripBar() {
    const bar = $("active-trip-bar");
    if (!bar) return;
    const trip = getValidActiveTrip();
    if (!trip) {
      bar.classList.add("hidden");
      return;
    }
    const titleEl = $("active-trip-title");
    const subEl = $("active-trip-sub");
    const contactPart = trip.contactName ? ` → ${trip.contactName}` : "";
    if (titleEl) titleEl.textContent = `Linha ${trip.lineCode}${contactPart}`;
    if (subEl) {
      const updated = trip.updatedHHMM ? `Atualizado às ${trip.updatedHHMM}` : "Em andamento";
      const destPart = trip.destLabel ? ` • Destino: ${trip.destLabel}` : "";
      subEl.textContent = `${updated}${destPart}`;
    }
    bar.classList.remove("hidden");
  }

  function persistActiveTrip(contactName, contactPhone) {
    if (!state.lineData || !state.lineData.route) return;
    const dirObj = getActiveDirectionObj();
    const destInfo = getTripDestinationInfo();
    const vehicleInput = $("trip-vehicle-input");
    const bh = getBHNow();
    const eta = computeTripEta(state.tripShare.stops, state.tripShare.nearestStopIdx, destInfo.stopIdx);
    const trip = {
      lineCode: state.lineData.route.short_name,
      lineName: state.lineData.route.long_name || state.lineData.route.short_name,
      dirLabel:
        dirObj && dirObj.mode_label && dirObj.mode_label !== "Principal"
          ? dirObj.mode_label
          : (dirObj && dirObj.headsign) || "",
      depTime: getRecentDepartureTime(),
      vehicleNo: vehicleInput ? vehicleInput.value.trim() : "",
      destLabel: destInfo.label,
      statusKey: state.tripShare.statusKey || "ongoing",
      contactName: contactName || "",
      contactPhone: contactPhone || "",
      gps: state.tripShare.gps || null,
      nearestStop: state.tripShare.nearestStop || null,
      eta,
      updatedHHMM: bh.hhmm,
      updatedAt: Date.now(),
    };
    state.activeTrip = trip;
    saveJSON(STORAGE_ACTIVE_TRIP, trip);
    renderActiveTripBar();
  }

  function clearActiveTrip() {
    state.activeTrip = null;
    try {
      localStorage.removeItem(STORAGE_ACTIVE_TRIP);
    } catch {
      // ignore
    }
    renderActiveTripBar();
  }

  async function handleSendTripWhatsApp() {
    const nameEl = $("trip-contact-name");
    const phoneEl = $("trip-contact-phone");
    const saveChk = $("trip-save-contact");
    const contactName = nameEl ? nameEl.value.trim() : "";
    const contactPhone = phoneEl ? phoneEl.value.trim() : "";

    if (saveChk && saveChk.checked) {
      saveJSON(STORAGE_TRUSTED_CONTACT, { name: contactName, phone: contactPhone });
    }

    const msg = buildTripShareMessage("status");
    persistActiveTrip(contactName, contactPhone);
    if (window.MEUBUSAO_SHARE && typeof window.MEUBUSAO_SHARE.shareTripStatus === "function") {
      await window.MEUBUSAO_SHARE.shareTripStatus({
        text: msg,
        phone: contactPhone,
        preferWhatsApp: true,
      });
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
    }
    showTripFeedback("✅ Viagem iniciada! Use a barra no topo para atualizar ou avisar quando chegar.");
    setTimeout(closeTripShareModal, 450);
  }

  async function handleCopyTripMessage() {
    const msg = buildTripShareMessage("status");
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(msg);
      } else {
        const ta = document.createElement("textarea");
        ta.value = msg;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      showTripFeedback("📋 Mensagem copiada! Agora é só colar no WhatsApp.");
    } catch {
      showTripFeedback("Não foi possível copiar automaticamente. Selecione o texto da prévia.", true);
    }
  }

  async function handleTripQuickUpdate() {
    const trip = getValidActiveTrip();
    if (!trip) return;
    const btn = $("btn-trip-quick-update");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "⏳ GPS...";
    }
    try {
      if (window.MEUBUSAO_GEO && typeof window.MEUBUSAO_GEO.requestUserLocation === "function") {
        const coords = await Promise.race([
          window.MEUBUSAO_GEO.requestUserLocation(),
          new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 5000)),
        ]);
        if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lon)) {
          trip.gps = coords;
        }
      }
    } catch {
      // mantém última posição conhecida se houver
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "📍 Atualizar";
      }
    }
    const bh = getBHNow();
    trip.updatedHHMM = bh.hhmm;
    trip.updatedAt = Date.now();
    state.activeTrip = trip;
    saveJSON(STORAGE_ACTIVE_TRIP, trip);
    renderActiveTripBar();

    const msg = buildTripShareMessage("status", trip);
    if (window.MEUBUSAO_SHARE && typeof window.MEUBUSAO_SHARE.shareTripStatus === "function") {
      await window.MEUBUSAO_SHARE.shareTripStatus({
        text: msg,
        phone: trip.contactPhone || "",
        preferWhatsApp: true,
      });
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
    }
  }

  async function handleTripArrived() {
    const trip = getValidActiveTrip();
    if (!trip) {
      clearActiveTrip();
      return;
    }
    const msg = buildTripShareMessage("arrived", trip);
    const phone = trip.contactPhone || "";
    clearActiveTrip();
    if (window.MEUBUSAO_SHARE && typeof window.MEUBUSAO_SHARE.shareTripStatus === "function") {
      await window.MEUBUSAO_SHARE.shareTripStatus({
        text: msg,
        phone,
        preferWhatsApp: true,
      });
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
    }
  }

  function bindReviewAndTripShareEvents() {
    // Avaliação Google Play
    const btnReviewRate = $("btn-review-rate");
    const btnReviewLater = $("btn-review-later");
    const btnReviewDecline = $("btn-review-decline");
    const btnCloseReview = $("btn-close-review-modal");
    const btnSettingsRate = $("btn-settings-rate-app");
    const reviewModal = $("review-modal");

    if (btnReviewRate) btnReviewRate.addEventListener("click", handleReviewRate);
    if (btnReviewDecline) btnReviewDecline.addEventListener("click", handleReviewDecline);
    if (btnReviewLater) btnReviewLater.addEventListener("click", handleReviewLater);
    if (btnCloseReview) btnCloseReview.addEventListener("click", handleReviewLater);
    if (btnSettingsRate) btnSettingsRate.addEventListener("click", handleReviewRate);
    if (reviewModal) {
      reviewModal.addEventListener("click", (e) => {
        if (e.target === reviewModal) handleReviewLater();
      });
    }

    // "Estou a caminho."
    const btnOpenTrip = $("btn-open-trip-share");
    const btnCloseTrip = $("btn-close-trip-share-modal");
    const tripModal = $("trip-share-modal");
    const btnRefreshGps = $("btn-trip-refresh-gps");
    const destSelect = $("trip-dest-select");
    const destCustom = $("trip-dest-custom");
    const vehicleInput = $("trip-vehicle-input");
    const btnSendWa = $("btn-send-trip-wa");
    const btnCopyMsg = $("btn-copy-trip-msg");
    const chipsWrap = $("trip-status-chips");
    const btnQuickUpdate = $("btn-trip-quick-update");
    const btnArrived = $("btn-trip-arrived");
    const btnDismissTrip = $("btn-trip-dismiss");

    if (btnOpenTrip) btnOpenTrip.addEventListener("click", openTripShareModal);
    if (btnCloseTrip) btnCloseTrip.addEventListener("click", closeTripShareModal);
    if (tripModal) {
      tripModal.addEventListener("click", (e) => {
        if (e.target === tripModal) closeTripShareModal();
      });
    }
    if (btnRefreshGps) btnRefreshGps.addEventListener("click", refreshTripGps);
    if (destSelect) {
      destSelect.addEventListener("change", () => {
        syncTripDestCustomVisibility();
        updateTripPreviewAndEta();
      });
    }
    if (destCustom) destCustom.addEventListener("input", updateTripPreviewAndEta);
    if (vehicleInput) vehicleInput.addEventListener("input", updateTripPreviewAndEta);
    if (btnSendWa) btnSendWa.addEventListener("click", handleSendTripWhatsApp);
    if (btnCopyMsg) btnCopyMsg.addEventListener("click", handleCopyTripMessage);
    if (chipsWrap) {
      chipsWrap.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-status]");
        if (!chip) return;
        state.tripShare.statusKey = chip.dataset.status || "ongoing";
        chipsWrap.querySelectorAll(".trip-chip").forEach((b) => {
          b.classList.toggle("active", b === chip);
        });
        updateTripPreviewAndEta();
      });
    }
    if (btnQuickUpdate) btnQuickUpdate.addEventListener("click", handleTripQuickUpdate);
    if (btnArrived) btnArrived.addEventListener("click", handleTripArrived);
    if (btnDismissTrip) btnDismissTrip.addEventListener("click", clearActiveTrip);

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (tripModal && !tripModal.classList.contains("hidden")) closeTripShareModal();
      else if (reviewModal && !reviewModal.classList.contains("hidden")) handleReviewLater();
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */

  async function init() {
    bindEvents();
    bindV15Events();
    bindV2Events();
    bindBillingEvents();
    bindDesktopAndHelpEvents();
    bindReviewAndTripShareEvents();
    trackAppOpenForReview();
    renderActiveTripBar();
    syncBillingFromNative();
    initWebAdSenseBanner();
    updateAlarmHeaderBadge();
    startLiveTimers();
    setInterval(checkWebAlarmsTick, 10000);
    await initCities();
    updateDesktopSidebarSummary();
    updateAlarmHeaderBadge();
    await Promise.all([fetchStatus(), fetchAllLines()]);

    // Carrega notícias oficiais em segundo plano para exibir alerta urgente no topo se houver
    loadAndRenderNews(false).catch(() => null);

    // Atualização silenciosa em segundo plano (Android/Estático) sem travar a abertura do app
    if (state.staticMode && state.cityId === "bh" && window.MEUBUSAO_LIVE_SYNC) {
      const localVer = state.serverMeta && state.serverMeta.feed_version;
      window.MEUBUSAO_LIVE_SYNC.checkSilentUpdate(localVer, false).then(async (res) => {
        if (res && res.updated) {
          state._initialStatus = null;
          state.exploreData = null;
          state.stopsIndex = null;
          await Promise.all([fetchStatus(), fetchAllLines()]);
        }
      });
    }

    // Se abriu com ?linha=51 na URL (ou via clique na notificação push do Android!), abre direto!
    // Caso contrário, se o usuário fixou linha(s) para a tela principal, abre direto a 1ª linha marcada!
    const params = new URLSearchParams(window.location.search);
    const initialLine = params.get("linha");
    if (initialLine) {
      openLine(initialLine, false);
    } else if (state.startupLines && state.startupLines.length > 0) {
      openLine(state.startupLines[0], false);
    }

    // Permite testar o tour interativo isoladamente via ?tour=1 sem colidir com o modal de cidade ou avaliação
    if (params.get("tour") === "1") {
      if (el.cityModal) el.cityModal.classList.add("hidden");
      state.isFirstVisitCityPending = false;
      maybeLaunchFirstVisitOnboarding(true);
      return;
    }

    // Convite suave para avaliação na Google Play (respeita trava definitiva de rated/declined)
    scheduleReviewPromptCheck();
  }

  init();
})();
