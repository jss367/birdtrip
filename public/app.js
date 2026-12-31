const state = {
  mode: "route",
  searchInFlight: false,
  mapAdapter: null,
  currentLocation: null,
  route: null,
  routeName: "",
  // The route the trip-name field currently describes, and whether the user
  // typed in it since; a new route replaces an untouched name so Save can't
  // overwrite the previous route's saved trip.
  tripNameRoute: "",
  tripNameEdited: false,
  // Share URL of the search currently displayed, captured when it ran.
  searchUrl: null,
  results: [],
  resultOrder: "score",
  candidatePool: [],
  // A restored saved trip's selected stop can sit outside the serialized
  // visible results (out-of-rank); it is rehydrated here so candidateById can
  // resolve it the same way the live UI resolves out-of-rank pool candidates.
  restoredSelectedStop: null,
  balance: 2,
  balanceLocked: false,
  selectedId: null,
  savedTrips: [],
  comparisonIds: [],
  pinnedIds: [],
  pendingPinnedIds: [],
  itinerary: null,
  itineraryRequestId: 0,
  warnings: [],
  weather: null,
  params: null,
  origin: null,
  destination: null,
  areaCenter: null,
  species: null,
  sightings: [],
  sightingLocations: [],
  selectedSightingId: null,
  ebirdAccessIssue: null,
  provider: "osm",
  userSelectedProvider: false,
  ebirdModalPrompted: false,
  birdLists: window.BirdLists.read(),
  lifeList: { species: new Set(), displayNames: [] },
  config: {
    defaultMapProvider: "osm",
    ebirdConfigured: null,
    providers: {
      osm: { enabled: true },
      google: { enabled: false, browserKey: "", serverConfigured: false }
    },
    ebird: {
      serverConfigured: false
    },
    // null means "not checked yet"; sharing still tries the server and falls
    // back to a long query-parameter link if the endpoint is unavailable.
    tripSharing: { enabled: null }
  },
  configReady: null
};

const ranking = window.BirdtripRanking;
const timing = window.BirdtripTiming;
const abaCodes = window.BirdtripAbaCodes;
const navigationExport = window.BirdtripNavigationExport;
const SCORING_VERSION = 2;
const DISCOVERY_QUERY_RADIUS_KM = 200;
const ACTIVITY_QUERY_RADIUS_KM = 50;
const MAX_DISCOVERY_SAMPLES = 16;
const MAX_ACTIVITY_SAMPLES = 14;
const ACTIVITY_MAX_RESULTS = 1000;
const MAX_EVIDENCE_HOTSPOTS = 40;
const MAX_INITIAL_DETOURS = 20;
const MAX_TOTAL_DETOURS = 40;
const MAX_ROUTE_TARGETS = 10;
const MAX_ROUTE_TARGET_LOOKUPS = 20;
const MAX_ROUTE_UNSEEN_PROBES = 10;
// Rescued target hotspots are shortlisted ahead of everything else, so cap
// them at half the evidence budget to leave room for the best general stops.
const MAX_TARGET_RESCUE_HOTSPOTS = MAX_EVIDENCE_HOTSPOTS / 2;
// Each sampled stop costs up to five eBird requests.
const MAX_CHECKLIST_STOPS = 20;
const CHECKLIST_BATCH = 4;
const SESSION_TOKEN_KEY = "birdtripEbirdApiToken";

const els = {
  resultsActions: document.querySelector("#resultsActions"),
  shareReportButton: document.querySelector("#shareReportButton"),
  reportDialog: document.querySelector("#reportDialog"),
  reportLink: document.querySelector("#reportLink"),
  reportLinkActions: document.querySelector("#reportLinkActions"),
  reportLinkStatus: document.querySelector("#reportLinkStatus"),
  reportPreview: document.querySelector("#reportPreview"),
  sendReportButton: document.querySelector("#sendReportButton"),
  copyReportButton: document.querySelector("#copyReportButton"),
  shareTripButton: document.querySelector("#shareTripButton"),
  downloadReportButton: document.querySelector("#downloadReportButton"),
  settingsButton: document.querySelector("#settingsButton"),
  settingsModal: document.querySelector("#settingsModal"),
  closeSettingsButton: document.querySelector("#closeSettingsButton"),
  setupStatus: document.querySelector("#setupStatus"),
  form: document.querySelector("#searchForm"),
  modeButtons: document.querySelectorAll(".mode-switch button[data-mode]"),
  routeModeButton: document.querySelector("#routeModeButton"),
  areaModeButton: document.querySelector("#areaModeButton"),
  locationGroupTitle: document.querySelector("#locationGroupTitle"),
  originLabelText: document.querySelector("#originLabelText"),
  destinationField: document.querySelector("#destinationField"),
  origin: document.querySelector("#origin"),
  destination: document.querySelector("#destination"),
  visitFields: document.querySelector("#visitFields"),
  visitDate: document.querySelector("#visitDate"),
  leaveAfter: document.querySelector("#leaveAfter"),
  backBy: document.querySelector("#backBy"),
  speciesField: document.querySelector("#speciesField"),
  speciesQuery: document.querySelector("#speciesQuery"),
  speciesSuggestions: document.querySelector("#speciesSuggestions"),
  speciesHint: document.querySelector("#speciesHint"),
  speciesError: document.querySelector("#speciesError"),
  mapProvider: document.querySelector("#mapProvider"),
  mapProviderHint: document.querySelector("#mapProviderHint"),
  maxDetourField: document.querySelector("#maxDetourField"),
  balanceField: document.querySelector("#balanceField"),
  balanceSlider: document.querySelector("#balanceSlider"),
  balanceHint: document.querySelector("#balanceHint"),
  balanceFieldResults: document.querySelector("#balanceFieldResults"),
  balanceSliderResults: document.querySelector("#balanceSliderResults"),
  balanceHintResults: document.querySelector("#balanceHintResults"),
  maxDetour: document.querySelector("#maxDetour"),
  skipMiles: document.querySelector("#skipMiles"),
  skipMilesField: document.querySelector("#skipMilesField"),
  recentDays: document.querySelector("#recentDays"),
  radiusKm: document.querySelector("#radiusKm"),
  radiusKmLabel: document.querySelector("#radiusKmLabel"),
  maxStops: document.querySelector("#maxStops"),
  departTimeField: document.querySelector("#departTimeField"),
  departTime: document.querySelector("#departTime"),
  orderToggle: document.querySelector("#orderToggle"),
  orderByScore: document.querySelector("#orderByScore"),
  orderByArrival: document.querySelector("#orderByArrival"),
  ebirdAccessStatus: document.querySelector("#ebirdAccessStatus"),
  apiToken: document.querySelector("#apiToken"),
  rememberToken: document.querySelector("#rememberToken"),
  targets: document.querySelector("#targets"),
  targetRows: document.querySelector("#targetRows"),
  lifeListInput: document.querySelector("#lifeListInput"),
  lifeListStatus: document.querySelector("#lifeListStatus"),
  comparisonList: document.querySelector("#comparisonList"),
  missingOnly: document.querySelector("#missingOnly"),
  missingOnlyField: document.querySelector("#missingOnlyField"),
  newListName: document.querySelector("#newListName"),
  birdLists: document.querySelector("#birdLists"),
  originError: document.querySelector("#originError"),
  destinationError: document.querySelector("#destinationError"),
  weatherPanel: document.querySelector("#weatherPanel"),
  weatherMessage: document.querySelector("#weatherMessage"),
  warningPanel: document.querySelector("#warningPanel"),
  warningMessage: document.querySelector("#warningMessage"),
  report: document.querySelector("#report"),
  sampleButton: document.querySelector("#sampleButton"),
  clearButton: document.querySelector("#clearButton"),
  printButton: document.querySelector("#printButton"),
  tripName: document.querySelector("#tripName"),
  savedTripSelect: document.querySelector("#savedTripSelect"),
  saveTripButton: document.querySelector("#saveTripButton"),
  loadTripButton: document.querySelector("#loadTripButton"),
  deleteTripButton: document.querySelector("#deleteTripButton"),
  savedTripsStatus: document.querySelector("#savedTripsStatus"),
  progressTitle: document.querySelector("#progressTitle"),
  progressMessage: document.querySelector("#progressMessage"),
  targetCount: document.querySelector("#targetCount"),
  liferCount: document.querySelector("#liferCount"),
  notableCount: document.querySelector("#notableCount"),
  hotspotCount: document.querySelector("#hotspotCount"),
  routeDistance: document.querySelector("#routeDistance"),
  routeDistanceLabel: document.querySelector("#routeDistanceLabel"),
  maxAdded: document.querySelector("#maxAdded"),
  maxAddedLabel: document.querySelector("#maxAddedLabel"),
  candidateCount: document.querySelector("#candidateCount"),
  resultContext: document.querySelector("#resultContext"),
  tripPlanSummary: document.querySelector("#tripPlanSummary"),
  targetSpeciesSummary: document.querySelector("#targetSpeciesSummary"),
  sightingSummary: document.querySelector("#sightingSummary"),
  routeTradeoffPanel: document.querySelector("#routeTradeoffPanel"),
  routeTradeoffTitle: document.querySelector("#routeTradeoffTitle"),
  routeTradeoffSummary: document.querySelector("#routeTradeoffSummary"),
  fastestRouteTime: document.querySelector("#fastestRouteTime"),
  fastestRouteMeta: document.querySelector("#fastestRouteMeta"),
  birdingRouteTime: document.querySelector("#birdingRouteTime"),
  birdingRouteMeta: document.querySelector("#birdingRouteMeta"),
  birdingRouteExtra: document.querySelector("#birdingRouteExtra"),
  birdingValuePerMinute: document.querySelector("#birdingValuePerMinute"),
  budgetUnlocks: document.querySelector("#budgetUnlocks"),
  previewBirdingRouteButton: document.querySelector("#previewBirdingRouteButton"),
  pinBirdingRouteButton: document.querySelector("#pinBirdingRouteButton"),
  compareBirdingRouteButton: document.querySelector("#compareBirdingRouteButton"),
  comparisonPanel: document.querySelector("#comparisonPanel"),
  comparisonSummary: document.querySelector("#comparisonSummary"),
  comparisonContent: document.querySelector("#comparisonContent"),
  clearComparisonButton: document.querySelector("#clearComparisonButton"),
  itineraryBuilder: document.querySelector("#itineraryBuilder"),
  itinerarySummary: document.querySelector("#itinerarySummary"),
  itineraryList: document.querySelector("#itineraryList"),
  itineraryStopCount: document.querySelector("#itineraryStopCount"),
  itineraryAddedTime: document.querySelector("#itineraryAddedTime"),
  itineraryTotalDrive: document.querySelector("#itineraryTotalDrive"),
  clearItinerary: document.querySelector("#clearItinerary"),
  navigationExport: document.querySelector("#navigationExport"),
  navigationExportSummary: document.querySelector("#navigationExportSummary"),
  googleMapsRouteLink: document.querySelector("#googleMapsRouteLink"),
  downloadGpxButton: document.querySelector("#downloadGpxButton"),
  resultsList: document.querySelector("#resultsList"),
  resultTemplate: document.querySelector("#resultTemplate"),
  detailsPanel: document.querySelector("#detailsPanel"),
  detailsContent: document.querySelector("#detailsContent"),
  closeDetails: document.querySelector("#closeDetails"),
  submitLabel: document.querySelector("#submitLabel"),
  mapRegion: document.querySelector(".map-region"),
  mapAreaLegend: document.querySelector("#mapAreaLegend"),
  mapGlass: document.querySelector("#mapGlass"),
  resultsTitle: document.querySelector("#resultsTitle"),
  resultLegend: document.querySelector("#resultLegend"),
  originSuggestions: document.querySelector("#originSuggestions"),
  destinationSuggestions: document.querySelector("#destinationSuggestions"),
  useCurrentLocationButton: document.querySelector("#useCurrentLocationButton"),
  useCurrentLocationLabel: document.querySelector("#useCurrentLocationLabel")
};

const autocomplete = {
  origin: { listEl: null, timer: 0, controller: null, items: [], activeIndex: -1, resolved: null, lastQuery: "" },
  destination: { listEl: null, timer: 0, controller: null, items: [], activeIndex: -1, resolved: null, lastQuery: "" }
};

const speciesAutocomplete = { timer: 0, controller: null, items: [], activeIndex: -1, lastQuery: "" };

// Ranking preference: convMult scales practicality points against bird points
// in rankUtility. Index 2 (convMult 1) reproduces the pre-slider formula.
const BALANCE_LEVELS = [
  { convMult: 0, label: "Prioritize birding" },
  { convMult: 0.5, label: "Leaning birding" },
  { convMult: 1, label: "Recommended" },
  { convMult: 2, label: "Leaning convenience" },
  { convMult: 5, label: "Less driving" }
];
const DEFAULT_BALANCE = 2;

const PREF_FIELDS = [
  "origin",
  "destination",
  "mapProvider",
  "maxDetour",
  "skipMiles",
  "recentDays",
  "radiusKm",
  "maxStops",
  "departTime",
  "targets",
  "speciesQuery"
];
// Fields that have their own column in the profiles row and explicit merge
// handling; must NOT be re-applied by the silent preferences merge or we'd
// clobber the user's conflict choice.
const ACCOUNT_OWNED_FIELDS = new Set(["targets"]);
// Trip locations, departure times and species queries stay in the local cache.
const ACCOUNT_PREF_FIELDS = ["maxDetour", "radiusKm", "recentDays", "maxStops", "mapProvider"];

const VISIT_FIELDS = ["visitDate", "leaveAfter", "backBy"];

function visitSettings() {
  if (state.mode !== "find") return {};
  return Object.fromEntries(VISIT_FIELDS.map((field) => [field, els[field].value]));
}

function defaultVisitDate() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return localDateStamp(tomorrow);
}

function usesSpecies(mode) {
  return mode === "species" || mode === "find";
}

function normalizeMode(mode) {
  return mode === "area" || usesSpecies(mode) ? mode : "route";
}
const SAVED_TRIPS_KEY = "birdtripSavedTrips";
const CONFIG_WAIT_TIMEOUT_MS = 6000;
const SHARE_URL_VERSION = "1";

const MIGRATION_PAGE_GROUPS = ["all", "warblers", "waterfowl", "shorebirds", "raptors", "hummingbirds"];

function redirectLegacyMigrationLink() {
  const search = new URLSearchParams(window.location.search);
  if (search.get("bt") !== SHARE_URL_VERSION || search.get("mode") !== "migration") return false;
  const url = new URL("./migration.html", window.location.href);
  const group = search.get("migrationGroup");
  if (MIGRATION_PAGE_GROUPS.includes(group)) url.searchParams.set("group", group);
  const month = legacyMigrationMonth(search);
  if (month !== "") url.searchParams.set("month", month);
  window.location.replace(url);
  return true;
}

function legacyMigrationMonth(search) {
  // Intentional copy of cleanSharedNumber: the redirect must stay self-contained.
  const num = (value, min, max) => {
    if (value === null) return "";
    const number = clamp(Number(value), min, max);
    return Number.isFinite(number) ? String(number) : "";
  };
  const month = num(search.get("migrationMonth"), 0, 11);
  if (month !== "") return month;
  const legacySeason = search.get("migrationSeason");
  const legacyWeek = num(search.get("migrationWeek"), 0, 8);
  if (legacySeason === "fall") return legacyWeek === "" ? "8" : String(clamp(7 + Math.round(Number(legacyWeek) / 4), 7, 10));
  if (legacySeason === "spring") return legacyWeek === "" ? "3" : String(clamp(1 + Math.round(Number(legacyWeek) / 3), 1, 4));
  return "";
}

async function init() {
  if (redirectLegacyMigrationLink()) return;
  const sharedSearch = await resolveSharedSearch();
  const saved = restorePreferences();
  state.savedTrips = readSavedTrips();
  state.mode = normalizeMode(sharedSearch?.mode || saved.searchMode);
  const preferredProvider = sharedSearch?.mapProvider || (typeof saved.mapProvider === "string" ? providerFromInput() : null);
  state.provider = preferredProvider || "osm";
  setupProviderControl();
  setSearchMode(state.mode, { persist: false });
  if (sharedSearch) applySharedSearch(sharedSearch);
  updateSetupStatus();
  updateInputSummaries();
  renderSavedTrips();
  const configReady = loadAppConfig();
  state.configReady = configReady;
  configReady.then(() => {
    if (!state.configReady) reapplyStartupProvider(preferredProvider);
  });
  initializeStartupMap(preferredProvider, sharedSearch);

  els.form.addEventListener("submit", (event) => {
    event.preventDefault();
    // Manually running the search adopts the current inputs as the user's
    // own (runSearch persists them), so any shared-link locks lift here.
    unlockAllSharedFields();
    runSearch();
  });
  // Editing any shareable input invalidates a loaded /t/<slug> snapshot URL:
  // swap the address bar to a live query URL so copying it keeps the edits.
  // Only real user events fire these; programmatic hydration sets .value
  // directly and leaves the short URL intact.
  els.form.addEventListener("input", scheduleSharedUrlRefresh);
  els.form.addEventListener("change", scheduleSharedUrlRefresh);
  els.modeButtons.forEach((button) => {
    button.addEventListener("click", () => setSearchMode(button.dataset.mode));
  });
  els.sampleButton.addEventListener("click", useSampleRoute);
  els.clearButton.addEventListener("click", clearResults);
  // Revoke or grant token persistence the moment the choice changes,
  // not only on the next search submit.
  els.rememberToken.addEventListener("change", () => {
    savePreferences();
    saveSessionApiToken();
  });
  els.apiToken.addEventListener("change", () => {
    if (els.rememberToken.checked) savePreferences();
    saveSessionApiToken();
    clearPersonalEbirdAccessIssue();
    updateSetupStatus();
  });
  els.apiToken.addEventListener("input", () => {
    saveSessionApiToken();
    clearPersonalEbirdAccessIssue();
    updateSetupStatus();
  });
  els.mapProvider.addEventListener("change", () => {
    unlockSharedField("mapProvider");
    state.userSelectedProvider = true;
    setMapProvider(providerFromInput());
  });
  els.lifeListInput.addEventListener("change", handleLifeListFile);
  document.querySelector("#manageLists").addEventListener("click", () => {
    openSettingsModal();
    els.newListName.focus();
  });
  els.comparisonList.addEventListener("change", () => {
    const activeId = els.comparisonList.value;
    editBirdLists({ ...state.birdLists, activeId, missingOnly: Boolean(activeId && state.birdLists.missingOnly) });
  });
  els.missingOnly.addEventListener("change", () => {
    editBirdLists({ ...state.birdLists, missingOnly: els.missingOnly.checked });
  });
  els.maxDetour.addEventListener("input", () => {
    unlockSharedField("maxDetour");
    updateInputSummaries();
  });
  for (const field of ["skipMiles", "recentDays", "radiusKm", "maxStops"]) {
    els[field].addEventListener("input", () => unlockSharedField(field));
  }
  els.balanceSlider.addEventListener("input", () => setBalance(els.balanceSlider.value));
  els.balanceSliderResults.addEventListener("input", () => setBalance(els.balanceSliderResults.value));
  els.shareReportButton.addEventListener("click", shareReport);
  els.copyReportButton.addEventListener("click", () => sendReport(false));
  els.sendReportButton.addEventListener("click", () => sendReport(true));
  els.shareTripButton.addEventListener("click", shareCurrentTrip);
  els.downloadReportButton.addEventListener("click", () => exportReport(false));
  els.settingsButton.addEventListener("click", () => openSettingsModal());
  els.closeSettingsButton.addEventListener("click", () => els.settingsModal.close());
  els.settingsModal.addEventListener("click", (event) => {
    // Clicks on the dialog's own padding and grid gaps also target the dialog,
    // so only treat clicks outside its rectangle as backdrop clicks.
    if (event.target !== els.settingsModal) return;
    const rect = els.settingsModal.getBoundingClientRect();
    const insidePanel = event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom;
    if (!insidePanel) els.settingsModal.close();
  });
  els.printButton.addEventListener("click", () => exportReport(true));
  els.saveTripButton.addEventListener("click", saveCurrentTrip);
  els.loadTripButton.addEventListener("click", () => loadSelectedTrip());
  els.deleteTripButton.addEventListener("click", deleteSelectedTrip);
  els.savedTripSelect.addEventListener("change", handleSavedTripSelection);
  els.tripName.addEventListener("input", () => {
    state.tripNameEdited = true;
  });
  els.tripName.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    saveCurrentTrip();
  });
  els.orderByScore.addEventListener("click", () => setResultOrder("score"));
  els.orderByArrival.addEventListener("click", () => setResultOrder("arrival"));
  els.departTime.addEventListener("change", handleDepartTimeChange);
  els.clearComparisonButton.addEventListener("click", clearComparison);
  els.clearItinerary.addEventListener("click", clearPinnedStops);
  els.downloadGpxButton.addEventListener("click", downloadGpxRoute);
  els.previewBirdingRouteButton.addEventListener("click", previewBestBirdingRoute);
  els.pinBirdingRouteButton.addEventListener("click", pinBestBirdingRoute);
  els.compareBirdingRouteButton.addEventListener("click", compareBestBirdingRoute);
  window.addEventListener("beforeprint", () => {
    if (!exportingReport) renderReport();
  });
  els.closeDetails.addEventListener("click", () => {
    els.detailsPanel.hidden = true;
    state.selectedId = null;
    updateSelectedCard();
    renderMarkers();
  });

  setupLocationAutocomplete("origin");
  setupLocationAutocomplete("destination");
  setupSpeciesAutocomplete();
  document.addEventListener("click", handleAutocompleteOutsideClick);
  els.useCurrentLocationButton.addEventListener("click", useCurrentLocationForOrigin);

  renderItineraryBuilder();
  renderComparison();
  if (window.lucide) window.lucide.createIcons();
}

function openSettingsModal(options = {}) {
  if (!els.settingsModal.open) els.settingsModal.showModal();
  if (options.focusToken) els.apiToken.focus();
}

async function initializeStartupMap(preferredProvider, sharedSearch) {
  try {
    await setMapProvider("osm", { persist: false, preserveData: false });
  } catch (error) {
    setStatus("Map setup failed", error.message || "The map could not be initialized.");
    console.error(error);
  }

  await waitForAppConfig();
  // A restored account session hydrates during config load and may apply the
  // account's map provider; wait for it so this pass can't reset that choice
  // with the pre-hydration `preferredProvider` captured in init(). (The map is
  // already usable on OSM from the pass above.)
  await accountHydrationReady;
  try {
    await setMapProvider(resolveProvider(accountMapProvider || preferredProvider || state.config.defaultMapProvider || providerFromInput()), { persist: false });
  } catch (error) {
    addWarning(`Map could not be initialized: ${error.message}. Searches can continue with the current setup.`);
    renderWarnings();
  }
  if (sharedSearch?.autoRun && hasRunnableSearchInputs()) {
    setStatus("Refreshing shared trip", "Loading the route and latest birding stops from this link.");
    // Let a signed-in user's profile hydration finish first so the search
    // runs with the account's life list, targets, and eBird token.
    await accountHydrationReady;
    // The visitor just opened a short /t/<slug> link and has changed nothing,
    // so the hydration auto-run must not replace it with the long query URL.
    // Any later user action (pinning, re-running a search) swaps it as usual.
    await runSearch({
      persistPreferences: false,
      preserveSharedUrl: Boolean(sharedTripSlugFromLocation())
    });
  }
}

async function reapplyStartupProvider(preferredProvider) {
  if (state.userSelectedProvider) return;
  // As in initializeStartupMap: an account provider hydrated in the meantime
  // outranks the pre-hydration preference captured at startup.
  await accountHydrationReady;
  if (state.userSelectedProvider) return;
  const nextProvider = resolveProvider(accountMapProvider || preferredProvider || state.config.defaultMapProvider || providerFromInput());
  if (state.provider === nextProvider) return;
  try {
    await setMapProvider(nextProvider, { persist: false });
  } catch (error) {
    addWarning(`Map could not be initialized: ${error.message}. Searches can continue with the current setup.`);
    renderWarnings();
  }
}

function readSharedSearchFromUrl() {
  const search = new URLSearchParams(window.location.search);
  if (search.get("bt") !== SHARE_URL_VERSION) return null;
  return sanitizeSharedSearch({
    mode: search.get("mode"),
    origin: search.get("origin"),
    destination: search.get("destination"),
    species: search.get("species"),
    ...Object.fromEntries(VISIT_FIELDS.map((field) => [field, search.get(field)])),
    mapProvider: search.get("mapProvider"),
    maxDetour: search.get("maxDetour"),
    skipMiles: search.get("skipMiles"),
    recentDays: search.get("recentDays"),
    radiusKm: search.get("radiusKm"),
    maxStops: search.get("maxStops"),
    departTime: search.get("departTime"),
    targets: search.get("targets"),
    // Raw, not clamped: setBalance defaults out-of-range values rather than
    // letting balance=99 arrive pre-clamped to "Less driving".
    balance: search.get("balance"),
    pins: search.getAll("pin"),
    autoRun: search.get("run") === "1"
  });
}

// Server-stored trips can carry far longer target lists than a URL, so the
// write side (buildShareTripData) and the stored-read side share this cap;
// only the legacy query-parameter channel keeps the tight 1200 limit.
const STORED_TARGETS_MAX_LENGTH = 10000;
const URL_TARGETS_MAX_LENGTH = 1200;

// Both share channels (query parameters and server-stored trips) funnel
// through the same sanitizer, so stored blobs get no more trust than URLs.
function sanitizeSharedSearch(raw, options = {}) {
  if (!raw || typeof raw !== "object") return null;
  const { targetsMaxLength = URL_TARGETS_MAX_LENGTH } = options;
  const shared = {
    mode: normalizeMode(raw.mode),
    origin: cleanSharedText(raw.origin, 160),
    destination: cleanSharedText(raw.destination, 160),
    species: cleanSharedText(raw.species, 80),
    visitDate: /^\d{4}-\d{2}-\d{2}$/.test(raw.visitDate) ? raw.visitDate : "",
    leaveAfter: cleanTimeString(raw.leaveAfter),
    backBy: cleanTimeString(raw.backBy),
    mapProvider: raw.mapProvider === "google" ? "google" : "osm",
    maxDetour: cleanSharedNumber(raw.maxDetour, 0, 240),
    skipMiles: cleanSkipMiles(raw.skipMiles),
    recentDays: cleanSharedNumber(raw.recentDays, 1, 30),
    radiusKm: cleanSharedNumber(raw.radiusKm, 1, 50),
    maxStops: cleanSharedNumber(raw.maxStops, 3, 20),
    departTime: cleanTimeString(raw.departTime),
    targets: cleanSharedTargets(raw.targets, targetsMaxLength),
    balance: raw.balance,
    pins: cleanSharedIdList(Array.isArray(raw.pins) ? raw.pins.map(String) : [], 5),
    autoRun: raw.autoRun === true
  };
  return shared.origin ? shared : null;
}

// Fields a bt=1 shared link explicitly supplied. Account hydration must not
// overwrite these: the recipient should see the sender's trip, not their own
// stored defaults. The life list and eBird token still hydrate normally.
// Locked fields are display-only in the other direction too: buildProfilePatch
// excludes them from account write-back. A field unlocks (becomes the user's
// own data) when they explicitly edit it, or all at once when they explicitly
// adopt the current inputs: running the search themselves, loading a saved
// trip, or applying the sample.
const sharedFieldLocks = new Set();

function unlockSharedField(field) {
  sharedFieldLocks.delete(field);
}

function unlockAllSharedFields() {
  sharedFieldLocks.clear();
}

function sharedTripSlugFromLocation() {
  const match = window.location.pathname.match(/^\/t\/([A-Za-z0-9]{8,64})\/?$/);
  return match ? match[1] : null;
}

async function resolveSharedSearch() {
  const slug = sharedTripSlugFromLocation();
  if (!slug) return readSharedSearchFromUrl();
  try {
    const response = await fetch(`/api/trips/${encodeURIComponent(slug)}`, {
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) {
      throw new Error(`The shared trip request failed (${response.status})`);
    }
    const payload = await response.json();
    const shared = sanitizeSharedSearch(payload?.data, { targetsMaxLength: STORED_TARGETS_MAX_LENGTH });
    if (!shared) throw new Error("The shared trip data was unreadable");
    return shared;
  } catch (error) {
    console.error(error);
    setStatus(
      "Shared trip unavailable",
      "This link may have expired — unopened shared trips are removed after 90 days. Start a new search below."
    );
    return null;
  }
}

function applySharedSearch(shared) {
  setSearchMode(shared.mode, { persist: false });
  if (shared.origin) els.origin.value = shared.origin;
  if (shared.mode !== "route") {
    els.destination.value = "";
  } else if (shared.destination) {
    els.destination.value = shared.destination;
  }
  if (shared.mode === "find") {
    for (const field of VISIT_FIELDS) els[field].value = shared[field];
  }
  const sharedSpecies = shared.mode === "find" || (shared.mode === "species" && shared.species);
  if (sharedSpecies) {
    els.speciesQuery.value = shared.species;
    state.species = null;
  }
  if (shared.mapProvider) els.mapProvider.value = shared.mapProvider;
  if (shared.maxDetour) els.maxDetour.value = shared.maxDetour;
  if (shared.mode === "route") {
    // Older links search the entire drive, even if the recipient usually skips miles.
    els.skipMiles.value = String(shared.skipMiles);
    sharedFieldLocks.add("skipMiles");
  }
  if (shared.recentDays) els.recentDays.value = shared.recentDays;
  if (shared.radiusKm) els.radiusKm.value = shared.radiusKm;
  if (shared.maxStops) els.maxStops.value = shared.maxStops;
  // Shared links explicitly clear absent targets and must retain that clear
  // through account hydration as well as excluding it from profile writes.
  // The finder hides route targets and departure time. Keep the user's own
  // values so submitting a shared outing cannot erase unrelated preferences.
  if (shared.mode !== "find") {
    els.departTime.value = shared.departTime || "";
    els.targets.value = shared.targets || "";
    sharedFieldLocks.add("departTime").add("targets");
  }
  sharedFieldLocks.add("origin").add("destination").add("mapProvider").add("searchMode");
  if (sharedSpecies) sharedFieldLocks.add("speciesQuery");
  for (const field of ["maxDetour", "recentDays", "radiusKm", "maxStops"]) {
    if (shared[field]) sharedFieldLocks.add(field);
  }
  // "0" is a valid position; only an absent/invalid param falls back to default.
  setBalance(shared.balance === null || shared.balance === "" ? DEFAULT_BALANCE : Number(shared.balance), { skipRerank: true });
  state.pendingPinnedIds = shared.pins || [];
  updateInputSummaries();
  setStatus(
    "Shared trip loaded",
    shared.autoRun ? "Refreshing this shared trip." : "Review the shared settings, then run a search."
  );
}

function cleanSharedText(value, maxLength) {
  // Drop a high surrogate orphaned by the cut: an emoji straddling the limit
  // would otherwise leave half a character, which Postgres JSONB rejects.
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, maxLength).replace(/[\uD800-\uDBFF]$/, "");
}

function cleanSharedTargets(value, maxLength) {
  // Truncate at line boundaries: cutting mid-line would leave a partial
  // species name that matches nothing (or the wrong bird).
  const lines = String(value || "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const kept = [];
  let length = 0;
  for (const line of lines) {
    const next = length + (kept.length ? 1 : 0) + line.length;
    if (next > maxLength) break;
    kept.push(line);
    length = next;
  }
  return kept.join("\n");
}

function cleanSharedIdList(values, maxItems) {
  return values
    .map((item) => item.trim())
    .filter((item) => /^[\w:.,-]{1,80}$/.test(item))
    .slice(0, maxItems);
}

function cleanTimeString(value) {
  const text = String(value || "").trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : "";
}

function cleanSkipMiles(value) {
  if (typeof value !== "string" && typeof value !== "number") return 0;
  const distance = Number(value);
  return Number.isSafeInteger(distance) && distance > 0 ? distance : 0;
}

function cleanSharedNumber(value, min, max) {
  if (value === null) return "";
  const number = clamp(Number(value), min, max);
  return Number.isFinite(number) ? String(number) : "";
}

function restorePreferences() {
  let saved = {};
  try {
    const parsed = JSON.parse(localStorage.getItem("routeBirdingPrefs") || "{}");
    if (parsed && typeof parsed === "object") saved = parsed;
  } catch {
    removeLocalStorageItem("routeBirdingPrefs");
  }
  for (const field of PREF_FIELDS) {
    if (typeof saved[field] === "string") els[field].value = saved[field];
  }
  els.rememberToken.checked = saved.rememberToken === true;
  // The token is only ever restored when the user previously opted in.
  if (saved.rememberToken === true && typeof saved.apiToken === "string") {
    els.apiToken.value = saved.apiToken;
  } else {
    try {
      els.apiToken.value = sessionStorage.getItem(SESSION_TOKEN_KEY) || "";
    } catch {
      // Session storage unavailable; the token remains page-scoped.
    }
  }
  setBirdLists(window.BirdLists.read(saved.lifeList));
  lastDocumentProfile = buildProfilePatch();
  return saved;
}

function saveSessionApiToken() {
  try {
    const token = els.apiToken.value.trim();
    if (token) sessionStorage.setItem(SESSION_TOKEN_KEY, token);
    else sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // Session storage unavailable; the token still works on this page.
  }
}

function readStoredPrefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem("routeBirdingPrefs") || "null");
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

// A peer can replace the shared cache between this document's saves. Compare
// all profile columns with this document's previous values to identify edits.
let lastDocumentProfile = null;
let latestCacheWriteSucceeded = true;

function savePreferences({ clearUserData = false } = {}) {
  const previous = readStoredPrefs();
  const payload = {};
  for (const field of PREF_FIELDS) {
    payload[field] = sharedFieldLocks.has(field) ? (previous?.[field] || "") : els[field].value;
  }
  if (clearUserData) payload.targets = "";
  payload.searchMode = sharedFieldLocks.has("searchMode") ? (previous?.searchMode || "route") : state.mode;
  const remember = els.rememberToken.checked;
  payload.rememberToken = remember;
  if (remember) payload.apiToken = els.apiToken.value;
  if (state.birdLists.lists.length) payload.lifeList = state.birdLists;
  // Shared storage can change underneath an idle/restoring tab. Only this
  // document's previous form snapshot identifies which columns it edited.
  const currentDocumentProfile = buildProfilePatch();
  const before = lastDocumentProfile || currentDocumentProfile;
  const preferenceKeys = Object.keys(currentDocumentProfile.preferences).filter((key) =>
    !sharedFieldLocks.has(key) && currentDocumentProfile.preferences[key] !== before.preferences[key]);
  const changedColumns = PROFILE_COLUMNS.filter((column) => !profileColumnLocked(column)
    && (column === "preferences" ? preferenceKeys.length > 0
      : stableStringify(before[column]) !== stableStringify(currentDocumentProfile[column])));
  lastDocumentProfile = currentDocumentProfile;
  try {
    localStorage.setItem("routeBirdingPrefs", JSON.stringify(payload));
    latestCacheWriteSucceeded = true;
  } catch {
    latestCacheWriteSucceeded = false;
    // Forgetting credentials or clearing account-owned data must not depend
    // on saving the entire new cache. On quota failure, first shrink the
    // previous entry, retaining its non-sensitive preferences (and lists when
    // the user is only forgetting a token, not signing out).
    if (clearUserData || (!remember && previous && (previous.rememberToken === true || "apiToken" in previous))) {
      const cleared = { ...previous, rememberToken: false };
      delete cleared.apiToken;
      if (clearUserData) {
        delete cleared.lifeList;
        delete cleared.targets;
      }
      try {
        localStorage.setItem("routeBirdingPrefs", JSON.stringify(cleared));
      } catch {
        // If even the smaller replacement fails, privacy takes precedence over
        // retaining the old cache. Cloud persistence still runs below.
        try {
          localStorage.removeItem("routeBirdingPrefs");
          try {
            // Removing the old entry may free enough space for this write.
            localStorage.setItem("routeBirdingPrefs", JSON.stringify(cleared));
          } catch {
            addWarning(clearUserData
              ? "The previous account's browser cache was cleared, but its non-sensitive settings could not be restored. Your current settings remain on this page; save them before reloading."
              : "The previous browser cache was cleared to forget your eBird token and could not be restored. Your current lists and settings remain on this page; save or export them before reloading.");
          }
        } catch {
          addWarning(clearUserData
            ? "Browser storage is blocked; the previous account's cached data could not be removed. Clear this site's stored data in your browser settings before sharing this browser."
            : "Browser storage is blocked; your previously remembered eBird token could not be removed. Clear this site's stored data in your browser settings.");
        }
        renderWarnings();
      }
    }
    if (payload.lifeList) {
      // Leave the previous collection intact if the new one exceeds the quota.
      addWarning("Your updated lists could not be saved in this browser.");
      renderWarnings();
    }
    // A blocked/full local cache must not prevent signed-in cloud persistence.
  }
  queueProfileUpsert(changedColumns, preferenceKeys);
}

const PROFILE_UPSERT_DEBOUNCE_MS = 750;
// Pause before the one retry of the failed startup profile fetch.
const PROFILE_FETCH_RETRY_DELAY_MS = 1500;
// Marks that this browser has already reconciled its anonymous data with a
// given account, so later sessions hydrate from the account instead of
// re-running the merge (which would resurrect data deleted on other devices).
// It also names the owner of the cached data: a different user signing in
// while it is set is isolated from that data (see runMergeAndHydrate).
const SYNCED_USER_KEY = "routeBirdingSyncedUser";
// The profile columns a signed-in mutation left ahead of the account (JSON
// array), recorded the moment the write is queued and cleared only when a
// flush confirms nothing unconfirmed remains (successful upsert, or a diff
// showing local already matches the account). Persisted so a reload that
// beats the 750 ms debounce - or follows a failed upsert - can't treat the
// stale account as canonical and hydrate it over the unconfirmed local edits:
// runMergeAndHydrate routes through the merge flow while any column is
// listed, and only the listed columns get local-wins treatment there; the
// rest hydrate from the account (clears included), so an unconfirmed
// life-list import can't make this browser's untouched targets or
// preferences override what another device wrote since.
const PROFILE_DIRTY_KEY = "routeBirdingProfileDirty";
const PROFILE_COLUMNS = ["life_list", "targets", "ebird_token", "preferences"];
// Records which account the local data retained through an involuntary
// session loss belongs to. Consulted at the next sign-in: the owner returning
// reconciles through the merge flow as usual, but a DIFFERENT user must not
// inherit that data - it is wiped before their account is touched, so the
// merge can't read the prior user's life list, targets, or eBird token as
// anonymous local state and upload it into the new account.
const RETAINED_OWNER_KEY = "routeBirdingRetainedOwner";
// In-memory mirror of RETAINED_OWNER_KEY so the different-user guard still
// works within a page session when localStorage is unavailable.
let retainedDataOwnerId = null;
let profileUpsertTimer = 0;

// Each document writes its own record. Reloads inherit only their pending
// records through sessionStorage; another tab's records are never cleared by
// this tab's flush. A fresh key also separates duplicated-tab descendants.
const PROFILE_DIRTY_OWNERS_KEY = `${PROFILE_DIRTY_KEY}Owners`;
const PROFILE_DIRTY_PREFIX = `${PROFILE_DIRTY_KEY}:`;
const PROFILE_DIRTY_ACK_PREFIX = `${PROFILE_DIRTY_KEY}Ack:`;
let reconciledDirtyRecords = new Map();
const memoryDirtyColumns = new Map();
const memoryDirtyPreferenceKeys = new Map();
let memoryDirtyRevision = 0;
function profileDirtyRevision() {
  // randomUUID is unavailable on non-HTTPS LAN development origins.
  return crypto.randomUUID?.() || `${Date.now()}-${Math.random()}-${Math.random()}`;
}
const profileDirtyRecordKey = `${PROFILE_DIRTY_PREFIX}${profileDirtyRevision()}`;
const ownedDirtyRecords = new Set();
try {
  const previous = JSON.parse(sessionStorage.getItem(PROFILE_DIRTY_OWNERS_KEY) || "[]");
  for (const key of previous) {
    if (typeof key === "string" && key.startsWith(PROFILE_DIRTY_PREFIX) && localStorage.getItem(key)) ownedDirtyRecords.add(key);
  }
} catch { /* storage unavailable */ }
ownedDirtyRecords.add(profileDirtyRecordKey);
try { sessionStorage.setItem(PROFILE_DIRTY_OWNERS_KEY, JSON.stringify([...ownedDirtyRecords])); } catch { /* storage unavailable */ }

// Browser-managed locks identify live owners without timer-based leases:
// suspended tabs retain their lock, and closing a document releases it.
const PROFILE_OWNER_LOCK_PREFIX = "birdtrip-profile-owner:";
const PROFILE_OWNER_STATE_PREFIX = `${PROFILE_DIRTY_KEY}OwnerState:`;
function setProfileOwnerState(status) {
  try {
    if (localStorage.getItem(profileDirtyRecordKey)) {
      localStorage.setItem(`${PROFILE_OWNER_STATE_PREFIX}${profileDirtyRecordKey}`, status);
    }
  } catch { /* storage unavailable */ }
}
window.addEventListener("pagehide", (event) => {
  // A back/forward-cache document is suspended, not a confirmed orphan.
  if (!event.persisted) setProfileOwnerState("closed");
});
window.addEventListener("pageshow", () => setProfileOwnerState("active"));
let profileOwnerLockReady = Promise.resolve(false);
if (navigator.locks) {
  profileOwnerLockReady = new Promise((resolve) => {
    navigator.locks.request(`${PROFILE_OWNER_LOCK_PREFIX}${profileDirtyRecordKey}`, () => {
      resolve(true);
      return new Promise(() => {}); // held for this document's lifetime
    }).catch(() => resolve(false));
  });
}

function fallbackLiveDirtyRecordOwners() {
  const live = new Set();
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(PROFILE_DIRTY_PREFIX)) continue;
      // Only a non-persisted pagehide proves the previous document ended.
      // Missing markers and crashed/suspended peers stay protected.
      if (localStorage.getItem(`${PROFILE_OWNER_STATE_PREFIX}${key}`) !== "closed") live.add(key);
    }
    return live;
  } catch { return null; }
}

async function liveDirtyRecordOwners() {
  if (!await profileOwnerLockReady) return fallbackLiveDirtyRecordOwners();
  try {
    const locks = await navigator.locks.query();
    return new Set([...locks.held, ...locks.pending]
      .filter((lock) => lock.name.startsWith(PROFILE_OWNER_LOCK_PREFIX))
      .map((lock) => lock.name.slice(PROFILE_OWNER_LOCK_PREFIX.length)));
  } catch { return fallbackLiveDirtyRecordOwners(); }
}

function parseDirtyColumns(raw) {
  if (!raw) return [];
  if (raw === "1") return PROFILE_COLUMNS;
  try {
    const parsed = JSON.parse(raw);
    const columns = Array.isArray(parsed) ? parsed : parsed?.columns;
    return Array.isArray(columns) ? columns.filter((column) => PROFILE_COLUMNS.includes(column)) : PROFILE_COLUMNS;
  } catch { return PROFILE_COLUMNS; }
}

function matchingDirtyPreferenceKeys(record, full) {
  const keys = Array.isArray(record?.preferenceKeys) ? record.preferenceKeys : Object.keys(full.preferences);
  if (!record?.values) return keys;
  try {
    const values = JSON.parse(record.values.preferences || "{}");
    return keys.filter((key) => stableStringify(values[key]) === stableStringify(full.preferences[key]));
  } catch { return []; }
}

function readDirtyPreferenceKeys() {
  const full = buildPendingProfileSnapshot();
  const keys = new Set(memoryDirtyPreferenceKeys.keys());
  try {
    if (parseDirtyColumns(localStorage.getItem(PROFILE_DIRTY_KEY)).includes("preferences")) {
      for (const key of Object.keys(full.preferences)) keys.add(key);
    }
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(PROFILE_DIRTY_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      const record = JSON.parse(raw || "null");
      if (record?.revision && localStorage.getItem(`${PROFILE_DIRTY_ACK_PREFIX}${record.revision}`)) continue;
      if (!parseDirtyColumns(raw).includes("preferences")) continue;
      for (const field of matchingDirtyPreferenceKeys(record, full)) keys.add(field);
    }
  } catch { /* storage unavailable */ }
  return keys;
}

function matchesPendingValue(column, stored, current) {
  if (stored === stableStringify(current)) return true;
  if (column !== "life_list" || !stored) return false;
  // Pending edits made before named lists used the old single-list format.
  try {
    const prior = JSON.parse(stored);
    return Array.isArray(prior?.species)
      && stableStringify(window.BirdLists.read(prior)) === stableStringify(current);
  } catch { return false; }
}

function readDirtyProfileColumns() {
  const columns = new Set(memoryDirtyColumns.keys());
  const full = buildPendingProfileSnapshot();
  try {
    for (const column of parseDirtyColumns(localStorage.getItem(PROFILE_DIRTY_KEY))) columns.add(column);
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(PROFILE_DIRTY_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      const record = JSON.parse(raw || "null");
      if (record?.revision && localStorage.getItem(`${PROFILE_DIRTY_ACK_PREFIX}${record.revision}`)) continue;
      for (const column of parseDirtyColumns(raw)) {
        // Another tab may have replaced the whole browser cache with stale
        // values. Its snapshot cannot claim an unmatched pending value.
        if (column === "preferences" ? matchingDirtyPreferenceKeys(record, full).length > 0
          : !record?.values || matchesPendingValue(column, record.values[column], full[column])) columns.add(column);
      }
    }
  } catch { /* storage unavailable */ }
  return columns;
}

function markProfileDirty(columns, changedPreferenceKeys) {
  if (!columns.length) return;
  const full = buildPendingProfileSnapshot();
  const revision = ++memoryDirtyRevision;
  for (const column of columns) memoryDirtyColumns.set(column, revision);
  const memoryKeys = changedPreferenceKeys ?? (memoryDirtyPreferenceKeys.size ? [] : lastSyncedProfile
    ? Object.keys(full.preferences).filter((key) => full.preferences[key] !== lastSyncedProfile.preferences?.[key])
    : Object.keys(full.preferences));
  if (columns.includes("preferences")) for (const key of memoryKeys) memoryDirtyPreferenceKeys.set(key, revision);
  try {
    const previousRaw = localStorage.getItem(profileDirtyRecordKey);
    const previousRecord = JSON.parse(previousRaw || "null");
    const acknowledged = previousRecord?.revision && localStorage.getItem(`${PROFILE_DIRTY_ACK_PREFIX}${previousRecord.revision}`);
    const dirty = new Set(acknowledged ? [] : parseDirtyColumns(previousRaw));
    for (const column of columns) dirty.add(column);
    // The revision changes even for a second edit to the same column.
    const values = Object.fromEntries([...dirty].map((column) => [column, stableStringify(full[column])]));
    const preferenceKeys = new Set(acknowledged ? [] : previousRecord?.preferenceKeys || []);
    const currentPreferenceKeys = changedPreferenceKeys ?? (previousRecord?.preferenceKeys ? [] : lastSyncedProfile
      ? Object.keys(full.preferences).filter((key) => full.preferences[key] !== lastSyncedProfile.preferences?.[key])
      : Object.keys(full.preferences));
    if (columns.includes("preferences")) for (const key of currentPreferenceKeys) preferenceKeys.add(key);
    localStorage.setItem(profileDirtyRecordKey, JSON.stringify({ revision: profileDirtyRevision(), columns: [...dirty], values, preferenceKeys: [...preferenceKeys] }));
    setProfileOwnerState("active");
  } catch { /* storage unavailable */ }
}

async function captureOwnedDirtyRecords() {
  const liveOwners = await liveDirtyRecordOwners();
  const captured = new Map();
  try {
    for (const key of ownedDirtyRecords) {
      // Duplicated tabs can inherit ownership of an ancestor record.
      if (key !== profileDirtyRecordKey && (!liveOwners || liveOwners.has(key))) continue;
      const raw = localStorage.getItem(key);
      if (raw) captured.set(key, raw);
    }
  } catch { /* storage unavailable */ }
  return captured;
}

// Reconciliation resolves each captured column either from a matching pending
// value or from the canonical account. Both outcomes retire old revisions,
// including mixed records whose unmatched columns must not claim local-wins.
// Edits made after this capture retain their newer immutable revision.
async function captureReconciledDirtyRecords() {
  const liveOwners = await liveDirtyRecordOwners();
  const captured = new Map();
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(PROFILE_DIRTY_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      const record = JSON.parse(raw || "null");
      if (!record?.revision || localStorage.getItem(`${PROFILE_DIRTY_ACK_PREFIX}${record.revision}`)) continue;
      // Without lock support, preserve all foreign records conservatively.
      if (key !== profileDirtyRecordKey && (!liveOwners || liveOwners.has(key))) continue;
      captured.set(key, raw);
    }
  } catch { /* storage unavailable */ }
  return captured;
}

function wipeDirtyProfileRecords() {
  memoryDirtyColumns.clear();
  memoryDirtyPreferenceKeys.clear();
  try {
    const keys = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(PROFILE_DIRTY_PREFIX) || key?.startsWith(PROFILE_DIRTY_ACK_PREFIX) || key?.startsWith(PROFILE_OWNER_STATE_PREFIX)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
    localStorage.removeItem(PROFILE_DIRTY_KEY);
  } catch { /* storage unavailable */ }
}

// True when this browser has reconciled with some account and neither an
// explicit sign-out nor an involuntary session loss has cleared the record:
// the case where a restored session would hydrate the account as canonical.
function syncedUserMarkerPresent() {
  try {
    return Boolean(localStorage.getItem(SYNCED_USER_KEY));
  } catch {
    return false;
  }
}

// True when local data was retained through an involuntary session loss and
// still belongs to the account that lost the session: the sync marker is
// gone, but the data still descends from that account's canonical state.
function retainedOwnerPresent() {
  if (retainedDataOwnerId) return true;
  try {
    return Boolean(localStorage.getItem(RETAINED_OWNER_KEY));
  } catch {
    return false;
  }
}

// A locked form field carries the account value in outbound patches, but
// its browser pending value has not been reconciled. Keep the whole immutable
// record until every field can be considered; never acknowledge only its
// visible portion and accidentally discard the hidden edit.
function profileColumnLocked(column) {
  return column === "targets" && sharedFieldLocks.has("targets");
}

function dirtyRecordHasLockedValues(raw) {
  const record = JSON.parse(raw);
  return parseDirtyColumns(raw).some((column) => profileColumnLocked(column)
    || (column === "preferences" && (record.preferenceKeys || ACCOUNT_PREF_FIELDS).some((key) => sharedFieldLocks.has(key))));
}

function clearProfileDirtyIfIdle(captured, reconciled, memory) {
  if (profileUpsertTimer || profileUpsertPending) return;
  for (const [key, revision] of memory.columns) {
    if (!profileColumnLocked(key) && (key !== "preferences" || ![...memory.preferences.keys()].some((field) => sharedFieldLocks.has(field)))
      && memoryDirtyColumns.get(key) === revision) memoryDirtyColumns.delete(key);
  }
  for (const [key, revision] of memory.preferences) {
    if (!sharedFieldLocks.has(key) && memoryDirtyPreferenceKeys.get(key) === revision) memoryDirtyPreferenceKeys.delete(key);
  }
  try {
    for (const [key, raw] of captured) {
      if (dirtyRecordHasLockedValues(raw)) continue;
      // Only this document writes its current key. Newer edits must survive
      // the completion of an older write; other tabs have different keys.
      if (localStorage.getItem(key) === raw) {
        localStorage.removeItem(key);
        localStorage.removeItem(`${PROFILE_OWNER_STATE_PREFIX}${key}`);
      }
    }
    for (const [key, raw] of reconciled) {
      if (dirtyRecordHasLockedValues(raw)) continue;
      const record = JSON.parse(raw);
      // Acknowledge the immutable revision, then remove its value snapshot
      // only if a peer has not replaced it with a newer edit.
      localStorage.setItem(`${PROFILE_DIRTY_ACK_PREFIX}${record.revision}`, "1");
      if (localStorage.getItem(key) === raw) {
        localStorage.removeItem(key);
        localStorage.removeItem(`${PROFILE_OWNER_STATE_PREFIX}${key}`);
      }
    }
    for (const [key, raw] of reconciled) {
      if (dirtyRecordHasLockedValues(raw)) continue;
      if (reconciledDirtyRecords.get(key) === raw) reconciledDirtyRecords.delete(key);
    }
  } catch { /* storage unavailable */ }
}

// Set by the first-reconciliation merge; committed to SYNCED_USER_KEY only
// once the merged profile is confirmed to match the account (successful
// upsert, or nothing left to write). If the write fails, the marker stays
// unset so the next load re-runs the merge instead of treating the stale
// account as canonical and wiping the locally imported data.
let pendingSyncedUserId = null;

function commitPendingSyncedUser() {
  if (!pendingSyncedUserId) return;
  const user = window.birdtripAuth && window.birdtripAuth.user;
  if (!user || user.id !== pendingSyncedUserId) return;
  try {
    localStorage.setItem(SYNCED_USER_KEY, pendingSyncedUserId);
    // Reconciliation confirmed: any data retained through an earlier
    // involuntary session loss is now synced with its owner's account.
    localStorage.removeItem(RETAINED_OWNER_KEY);
  } catch {
    // Storage unavailable; the merge flow will simply run again next session.
  }
  retainedDataOwnerId = null;
  pendingSyncedUserId = null;
}

// Set by hydrate/merge to suppress the write-through that would otherwise
// echo just-fetched account data back to the account.
let suppressProfileUpsert = false;

// Last known server-side profile (set on hydrate/merge, advanced on each
// successful upsert). Used to send only the columns that actually changed,
// so a stale browser can't clobber columns another device updated.
let lastSyncedProfile = null;

// Whether the account already has a profiles row (set on hydrate/merge from
// getProfile, and after the first successful upsert). When it doesn't, the
// first upsert is an insert and must send every column: a diff-only payload
// would leave the omitted NOT NULL columns to the database, which the client
// can't rely on across schema/client versions.
let profileRowExists = false;

// JSON.stringify with object keys sorted recursively. Needed because jsonb
// columns come back from Postgres with keys reordered, so a plain stringify
// would flag identical values as changed.
function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const body = Object.keys(value).sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
      .join(",");
    return `{${body}}`;
  }
  return JSON.stringify(value);
}

function normalizeProfileColumns(profile) {
  // Compare migrated lists in the same shape so an unrelated edit won't
  // rewrite an older account's list.
  const collection = window.BirdLists.read(profile.life_list);
  return {
    life_list: collection.lists.length ? collection : {},
    targets: typeof profile.targets === "string" ? profile.targets : "",
    ebird_token: typeof profile.ebird_token === "string" && profile.ebird_token.length
      ? profile.ebird_token : null,
    preferences: Object.fromEntries(ACCOUNT_PREF_FIELDS
      .filter((field) => typeof profile.preferences?.[field] === "string")
      .map((field) => [field, profile.preferences[field]]))
  };
}

function buildProfilePatch() {
  // Fields a shared link populated (sharedFieldLocks) are display-only until
  // the user explicitly edits or adopts them: carry the account's last synced
  // value through instead of the live form value, so an unrelated later save
  // (e.g. a life-list import) can't write the sender's route or targets into
  // the recipient's account.
  const synced = lastSyncedProfile || {};
  return {
    life_list: state.birdLists.lists.length ? state.birdLists : {},
    targets: sharedFieldLocks.has("targets")
      ? (typeof synced.targets === "string" ? synced.targets : "")
      : (els.targets.value || ""),
    ebird_token: els.rememberToken.checked ? (els.apiToken.value || null) : null,
    preferences: ACCOUNT_PREF_FIELDS.reduce((acc, field) => {
      if (ACCOUNT_OWNED_FIELDS.has(field)) return acc;
      if (sharedFieldLocks.has(field)) {
        // Echo the account's own value (or omit the key if it never stored
        // one) so the diff against lastSyncedProfile sees no change.
        const prev = (synced.preferences && typeof synced.preferences === "object")
          ? synced.preferences[field] : undefined;
        if (typeof prev === "string") acc[field] = prev;
        return acc;
      }
      acc[field] = els[field].value;
      return acc;
    }, {})
  };
}

// The profile columns a browser-cache payload (savePreferences' shape) maps
// to. Shared-link-locked fields are display-only (see buildProfilePatch), so
// they are held constant here and never read as a local edit.
function profileColumnsFromPrefs(payload, respectLocks = true) {
  const prefs = {};
  for (const field of ACCOUNT_PREF_FIELDS) {
    if (ACCOUNT_OWNED_FIELDS.has(field) || (respectLocks && sharedFieldLocks.has(field))) continue;
    prefs[field] = typeof payload[field] === "string" ? payload[field] : "";
  }
  return normalizeProfileColumns({
    life_list: payload.lifeList,
    targets: respectLocks && sharedFieldLocks.has("targets") ? "" : payload.targets,
    ebird_token: payload.rememberToken === true ? payload.apiToken : null,
    preferences: prefs
  });
}

// Dirty matching uses the preserved browser values behind display-only
// shared-trip locks. Outbound patches still use the account baseline there.
function buildPendingProfileSnapshot() {
  const full = buildProfilePatch();
  const cached = profileColumnsFromPrefs(readStoredPrefs() || {}, false);
  if (sharedFieldLocks.has("targets")) full.targets = cached.targets;
  for (const key of ACCOUNT_PREF_FIELDS) {
    if (sharedFieldLocks.has(key)) full.preferences[key] = cached.preferences[key];
  }
  return full;
}

// Columns whose live value differs from the last known account state. With
// no baseline (the profile fetch failed, or nobody is signed in) every column
// counts as changed: the conservative reading for a browser that can't tell.
function changedProfileColumns() {
  const full = buildProfilePatch();
  if (!lastSyncedProfile) return { full, changed: { ...full } };
  const changed = {};
  for (const column of Object.keys(full)) {
    if (stableStringify(full[column]) !== stableStringify(lastSyncedProfile[column])) {
      changed[column] = full[column];
    }
  }
  return { full, changed };
}

// Serializes account writes: exactly one upsert is in flight at a time. A
// write can outlast the debounce, and overlapping upserts could complete out
// of order, letting an older payload clobber a newer one (and leave
// lastSyncedProfile reflecting whichever response landed last).
let profileUpsertChain = Promise.resolve();
// True while a flush is queued on the chain but not yet started. One pending
// flush is enough for any number of queued mutations: it rebuilds the patch
// from live state when it actually runs, so they coalesce into it.
let profileUpsertPending = false;

// `columns`: the profile columns the caller's save changed, per its cache
// diff (savePreferences). Only consulted before an account baseline exists;
// once one does, the diff against it is authoritative.
function queueProfileUpsert(columns = PROFILE_COLUMNS, preferenceKeys) {
  if (suppressProfileUpsert) return;
  if (!window.birdtripAuth || !window.birdtripAuth.user) {
    // Nobody is signed in *yet*. The form is interactive before /api/config
    // and getSession() resolve, so a persisted session may still be
    // restoring; if this browser last synced with an account, that restore
    // would see the intact sync marker, treat the account as canonical, and
    // hydrate it over this edit. Record the edit as unconfirmed now so
    // runMergeAndHydrate reconciles it instead. The same holds for edits
    // made while signed out with the marker still set (a session that
    // expired between loads): they belong in the merge, not under the
    // account. An involuntary session loss removes the marker but records
    // the retained data's owner instead; edits made in that state are
    // equally unconfirmed, and the flag is what lets the owner's next
    // sign-in keep them (dirtyLocalWins in runMergeAndHydrate) rather than
    // restore the stale account over them. Every startup-time save is
    // suppressed or persist:false, so only real user edits reach here.
    // No account baseline exists here, so record the columns the save's own
    // cache diff reports (not every column): a column this edit left alone
    // still matches the last confirmed sync, and the account, possibly
    // updated from another device since, stays canonical for it.
    if (syncedUserMarkerPresent() || retainedOwnerPresent()) markProfileDirty(columns, preferenceKeys);
    return;
  }
  // The columns now ahead of the account stay recorded until an upsert (or a
  // no-change diff) confirms them. Recorded against the account baseline
  // rather than the caller's cache diff: the baseline is what the account
  // actually holds, so it also catches columns the cache already disagreed
  // with (e.g. a queued write the user has since edited again).
  markProfileDirty(lastSyncedProfile ? Object.keys(changedProfileColumns().changed) : columns, preferenceKeys);
  if (profileUpsertTimer) clearTimeout(profileUpsertTimer);
  profileUpsertTimer = setTimeout(() => {
    profileUpsertTimer = 0;
    if (profileUpsertPending) return;
    profileUpsertPending = true;
    profileUpsertChain = profileUpsertChain
      .then(() => {
        profileUpsertPending = false;
        return flushProfileUpsert();
      })
      .catch(() => {
        // flushProfileUpsert handles its own errors; this guards anything
        // unexpected so a rejection can't poison the chain and silently
        // stall every later write.
        profileUpsertPending = false;
        reportProfileUpsertFailure();
      });
  }, PROFILE_UPSERT_DEBOUNCE_MS);
}

async function flushProfileUpsert() {
  // The chain can start this long after the timer fired (queued behind a slow
  // write); the user may have signed out or switched accounts since.
  if (!window.birdtripAuth || !window.birdtripAuth.user) return;
  // Without a baseline (the profile fetch failed at sign-in), writing the
  // browser cache wholesale could silently overwrite columns another device
  // updated in the meantime. Retry reconciliation instead: it re-fetches
  // the account, merges or hydrates against the fresh state, and queues its
  // own write-back for anything that still differs. (No deadlock with this
  // chain: queueProfileUpsert only appends to it, never awaits it.) Only if
  // the account is still unreachable does the write stay local.
  if (!lastSyncedProfile) {
    await runMergeAndHydrate();
    if (!lastSyncedProfile) reportProfileUpsertFailure();
    return;
  }
  // Send only columns that changed since the last known server state so a
  // stale browser can't overwrite columns another device updated.
  const userIdBeforeCapture = window.birdtripAuth.user.id;
  const dirtyRecordsAtStart = await captureOwnedDirtyRecords();
  if (window.birdtripAuth?.user?.id !== userIdBeforeCapture) return;
  const { full, changed } = changedProfileColumns();
  const reconciledRecordsAtStart = new Map(reconciledDirtyRecords);
  const memoryAtStart = { columns: new Map(memoryDirtyColumns), preferences: new Map(memoryDirtyPreferenceKeys) };
  if (!Object.keys(changed).length) {
    // Local state already matches the account, so a first reconciliation
    // (if one is pending) is complete without a write.
    commitPendingSyncedUser();
    clearProfileDirtyIfIdle(dirtyRecordsAtStart, reconciledRecordsAtStart, memoryAtStart);
    return;
  }
  // The first write for an account with no profiles row is an insert: send
  // every column so the row is created whole (a partial insert would leave
  // the required columns to database defaults the client can't guarantee).
  const patch = { ...(profileRowExists ? changed : full) };
  const userIdAtStart = window.birdtripAuth.user.id;
  const writesPreferences = Object.hasOwn(patch, "preferences");
  const dirtyKeysAtStart = writesPreferences
    ? new Set([...readDirtyPreferenceKeys()].filter((key) => !sharedFieldLocks.has(key))) : new Set();
  let result = null;
  // Retry bounded optimistic conflicts; exhaustion leaves the edit pending.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let writeGuard = null;
    if (writesPreferences) {
      const currentAccount = await window.birdtripAuth.getProfile();
      if (window.birdtripAuth?.user?.id !== userIdAtStart) return;
      if (!currentAccount) break;
      if (!profileRowExists && currentAccount.row_exists === true) {
        // A peer created the row after our missing-row read. Reconcile every
        // column against it instead of reusing the old full insert payload.
        await runMergeAndHydrate();
        return;
      }
      const currentPreferences = normalizeProfileColumns(currentAccount).preferences;
      patch.preferences = { ...currentPreferences };
      for (const key of dirtyKeysAtStart) {
        if (Object.hasOwn(full.preferences, key)) patch.preferences[key] = full.preferences[key];
        else delete patch.preferences[key];
      }
      writeGuard = { expectedPreferences: currentAccount.preferences || {}, insertOnly: currentAccount.row_exists !== true };
    }
    try {
      result = await window.birdtripAuth.upsertProfile(patch, writeGuard);
    } catch { result = null; }
    if (window.birdtripAuth?.user?.id !== userIdAtStart) return;
    if (result?.reason !== "conflict") break;
  }
  // A completed write for the previous user cannot become this account
  // baseline or commit its pending reconciliation marker.
  if (window.birdtripAuth?.user?.id !== userIdAtStart) return;
  if (!result || !result.ok) {
    reportProfileUpsertFailure();
  } else {
    profileRowExists = true;
    // Serialized writes apply in order, so advancing the baseline here always
    // reflects the latest applied write, never a stale overlapping response.
    lastSyncedProfile = { ...lastSyncedProfile, ...patch };
    commitPendingSyncedUser();
    clearProfileDirtyIfIdle(dirtyRecordsAtStart, reconciledRecordsAtStart, memoryAtStart);
  }
}

function reportProfileUpsertFailure() {
  state.warnings = state.warnings.filter((message) => !message.startsWith("Couldn't save to your account"));
  addWarning(latestCacheWriteSucceeded
    ? "Couldn't save to your account - still saved in this browser."
    : "Couldn't save to your account or browser storage. Unsaved edits exist only on this page; reloading will lose them.");
  renderWarnings();
}

// Reentrancy guard: the auth listener can fire repeatedly during sign-in.
let mergeAndHydratePromise = null;
let mergeAndHydrateUserId = null;
let cancelAccountMergeDialog = null;

// Resolves once the current sign-in's merge/hydrate has finished (immediately
// when nobody is signed in). The shared-link auto-run awaits this so a run=1
// search doesn't start before the account life list, targets, and eBird token
// are available.
let accountHydrationReady = Promise.resolve();

// Clears user-specific state from memory and localStorage on sign-out so a
// shared browser doesn't leak the previous user's life list, targets, or
// token to whoever uses the app next. Non-sensitive search preferences
// (map provider, radius, recent days, etc.) survive.
function clearStateOnSignOut() {
  lastSyncedProfile = null;
  profileRowExists = false;
  pendingSyncedUserId = null;
  reconciledDirtyRecords = new Map();
  // Drop any write still debouncing: it belongs to the account that just
  // signed out and would only produce a spurious "couldn't save" warning.
  if (profileUpsertTimer) {
    clearTimeout(profileUpsertTimer);
    profileUpsertTimer = 0;
  }
  // Forget the reconciliation marker: data added anonymously after an explicit
  // sign-out should go through the merge flow on the next sign-in. Any
  // retained-data ownership record goes with it - the data is wiped below.
  retainedDataOwnerId = null;
  try {
    localStorage.removeItem(SYNCED_USER_KEY);
    localStorage.removeItem(RETAINED_OWNER_KEY);
  } catch {
    // Storage unavailable; worst case the next sign-in skips the merge dialog.
  }
  wipeLocalUserData();
}

// Wipes the user-owned data (life list, targets, eBird token) from memory,
// the form, and browser storage. Used by the explicit sign-out handoff and by
// the different-user guard in runMergeAndHydrate. Targets a shared link
// populated stay put: while the sharedFieldLocks lock holds they are the
// displayed trip's data, not the departing account's (buildProfilePatch keeps
// locked fields out of account writes, so they can't leak into a profile
// either), and clearing them would leave already-rendered shared results
// inconsistent with the inputs.
function wipeLocalUserData() {
  if (!sharedFieldLocks.has("targets")) els.targets.value = "";
  els.apiToken.value = "";
  els.rememberToken.checked = false;
  setBirdLists(window.BirdLists.read());
  els.newListName.value = "";
  // Also drop the sessionStorage copy of the token, or reloading this tab
  // would restore the previous user's eBird credential on a shared browser.
  saveSessionApiToken();
  // The dirty flag protected exactly the local data wiped here.
  try {
    wipeDirtyProfileRecords();
  } catch {
    // Storage unavailable; worst case the next sign-in runs the merge flow.
  }
  updateInputSummaries();
  updateSetupStatus();
  // Persist the cleared state to localStorage immediately.
  suppressProfileUpsert = true;
  try { savePreferences({ clearUserData: true }); } finally { suppressProfileUpsert = false; }
}

// The session dropped without the user asking for it (failed token refresh or
// restore). Unlike an explicit sign-out this is not a privacy handoff: keep
// the locally cached life list, targets, and token - they may hold edits that
// never reached the account - and fall back to anonymous mode. Only the sync
// bookkeeping is reset; clearing SYNCED_USER_KEY makes the next sign-in
// reconcile through the merge flow instead of treating the account as
// canonical and wiping those unsynced local edits. The retained data is
// recorded as belonging to the user who lost the session, so a different user
// signing in on this browser can't inherit it (see runMergeAndHydrate).
function handleInvoluntarySessionLoss(lostUserId) {
  lastSyncedProfile = null;
  profileRowExists = false;
  pendingSyncedUserId = null;
  reconciledDirtyRecords = new Map();
  // Drop any write still debouncing: it can't complete without a session.
  if (profileUpsertTimer) {
    clearTimeout(profileUpsertTimer);
    profileUpsertTimer = 0;
  }
  retainedDataOwnerId = lostUserId || null;
  try {
    localStorage.removeItem(SYNCED_USER_KEY);
    if (lostUserId) localStorage.setItem(RETAINED_OWNER_KEY, lostUserId);
  } catch {
    // Storage unavailable; worst case the next sign-in skips the merge dialog,
    // and the in-memory owner still guards this page session.
  }
  addWarning("You were signed out because your session expired. Your data is still in this browser - sign in again to sync it.");
  renderWarnings();
}

const MERGE_OPTIONS_LIST_CONFLICT = [
  { value: "use-account", label: "Use account" },
  { value: "keep-local", label: "Use this browser" },
  { value: "keep-both", label: "Keep both sets of lists" }
];
const MERGE_OPTIONS_SCALAR_CONFLICT = [
  { value: "use-account", label: "Use account" },
  { value: "keep-local", label: "Use this browser" }
];

function runMergeAndHydrate() {
  const userId = window.birdtripAuth?.user?.id;
  if (!userId) return Promise.resolve();
  if (mergeAndHydratePromise) {
    const activeUserId = mergeAndHydrateUserId;
    return mergeAndHydratePromise.catch(() => {}).then(() => {
      if (window.birdtripAuth?.user?.id && window.birdtripAuth.user.id !== activeUserId) {
        return runMergeAndHydrate();
      }
    });
  }
  mergeAndHydrateUserId = userId;
  mergeAndHydratePromise = performMergeAndHydrate().finally(() => {
    mergeAndHydratePromise = null;
    mergeAndHydrateUserId = null;
  });
  return mergeAndHydratePromise;
}

async function performMergeAndHydrate() {
  if (!window.birdtripAuth?.user) return;
  const userIdAtStart = window.birdtripAuth.user.id;
  {
    // Adopt the old shared format once, before reconciliation considers it.
    // New documents write independent keys; a successful reconciliation can
    // retire the adopted legacy state without touching another tab's key.
    try {
      const legacy = localStorage.getItem(PROFILE_DIRTY_KEY);
      if (legacy) {
        markProfileDirty(parseDirtyColumns(legacy));
        if (localStorage.getItem(profileDirtyRecordKey) && localStorage.getItem(PROFILE_DIRTY_KEY) === legacy) {
          localStorage.removeItem(PROFILE_DIRTY_KEY);
        }
      }
    } catch { /* storage unavailable */ }
    // Local data that still belongs to another account must not reach this
    // one. Two records can name that owner: the retained-owner record from
    // an involuntary session loss this page observed, and the sync marker
    // itself when the session was lost while the app was closed (a revoked
    // or expired refresh token: startup then sees no session at all, so no
    // loss handler ran and the marker survived with the owner's cached life
    // list, targets, and eBird token). If someone else signs in on this
    // browser, wipe that data before touching their account: the merge
    // below would otherwise read it as anonymous local state and upload the
    // prior user's data into the new account. The owner returning keeps the
    // data and reconciles as usual; the retained-owner record clears once
    // that reconciliation is confirmed (commitPendingSyncedUser) or on an
    // explicit sign-out.
    let retainedOwner = retainedDataOwnerId;
    let markerOwner = null;
    try {
      if (!retainedOwner) retainedOwner = localStorage.getItem(RETAINED_OWNER_KEY);
      markerOwner = localStorage.getItem(SYNCED_USER_KEY);
    } catch {
      // Storage unavailable; nothing recorded to act on.
    }
    const foreignOwner = (retainedOwner && retainedOwner !== userIdAtStart)
      || (markerOwner && markerOwner !== userIdAtStart);
    if (foreignOwner) {
      wipeLocalUserData();
      retainedDataOwnerId = null;
      retainedOwner = null;
      try {
        localStorage.removeItem(RETAINED_OWNER_KEY);
        localStorage.removeItem(SYNCED_USER_KEY);
      } catch {
        // Storage unavailable; the in-memory owner is already cleared.
      }
    }

    const dirtyRecordsToReconcile = await captureReconciledDirtyRecords();
    if (window.birdtripAuth?.user?.id !== userIdAtStart) return;
    let account = await window.birdtripAuth.getProfile();
    // The user may have signed out (or switched accounts) while we were awaiting.
    if (!window.birdtripAuth.user || window.birdtripAuth.user.id !== userIdAtStart) return;
    if (!account) {
      // A transient failure of this sole startup fetch would otherwise leave
      // stale browser cache in place for the whole session for a user who
      // never mutates anything (the later retry in flushProfileUpsert only
      // runs once a mutation queues a write). Retry once after a short delay
      // before falling back to browser state.
      await new Promise((resolve) => setTimeout(resolve, PROFILE_FETCH_RETRY_DELAY_MS));
      if (!window.birdtripAuth.user || window.birdtripAuth.user.id !== userIdAtStart) return;
      account = await window.birdtripAuth.getProfile();
      if (!window.birdtripAuth.user || window.birdtripAuth.user.id !== userIdAtStart) return;
    }
    if (!account) {
      addWarning("Couldn't load your account data - using browser state for now.");
      renderWarnings();
      return;
    }

    lastSyncedProfile = normalizeProfileColumns(account);
    profileRowExists = account.row_exists === true;

    // The anonymous-data merge only makes sense the first time this browser
    // meets this account. On later sessions (restored session, page reload)
    // the account is canonical: hydrate from it, including cleared fields, so
    // deletions made on another device aren't resurrected from localStorage.
    let markerMatches = false;
    try {
      markerMatches = localStorage.getItem(SYNCED_USER_KEY) === userIdAtStart;
    } catch {
      // Storage unavailable; fall back to the merge flow.
    }
    const dirtyColumns = readDirtyProfileColumns();
    // A recorded dirty column means a queued write was never confirmed (a
    // reload beat the debounce, the upsert failed, or the user edited while
    // this fetch was in flight): the account may be behind this browser, so
    // reconcile through the merge flow instead of hydrating the stale
    // account over the unconfirmed local edits.
    const alreadySynced = markerMatches && dirtyColumns.size === 0;
    if (alreadySynced) {
      const hydrated = hydrateFromAccount(account);
      suppressProfileUpsert = true;
      try { savePreferences(); } finally { suppressProfileUpsert = false; }
      // Await any map-adapter transition the hydration started, so the
      // startup passes (which run after accountHydrationReady) see a settled
      // adapter instead of racing a second transition against this one.
      await hydrated;
      return;
    }

    // Reaching the merge with an ownership tie between the local data and
    // this account (the sync marker, or the retained-data owner when an
    // involuntary session loss removed the marker) means the local state
    // descends from this account's canonical state plus the columns recorded
    // dirty (unconfirmed edits). Those columns keep local: an empty local
    // field is then an intentional clear that must win over the stale
    // account value and be written back - not "never set" data to refill
    // from the account. Columns NOT recorded dirty were never edited here
    // since the last confirmed sync, so the account (possibly updated from
    // another device meanwhile, clears included) is canonical for them -
    // exactly as the alreadySynced hydrate above would have treated them had
    // no column been dirty. They take no part in the local-wins or
    // conflict-dialog branches below: a stale local value must neither be
    // offered as a choice nor written back over the other device's change.
    // Without an ownership tie, use the anonymous first-sign-in rules.
    const ownershipTie = markerMatches || retainedOwner === userIdAtStart;
    const dirtyLocalWins = (column) => ownershipTie && dirtyColumns.has(column);
    const accountCanonical = (column) => ownershipTie && !dirtyColumns.has(column);

    const conflicts = [];
    const decisions = {};

    // life_list
    const remote = window.BirdLists.read(account.life_list);
    const localLLSize = state.birdLists.lists.length;
    const accountLLSize = remote.lists.length;
    const lifeListEqual = stableStringify(state.birdLists) === stableStringify(remote);
    if (accountCanonical("life_list")) {
      decisions.lifeList = "use-account";
    } else if (!localLLSize && !accountLLSize) {
      decisions.lifeList = "noop";
    } else if (!accountLLSize && localLLSize) {
      decisions.lifeList = "keep-local";
    } else if (accountLLSize && !localLLSize) {
      // keep-local under dirtyLocalWins: the empty list is an unconfirmed
      // local clear, and the write-back below propagates it to the account.
      decisions.lifeList = dirtyLocalWins("life_list") ? "keep-local" : "use-account";
    } else if (lifeListEqual) {
      decisions.lifeList = "noop";
    } else {
      conflicts.push({
        key: "lifeList",
        label: `Bird lists (browser: ${localLLSize}, account: ${accountLLSize})`,
        options: MERGE_OPTIONS_LIST_CONFLICT
      });
    }

    // targets (free text)
    const localTargets = (els.targets.value || "").trim();
    const accountTargets = (account.targets || "").trim();
    if (sharedFieldLocks.has("targets")) {
      // The targets on screen came from a shared link: they're the sender's
      // data on display, not this browser's, so they take no part in
      // reconciliation. "Use account" must not replace the shared trip's
      // targets on screen, and "use this browser" must not write the
      // sender's targets into the recipient's account. The account value
      // stays the write baseline (buildProfilePatch carries it through while
      // the lock holds), and the field joins the account normally once the
      // user explicitly edits or adopts it.
      decisions.targets = "noop";
    } else if (accountCanonical("targets")) {
      decisions.targets = "use-account";
    } else if (!localTargets && !accountTargets) {
      decisions.targets = "noop";
    } else if (!accountTargets && localTargets) {
      decisions.targets = "keep-local";
    } else if (accountTargets && !localTargets) {
      decisions.targets = dirtyLocalWins("targets") ? "keep-local" : "use-account";
    } else if (localTargets === accountTargets) {
      decisions.targets = "noop";
    } else {
      conflicts.push({
        key: "targets",
        label: "Target species",
        options: MERGE_OPTIONS_SCALAR_CONFLICT
      });
    }

    // ebird_token
    const localToken = els.rememberToken.checked ? (els.apiToken.value || "") : "";
    const accountToken = account.ebird_token || "";
    if (accountCanonical("ebird_token")) {
      decisions.token = "use-account";
    } else if (!localToken && !accountToken) {
      decisions.token = "noop";
    } else if (!accountToken && localToken) {
      decisions.token = "keep-local";
    } else if (accountToken && !localToken) {
      decisions.token = dirtyLocalWins("ebird_token") ? "keep-local" : "use-account";
    } else if (localToken === accountToken) {
      decisions.token = "noop";
    } else {
      conflicts.push({
        key: "token",
        label: "eBird API token",
        options: MERGE_OPTIONS_SCALAR_CONFLICT
      });
    }

    // Preferences merge silently: account-wins for any non-empty account value,
    // local wins where account is empty. Excludes ACCOUNT_OWNED_FIELDS, which
    // have their own column + explicit conflict handling above. With pending
    // edits, keep only the recorded preference keys and hydrate clean keys
    // from the account so a stale setting cannot overwrite a remote edit.
    if (accountCanonical("preferences")) {
      decisions.preferences = "use-account";
    } else if (dirtyLocalWins("preferences")) {
      decisions.preferences = "merge-dirty";
      decisions.preferenceKeys = readDirtyPreferenceKeys();
    } else {
      decisions.preferences = "merge-silently";
    }

    if (conflicts.length) {
      const choices = await showMergeDialog(conflicts);
      // Re-check user after awaiting modal.
      if (!window.birdtripAuth.user || window.birdtripAuth.user.id !== userIdAtStart) return;
      for (const c of conflicts) {
        decisions[c.key] = choices[c.key] || c.options[0].value;
      }
    }

    const applied = applyMergeDecisions(account, decisions);

    // Don't persist the reconciliation marker yet: it becomes durable only
    // after the write-back below confirms the account holds the merged state.
    pendingSyncedUserId = userIdAtStart;
    reconciledDirtyRecords = dirtyRecordsToReconcile;
    // Persist ownership before attempting the first write-back. A failed
    // write must not erase the meaning of subsequent dirty local clears on
    // reload; a different account must also never inherit this cached data.
    retainedDataOwnerId = userIdAtStart;
    try { localStorage.setItem(RETAINED_OWNER_KEY, userIdAtStart); } catch { /* in-memory ownership remains */ }
    suppressProfileUpsert = true;
    try { savePreferences(); } finally { suppressProfileUpsert = false; }
    // Write the merged state back to the account (covers keep-local and union cases).
    queueProfileUpsert();
    // Same as the hydrate branch: keep any adapter transition the merge
    // started inside accountHydrationReady.
    await applied;
  }
}

function applyMergeDecisions(account, decisions) {
  // "use-account" applies the account column canonically, clears included:
  // for a clean column under an ownership tie an empty account value is a
  // deletion made on another device and must empty the local copy too.
  // life_list
  if (decisions.lifeList === "use-account") {
    hydrateLifeListFromAccount(account);
  } else if (decisions.lifeList === "keep-both") {
    setBirdLists(window.BirdLists.combine(state.birdLists, window.BirdLists.read(account.life_list), createTripId));
  }
  // "keep-local" / "Use this browser" / "noop": leave local state alone.

  // targets
  if (decisions.targets === "use-account") {
    hydrateTargetsFromAccount(account);
  }

  // token
  if (decisions.token === "use-account") {
    hydrateTokenFromAccount(account);
  }

  // preferences: silent account-wins per non-empty field, skipping any field
  // that has its own column + explicit conflict handling. "merge-dirty"
  // preserves only settings with matching pending mutations;
  // "use-account" (clean column under an ownership tie) hydrates them
  // canonically, clears included.
  const transitions = [];
  if (decisions.preferences === "merge-dirty") {
    const cleanPreferences = Object.fromEntries(Object.entries(account.preferences || {})
      .filter(([key]) => !decisions.preferenceKeys.has(key)));
    transitions.push(hydratePreferencesFromAccount({ ...account, preferences: cleanPreferences }));
  } else if (decisions.preferences === "use-account") {
    transitions.push(hydratePreferencesFromAccount(account));
  } else if (decisions.preferences === "merge-silently"
      && account.preferences && typeof account.preferences === "object") {
    for (const field of ACCOUNT_PREF_FIELDS) {
      if (ACCOUNT_OWNED_FIELDS.has(field)) continue;
      const value = account.preferences[field];
      if (typeof value === "string" && value.length) {
        const transition = applyPreferenceField(field, value);
        if (transition) transitions.push(transition);
      }
    }
  }

  updateInputSummaries();
  // As in hydrateFromAccount: the caller awaits any map-adapter swap so it
  // finishes inside accountHydrationReady.
  return Promise.all(transitions);
}

function showMergeDialog(conflicts) {
  return new Promise((resolve) => {
    const modal = document.querySelector("#authMergeModal");
    const list = document.querySelector("#authMergeList");
    const confirm = document.querySelector("#authMergeConfirm");
    if (!modal || !list || !confirm) {
      resolve({});
      return;
    }
    list.innerHTML = "";
    const choices = {};
    for (const c of conflicts) {
      const li = document.createElement("li");
      const label = document.createElement("label");
      label.textContent = c.label;
      const select = document.createElement("select");
      for (const opt of c.options) {
        const o = document.createElement("option");
        o.value = opt.value;
        o.textContent = opt.label;
        select.appendChild(o);
      }
      select.addEventListener("change", () => { choices[c.key] = select.value; });
      choices[c.key] = c.options[0].value;
      li.appendChild(label);
      li.appendChild(select);
      list.appendChild(li);
    }
    modal.hidden = false;
    const onConfirm = () => {
      confirm.removeEventListener("click", onConfirm);
      document.removeEventListener("keydown", onKey);
      modal.hidden = true;
      cancelAccountMergeDialog = null;
      resolve(choices);
    };
    const onKey = (e) => {
      if (e.key === "Escape") onConfirm();
    };
    cancelAccountMergeDialog = onConfirm;
    confirm.addEventListener("click", onConfirm);
    document.addEventListener("keydown", onKey);
  });
}

// Applies the account as the canonical source of truth, including clears:
// An empty account field here empties the local one.
// The per-column helpers below are also what applyMergeDecisions uses for a
// "use-account" decision, so a single column can be hydrated the same way.
function hydrateFromAccount(account) {
  hydrateLifeListFromAccount(account);
  hydrateTargetsFromAccount(account);
  hydrateTokenFromAccount(account);
  const transitions = hydratePreferencesFromAccount(account);
  updateInputSummaries();
  // The map-adapter swap (if the provider changed) outlives this call; the
  // caller awaits it so accountHydrationReady covers the whole transition.
  return transitions;
}

function hydrateLifeListFromAccount(account) {
  setBirdLists(window.BirdLists.read(account.life_list));
}

function hydrateTargetsFromAccount(account) {
  if (!sharedFieldLocks.has("targets")) {
    els.targets.value = typeof account.targets === "string" ? account.targets : "";
  }
}

function hydrateTokenFromAccount(account) {
  if (typeof account.ebird_token === "string" && account.ebird_token.length) {
    els.apiToken.value = account.ebird_token;
    els.rememberToken.checked = true;
  } else if (els.rememberToken.checked) {
    // The local token claimed account persistence but the account no longer
    // has one (cleared elsewhere) - drop it. A session-only token
    // (rememberToken unchecked) was never account state, so it survives.
    els.apiToken.value = "";
    els.rememberToken.checked = false;
    // Also drop the sessionStorage copy: with rememberToken now unchecked,
    // restorePreferences() would otherwise resurrect the deleted credential
    // from sessionStorage on the next reload of this tab.
    saveSessionApiToken();
  }
  updateSetupStatus();
}

// Preferences are canonical here too, including clears: a key present with
// an empty string is a value the user cleared on another device, so apply
// it (otherwise this browser's stale cache survives and the next save
// writes the deleted value back). An absent key means the account never
// stored the field, so the local value stands. applyPreferenceField still
// skips shared-link-locked fields. Resolves once any map-adapter swap the
// provider preference started has finished.
function hydratePreferencesFromAccount(account) {
  const prefs = (account.preferences && typeof account.preferences === "object")
    ? account.preferences : {};
  const transitions = [];
  for (const field of ACCOUNT_PREF_FIELDS) {
    if (ACCOUNT_OWNED_FIELDS.has(field)) continue;
    if (!Object.prototype.hasOwnProperty.call(prefs, field)) continue;
    const value = prefs[field];
    if (typeof value !== "string") continue;
    // The provider select always holds a concrete value; an empty string
    // would be malformed data, not a clear.
    if (!value.length && field === "mapProvider") continue;
    const transition = applyPreferenceField(field, value);
    if (transition) transitions.push(transition);
  }
  return Promise.all(transitions);
}

// Map provider applied from the account during hydration/merge. The startup
// map passes captured their preferred provider before hydration ran, so they
// consult this to avoid resetting the account preference back to the
// pre-hydration value (see initializeStartupMap / reapplyStartupProvider).
let accountMapProvider = null;

// mapProvider owns real state (state.provider + the map adapter) through
// setMapProvider(); assigning the <select> directly would leave searches on
// the old provider while autocomplete and links use the new one. The select
// and state.provider update synchronously; the adapter swap finishes async
// and is RETURNED so hydration can fold it into accountHydrationReady. If
// hydration resolved while the swap was still loading the Google script, the
// startup map pass would see a null adapter mid-transition and start a
// second overlapping transition to the same provider - two adapters, the
// first never destroyed.
function applyPreferenceField(field, value) {
  // Explicit shared-link fields outrank hydrated account defaults.
  if (sharedFieldLocks.has(field)) return null;
  if (field === "mapProvider") {
    accountMapProvider = value;
    return setMapProvider(value, { persist: false }).catch((err) => {
      console.warn("Applying account map provider failed:", err && err.message);
    });
  }
  els[field].value = value;
  return null;
}

// localStorage access itself throws when the browser blocks site storage, so
// the recovery path for a corrupt entry must not assume it can remove it.
function removeLocalStorageItem(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage unavailable; nothing to clean up.
  }
}

function setSearchMode(mode, options = {}) {
  const { persist = true } = options;
  if (persist) unlockSharedField("searchMode");
  const previousMode = state.mode;
  // Capture the share marker now: clearResults() below may call
  // clearSharedUrl(), after which the end-of-function refresh would see
  // neither a slug nor bt=1 and skip serializing the new mode.
  const hadSharedUrl = new URLSearchParams(window.location.search).get("bt") === SHARE_URL_VERSION
    || Boolean(sharedTripSlugFromLocation());
  state.mode = normalizeMode(mode);
  const isArea = state.mode === "area";
  const isFinder = state.mode === "find";
  const isSpecies = usesSpecies(state.mode);
  const isAreaLike = isArea || isSpecies;
  els.form.dataset.mode = state.mode;

  els.modeButtons.forEach((button) => {
    const isActive = button.dataset.mode === state.mode;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });

  document.body.classList.toggle("finding-bird", isFinder);
  if (previousMode !== state.mode) state.mapAdapter?.resize?.();
  els.visitFields.hidden = !isFinder;
  for (const field of VISIT_FIELDS) els[field].required = isFinder;
  if (isFinder && !els.visitDate.value) els.visitDate.value = defaultVisitDate();
  els.speciesQuery.required = isFinder;
  els.speciesHint.textContent = isFinder
    ? "Compare places to see one bird during your outing."
    : "Pick a species to map every recent sighting in the area.";
  els.locationGroupTitle.textContent = isFinder ? "Find this bird" : isSpecies ? "Species" : isArea ? "Area" : "Route";
  els.originLabelText.textContent = isFinder ? "Starting point" : isAreaLike ? "Location" : "Origin";
  els.origin.placeholder = isAreaLike ? "City, park, hotel, or address" : "";
  els.speciesField.hidden = !isSpecies;
  els.destinationField.hidden = isAreaLike;
  els.destination.required = !isAreaLike;
  els.maxDetourField.hidden = state.mode !== "route";
  els.skipMilesField.hidden = isAreaLike;
  els.balanceField.hidden = isSpecies;
  document.querySelector("#comparisonListGroup").hidden = isSpecies;
  syncBalanceControls();
  els.maxDetour.disabled = isAreaLike;
  els.skipMiles.disabled = isAreaLike;
  els.maxStops.disabled = isFinder;
  els.departTimeField.hidden = state.mode !== "route";
  els.departTime.disabled = isAreaLike;
  els.radiusKmLabel.textContent = isSpecies ? "Search radius" : isArea ? "Area radius" : "Corridor radius";
  els.submitLabel.textContent = isFinder ? "Find this bird" : isSpecies ? "Map Sightings" : isArea ? "Search Area" : "Find Stops";
  els.routeDistanceLabel.textContent = isSpecies ? "Search Radius" : isArea ? "Area Radius" : "Route Miles";
  els.maxAddedLabel.textContent = isSpecies ? "Species Mode" : isArea ? "Area Mode" : "Added Time Budget";
  els.mapAreaLegend.textContent = isAreaLike ? "Search area" : "Route corridor";
  els.sampleButton.title = isFinder ? "Try Snowy Plover in San Diego tomorrow" : isSpecies ? "Use sample species search" : isArea ? "Use sample area" : "Use sample route";
  els.resultsTitle.textContent = isFinder ? "Where to look" : isSpecies ? "Recent Sightings" : "Ranked Stops";
  els.comparisonPanel.hidden = state.comparisonIds.length === 0;
  updateMapLegend();
  if (els.progressTitle.textContent === "Ready") {
    if (isFinder) {
      els.progressMessage.textContent = "Choose a species and a time window for a round trip.";
    } else if (isSpecies) {
      els.progressMessage.textContent = "Pick a species and a location, then map every recent sighting.";
    } else if (isArea) {
      els.progressMessage.textContent = "Enter a city, park, or lodging location and run a search.";
    }
  }

  clearFieldErrors();
  if (persist && previousMode !== state.mode
      && (state.params || state.route || state.areaCenter || state.results.length || state.sightings.length)) {
    clearResults();
  }
  if (isFinder && !state.params) {
    els.resultContext.textContent = "Compare recent reports, travel times and viewing conditions.";
    renderEmptyResults("binoculars", "Choose a species and a time window to plan your outing.");
  } else if (previousMode === "find" && !state.params) {
    els.resultContext.textContent = "Run a search to see results.";
    renderEmptyResults("binoculars", "Results will appear here after the first search.");
  }
  updateInputSummaries();
  renderInsights();
  if (persist) savePreferences();
  if (persist && hadSharedUrl) updateSharedUrlFromCurrentInputs({ autoRun: Boolean(state.params) });
  if (window.lucide) window.lucide.createIcons();
}

function readSavedTrips() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SAVED_TRIPS_KEY) || "{}");
    const trips = Array.isArray(parsed.trips) ? parsed.trips : [];
    return trips
      .filter((trip) => trip && typeof trip.id === "string" && typeof trip.name === "string")
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  } catch {
    removeLocalStorageItem(SAVED_TRIPS_KEY);
    return [];
  }
}

function writeSavedTrips(trips = state.savedTrips) {
  localStorage.setItem(SAVED_TRIPS_KEY, JSON.stringify({
    version: 1,
    trips
  }));
}

function renderSavedTrips(selectedId = els.savedTripSelect.value) {
  const trips = state.savedTrips;
  els.savedTripSelect.innerHTML = "";

  if (!trips.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No saved trips";
    els.savedTripSelect.appendChild(option);
  } else {
    for (const trip of trips) {
      const option = document.createElement("option");
      option.value = trip.id;
      option.textContent = tripOptionLabel(trip);
      els.savedTripSelect.appendChild(option);
    }
  }

  els.savedTripSelect.value = trips.some((trip) => trip.id === selectedId) ? selectedId : (trips[0]?.id || "");
  updateSavedTripControls();
}

function tripOptionLabel(trip) {
  const date = trip.updatedAt ? new Date(trip.updatedAt) : null;
  const stamp = date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
    : "";
  return stamp ? `${trip.name} - ${stamp}` : trip.name;
}

function updateSavedTripControls(message) {
  const hasTrip = Boolean(els.savedTripSelect.value);
  els.loadTripButton.disabled = !hasTrip;
  els.deleteTripButton.disabled = !hasTrip;
  if (message) els.savedTripsStatus.textContent = message;
}

function handleSavedTripSelection() {
  const trip = currentSavedTrip();
  if (trip) {
    els.tripName.value = trip.name;
    // The selected name belongs to that trip's route, not the one on screen;
    // unbind it so the next search renames the field instead of keeping a
    // name that Save would match to (and overwrite) the selected trip.
    state.tripNameRoute = "";
    state.tripNameEdited = false;
    updateSavedTripControls(`${trip.name} is selected.`);
  } else {
    updateSavedTripControls("Trips stay in this browser.");
  }
}

function currentSavedTrip() {
  return state.savedTrips.find((trip) => trip.id === els.savedTripSelect.value) || null;
}

function syncTripNameToRoute() {
  // Keep a name the user typed for this search, and a saved trip's name while
  // it still describes the same route; otherwise name the trip after the new
  // route. Saving matches trips by name, so a stale name would overwrite the
  // previous route's saved trip.
  const keepName = els.tripName.value.trim()
    && (state.tripNameEdited || state.tripNameRoute === state.routeName);
  if (!keepName) els.tripName.value = state.routeName;
  bindTripNameToRoute();
}

function bindTripNameToRoute() {
  state.tripNameRoute = state.routeName;
  state.tripNameEdited = false;
}

function saveCurrentTrip() {
  const name = cleanTripName(els.tripName.value || state.routeName || `${els.origin.value.trim()} to ${els.destination.value.trim()}`);
  if (!name) {
    updateSavedTripControls("Add a name before saving.");
    els.tripName.focus();
    return;
  }

  renderReport();
  const matchingTrip = state.savedTrips.find((trip) => trip.name.toLowerCase() === name.toLowerCase());
  const id = matchingTrip?.id || createTripId();
  const trip = {
    id,
    name,
    updatedAt: new Date().toISOString(),
    settings: readTripSettings(),
    state: serializeTripState()
  };

  const nextSavedTrips = [
    trip,
    ...state.savedTrips.filter((item) => item.id !== id)
  ].sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));

  try {
    writeSavedTrips(nextSavedTrips);
  } catch (error) {
    updateSavedTripControls("Could not save trip; local storage is full.");
    console.error(error);
    return;
  }

  state.savedTrips = nextSavedTrips;
  els.tripName.value = name;
  bindTripNameToRoute();
  renderSavedTrips(id);
  updateSavedTripControls(`Saved ${name} locally.`);
}

async function loadSelectedTrip() {
  const trip = currentSavedTrip();
  if (!trip) return;
  abandonCurrentLocationLookup({ clearMarker: true });

  try {
    const settings = {
      ...(trip.settings || {}),
      searchMode: trip.settings?.searchMode || trip.state?.params?.mode || state.mode
    };
    // Loading their own saved trip replaces any shared-link values with the
    // user's explicit choice, so the loaded values persist normally.
    unlockAllSharedFields();
    applyTripSettings(settings);
    updateSetupStatus();
    updateInputSummaries();
    clearFieldErrors();
    clearWarning();
    await setMapProvider(settings.mapProvider || state.provider, { persist: false, preserveData: false });
    restoreTripState(trip);
    // Loading a saved trip replaces every shareable input programmatically,
    // so any share URL in the address bar no longer matches — rebuild it
    // only after restoreTripState has set the trip's pins, or the rebuilt URL
    // would serialize the previous trip's pinnedIds. Like runSearch, write the
    // URL even from a bare "/", and clear a stale one for a settings-only trip.
    state.searchUrl = state.params ? buildShareUrl({ autoRun: true }) : null;
    if (state.searchUrl) {
      replaceHistoryUrl(state.searchUrl);
    } else {
      clearSharedUrl();
    }
    savePreferences();
    els.tripName.value = trip.name;
    bindTripNameToRoute();
    renderSavedTrips(trip.id);
    updateSavedTripControls(`Loaded ${trip.name}.`);
    setStatus("Trip loaded", `${trip.name} restored from this browser.`);
  } catch (error) {
    console.error(error);
    updateSavedTripControls(`Could not load ${trip.name}.`);
    setStatus("Load failed", error.message || "Saved trip could not be restored.");
  }
}

function deleteSelectedTrip() {
  const trip = currentSavedTrip();
  if (!trip) return;
  if (!window.confirm(`Delete "${trip.name}" from saved trips?`)) return;
  const nextSavedTrips = state.savedTrips.filter((item) => item.id !== trip.id);
  try {
    writeSavedTrips(nextSavedTrips);
  } catch (error) {
    updateSavedTripControls("Could not delete trip; local storage could not be updated.");
    console.error(error);
    return;
  }
  state.savedTrips = nextSavedTrips;
  renderSavedTrips();
  updateSavedTripControls(`Deleted ${trip.name}.`);
}

function readTripSettings() {
  if (isObjectRecord(state.params)) {
    return {
      origin: typeof state.params.origin === "string" ? state.params.origin : els.origin.value,
      destination: typeof state.params.destination === "string" ? state.params.destination : els.destination.value,
      mapProvider: typeof state.params.mapProvider === "string" ? state.params.mapProvider : state.provider,
      maxDetour: Number.isFinite(state.params.maxDetour) ? String(state.params.maxDetour) : els.maxDetour.value,
      ...(state.params.mode === "route" ? { skipMiles: String(state.params.skipMiles ?? 0) } : {}),
      recentDays: Number.isFinite(state.params.recentDays) ? String(state.params.recentDays) : els.recentDays.value,
      radiusKm: Number.isFinite(state.params.radiusKm) ? String(state.params.radiusKm) : els.radiusKm.value,
      maxStops: Number.isFinite(state.params.maxStops) ? String(state.params.maxStops) : els.maxStops.value,
      departTime: typeof state.params.departTime === "string" ? state.params.departTime : els.departTime.value,
      targets: typeof state.params.targetsText === "string"
        ? state.params.targetsText
        : Array.isArray(state.params.targets) ? state.params.targets.join("\n") : els.targets.value,
      speciesQuery: typeof state.params.speciesQuery === "string" ? state.params.speciesQuery : els.speciesQuery.value,
      ...(state.params.mode === "find" ? Object.fromEntries(VISIT_FIELDS.map((field) => [field, state.params[field]])) : {}),
      searchMode: typeof state.params.mode === "string" ? state.params.mode : state.mode,
      balance: String(state.balance)
    };
  }

  const settings = visitSettings();
  for (const field of PREF_FIELDS) settings[field] = els[field].value;
  settings.searchMode = state.mode;
  settings.mapProvider = state.provider;
  settings.balance = String(state.balance);
  return settings;
}

function applyTripSettings(settings) {
  for (const field of [...PREF_FIELDS, ...VISIT_FIELDS]) {
    if (typeof settings[field] === "string" && els[field]) els[field].value = settings[field];
  }
  // Clear missing route settings so older trips never inherit a new cutoff or departure time.
  if (typeof settings.departTime !== "string") els.departTime.value = "";
  if (settings.searchMode === "route") els.skipMiles.value = String(cleanSkipMiles(settings.skipMiles));
  if (typeof settings.searchMode === "string") {
    setSearchMode(settings.searchMode, { persist: false });
  }
  // Trips saved before the balance control existed restore at the default.
  setBalance(settings.balance !== undefined ? Number(settings.balance) : DEFAULT_BALANCE, { skipRerank: true });
  updateInputSummaries();
}

function serializeTripState() {
  // The selected stop can be an out-of-rank pool candidate (unpinned, outside
  // the truncated visible results). Persist it alongside the results so
  // restoring the trip can rebuild its detail panel and marker instead of
  // silently clearing the selection.
  const selectedCandidate = state.selectedId ? candidateById(state.selectedId) : null;
  const selectedOutOfRank = selectedCandidate
    && !state.results.some((item) => item.id === selectedCandidate.id);
  return {
    routeName: state.routeName,
    route: state.route,
    results: state.results.map(serializeCandidate),
    selectedId: state.selectedId,
    selectedStop: selectedOutOfRank ? serializeCandidate(selectedCandidate) : null,
    warnings: state.warnings,
    params: state.params ? { ...state.params, token: "" } : null,
    origin: state.origin,
    destination: state.destination,
    areaCenter: state.areaCenter,
    species: state.species,
    sightings: state.sightings,
    sightingLocations: state.sightingLocations,
    selectedSightingId: state.selectedSightingId
  };
}

function serializeCandidate(candidate) {
  const evidence = isObjectRecord(candidate.evidence)
    ? {
        ...candidate.evidence,
        recent: isObjectRecord(candidate.evidence.recent)
          ? { ...candidate.evidence.recent, observations: undefined }
          : candidate.evidence.recent
      }
    : candidate.evidence;
  return {
    id: candidate.id,
    locId: candidate.locId,
    name: candidate.name,
    lat: candidate.lat,
    lng: candidate.lng,
    countryCode: candidate.countryCode,
    observations: candidate.observations,
    notable: candidate.notable,
    liferSpecies: candidate.liferSpecies,
    nearestSample: candidate.nearestSample,
    routeDistanceKm: candidate.routeDistanceKm,
    routeProgress: candidate.routeProgress,
    targetMatches: candidate.targetMatches,
    viaRoute: candidate.viaRoute,
    addedMinutes: candidate.addedMinutes,
    addedMiles: candidate.addedMiles,
    allTimeSpeciesCount: candidate.allTimeSpeciesCount,
    latestObservationDate: candidate.latestObservationDate,
    activityPrior: candidate.activityPrior,
    activityObserved: candidate.activityObserved,
    discoverySources: candidate.discoverySources,
    evidence,
    checklists: candidate.checklists,
    scoreParts: candidate.scoreParts,
    scoreMaxima: candidate.scoreMaxima,
    scoringVersion: candidate.scoringVersion,
    enabledScoreParts: candidate.enabledScoreParts,
    scoredWithLifeList: candidate.scoredWithLifeList,
    siteQuality: candidate.siteQuality,
    birdPoints: candidate.birdPoints,
    birdMax: candidate.birdMax,
    score: candidate.score
  };
}

function restoreTripState(trip) {
  const savedState = trip.state || {};
  state.routeName = savedState.routeName || "";
  state.route = savedState.route || null;
  const savedResults = Array.isArray(savedState.results)
    ? savedState.results.filter(isObjectRecord)
    : [];
  // Trips saved before routeProgress was serialized restore without it, which
  // would hide arrival timing and drive-order sorting until a fresh search.
  // Rebuild the missing metrics from the saved route geometry.
  if (state.route?.geometry?.coordinates) {
    ranking.backfillRouteMetrics(savedResults, state.route.geometry.coordinates);
  }
  state.results = savedResults.map(hydrateCandidate);
  // Saved trips serialize only the truncated visible results, not the full
  // candidate pool, so re-ranking a restored trip would silently produce wrong
  // orderings — lock the balance control and keep the saved order. Display
  // scores are recomputed from scoreParts at the stored balance (already
  // applied by applyTripSettings) so they sit on the 0-100 scale.
  // Keep the unfiltered saved order so toggling a list is reversible.
  state.candidatePool = state.results;
  state.balanceLocked = true;
  applyBalance(state.results);
  state.selectedId = savedState.selectedId || null;
  // Rehydrate a selected stop saved from outside the visible results so the
  // restore path routes it through the same out-of-rank handling as the live
  // UI (candidateById fallback -> detail panel + unranked marker).
  state.restoredSelectedStop = isObjectRecord(savedState.selectedStop)
    && savedState.selectedStop.id
    && savedState.selectedStop.id === state.selectedId
    && !state.results.some((item) => item.id === state.selectedId)
    ? hydrateCandidate(savedState.selectedStop)
    : null;
  if (state.restoredSelectedStop) applyBalance([state.restoredSelectedStop]);
  state.warnings = Array.isArray(savedState.warnings) ? savedState.warnings : [];
  state.params = isObjectRecord(savedState.params)
    ? { ...savedState.params, mapProvider: state.provider, token: els.apiToken.value.trim() }
    : null;
  state.origin = savedState.origin || state.route?.origin || null;
  state.destination = savedState.destination || state.route?.destination || null;
  state.areaCenter = savedState.areaCenter || null;
  state.species = isObjectRecord(savedState.species) ? savedState.species : null;
  state.sightings = Array.isArray(savedState.sightings) ? savedState.sightings.filter(isObjectRecord) : [];
  state.sightingLocations = Array.isArray(savedState.sightingLocations)
    ? savedState.sightingLocations.filter(isObjectRecord)
    : [];
  state.selectedSightingId = savedState.selectedSightingId || null;
  state.comparisonIds = [];
  state.pinnedIds = [];
  state.pendingPinnedIds = [];
  state.itinerary = null;
  state.itineraryRequestId += 1;

  state.currentLocation = null;
  if (state.mapAdapter) state.mapAdapter.clear();
  els.detailsPanel.hidden = true;
  els.report.innerHTML = "";

  if (state.route?.geometry?.coordinates) {
    renderRoute(state.route.geometry.coordinates);
    updateRouteSummary(state.route);
  } else if (state.areaCenter) {
    renderArea(state.areaCenter, Number(state.params?.radiusKm || els.radiusKm.value || 25));
    updateAreaSummary(Number(state.params?.radiusKm || els.radiusKm.value || 25));
  } else {
    els.routeDistance.textContent = "-";
  }

  if (state.params?.mode === "species" || (state.params?.mode === "find" && state.params.findSummary)) {
    if (els.speciesQuery) els.speciesQuery.value = state.species?.comName || state.params.speciesQuery || els.speciesQuery.value;
    renderSightings(state.species, state.areaCenter, state.params);
  } else if (state.candidatePool.length) {
    applyLifeListToCurrentResults();
    renderResults();
    renderMarkers();
  } else {
    renderEmptyResults("binoculars", state.route ? "Route restored. Run a search to refresh birding stops." : "Saved settings restored. Run a search to build this trip.");
    els.candidateCount.textContent = "-";
    els.hotspotCount.textContent = "-";
    els.notableCount.textContent = "-";
    els.liferCount.textContent = state.lifeList.species.size ? "0" : "-";
    els.resultContext.textContent = state.routeName ? `${state.routeName}; no saved stops.` : "No route searched yet.";
  }

  renderRouteTradeoff();
  renderComparison();
  renderItineraryBuilder();
  renderWarnings();
  renderReport();
  renderInsights();
  loadWeatherAlerts();
  restoreSelectedStop();
  if (window.lucide) window.lucide.createIcons();
}

function hydrateCandidate(candidate) {
  const observations = Array.isArray(candidate.observations)
    ? candidate.observations.filter(isObjectRecord)
    : [];
  const notable = Array.isArray(candidate.notable)
    ? candidate.notable.filter(isObjectRecord)
    : [];
  const species = new Map();
  const seen = new Set();

  for (const obs of observations) {
    const speciesKey = normalizeName(obs.comName || obs.sciName || "Unknown species");
    if (speciesKey && !species.has(speciesKey)) species.set(speciesKey, obs);
    const obsKey = obs.subId && obs.speciesCode
      ? `${obs.subId}|${obs.speciesCode}`
      : `${speciesKey}|${obs.obsDt || ""}|${obs.howMany ?? ""}`;
    seen.add(obsKey);
  }

  const scoreParts = candidate.scoreParts || {
    species: 0,
    activity: 0,
    notable: 0,
    targets: 0,
    practicality: 0
  };
  // Left undefined for trips saved before this was recorded, so display code
  // can tell "scored without a life list" apart from "we don't know".
  const scoredWithLifeList = typeof candidate.scoredWithLifeList === "boolean"
    ? candidate.scoredWithLifeList
    : undefined;
  const savedScoringVersion = Number.isFinite(candidate.scoringVersion) ? candidate.scoringVersion : 1;
  // Balance-input rebuilds depend on which scoring model produced the saved
  // parts: v2 saves carry {current, stable, personal}; v1 saves carry
  // {species, activity, notable, targets, lifers}.
  const savedIsV2 = savedScoringVersion >= 2;
  const siteRaw = savedIsV2
    ? (Number(scoreParts.current) || 0) + (Number(scoreParts.stable) || 0)
    : (Number(scoreParts.species) || 0) + (Number(scoreParts.activity) || 0) + (Number(scoreParts.notable) || 0);
  const siteRawMax = savedIsV2 ? 45 : 80;
  const savedPersonalEnabled = Array.isArray(candidate.enabledScoreParts) && candidate.enabledScoreParts.includes("personal");

  const evidence = isObjectRecord(candidate.evidence)
    ? {
        ...candidate.evidence,
        recent: isObjectRecord(candidate.evidence.recent)
          ? {
              ...candidate.evidence.recent,
              observations: Array.isArray(candidate.evidence.recent.observations)
                ? candidate.evidence.recent.observations.filter(isObjectRecord)
                : observations
            }
          : { status: "legacy", observations }
      }
    : {
        recent: { status: "legacy", observations },
        seasonal: { status: "unavailable" },
        notableNearby: { status: "legacy", observations: notable }
      };

  return {
    ...candidate,
    observations,
    notable,
    seen,
    species,
    targetMatches: Array.isArray(candidate.targetMatches) ? candidate.targetMatches : [],
    liferSpecies: Array.isArray(candidate.liferSpecies)
      ? candidate.liferSpecies.filter(isObjectRecord)
      : [],
    routeDistanceKm: Number.isFinite(candidate.routeDistanceKm) ? candidate.routeDistanceKm : 0,
    checklists: cleanChecklistVisits(candidate.checklists),
    scoreParts,
    scoreMaxima: isObjectRecord(candidate.scoreMaxima) ? candidate.scoreMaxima : undefined,
    scoredWithLifeList,
    // Rebuild balance inputs from scoreParts for trips saved before these
    // fields existed; saves that carried them win via the fallbacks.
    siteQuality: Number.isFinite(candidate.siteQuality)
      ? candidate.siteQuality
      : Math.round(siteRaw / siteRawMax * 100),
    birdPoints: Number.isFinite(candidate.birdPoints)
      ? candidate.birdPoints
      : savedIsV2
        ? siteRaw + (Number(scoreParts.personal) || 0)
        : siteRaw + (Number(scoreParts.targets) || 0) + (Number(scoreParts.lifers) || 0),
    birdMax: Number.isFinite(candidate.birdMax)
      ? candidate.birdMax
      : savedIsV2
        ? (savedPersonalEnabled ? 60 : 45)
        : ((scoredWithLifeList ?? (Number(scoreParts.lifers) || 0) > 0) ? 113 : 95),
    scoringVersion: Number.isFinite(candidate.scoringVersion) ? candidate.scoringVersion : 1,
    enabledScoreParts: Array.isArray(candidate.enabledScoreParts) ? candidate.enabledScoreParts : [],
    evidence,
    score: Number.isFinite(candidate.score) ? candidate.score : 0
  };
}

function isObjectRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function restoreSelectedStop() {
  if (!state.selectedId) return;
  // Resolve through candidateById so a restored out-of-rank selected stop
  // (kept in state.restoredSelectedStop) reopens like any other selection.
  const candidate = candidateById(state.selectedId);
  if (!candidate) {
    state.selectedId = null;
    return;
  }
  renderDetails(candidate);
  els.detailsPanel.hidden = false;
  updateSelectedCard();
  renderMarkers();
}

function renderEmptyResults(icon, message) {
  els.orderToggle.hidden = true;
  els.resultsList.className = "results-list empty";
  els.resultsList.innerHTML = `<div class="empty-state"><i data-lucide="${icon}"></i><p>${escapeHtml(message)}</p></div>`;
}

function cleanTripName(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 80);
}

function createTripId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `trip-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function loadAppConfig() {
  try {
    const config = await apiJson("/api/config");
    const ebirdServerConfigured = Boolean(config.ebirdConfigured || config.ebird?.serverConfigured);
    state.ebirdAccessIssue = null;
    state.config = {
      ...state.config,
      ...config,
      ebirdConfigured: ebirdServerConfigured,
      providers: {
        ...state.config.providers,
        ...(config.providers || {})
      },
      ebird: {
        ...state.config.ebird,
        ...(config.ebird || {}),
        serverConfigured: ebirdServerConfigured
      }
    };
  } catch (error) {
    state.config = {
      ...state.config,
      ebirdConfigured: false,
      ebird: {
        ...state.config.ebird,
        serverConfigured: false
      }
    };
    addWarning(`Map service setup could not be checked: ${error.message}`);
    renderWarnings();
  }
  setupProviderControl();
  updateSetupStatus();
  if (window.birdtripAuth && typeof window.birdtripAuth.init === "function") {
    try {
      await window.birdtripAuth.init(state.config);
    } catch (err) {
      console.warn("Auth init failed:", err && err.message);
    }
    if (typeof window.birdtripAuth.onChange === "function") {
      // Start from null: onChange fires immediately with the current user, so a
      // session restored during init() (before this listener existed) still
      // triggers the initial merge/hydrate for returning signed-in users.
      let previousUserId = null;
      window.birdtripAuth.onChange((user) => {
        const nextUserId = user ? user.id : null;
        if (nextUserId === previousUserId) return;
        const priorUserId = previousUserId;
        const wasSignedIn = Boolean(priorUserId);
        const isSignedIn = Boolean(nextUserId);
        previousUserId = nextUserId;
        // A modal for the previous account must not block the new account.
        cancelAccountMergeDialog?.();
        if (isSignedIn) {
          // Clear the previous account immediately, even while its fetch is
          // pending. The queued hydrate fills only the current user's data.
          if (wasSignedIn) clearStateOnSignOut();
          // onChange fires synchronously with a restored session while
          // loadAppConfig() is still awaited, so this promise is in place
          // before waitForAppConfig() releases the startup auto-run.
          accountHydrationReady = runMergeAndHydrate().catch((err) => {
            console.warn("Account hydration failed:", err && err.message);
          });
        } else if (wasSignedIn) {
          // Only a user-requested sign-out is a privacy handoff that wipes
          // local data. A null session from a failed token refresh/restore
          // must not erase the cached life list, targets, and token (which
          // may hold unsynced edits). auth.js sets explicitSignOut both for
          // a sign-out clicked in this tab and for one broadcast from another
          // tab (via its localStorage marker), so every open tab wipes.
          const explicit = Boolean(window.birdtripAuth.explicitSignOut);
          window.birdtripAuth.explicitSignOut = false;
          if (explicit) {
            clearStateOnSignOut();
          } else {
            handleInvoluntarySessionLoss(priorUserId);
          }
        }
      });
    }
  }
}

function setupProviderControl() {
  const googleOption = els.mapProvider.querySelector('option[value="google"]');
  if (googleOption) googleOption.disabled = !canUseGoogle();
  const resolved = resolveProvider(providerFromInput());
  if (els.mapProvider.value !== resolved) els.mapProvider.value = resolved;
  updateProviderHint();
}

function canUseGoogle() {
  return Boolean(
    state.config.providers.google?.enabled &&
    state.config.providers.google?.browserKey &&
    state.config.providers.google?.serverConfigured
  );
}

function providerFromInput() {
  return els.mapProvider.value === "google" ? "google" : "osm";
}

function resolveProvider(provider) {
  if (provider === "google" && !canUseGoogle()) return "osm";
  return provider === "google" ? "google" : "osm";
}

function providerLabel(provider) {
  return provider === "google" ? "Google Maps" : "OpenStreetMap";
}

function updateProviderHint() {
  if (els.mapProvider.value === "google") {
    els.mapProviderHint.textContent = "Google Maps routing, geocoding, and map display.";
  } else if (state.config.providers.google?.serverConfigured || state.config.providers.google?.browserKey) {
    els.mapProviderHint.textContent = canUseGoogle()
      ? "OpenStreetMap routing and map tiles."
      : "Google Maps needs both browser and server keys.";
  } else {
    els.mapProviderHint.textContent = "OpenStreetMap routing and map tiles.";
  }
}

async function setMapProvider(provider, options = {}) {
  const { persist = true, preserveData = true } = options;
  const nextProvider = resolveProvider(provider);
  els.mapProvider.value = nextProvider;
  updateProviderHint();

  if (state.provider === nextProvider && state.mapAdapter) {
    if (persist) savePreferences();
    return;
  }

  state.provider = nextProvider;
  try {
    await initializeMap(nextProvider, { preserveData });
    if (persist) savePreferences();
  } catch (error) {
    // The user already switched to another provider while this one loaded.
    if (state.provider !== nextProvider) return;
    if (nextProvider === "google") {
      addWarning(`Google Maps could not be loaded: ${error.message}. Falling back to OpenStreetMap.`);
      state.provider = "osm";
      els.mapProvider.value = "osm";
      updateProviderHint();
      await initializeMap("osm", { preserveData });
      // The fallback changes the control programmatically (no change event),
      // so re-sync any live share URL that already serialized google.
      refreshSharedUrlIfPresent();
    } else {
      throw error;
    }
  }
}

async function initializeMap(provider, options = {}) {
  const { preserveData = true } = options;
  const container = document.querySelector("#map");
  // Map data is read after the provider loads, not before: a search can finish
  // while the Google script loads (its draws are skipped while mapAdapter is
  // null), and redrawing a pre-load snapshot would show the previous search.
  // preserveData: false skips redrawing only data that predates this call.
  const dataBefore = mapDataSnapshot();
  const initId = (state.mapInitId || 0) + 1;
  state.mapInitId = initId;

  if (state.mapAdapter) {
    state.mapAdapter.destroy();
    state.mapAdapter = null;
  }
  container.innerHTML = "";

  if (provider === "google") {
    await loadGoogleMapsScript(state.config.providers.google.browserKey);
    // A later initializeMap call (the user switched back to OSM while the
    // Google script loaded) owns the container now; don't stack a second map.
    if (initId !== state.mapInitId) return;
    state.mapAdapter = new GoogleMapAdapter(container);
  } else {
    state.mapAdapter = new LeafletMapAdapter(container);
  }
  state.mapAdapter.init();
  if (state.currentLocation) state.mapAdapter.setCurrentLocation(state.currentLocation);
  const dataNow = mapDataSnapshot();
  if (!preserveData && dataNow.every((value, index) => value === dataBefore[index])) return;
  const routeCoordinates = state.route?.geometry?.coordinates;
  const itineraryCoordinates = state.itinerary?.route?.geometry?.coordinates;
  if (routeCoordinates) renderRoute(routeCoordinates);
  if (itineraryCoordinates) renderItineraryRoute(itineraryCoordinates);
  if (state.areaCenter && state.params?.radiusKm) renderArea(state.areaCenter, state.params.radiusKm);
  if (state.results.length) renderMarkers();
  if (Array.isArray(state.sightingLocations) && state.sightingLocations.length) {
    renderSightingMarkers();
  }
}

function mapDataSnapshot() {
  return [state.route, state.itinerary, state.areaCenter, state.params, state.results, state.sightingLocations, state.currentLocation];
}

function loadGoogleMapsScript(key) {
  if (window.google?.maps) return Promise.resolve();
  if (window.googleMapsLoading) return window.googleMapsLoading;
  const params = new URLSearchParams({
    key,
    v: "weekly"
  });
  window.googleMapsLoading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    script.async = true;
    script.defer = true;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      window.googleMapsLoading = null;
      reject(new Error("Maps JavaScript API failed to load"));
    };
    document.head.appendChild(script);
  });
  return window.googleMapsLoading;
}

function useSampleRoute() {
  // Explicitly replacing the inputs with the sample supersedes a shared trip.
  unlockAllSharedFields();
  if (state.mode === "find") {
    els.origin.value = "San Diego, CA";
    els.speciesQuery.value = "Snowy Plover";
    els.visitDate.value = defaultVisitDate();
    els.leaveAfter.value = "06:00";
    els.backBy.value = "09:00";
    state.species = null;
    els.recentDays.value = "7";
    els.radiusKm.value = "25";
    resetAutocomplete("origin");
    updateInputSummaries();
    refreshSharedUrlIfPresent();
    return;
  }
  if (state.mode === "species") {
    els.origin.value = "Papago Park, Phoenix, AZ";
    els.speciesQuery.value = "Rosy-faced Lovebird";
    state.species = null;
    els.recentDays.value = "14";
    els.radiusKm.value = "25";
    resetAutocomplete("origin");
    updateInputSummaries();
    refreshSharedUrlIfPresent();
    return;
  }
  if (state.mode === "area") {
    els.origin.value = "Papago Park, Phoenix, AZ";
    els.recentDays.value = "14";
    els.radiusKm.value = "20";
    els.maxStops.value = "10";
    els.targets.value = "Rosy-faced Lovebird\nGilded Flicker\nAbert's Towhee";
  } else {
    els.origin.value = "Yuma, AZ";
    els.destination.value = "Phoenix, AZ";
    els.maxDetour.value = "60";
    els.skipMiles.value = "0";
    els.recentDays.value = "14";
    els.radiusKm.value = "25";
    els.maxStops.value = "10";
    els.targets.value = "Gilded Flicker\nAbert's Towhee\nRosy-faced Lovebird\nBendire's Thrasher";
  }
  resetAutocomplete("origin");
  resetAutocomplete("destination");
  updateInputSummaries();
  refreshSharedUrlIfPresent();
}

function resetAutocomplete(field) {
  if (field === "origin") abandonCurrentLocationLookup({ clearMarker: true });
  const ctx = autocomplete[field];
  if (!ctx) return;
  if (ctx.timer) {
    clearTimeout(ctx.timer);
    ctx.timer = 0;
  }
  ctx.resolved = null;
  ctx.items = [];
  ctx.activeIndex = -1;
  ctx.lastQuery = "";
  if (ctx.controller) {
    ctx.controller.abort();
    ctx.controller = null;
  }
  hideAutocomplete(field);
}

function clearResults() {
  abandonCurrentLocationLookup();
  state.searchUrl = null;
  state.results = [];
  state.candidatePool = [];
  state.restoredSelectedStop = null;
  state.balanceLocked = false;
  syncBalanceControls();
  state.route = null;
  state.areaCenter = null;
  state.sightings = [];
  state.sightingLocations = [];
  state.selectedSightingId = null;
  state.selectedId = null;
  state.comparisonIds = [];
  state.pinnedIds = [];
  state.pendingPinnedIds = [];
  state.itinerary = null;
  state.itineraryRequestId += 1;
  state.params = null;
  state.warnings = [];
  clearWeatherAlerts();
  state.currentLocation = null;
  if (state.mapAdapter) state.mapAdapter.clear();
  clearFieldErrors();
  clearWarning();
  els.report.innerHTML = "";
  els.orderToggle.hidden = true;
  els.resultsList.className = "results-list empty";
  els.resultsList.innerHTML = '<div class="empty-state"><i data-lucide="binoculars"></i><p>Results will appear here after the first search.</p></div>';
  els.resultContext.textContent = state.mode === "find" ? "Choose a bird and an outing window." : state.mode === "species"
    ? "No species mapped yet."
    : state.mode === "area" ? "No area searched yet." : "No route searched yet.";
  els.routeDistance.textContent = "-";
  els.notableCount.textContent = "-";
  els.hotspotCount.textContent = "-";
  els.candidateCount.textContent = "-";
  els.liferCount.textContent = "-";
  updateInputSummaries();
  renderInsights();
  renderRouteTradeoff();
  renderComparison();
  renderItineraryBuilder();
  els.detailsPanel.hidden = true;
  setStatus("Ready", state.mode === "find" ? "Choose a species and a time window for a round trip." : state.mode === "species"
    ? "Pick a species and a location, then map every recent sighting."
    : state.mode === "area"
      ? "Enter a city, park, or lodging location and run a search."
      : "Enter a route and run a search.");
  clearSharedUrl();
  if (window.lucide) window.lucide.createIcons();
}

async function runSearch(options = {}) {
  // Two overlapping searches share state.route and state.candidatePool, so a
  // second one (e.g. a shared link's auto-run after the user already clicked
  // Find Stops) is dropped rather than interleaved.
  if (state.searchInFlight) return;
  state.searchInFlight = true;
  // The search reads the origin now; a location arriving later would leave
  // the field disagreeing with the results.
  abandonCurrentLocationLookup();
  const { persistPreferences = true, preserveSharedUrl = false } = options;
  if (persistPreferences) savePreferences();
  state.ebirdModalPrompted = false;
  setBusy(true);

  try {
    await waitForAppConfig();
    if (state.ebirdAccessIssue && hasEbirdAccess()) {
      state.ebirdAccessIssue = null;
      updateSetupStatus();
    }
    const params = readParams();
    clearSearchArtifacts();
    state.params = params;
    if (usesSpecies(params.mode)) {
      await runSpeciesSearch(params);
    } else if (params.mode === "area") {
      await runAreaSearch(params);
    } else {
      await runRouteSearch(params);
    }
    applyPendingSharedPins();
    loadWeatherAlerts();
    state.searchUrl = buildShareUrl({ autoRun: true });
    if (!preserveSharedUrl) replaceHistoryUrl(state.searchUrl);
  } catch (error) {
    setStatus("Search failed", error.message || "Something went wrong.");
    els.resultContext.textContent = "No results for this search.";
    if (state.mode === "find") renderEmptyResults("triangle-alert", error.message || "Search failed.");
    else console.error(error);
  } finally {
    // Early exits ("No candidates", "No stops within budget") and failures
    // only update the status line; replace the loading placeholder so the
    // results list doesn't claim a search is still running.
    if (els.resultsList.querySelector(".search-loading")) {
      els.resultsList.innerHTML = '<div class="empty-state"><i data-lucide="binoculars"></i><p>No results for this search.</p></div>';
      if (window.lucide) window.lucide.createIcons();
    }
    state.searchInFlight = false;
    setBusy(false);
    if (state.mode === "find" && (window.innerWidth <= 980 || els.resultsTitle.getBoundingClientRect().top < 90)) {
      els.resultsTitle.scrollIntoView({ block: "start" });
    }
  }
}

async function waitForAppConfig(timeoutMs = CONFIG_WAIT_TIMEOUT_MS) {
  if (!state.configReady) return;

  let timeoutId;
  const timeout = new Promise((resolve) => {
    timeoutId = setTimeout(() => resolve("timeout"), timeoutMs);
  });

  const result = await Promise.race([
    state.configReady.then(() => "ready", (error) => ({ error })),
    timeout
  ]);
  if (timeoutId) clearTimeout(timeoutId);

  if (result === "timeout") {
    state.configReady = null;
    state.config = {
      ...state.config,
      ebirdConfigured: false,
      ebird: {
        ...state.config.ebird,
        serverConfigured: false
      }
    };
    updateSetupStatus();
    addWarning("Setup check is taking longer than expected. Continuing with the current setup state.");
    renderWarnings();
  } else if (result?.error) {
    state.configReady = null;
    state.config = {
      ...state.config,
      ebirdConfigured: false,
      ebird: {
        ...state.config.ebird,
        serverConfigured: false
      }
    };
    updateSetupStatus();
    addWarning(`Setup check failed: ${result.error.message}. Continuing with the current setup state.`);
    renderWarnings();
  }
}

async function runRouteSearch(params) {
  setStatus("Geocoding", "Resolving origin and destination.");
  const [originResult, destinationResult] = await Promise.allSettled([
    geocodeField("origin", params.origin, params.mapProvider),
    geocodeField("destination", params.destination, params.mapProvider)
  ]);
  if (originResult.status === "rejected") throw originResult.reason;
  if (destinationResult.status === "rejected") throw destinationResult.reason;
  const origin = originResult.value;
  const destination = destinationResult.value;
  state.origin = origin;
  state.destination = destination;
  state.routeName = `${shortName(origin.name)} to ${shortName(destination.name)}`;
  syncTripNameToRoute();

  setStatus("Routing", "Drawing the direct route.");
  const route = await apiJson(routeUrl("/api/route", origin, destination, null, params.mapProvider));
  state.route = { ...route, origin, destination };
  renderRoute(route.geometry.coordinates);
  updateRouteSummary(route);
  renderNavigationExport();

  if (!shouldAttemptEbirdSearch()) {
    setStatus("eBird access needed", "Route loaded. Add a personal eBird token in Settings (the gear icon) to rank live birding stops.");
    els.resultContext.textContent = "Route loaded, but live bird data needs eBird access.";
    els.resultsList.className = "results-list empty";
    els.resultsList.innerHTML = '<div class="empty-state"><i data-lucide="feather"></i><p>Add a personal eBird token in Settings (the gear icon) to rank live birding stops.</p></div>';
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  const routeMiles = miles(route.distanceMeters);
  if (params.skipMiles > 0 && params.skipMiles >= routeMiles) {
    const message = `This drive is ${routeMiles.toFixed(1)} mi. Reduce “Skip first” or set it to 0 to search the whole route.`;
    setStatus("Entire route skipped", message);
    els.resultContext.textContent = state.routeName;
    renderEmptyResults("route", message);
    return;
  }
  const startProgress = params.skipMiles > 0 ? params.skipMiles / routeMiles : 0;
  setStatus("Discovering stops", "Finding known eBird hotspots along the route.");
  const discoveryPlan = ranking.sampleRouteForCoverage(route.geometry.coordinates, {
    startProgress,
    corridorRadiusKm: params.radiusKm,
    queryRadiusKm: DISCOVERY_QUERY_RADIUS_KM,
    maxSamples: MAX_DISCOVERY_SAMPLES
  });
  const activityPlan = ranking.sampleRouteForCoverage(route.geometry.coordinates, {
    startProgress,
    corridorRadiusKm: params.radiusKm,
    queryRadiusKm: ACTIVITY_QUERY_RADIUS_KM,
    maxSamples: MAX_ACTIVITY_SAMPLES
  });
  const routeIndex = ranking.createRouteIndex(route.geometry.coordinates);
  if (!discoveryPlan.coverageComplete) {
    addWarning(`This route needs ${discoveryPlan.requiredSamples} discovery samples for full coverage; Birdtrip checked ${discoveryPlan.samples.length}. Results cover only part of the requested corridor.`);
  }
  if (!activityPlan.coverageComplete) {
    const reason = activityPlan.coverageFeasible
      ? `${activityPlan.requiredSamples} samples are needed for full coverage; Birdtrip checked ${activityPlan.samples.length}`
      : `eBird's ${activityPlan.queryRadiusKm} km recent-report radius cannot geometrically cover the full ${params.radiusKm} km corridor between samples`;
    addWarning(`Current-activity coverage is partial: ${reason}. Hotspot discovery is unaffected, but activity and imported-list signals may be incomplete.`);
  }
  const [discoveredHotspots, activityBySample] = await Promise.all([
    fetchHotspotDirectoryForRoute(
      discoveryPlan.samples,
      routeIndex,
      params,
      startProgress
    ),
    fetchRecentForSamples(activityPlan.samples, params, activityPlan.queryRadiusKm)
  ]);
  applyActivityPrior(discoveredHotspots, activityBySample, params);
  const initialShortlist = shortlistHotspots(discoveredHotspots, params, "route");
  const targetRescues = await rescueRouteTargetHotspots(
    discoveredHotspots,
    initialShortlist,
    activityPlan.samples,
    params
  );
  for (const hotspot of targetRescues) {
    hotspot.activityTargetCount = Math.max(1, hotspot.activityTargetCount || 0);
    hotspot.explicitTargetRescue = true;
  }
  const targetAwareShortlist = shortlistHotspots(discoveredHotspots, params, "route");
  const unseenProbes = reserveRouteUnseenEvidence(discoveredHotspots, targetAwareShortlist, params);
  for (const hotspot of unseenProbes) hotspot.importedListProbe = true;
  const shortlistedHotspots = shortlistHotspots(discoveredHotspots, params, "route");
  const hotspotEvidence = await fetchRecentForHotspots(shortlistedHotspots, params);
  const candidates = buildCandidatesFromHotspots(
    hotspotEvidence,
    params,
    routeIndex
  );

  if (!candidates.length) {
    const message = startProgress
      ? `No hotspots found after mile ${params.skipMiles}. Reduce “Skip first” or widen the corridor.`
      : "No known eBird hotspots were found in the covered route corridor. Try a wider radius.";
    setStatus("No candidates", message);
    renderEmptyResults("search-x", message);
    els.resultContext.textContent = "No birding locations matched the current route settings.";
    renderWarnings();
    return;
  }

  setStatus("Checking detours", `Evaluating route impact for the strongest ${Math.min(candidates.length, Math.max(params.maxStops, 15))} candidates first.`);
  const practical = await evaluateDetours(candidates, origin, destination, route.durationSeconds, params);

  if (!practical.length) {
    setStatus("No stops within budget", "Try increasing the maximum added time or route radius.");
    els.resultContext.textContent = "Candidate birding locations were outside the detour budget.";
    renderWarnings();
    return;
  }

  // Retain every verified detour for list changes, but bound the initial
  // notable lookups. Newly visible stops can load nearby reports on demand.
  const eligible = practical.filter((candidate) => candidate.addedMinutes <= params.maxDetour);
  // Notable reports do not feed the score, so candidates can be fully scored
  // now that detour impact is known. Prefetch the union of the
  // top maxStops under the rankUtility ordering at EVERY selectable balance
  // level (the slider offers only the discrete BALANCE_LEVELS presets),
  // plus rescued candidates — so each level's visible set survives later
  // slider moves by construction, with no fixed cap on the union. This is
  // pure retention over the already-evaluated candidates: it changes what
  // is KEPT for notable lookups, not how many detours are evaluated. The
  // active-balance sort only orders rescue extras; within each level,
  // utility ties break by candidate ID, exactly as compareByRankUtility
  // does, so the pool and the visible ranking cannot diverge at ties.
  scoreCandidates(eligible, params);
  await sampleTopChecklists(eligible, params);
  eligible.sort(compareByRankUtility);
  const balanceUtilities = BALANCE_LEVELS
    .map((level) => (candidate) => (Number(candidate.birdPoints) || 0)
      + level.convMult * (Number(candidate.scoreParts?.practicality) || 0));
  const pool = ranking.selectNotableCandidates(eligible.filter(matchesListFilter), {
    maxStops: params.maxStops,
    balanceUtilities
  });
  setStatus("Adding notable birds", "Checking nearby notable reports for the strongest practical candidates.");
  await fetchNotablesPerCandidate(pool, params);
  state.balanceLocked = false;
  state.candidatePool = eligible;
  applyLifeListToCurrentResults();

  renderResults();
  renderMarkers();
  renderReport();
  renderWarnings();
  setStatus("Complete", `Found ${state.results.length} stops within the detour budget.`);
}

async function runAreaSearch(params) {
  setStatus("Geocoding", "Resolving search location.");
  const center = await geocodeField("origin", params.origin, params.mapProvider);
  state.origin = center;
  state.areaCenter = center;
  state.routeName = shortName(center.name) || params.origin;
  syncTripNameToRoute();
  renderArea(center, params.radiusKm);
  updateAreaSummary(params.radiusKm);

  if (!shouldAttemptEbirdSearch()) {
    setStatus("eBird access needed", "Area loaded. Add a personal eBird token in Settings (the gear icon) to rank live birding stops.");
    els.resultContext.textContent = "Area loaded, but live bird data needs eBird access.";
    els.resultsList.className = "results-list empty";
    els.resultsList.innerHTML = '<div class="empty-state"><i data-lucide="feather"></i><p>Add a personal eBird token in Settings (the gear icon) to rank live birding stops.</p></div>';
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  setStatus("Discovering stops", "Finding known eBird hotspots near the selected location.");
  const samples = [{ lat: center.lat, lng: center.lng, index: 0 }];
  const [directory, activityBySample] = await Promise.all([
    apiJson(
      `/api/ebird/hotspots?lat=${center.lat}&lng=${center.lng}&dist=${params.radiusKm}`,
      { token: params.token }
    ),
    fetchRecentForSamples(samples, params)
  ]);
  const hotspots = withoutRestrictedHotspots(directory);
  applyActivityPrior(hotspots, activityBySample, params);
  const rankedHotspots = rankAreaHotspots(hotspots, center, params);
  const targetHotspots = await rescueTargetHotspots(hotspots, rankedHotspots, center, params);
  const liferHotspots = await rescueLiferHotspots(hotspots, rankedHotspots.concat(targetHotspots), center, params);
  targetHotspots.forEach((hotspot) => { hotspot.activityTargetCount = Math.max(1, hotspot.activityTargetCount || 0); });
  liferHotspots.forEach((hotspot) => { hotspot.activityUnseenCount = Math.max(1, hotspot.activityUnseenCount || 0); });
  const mergedAreaHotspots = mergeUniqueHotspots(rankedHotspots, targetHotspots, liferHotspots).map((hotspot) => ({
    ...hotspot,
    distanceKm: Number.isFinite(hotspot.distanceKm) ? hotspot.distanceKm : haversineKm(center, hotspot),
    routeDistanceKm: Number.isFinite(hotspot.routeDistanceKm) ? hotspot.routeDistanceKm : haversineKm(center, hotspot),
    areaAngle: Number.isFinite(hotspot.areaAngle)
      ? hotspot.areaAngle
      : Math.atan2(hotspot.lat - center.lat, hotspot.lng - center.lng)
  }));
  const selectedHotspots = shortlistHotspots(
    mergedAreaHotspots,
    params,
    "area"
  );
  const hotspotEvidence = await fetchRecentForHotspots(selectedHotspots, params);
  const candidates = buildCandidatesFromHotspots(hotspotEvidence, params, null, center);

  if (!candidates.length) {
    setStatus("No candidates", "No known eBird hotspots were found in this area. Try a wider radius.");
    els.resultContext.textContent = "No birding locations matched the current area settings.";
    renderWarnings();
    return;
  }

  const practical = candidates.map((candidate) => ({
    ...candidate,
    addedMinutes: 0,
    addedMiles: 0
  }));

  setStatus("Adding notable birds", "Checking recent notable reports for the strongest area matches.");
  await addAreaNotableObservations(practical, params);
  scoreCandidates(practical, params);
  await sampleTopChecklists(practical, params);
  state.balanceLocked = false;
  state.candidatePool = practical;
  applyLifeListToCurrentResults();

  renderResults();
  renderMarkers();
  renderReport();
  renderWarnings();
  setStatus("Complete", `Found ${state.results.length} stops within ${params.radiusKm} km.`);
}

async function runSpeciesSearch(params) {
  if (!params.speciesQuery) {
    setSpeciesError("Enter a species to map its recent sightings.");
    setStatus("Species needed", "Type a species name (for example, Vermilion Flycatcher).");
    els.resultsList.className = "results-list empty";
    els.resultsList.innerHTML = '<div class="empty-state"><i data-lucide="bird"></i><p>Choose a species to map its recent sightings.</p></div>';
    if (window.lucide) window.lucide.createIcons();
    return;
  }
  clearSpeciesError();
  if (params.mode === "find" && (!params.visitDate || !params.leaveAfter || !params.backBy || params.leaveAfter >= params.backBy)) {
    throw new Error("Choose a date and a return time after departure on the same day.");
  }

  setStatus("Geocoding", "Resolving search location.");
  const center = await geocodeField("origin", params.origin, params.mapProvider);
  state.origin = center;
  state.areaCenter = center;
  const speciesLabel = params.species?.comName || params.speciesQuery;
  state.routeName = `${speciesLabel} near ${shortName(center.name) || params.origin}`;
  const tripNameBeforeSearch = {
    value: els.tripName.value,
    edited: state.tripNameEdited,
    route: state.tripNameRoute
  };
  syncTripNameToRoute();
  renderArea(center, params.radiusKm);
  updateAreaSummary(params.radiusKm);

  if (!shouldAttemptEbirdSearch()) {
    setStatus("eBird access needed", "Location loaded. Add a personal eBird token in Settings (the gear icon) to map species sightings.");
    els.resultContext.textContent = "Location loaded, but live bird data needs eBird access.";
    els.resultsList.className = "results-list empty";
    els.resultsList.innerHTML = '<div class="empty-state"><i data-lucide="feather"></i><p>Add a personal eBird token in Settings (the gear icon) to map species sightings.</p></div>';
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  setStatus("Mapping sightings", `Requesting recent ${speciesLabel} sightings within ${params.radiusKm} km.`);
  const url = new URL("/api/ebird/species", window.location.origin);
  url.searchParams.set("lat", String(center.lat));
  url.searchParams.set("lng", String(center.lng));
  url.searchParams.set("dist", String(params.radiusKm));
  url.searchParams.set("back", String(params.recentDays));
  url.searchParams.set("maxResults", "1000");
  if (params.mode === "find") url.searchParams.set("plan", "1");
  if (params.species?.speciesCode) {
    url.searchParams.set("speciesCode", params.species.speciesCode);
  } else {
    url.searchParams.set("name", params.speciesQuery);
  }

  let payload;
  try {
    payload = await apiJson(`${url.pathname}${url.search}`, { token: params.token });
  } catch (error) {
    const suggestions = error.details?.suggestions;
    if (error.status === 404 && Array.isArray(suggestions) && suggestions.length) {
      const names = suggestions.map((item) => item.comName).slice(0, 5).join(", ");
      setSpeciesError(`No exact match. Try: ${names}`);
      setStatus("Species not found", `No eBird species matched "${params.speciesQuery}". Did you mean: ${names}?`);
      els.resultsList.className = "results-list empty";
      els.resultsList.innerHTML = `<div class="empty-state"><i data-lucide="search-x"></i><p>No species matched "${escapeHtml(params.speciesQuery)}". Did you mean ${escapeHtml(names)}?</p></div>`;
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    throw error;
  }

  const resolvedSpecies = payload.species || params.species || null;
  if (resolvedSpecies) {
    state.species = resolvedSpecies;
    els.speciesQuery.value = resolvedSpecies.comName;
    state.routeName = `${resolvedSpecies.comName} near ${shortName(center.name) || params.origin}`;
    // Re-decide the name from the pre-search state, as if the resolved
    // species had been known up front: the provisional sync above bound the
    // field to the unresolved query, which would otherwise discard a name
    // the user typed. Skip the reset if the user typed during the request.
    if (!state.tripNameEdited) {
      els.tripName.value = tripNameBeforeSearch.value;
      state.tripNameEdited = tripNameBeforeSearch.edited;
      state.tripNameRoute = tripNameBeforeSearch.route;
    }
    syncTripNameToRoute();
  }

  const observations = Array.isArray(payload.observations) ? payload.observations : [];
  if (params.mode === "find") {
    await findBird(params, center, payload, resolvedSpecies, observations);
    return;
  }
  state.sightings = observations;
  state.sightingLocations = groupSightings(observations);
  state.selectedSightingId = null;

  renderSightings(resolvedSpecies, center, params);
  renderWarnings();
  const label = resolvedSpecies?.comName || params.speciesQuery;
  setStatus(
    "Complete",
    state.sightingLocations.length
      ? `Mapped ${state.sightingLocations.length} ${pluralize("location", state.sightingLocations.length)} with recent ${label} sightings (latest observation per location).`
      : `No recent ${label} sightings within ${params.radiusKm} km. Try a wider radius or longer recent window.`
  );
}

async function findBird(params, center, payload, species, observations) {
  params.timeZone = payload.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const name = species?.comName || observations[0]?.comName || params.speciesQuery;
  const speciesCode = payload.speciesCode || species?.speciesCode || observations[0]?.speciesCode;
  const status = "Checking drives, viewing times and recent checklists…";
  setStatus("Planning your outing", status);
  els.resultContext.textContent = status;
  renderEmptyResults("loader", status);
  const { stops, ...summary } = await window.BirdtripFinder.plan({
    locations: groupSightings(observations.filter((obs) => obs.obsValid !== false)),
    center, species: name, params,
    drive: async (from, to) => {
      const leg = await apiJson(routeUrl("/api/route", from, to, null, params.mapProvider));
      return Number.isFinite(leg.durationSeconds) ? Math.ceil(leg.durationSeconds / 60) : null;
    },
    sample: (loc, today) => apiJson("/api/ebird/checklist-sample?" + new URLSearchParams({
      locId: loc.locId, speciesCode, back: params.recentDays, today
    }), { token: params.token, background: true }),
    tides: (loc) => apiJson("/api/tides?" + new URLSearchParams({
      destination: `${loc.lng},${loc.lat}`, date: params.visitDate
    }))
  });
  params.findSummary = summary;
  state.sightingLocations = stops;
  state.selectedSightingId = null;
  if (observations.length >= 1000) addWarning("The species feed reached its limit. Narrow the radius for better coverage.");
  renderSightings(species, center, params);
  renderWarnings();
  setStatus("Outing checked", els.resultContext.textContent);
}

function updateMapLegend() {
  if (!els.mapGlass) return;
  const stopLegend = state.mode === "species" ? "" : `
    <span><b class="legend-dot target"></b> Target species</span>
    <span><b class="legend-dot lifer"></b> Unseen recent report</span>
    <span><b class="legend-dot notable"></b> Notable birds</span>
    <span><b class="legend-dot hotspot"></b> Ranked hotspot</span>
    <span><b class="legend-dot pinned"></b> Pinned stop</span>`;
  els.mapGlass.innerHTML = `
    ${stopLegend}
    <span><b class="legend-dot sighting"></b> Species sighting</span>
    <span><b class="legend-line route"></b> <span id="mapAreaLegend">${state.mode === "area" || usesSpecies(state.mode) ? "Search area" : "Route corridor"}</span></span>
  `;
  els.mapAreaLegend = document.querySelector("#mapAreaLegend");
}

function groupSightings(observations) {
  const byKey = new Map();
  observations.forEach((obs) => {
    const lat = Number(obs.lat);
    const lng = Number(obs.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const key = obs.locId || `${lat.toFixed(4)},${lng.toFixed(4)}`;
    let loc = byKey.get(key);
    if (!loc) {
      loc = {
        id: key,
        locId: obs.locId || "",
        lat,
        lng,
        name: obs.locName || "Unnamed location",
        observations: [],
        count: 0,
        maxCount: 0,
        latest: "",
        __sighting: true
      };
      byKey.set(key, loc);
    }
    loc.observations.push(obs);
    loc.count += 1;
    const howMany = Number(obs.howMany);
    if (Number.isFinite(howMany)) loc.maxCount = Math.max(loc.maxCount, howMany);
    const obsDt = String(obs.obsDt || "");
    if (!loc.latest || obsDt > loc.latest) loc.latest = obsDt;
  });
  return Array.from(byKey.values()).sort((a, b) => {
    if (a.latest !== b.latest) return a.latest > b.latest ? -1 : 1;
    return b.count - a.count;
  });
}

function sightingDetails(loc) {
  // Saved trips also store the observations grouped by location. Use the
  // record matching the displayed date, even if an older count was higher.
  const latest = Array.isArray(loc.observations)
    ? loc.observations.find((obs) => obs && String(obs.obsDt || "") === loc.latest)
    : null;
  const count = Number(latest ? latest.howMany : loc.maxCount);
  const countText = Number.isFinite(count) && count > 0 ? `${count} ${pluralize("bird", count)}` : "";
  const subId = latest?.subId;
  return {
    countText,
    summary: [countText, loc.latest || "No date"].filter(Boolean).join(" · "),
    checklistUrl: typeof subId === "string" && /^S\d+$/.test(subId) ? `https://ebird.org/checklist/${subId}` : ""
  };
}

function sightingChecklistLink(url, name) {
  if (!url) return "";
  return `<a class="sighting-ebird" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer"
    aria-label="eBird checklist for ${escapeHtml(name)} (opens in a new tab)">eBird checklist <span aria-hidden="true">↗</span></a>`;
}

function renderSightings(species, center, params) {
  const locations = state.sightingLocations;
  const speciesLabel = species?.comName || params.speciesQuery;
  if (params.mode === "find") {
    const view = finderView();
    els.resultContext.textContent = view.summary;
    els.resultsList.className = "results-list finder-results";
    els.resultsList.innerHTML = view.html;
    els.resultsList.querySelectorAll(".finder-map").forEach((button, index) => {
      button.addEventListener("click", () => {
        selectSighting(locations[index].id, { showOnMap: true });
      });
    });
    renderSightingMarkers();
    updateResultsActions();
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  els.candidateCount.textContent = String(locations.length);
  els.notableCount.textContent = "-";
  els.hotspotCount.textContent = "-";
  els.liferCount.textContent = "-";
  els.targetCount.textContent = String(locations.length);
  els.resultContext.textContent = locations.length
    ? `${speciesLabel}: ${locations.length} ${pluralize("location", locations.length)} with recent sightings within ${params.radiusKm} km (latest observation per location).`
    : `No recent ${speciesLabel} sightings within ${params.radiusKm} km.`;

  renderInsights();
  renderRouteTradeoff();
  renderComparison();
  renderItineraryBuilder();
  renderSightingMarkers();

  els.resultsList.className = "results-list";
  els.resultsList.innerHTML = "";
  if (!locations.length) {
    els.resultsList.className = "results-list empty";
    els.resultsList.innerHTML = `<div class="empty-state"><i data-lucide="search-x"></i><p>No recent ${escapeHtml(speciesLabel)} sightings here. Try a wider radius or longer recent window.</p></div>`;
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  locations.forEach((loc, index) => {
    const card = document.createElement("article");
    card.className = "sighting-card";
    card.dataset.id = loc.id;
    if (loc.id === state.selectedSightingId) card.classList.add("is-selected");
    const { summary, checklistUrl } = sightingDetails(loc);
    card.innerHTML = `
      <div class="sighting-summary">
        <span class="sighting-rank">${index + 1}</span>
        <span class="sighting-copy">
          <strong class="sighting-loc">${escapeHtml(loc.name)}</strong>
          <small class="sighting-meta">${escapeHtml(summary)}</small>
        </span>
        <b class="sighting-when">${escapeHtml(formatFreshness(loc.latest))}</b>
      </div>
      <div class="stop-links">
        <button type="button" aria-label="Show on map (${escapeHtml(loc.name)})"><i data-lucide="map-pin"></i>Show on map</button>
        ${sightingChecklistLink(checklistUrl, loc.name)}
      </div>`;
    card.querySelector("button").addEventListener("click", () => {
      selectSighting(loc.id, { showOnMap: true });
    });
    els.resultsList.appendChild(card);
  });
  if (window.lucide) window.lucide.createIcons();
}

function finderView(report = false) {
  return window.BirdtripFinderView({
    params: state.params, stops: state.sightingLocations, selected: state.selectedSightingId,
    species: state.species?.comName || state.params.speciesQuery,
    directions: (loc) => directionsUrlForPoints([state.areaCenter, loc], state.params.mapProvider),
    escape: escapeHtml, report
  });
}

function renderSightingMarkers(popupId) {
  if (!state.mapAdapter) return;
  state.mapAdapter.setMarkers(state.sightingLocations, state.selectedSightingId, selectSighting, popupId);
}

function selectSighting(id, { showOnMap = false } = {}) {
  const loc = state.sightingLocations.find((item) => item.id === id);
  if (!loc) return;
  state.selectedSightingId = id;
  els.resultsList.querySelectorAll(".sighting-card, .finder-card").forEach((card) => {
    card.classList.toggle("is-selected", card.dataset.id === id);
  });
  // A pin already opens its popup. Only a request from the list should
  // move the page or change the user's map zoom.
  renderSightingMarkers(showOnMap ? id : undefined);
  if (showOnMap && state.mapAdapter) {
    state.mapAdapter.flyTo(loc, 12);
    els.mapRegion.scrollIntoView({ block: "center" });
  }
}

function setSpeciesError(message) {
  if (!els.speciesError) return;
  els.speciesError.textContent = message;
  els.speciesError.hidden = false;
  els.speciesError.setAttribute("role", "alert");
  els.speciesQuery.setAttribute("aria-invalid", "true");
}

function clearSpeciesError() {
  if (!els.speciesError) return;
  els.speciesError.textContent = "";
  els.speciesError.hidden = true;
  els.speciesQuery.removeAttribute("aria-invalid");
}

function readParams() {
  return {
    mode: state.mode,
    ...visitSettings(),
    origin: els.origin.value.trim(),
    destination: els.destination.value.trim(),
    maxDetour: clamp(Number(els.maxDetour.value || 60), 0, 240),
    recentDays: clamp(Number(els.recentDays.value || 14), 1, 30),
    radiusKm: clamp(Number(els.radiusKm.value || 25), 1, 50),
    maxStops: clamp(Number(els.maxStops.value || 10), 3, 20),
    skipMiles: state.mode === "route" ? cleanSkipMiles(els.skipMiles.value) : 0,
    departTime: cleanTimeString(els.departTime.value),
    mapProvider: state.provider,
    token: els.apiToken.value.trim(),
    speciesQuery: els.speciesQuery.value.trim(),
    species: state.species && normalizeName(state.species.comName) === normalizeName(els.speciesQuery.value)
      ? state.species
      : null,
    targets: parseTargetsInput(),
    // targets is normalized (lowercased) for matching; saved trips restore
    // the list as the user typed it.
    targetsText: els.targets.value,
    lifeList: new Set(state.lifeList.species)
  };
}

function applyPendingSharedPins() {
  // Shared URLs can carry a pin that sits outside the top N at the shared
  // balance. Resolve pins against the full scored pool, not the truncated
  // visible results, so such stops land in the out-of-rank pinned section
  // instead of being silently dropped.
  const source = state.candidatePool.length ? state.candidatePool : state.results;
  if (!state.pendingPinnedIds.length || !source.length) return;
  const candidateIds = new Set(source.map((candidate) => candidate.id));
  const pinnedIds = state.pendingPinnedIds.filter((id) => candidateIds.has(id)).slice(0, 5);
  state.pendingPinnedIds = [];
  if (!pinnedIds.length || state.mode === "area") return;
  state.pinnedIds = pinnedIds;
  renderResults();
  renderItineraryBuilder();
  renderMarkers();
  recalculateItinerary();
}

// Keep this projection explicit. Saved trips contain private fields, the
// candidate pool and observations that are not part of the visible report.
function reportSnapshot() {
  const p = state.params;
  const point = place => [Number(place.lat.toFixed(5)), Number(place.lng.toFixed(5))];
  const route = p.mode === "route";
  const sightings = usesSpecies(p.mode);
  const pins = route ? pinnedStops() : [];
  const results = sightings
    ? state.sightingLocations.filter(stop => !stop.observations?.some(obs => obs.locationPrivate))
    : displayOrderedResults();
  const stops = [...results, ...pins.filter(pin => !results.some(stop => stop.id === pin.id))];
  const report = {
    mode: p.mode,
    title: state.routeName || p.origin,
    date: new Date().toLocaleDateString("en-US", { dateStyle: "medium" }),
    days: p.recentDays,
    start: point(route ? state.origin : state.areaCenter),
    radius: p.radiusKm,
    stops: stops.map(stop => {
      const entry = { name: stop.name, point: point(stop) };
      if (/^L\d+$/.test(stop.locId)) entry.hotspot = stop.locId;
      if (sightings) {
        const details = sightingDetails(stop);
        entry.note = details.summary;
        if (details.checklistUrl) entry.checklist = details.checklistUrl.split("/").pop();
        if (p.mode === "find" && stop.visit) {
          const v = stop.visit;
          const time = at => new Date(at).toLocaleTimeString("en-US", { timeZone: p.timeZone, timeStyle: "short" });
          entry.note += " · " + (v.reason || `Watch ${time(v.arrive)} – ${time(v.leave)} · ${v.cue}`);
        }
      } else {
        const name = obs => obs.comName || obs.sciName || obs.speciesCode;
        entry.score = stop.score;
        entry.count = stop.species.size;
        entry.targets = stop.targetMatches.map(name);
        entry.unseen = orderedUnseenSpecies(stop).slice(0, 20).map((obs) => {
          const found = checklistHitsText(stop, obs);
          return found ? `${name(obs)} (${found})` : name(obs);
        });
        entry.recent = groupSpecies(stop).slice(0, 40).map(item => item.name);
        entry.nearby = prioritizedNotableReports(stop, 12).map(name);
        if (route) {
          const rank = state.results.indexOf(stop);
          if (state.resultOrder === "arrival" && rank >= 0) entry.rank = rank;
          entry.extra = Math.round(stop.addedMinutes * 10) / 10;
          entry.order = Math.round((stop.routeProgress ?? 1) * 10000);
        }
      }
      return entry;
    })
  };
  if (p.mode === "find") report.date = p.visitDate;
  if (route) {
    report.end = point(state.destination);
    report.drive = Math.round(state.route.durationSeconds / 60);
    report.pins = pins.map(pin => stops.findIndex(stop => stop.id === pin.id));
    const itinerary = state.itinerary?.status === "ready" ? state.itinerary.route
      : pins.length === 1 ? pins[0].viaRoute : null;
    if (itinerary) report.pinnedDrive = Math.round(itinerary.durationSeconds / 60);
    report.path = window.BirdtripReportLink.path(state.route.geometry.coordinates);
    if (itinerary?.geometry) report.pinnedPath = window.BirdtripReportLink.path(itinerary.geometry.coordinates);
  }
  return report;
}

async function shareReport() {
  if (!hasReportableSearch() || els.reportDialog.open) return;
  const field = els.reportLink;
  field.value = "";
  els.reportLinkActions.hidden = true;
  els.reportLinkStatus.textContent = "Preparing a link to these results…";
  els.reportDialog.showModal();
  const request = new AbortController();
  els.reportDialog.addEventListener("close", () => request.abort(), { once: true });
  try {
    const snapshot = reportSnapshot();
    if (snapshot.stops.length > 1000) throw new Error("Too many stops");
    if (snapshot.mode === "route" && snapshot.stops.length > 1 && (state.params.mapProvider || state.provider) === "osm") {
      const points = [snapshot.start, ...snapshot.stops.map(stop => stop.point), snapshot.end];
      snapshot.matrix = await window.BirdtripDrivePlan.fetchMatrix(points.map(([lat, lng]) => ({ lat, lng })), request.signal);
      if (request.signal.aborted) return;
    }
    const result = await window.BirdtripReportLink.create(snapshot, state.config.tripSharing?.enabled, request.signal);
    if (request.signal.aborted) return;
    field.value = result.url;
    els.reportPreview.href = result.url;
    els.sendReportButton.hidden = !navigator.share;
    els.reportLinkActions.hidden = false;
    els.reportLinkStatus.textContent = result.stored
      ? "The link expires after 90 days without a visit."
      : "The report is in the link. If your messaging app cuts it off, send the HTML file instead.";
    field.focus();
    field.select();
  } catch {
    if (!request.signal.aborted) els.reportLinkStatus.textContent = "Couldn’t make a report link. Use Download HTML to share the file.";
  }
}

async function sendReport(native) {
  const field = els.reportLink;
  try {
    if (native) await navigator.share({ title: "Birdtrip report", url: field.value });
    else await copyTextToClipboard(field.value);
    els.reportLinkStatus.textContent = native ? "Report shared." : "Report link copied.";
  } catch (error) {
    if (error?.name === "AbortError") return;
    field.focus();
    field.select();
    els.reportLinkStatus.textContent = "Copy the selected link to share this report.";
  }
}

async function shareCurrentTrip() {
  if (!hasRunnableSearchInputs()) {
    setStatus("Nothing to share", "Add a route or area before creating a share link.");
    return;
  }

  // One POST per click: every path below reuses this single promise, so a
  // clipboard or share-sheet failure never creates a second stored trip
  // (which would burn quota and orphan the first row).
  const fallbackUrl = updateSharedUrlFromCurrentInputs({ autoRun: true });
  const shortUrlPromise = createShortShareUrl(fallbackUrl);

  // Without Web Share, hand the clipboard a PROMISE for the URL so the write
  // starts inside the click's transient user activation — awaiting a slow or
  // timing-out trip POST first can outlive that window, and some browsers
  // then refuse the write entirely.
  if (!navigator.share && navigator.clipboard?.write && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": shortUrlPromise.then((url) => new Blob([url], { type: "text/plain" }))
        })
      ]);
      setStatus("Link copied", "Copied a share link that refreshes this trip when opened.");
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
      console.error(error);
      // Fall through to the await-then-share path below.
    }
  }

  // Web Share must also run inside the click's activation, so never wait the
  // POST's full 8s for it: after 3s share the legacy long URL instead (the
  // documented fallback); a fast short link still wins the race.
  const shareUrl = navigator.share
    ? await Promise.race([
      shortUrlPromise,
      new Promise((resolve) => setTimeout(() => resolve(fallbackUrl), 3000))
    ])
    : await shortUrlPromise;
  // Intentionally omit `text` — share targets that don't fully support Web Share
  // concatenate text + url into one blob, which auto-linkers then fold back into
  // the URL and corrupt the query string (e.g. run=1 becomes run=1 Birdtrip…).
  const shareData = {
    title: "Birdtrip",
    url: shareUrl
  };

  try {
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        setStatus("Share link ready", "Shared a link that refreshes this trip when opened.");
        return;
      } catch (error) {
        if (error?.name === "AbortError") return;
        console.error(error);
      }
    }
    await copyTextToClipboard(shareUrl);
    setStatus("Link copied", "Copied a share link that refreshes this trip when opened.");
  } catch (error) {
    if (error?.name === "AbortError") return;
    console.error(error);
    // Activation may have expired during the network wait; surface the link
    // itself so one manual copy still succeeds.
    setStatus("Copy this share link", shareUrl);
  }
}

// Prefer a short server-stored link (/t/<slug>); fall back to the legacy
// long query-parameter URL when the share service is disabled or down.
async function createShortShareUrl(fallbackUrl) {
  if (state.config.tripSharing?.enabled === false) return fallbackUrl;
  try {
    const response = await fetch("/api/trips", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildShareTripData()),
      // Without a deadline a stalled insert would leave Share hanging with
      // neither the short link nor the long-URL fallback.
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error(`The share service responded ${response.status}`);
    const payload = await response.json();
    if (!payload?.slug) throw new Error("The share service returned no link");
    return new URL(`/t/${payload.slug}`, window.location.href).toString();
  } catch (error) {
    console.error(error);
    return fallbackUrl;
  }
}

// Safari throttles history state calls (~100 per 30s window and throws
// SecurityError beyond it), so keystroke-driven refreshes are debounced and
// every replaceState is allowed to fail without breaking the interaction.
let sharedUrlRefreshTimer = null;
function scheduleSharedUrlRefresh(event) {
  if (event?.target === els.comparisonList || event?.target === els.missingOnly) return;
  if (sharedUrlRefreshTimer) clearTimeout(sharedUrlRefreshTimer);
  sharedUrlRefreshTimer = setTimeout(() => {
    sharedUrlRefreshTimer = null;
    refreshSharedUrlIfPresent();
  }, 250);
}

function replaceHistoryUrl(url) {
  try {
    window.history.replaceState(null, "", preserveAuthFlag(url));
  } catch (error) {
    console.warn(`Address bar update skipped: ${error.message}`);
  }
}

function updateSharedUrlFromCurrentInputs(options = {}) {
  const url = buildShareUrl(options);
  replaceHistoryUrl(url.toString());
  return url;
}

// The auth opt-in lives in the query string, so in-page history rewrites must
// carry it forward or a reload would silently skip Supabase session init and
// hide the account UI. Copied public share links intentionally omit it, which
// is why this applies only at the replaceState call sites.
function preserveAuthFlag(urlString) {
  if (new URLSearchParams(window.location.search).get("auth") !== "1") return urlString;
  const url = new URL(urlString, window.location.href);
  url.searchParams.set("auth", "1");
  return url.toString();
}

function clearSharedUrl() {
  const url = new URL(window.location.href);
  if (url.searchParams.get("bt") !== SHARE_URL_VERSION && !sharedTripSlugFromLocation()) return;
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  replaceHistoryUrl(url.toString());
}

function refreshSharedUrlIfPresent() {
  // Rebuild from the displayed search's URL, patched with the settings that
  // apply live. Rebuilding from live form fields could capture edits the user
  // has not re-submitted, yielding a run=1 URL the results don't reflect.
  const current = new URL(window.location.href);
  const isQueryShare = current.searchParams.get("bt") === SHARE_URL_VERSION;
  if (!isQueryShare && !sharedTripSlugFromLocation()) return;
  if (!isQueryShare && !state.searchUrl) {
    // A /t/<slug> link is an immutable snapshot; once the trip changes, swap
    // the address bar to a live query-parameter URL so copying stays accurate.
    updateSharedUrlFromCurrentInputs({ autoRun: Boolean(state.params) });
    return;
  }
  const url = new URL(state.searchUrl || current);
  url.searchParams.set("mapProvider", providerFromInput());
  const departTime = cleanTimeString(els.departTime.value);
  if (departTime && state.mode !== "find") {
    url.searchParams.set("departTime", departTime);
  } else {
    url.searchParams.delete("departTime");
  }
  if (state.balance !== DEFAULT_BALANCE) {
    url.searchParams.set("balance", String(state.balance));
  } else {
    url.searchParams.delete("balance");
  }
  url.searchParams.delete("pin");
  for (const id of state.pinnedIds.slice(0, 5)) url.searchParams.append("pin", id);
  replaceHistoryUrl(url);
}

function buildShareTripData() {
  // Every text field is capped with the same cleaner and limit the reader
  // applies in sanitizeSharedSearch, so what a recipient loads is exactly
  // what the creator shared — never a silently truncated variant.
  const data = {
    version: 1,
    mode: state.mode,
    ...visitSettings(),
    origin: cleanSharedText(els.origin.value, 160),
    mapProvider: providerFromInput(),
    maxDetour: clamp(Number(els.maxDetour.value || 60), 0, 240),
    recentDays: clamp(Number(els.recentDays.value || 14), 1, 30),
    radiusKm: clamp(Number(els.radiusKm.value || 25), 1, 50),
    maxStops: clamp(Number(els.maxStops.value || 10), 3, 20),
    autoRun: true
  };
  if (state.mode === "route") {
    data.destination = cleanSharedText(els.destination.value, 160);
    const skipMiles = cleanSkipMiles(els.skipMiles.value);
    if (skipMiles) data.skipMiles = skipMiles;
  }
  if (usesSpecies(state.mode) && els.speciesQuery.value.trim()) {
    data.species = cleanSharedText(els.speciesQuery.value, 80);
  }
  const departTime = cleanTimeString(els.departTime.value);
  if (departTime && state.mode !== "find") data.departTime = departTime;
  // Cap at the same length the stored-trip reader accepts, so what a
  // recipient loads is exactly what the creator shared.
  const targets = cleanSharedTargets(els.targets.value, STORED_TARGETS_MAX_LENGTH);
  if (targets && state.mode !== "find") data.targets = targets;
  if (state.balance !== DEFAULT_BALANCE) data.balance = state.balance;
  const pins = state.pinnedIds.slice(0, 5);
  if (pins.length) data.pins = pins;
  return data;
}

function buildShareUrl(options = {}) {
  const { autoRun = false } = options;
  const data = buildShareTripData();
  const url = new URL(window.location.href);
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  url.searchParams.set("bt", SHARE_URL_VERSION);
  url.searchParams.set("mode", data.mode);
  url.searchParams.set("origin", data.origin);
  if (data.mode === "route") url.searchParams.set("destination", data.destination || "");
  if (data.species) url.searchParams.set("species", data.species);
  if (data.mode === "find") {
    for (const field of VISIT_FIELDS) url.searchParams.set(field, data[field]);
  }
  url.searchParams.set("mapProvider", data.mapProvider);
  url.searchParams.set("maxDetour", String(data.maxDetour));
  if (data.skipMiles) url.searchParams.set("skipMiles", String(data.skipMiles));
  url.searchParams.set("recentDays", String(data.recentDays));
  url.searchParams.set("radiusKm", String(data.radiusKm));
  url.searchParams.set("maxStops", String(data.maxStops));
  if (data.departTime) url.searchParams.set("departTime", data.departTime);
  // The stored channel allows 10k of targets, but a query URL is read back
  // through the 1200-character legacy cap — re-cap here so the fallback link
  // round-trips exactly (and stays within practical URL length limits).
  if (data.targets) {
    const urlTargets = cleanSharedTargets(data.targets, URL_TARGETS_MAX_LENGTH);
    if (urlTargets) url.searchParams.set("targets", urlTargets);
  }
  if (data.balance !== undefined) url.searchParams.set("balance", String(data.balance));
  for (const id of data.pins || []) url.searchParams.append("pin", id);
  if (autoRun) url.searchParams.set("run", "1");
  return url.toString();
}

function hasRunnableSearchInputs() {
  if (els.origin.value.trim().length < 2) return false;
  if (usesSpecies(state.mode)) return els.speciesQuery.value.trim().length >= 2;
  if (state.mode === "area") return true;
  return els.destination.value.trim().length >= 2;
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-1000px";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("Clipboard copy failed");
}

function updateResultsActions() {
  els.resultsActions.hidden = !hasReportableSearch();
}

function updateSetupStatus() {
  const hasAccess = hasEbirdAccess();
  const hasPersonalToken = Boolean(els.apiToken.value.trim());
  const hasServerAccess = Boolean(
    state.config.ebirdConfigured === true || state.config.ebird?.serverConfigured === true
  );
  const isChecking = state.config.ebirdConfigured === null && !els.apiToken.value.trim();
  const activeAccessIssue = state.ebirdAccessIssue && (
    state.ebirdAccessIssue.source === "personal" || !hasPersonalToken
  )
    ? state.ebirdAccessIssue
    : null;
  const hasWorkingAccess = hasAccess && !activeAccessIssue;
  els.setupStatus.classList.toggle("setup-checking", isChecking);
  els.setupStatus.classList.toggle("setup-ready", hasWorkingAccess);
  els.setupStatus.classList.toggle("setup-needed", !isChecking && !hasWorkingAccess);
  els.setupStatus.innerHTML = isChecking
    ? '<i data-lucide="loader-circle"></i>Checking Setup'
    : hasWorkingAccess
      ? '<i data-lucide="check-circle-2"></i>Ready to Search'
      : '<i data-lucide="circle-alert"></i>Setup Required';
  if (els.ebirdAccessStatus) {
    const accessState = isChecking
      ? {
          className: "is-checking",
          icon: "loader-circle",
          title: "Checking eBird access",
          detail: "Confirming live bird data availability."
        }
      : activeAccessIssue
        ? ebirdAccessIssueStatus(activeAccessIssue.status, hasPersonalToken)
        : hasPersonalToken
          ? {
              className: "is-personal",
              icon: "key-round",
              title: "Using your personal eBird token",
              detail: hasServerAccess
                ? "Your token overrides Birdtrip's shared access."
                : "Your token enables live sightings in this browser."
            }
          : hasServerAccess
            ? {
                className: "is-ready",
                icon: "check-circle-2",
                title: "Live eBird data included",
                detail: "Birdtrip's shared access is ready—no token needed."
              }
            : {
                className: "is-needed",
                icon: "circle-alert",
                title: "Personal eBird token needed",
                detail: "Add a token below to load live sightings."
              };
    els.ebirdAccessStatus.className = `ebird-access-status ${accessState.className}`;
    els.ebirdAccessStatus.innerHTML = `
      <i data-lucide="${accessState.icon}"></i>
      <div>
        <strong>${accessState.title}</strong>
        <small>${accessState.detail}</small>
      </div>
    `;
  }
  renderInsights();
  if (window.lucide) window.lucide.createIcons();
}

function ebirdAccessIssueStatus(status, hasPersonalToken) {
  if (status === 429) {
    return {
      className: "is-needed",
      icon: "clock-3",
      title: "eBird access is temporarily limited",
      detail: hasPersonalToken
        ? "Retry later or check the token you supplied."
        : "Retry later or use a personal token."
    };
  }
  return {
    className: "is-needed",
    icon: "circle-alert",
    title: hasPersonalToken ? "Personal eBird token not accepted" : "Shared eBird access is unavailable",
    detail: hasPersonalToken
      ? "Check your token below and try again."
      : "Add a personal token below and try again."
  };
}

function clearPersonalEbirdAccessIssue() {
  if (state.ebirdAccessIssue?.source === "personal") {
    state.ebirdAccessIssue = null;
  }
}

// A single search fans out into many eBird requests that can all fail with the
// same auth error, so prompt with the modal once per run — repeat failures only
// refresh the status copy. Background lookups (taxonomy autocomplete) never
// prompt and never consume the search's one prompt.
function revealEbirdTokenForError(status, source, options = {}) {
  state.ebirdAccessIssue = { status, source };
  updateSetupStatus();
  if (options.prompt === false || state.ebirdModalPrompted) return;
  state.ebirdModalPrompted = true;
  openSettingsModal({ focusToken: true });
}

function hasEbirdAccess() {
  return Boolean(
    els.apiToken.value.trim() ||
    state.config.ebirdConfigured === true ||
    state.config.ebird?.serverConfigured === true
  );
}

function shouldAttemptEbirdSearch() {
  return hasEbirdAccess();
}

function updateInputSummaries() {
  renderTargetRows();
  const targets = parseTargetsInput();
  els.targetCount.textContent = String(targets.length);
  els.maxAdded.textContent = state.mode === "species"
    ? "Species"
    : state.mode === "area"
      ? "Area"
      : `${clamp(Number(els.maxDetour.value || 60), 0, 240)}m`;
  renderInsights();
}

// Deduped: the same species entered twice must count as one target everywhere
// downstream (targetSlots normalization, targetMatches, route target rescue).
function parseTargetsInput() {
  return Array.from(new Set(
    els.targets.value
      .split(/\n|,/)
      .map((target) => normalizeName(target))
      .filter(Boolean)
  ));
}

function setBirdLists(collection) {
  state.birdLists = collection;
  const active = collection.lists.find(list => list.id === collection.activeId);
  state.lifeList = { displayNames: [], ...active, species: window.BirdLists.seen(active) };
  els.comparisonList.replaceChildren(new Option("None", ""),
    ...collection.lists.map(list => new Option(list.name, list.id)));
  els.comparisonList.value = collection.activeId;
  els.missingOnlyField.hidden = !active;
  els.missingOnly.checked = collection.missingOnly;
  els.lifeListStatus.textContent = "";
  els.birdLists.replaceChildren(...collection.lists.map(listRow));
  applyLifeListToCurrentResults();
  if (state.candidatePool.length) renderResultsIfPresent();
  else els.liferCount.textContent = active ? "0" : "-";
}

function editBirdLists(collection) {
  setBirdLists(collection);
  savePreferences();
  renderInsights();
  if (!latestCacheWriteSucceeded) {
    els.lifeListStatus.textContent = "Changes could not be saved in this browser.";
  } else if (state.candidatePool.length) {
    setStatus("Lists updated", "Showing matches from the current search. Search again to check additional stops.");
  }
}

function listRow(list) {
  const row = document.createElement("div");
  row.className = "bird-list-row";
  const count = list.displayNames.length || list.species.length;
  const splits = window.BirdLists.splitNames(list);
  row.innerHTML = `
    <strong>${escapeHtml(list.name)}</strong>
    <small class="field-hint">${count} species${list.id === state.birdLists.activeId ? " · Selected" : ""}</small>
    ${splits.length ? `<details class="split-names field-hint">
      <summary>${splits.length} ${splits.length === 1 ? "name covers" : "names cover"} several species</summary>
      <p>eBird has split these species since the names were in use. Birdtrip treats every one of them as seen. To compare exactly, use the current name in your file and replace the list.</p>
      <ul>${splits.map(({ name, now }) => `<li>${escapeHtml(list.displayNames.find(item => window.BirdLists.nameKey(normalizeName(item)) === name) || name)}: ${escapeHtml(now.join(", "))}</li>`).join("")}</ul>
    </details>` : ""}
    <div class="file-actions">
      <button type="button" class="rename-list">Rename</button>
      <label class="file-button">Replace<input type="file" accept="${els.lifeListInput.accept}"></label>
      <button type="button" class="delete-list">Delete</button>
    </div>`;
  row.querySelector("input").addEventListener("change", event => handleLifeListFile(event, list));
  row.querySelector(".rename-list").addEventListener("click", () => {
    const name = cleanTripName(window.prompt("List name", list.name));
    if (!name || name === list.name) return;
    const { lists } = state.birdLists;
    if (lists.some(item => item !== list && normalizeName(item.name) === normalizeName(name))) {
      els.lifeListStatus.textContent = "Choose a name that isn’t already in use.";
      return;
    }
    editBirdLists({ ...state.birdLists, lists: lists.map(item => item === list ? { ...item, name } : item) });
  });
  row.querySelector(".delete-list").addEventListener("click", () => {
    if (!window.confirm(`Delete “${list.name}” from My lists?`)) return;
    const { activeId, lists, missingOnly } = state.birdLists;
    editBirdLists({
      lists: lists.filter(item => item !== list),
      activeId: activeId === list.id ? "" : activeId,
      missingOnly: missingOnly && activeId !== list.id
    });
  });
  return row;
}

async function handleLifeListFile(event, replacing = null) {
  const input = event.target;
  const file = input.files?.[0];
  if (!file) return;
  const before = state.birdLists;
  const base = cleanTripName(els.newListName.value) || cleanTripName(file.name.replace(/\.[^.]+$/, "")) || "List";
  try {
    const parsed = parseLifeListText(await file.text(), file.name);
    if (before !== state.birdLists) throw new Error("Lists changed during import. Select the file again.");
    if (!parsed.species.size) throw new Error("No bird species names were found. Check your file and try again.");
    const list = {
      id: replacing?.id || createTripId(),
      name: replacing?.name || window.BirdLists.uniqueName(before.lists, base),
      source: parsed.source,
      fileName: file.name,
      importedAt: new Date().toISOString(),
      species: Array.from(parsed.species),
      displayNames: parsed.displayNames
    };
    editBirdLists({
      ...before,
      lists: replacing ? before.lists.map(item => item === replacing ? list : item) : [...before.lists, list],
      activeId: replacing ? before.activeId : list.id
    });
    if (!replacing) els.newListName.value = "";
    if (latestCacheWriteSucceeded) els.lifeListStatus.textContent = `${list.name} imported from ${file.name}.`;
  } catch (error) {
    els.lifeListStatus.textContent = error.message || "Could not import that list.";
    setStatus("Import failed", els.lifeListStatus.textContent);
  } finally {
    input.value = "";
  }
}

function handleDepartTimeChange() {
  // The user editing the control adopts it: it leaves shared-link display
  // mode and persists (and syncs) like any other preference from here on.
  unlockSharedField("departTime");
  if (state.params) state.params.departTime = cleanTimeString(els.departTime.value);
  savePreferences();
  refreshSharedUrlIfPresent();
  renderResultsIfPresent();
}

function setResultOrder(order) {
  if (state.resultOrder === order) return;
  state.resultOrder = order;
  const byArrival = order === "arrival";
  els.orderByScore.classList.toggle("is-active", !byArrival);
  els.orderByArrival.classList.toggle("is-active", byArrival);
  els.orderByScore.setAttribute("aria-pressed", String(!byArrival));
  els.orderByArrival.setAttribute("aria-pressed", String(byArrival));
  if (state.results.length) {
    renderResults();
    renderMarkers();
    if (window.lucide) window.lucide.createIcons();
  }
}

// The departure time means clock time at the route origin. Without a
// lat/lng-to-IANA-timezone database we approximate: when the browser's UTC
// offset is plausible for the origin longitude (the common case — planning a
// trip in your own region), the browser timezone IS the route timezone and is
// used exactly, DST included. When it clearly is not (viewing a shared route
// from another part of the world), fall back to a longitude-based offset so
// departure, arrivals, and sunrise/sunset all stay in route-local time
// instead of shifting by the viewer's offset.
// The browser offset is sampled at the instant being displayed (atMs), not at
// render time, so a route straddling a DST transition shows post-transition
// clocks with the post-transition offset.
function routeTimeContext(atMs = Date.now()) {
  const browserOffsetMinutes = -new Date(atMs).getTimezoneOffset();
  const originLng = state.route?.origin?.lng;
  const approxOffsetMinutes = timing?.approximateUtcOffsetMinutes?.(originLng);
  // DST only ever moves clocks forward, so the smaller of the January and
  // July offsets is the browser zone's standard time in either hemisphere.
  const year = new Date(atMs).getFullYear();
  const standardOffsetMinutes = Math.min(
    -new Date(year, 0, 1).getTimezoneOffset(),
    -new Date(year, 6, 1).getTimezoneOffset()
  );
  if (!Number.isFinite(approxOffsetMinutes) || timing.matchesSolarZone({ standardOffsetMinutes, lng: originLng })) {
    return { offsetMinutes: browserOffsetMinutes, approximate: false };
  }
  return { offsetMinutes: approxOffsetMinutes, approximate: true };
}

// Clock display context for a single stop. Routes can cross time zones, so a
// stop 15 or more degrees of longitude from the origin is displayed with the
// origin's display offset shifted by the solar difference (approximate),
// while nearer stops keep the route context unchanged.
function stopTimeContext(lng, atMs = Date.now()) {
  const routeContext = routeTimeContext(atMs);
  const stopOffset = timing?.stopClockOffsetMinutes?.({
    originDisplayOffsetMinutes: routeContext.offsetMinutes,
    originLng: state.route?.origin?.lng,
    stopLng: lng
  });
  if (!stopOffset?.shifted) return routeContext;
  return { offsetMinutes: stopOffset.offsetMinutes, approximate: true };
}

function departureTimestamp() {
  const value = cleanTimeString(state.params?.departTime);
  if (!value) return null;
  const [hours, minutes] = value.split(":").map(Number);
  const context = routeTimeContext();
  if (!context.approximate) {
    const now = new Date();
    // On a spring-forward date the requested wall time may not exist (02:30 on
    // the skip day); the multi-argument Date constructor silently normalizes
    // it forward (to 03:30). That normalized instant is the only real instant
    // near the request, so it is used as-is; departureDstSkipNote() discloses
    // the shift wherever timing estimates are shown.
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes).getTime();
  }
  const offsetMs = context.offsetMinutes * 60000;
  const routeNow = new Date(Date.now() + offsetMs);
  return Date.UTC(routeNow.getUTCFullYear(), routeNow.getUTCMonth(), routeNow.getUTCDate(), hours, minutes) - offsetMs;
}

// Non-empty exactly when today's spring-forward transition skips the requested
// departure wall time: the constructed Date's clock is compared against the
// parsed input, and on mismatch the note names the departure the estimates
// really use. The approximate (fixed-offset) branch of departureTimestamp()
// never normalizes, so no check is needed there. Leading space matches the
// sentence-part convention in timingSentence().
function departureDstSkipNote() {
  const value = cleanTimeString(state.params?.departTime);
  if (!value || routeTimeContext().approximate) return "";
  const [hours, minutes] = value.split(":").map(Number);
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes);
  if (date.getHours() === hours && date.getMinutes() === minutes) return "";
  return ` Daylight saving time skips a ${value} departure today, so estimates leave at ${formatClock(date.getTime())}.`;
}

function candidateTiming(candidate) {
  if (!timing || state.params?.mode !== "route") return null;
  const departureMs = departureTimestamp();
  const durationSeconds = state.route?.durationSeconds;
  if (!departureMs || !Number.isFinite(durationSeconds) || !Number.isFinite(candidate.routeProgress)) return null;
  const arrivalMs = timing.estimateArrivalMs({
    departureMs,
    routeProgress: candidate.routeProgress,
    routeDurationSeconds: durationSeconds,
    addedMinutes: candidate.addedMinutes
  });
  const sun = timing.sunTimes(arrivalMs, candidate.lat, candidate.lng);
  if (!Number.isFinite(arrivalMs) || !sun) return null;
  const habitat = timing.inferStopTiming(candidate.name);
  const assessment = timing.assessArrival({
    arrivalMs,
    sunriseMs: sun.sunriseMs,
    sunsetMs: sun.sunsetMs,
    polar: sun.polar,
    window: habitat.window
  });
  if (!assessment) return null;
  return { arrivalMs, sun, habitat, assessment, lng: candidate.lng };
}

function formatClock(ms, context = routeTimeContext(ms)) {
  if (!context.approximate) {
    return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return new Date(ms + context.offsetMinutes * 60000)
    .toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: "UTC" });
}

// Day marker (" +1d", " -1d", …) appended to an arrival clock when the
// displayed arrival date differs from the displayed departure date, so
// tomorrow's 1:05 AM is distinguishable from today's. Days are counted on the
// clocks the user actually sees: the departure on the origin's displayed
// clock and the arrival on the stop's (they differ when the route crosses
// time zones — a 10 PM west-coast departure heading east already reads as
// "tomorrow" on an eastern stop's clock, which must not swallow the arrival's
// real +1d). The difference can be negative: a 12:15 AM departure reaching a
// stop displayed an hour farther west can arrive at 11:45 PM on the previous
// displayed date, which must read " -1d" rather than look a day late.
// Browser-local calendar days are used when the context is exact,
// fixed-offset days when it is approximate.
function arrivalDayMarker(arrivalMs, context) {
  const departureMs = departureTimestamp();
  if (departureMs === null || !Number.isFinite(arrivalMs)) return "";
  let days;
  if (context.approximate) {
    days = timing?.calendarDaysApart?.({
      fromMs: departureMs,
      toMs: arrivalMs,
      fromOffsetMinutes: routeTimeContext(departureMs).offsetMinutes,
      toOffsetMinutes: context.offsetMinutes
    });
  } else {
    const localDayStartMs = (ms) => {
      const local = new Date(ms);
      return Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
    };
    days = Math.round((localDayStartMs(arrivalMs) - localDayStartMs(departureMs)) / 86400000);
  }
  return Number.isFinite(days) && days !== 0 ? ` ${days > 0 ? `+${days}` : days}d` : "";
}

// The one arrival-clock string every surface (chips, details, report) shares:
// clock time plus the overnight day marker.
function arrivalClockLabel(stopTiming, context = stopTimeContext(stopTiming.lng, stopTiming.arrivalMs)) {
  return `${formatClock(stopTiming.arrivalMs, context)}${arrivalDayMarker(stopTiming.arrivalMs, context)}`;
}

function timingChipLabel(stopTiming) {
  switch (stopTiming.assessment.quality) {
    case "prime": return "prime time";
    case "good": return "good timing";
    case "fair": return "ok timing";
    case "dark": return "in the dark";
    default: return stopTiming.habitat.bestLabel;
  }
}

function timingSentence(stopTiming) {
  const context = stopTimeContext(stopTiming.lng, stopTiming.arrivalMs);
  const arrival = arrivalClockLabel(stopTiming, context);
  const habitatName = stopTiming.habitat.habitat === "general" ? "This stop" : `This ${stopTiming.habitat.habitat} stop`;
  // Each solar clock gets a context sampled at its own instant: a sunrise or
  // sunset can sit on the far side of a DST transition from the arrival, where
  // the arrival's offset would misstate it by an hour.
  const sunPart = stopTiming.sun.polar
    ? ""
    : ` Sunrise ${formatClock(stopTiming.sun.sunriseMs, stopTimeContext(stopTiming.lng, stopTiming.sun.sunriseMs))},` +
      ` sunset ${formatClock(stopTiming.sun.sunsetMs, stopTimeContext(stopTiming.lng, stopTiming.sun.sunsetMs))}.`;
  const zonePart = context.approximate ? " Times are approximate local time at this stop." : "";
  return `You'd reach this stop around ${arrival} — ${stopTiming.assessment.note}. ${habitatName} is ${stopTiming.habitat.bestLabel}.${sunPart}${zonePart}${departureDstSkipNote()}`;
}

function renderResultsIfPresent() {
  if (!state.candidatePool.length && !state.results.length) {
    els.liferCount.textContent = state.lifeList.species.size ? "0" : "-";
    renderInsights();
    return;
  }
  renderResults();
  renderMarkers();
  renderReport();
  if (state.selectedId) {
    const candidate = candidateById(state.selectedId);
    if (candidate) renderDetails(candidate);
  }
}

function applyLifeListToCurrentResults() {
  const pool = state.candidatePool;
  if (!pool.length) return;
  const lifeList = state.lifeList.species;
  const stops = state.restoredSelectedStop ? pool.concat(state.restoredSelectedStop) : pool;
  for (const candidate of stops) {
    candidate.liferSpecies = lifeList.size
      ? Array.from(candidate.species.values()).filter(obs => !isSeenObservation(obs, lifeList))
      : [];
  }
  if (state.balanceLocked) {
    // Saved trips contain only the original top stops. Preserve their scores and order.
    state.results = pool.filter(matchesListFilter);
  } else {
    scoreCandidates(pool, { ...state.params, lifeList });
    deriveVisibleResults();
  }
  if (state.selectedId && !matchesListFilter(candidateById(state.selectedId))) {
    state.selectedId = null;
    els.detailsPanel.hidden = true;
  }
}

function matchesListFilter(candidate) {
  return !state.birdLists.missingOnly || Boolean(candidate?.liferSpecies?.length);
}

function parseLifeListText(text, fileName = "") {
  const rows = parseDelimitedRows(text);
  if (!rows.length) {
    return { source: sourceFromFileName(fileName), species: new Set(), displayNames: [] };
  }

  const header = rows[0].map(normalizeHeader);
  const hasHeader = hasLifeListHeader(header);
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const source = detectLifeListSource(header, fileName);
  const indexes = {
    common: findHeaderIndex(header, ["commonname", "comname", "englishname", "taxoncommonname", "preferredcommonname", "common"]),
    scientific: findHeaderIndex(header, ["scientificname", "sciname", "taxonname", "taxonlatinname", "name", "latinname"]),
    speciesCode: findHeaderIndex(header, ["speciescode"]),
    iconic: findHeaderIndex(header, ["iconictaxonname", "iconictaxon"]),
    category: findHeaderIndex(header, ["category"])
  };
  const aliases = new Set();
  const displayNames = new Map();

  for (const row of dataRows) {
    if (!row.some((value) => String(value || "").trim())) continue;
    if (indexes.iconic >= 0 && !isBirdIconicTaxon(row[indexes.iconic])) continue;
    if (indexes.category >= 0 && row[indexes.category] && normalizeName(row[indexes.category]) !== "species") continue;

    const names = [];
    if (hasHeader) {
      names.push(row[indexes.common], row[indexes.scientific], row[indexes.speciesCode]);
    } else {
      names.push(row.find((value) => looksLikeSpeciesName(value)));
    }

    let display = cleanSpeciesName(row[indexes.common]) || cleanSpeciesName(row[indexes.scientific]);
    for (const name of names) {
      const cleaned = cleanSpeciesName(name);
      const normalized = normalizeName(cleaned);
      if (!normalized) continue;
      aliases.add(normalized);
      if (!display) display = cleaned;
    }
    if (display) displayNames.set(normalizeName(display), display);
  }

  return {
    source,
    species: aliases,
    displayNames: Array.from(displayNames.values()).sort((a, b) => a.localeCompare(b))
  };
}

function parseDelimitedRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const delimiter = detectDelimiter(text);

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (char === '"') {
      if (quoted && next === '"') {
        cell += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows
    .map((items) => items.map((item) => item.trim()))
    .filter((items) => items.some(Boolean));
}

function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  const candidates = [",", "\t", ";"];
  return candidates
    .map((delimiter) => ({ delimiter, count: firstLine.split(delimiter).length }))
    .sort((a, b) => b.count - a.count)[0].delimiter;
}

function hasLifeListHeader(header) {
  return header.some((name) => [
    "commonname",
    "comname",
    "scientificname",
    "sciname",
    "taxonname",
    "speciescode",
    "iconictaxonname",
    "observedon"
  ].includes(name));
}

function detectLifeListSource(header, fileName) {
  if (header.some((name) => ["iconictaxonname", "taxonid", "observedon", "qualitygrade"].includes(name))) return "iNaturalist";
  if (header.some((name) => ["speciescode", "subid", "checklistid", "locationid", "taxonomicorder"].includes(name))) return "eBird";
  return sourceFromFileName(fileName);
}

function sourceFromFileName(fileName) {
  const name = normalizeName(fileName);
  if (name.includes("inaturalist") || name.includes("inat")) return "iNaturalist";
  if (name.includes("ebird")) return "eBird";
  return "life-list";
}

function findHeaderIndex(header, options) {
  return header.findIndex((name) => options.includes(name));
}

function normalizeHeader(value) {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isBirdIconicTaxon(value) {
  const normalized = normalizeName(value);
  return !normalized || normalized === "aves" || normalized === "birds" || normalized === "bird";
}

function looksLikeSpeciesName(value) {
  const text = cleanSpeciesName(value);
  return text.length >= 3 && /[a-z]/i.test(text) && !/^\d+([./-]\d+)*$/.test(text);
}

function cleanSpeciesName(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

function clearSearchArtifacts() {
  state.searchUrl = null;
  state.results = [];
  state.candidatePool = [];
  state.restoredSelectedStop = null;
  state.balanceLocked = false;
  syncBalanceControls();
  state.selectedId = null;
  state.comparisonIds = [];
  state.pinnedIds = [];
  state.itinerary = null;
  state.itineraryRequestId += 1;
  state.warnings = [];
  clearWeatherAlerts();
  state.route = null;
  state.routeName = "";
  state.origin = null;
  state.destination = null;
  state.areaCenter = null;
  state.sightings = [];
  state.sightingLocations = [];
  state.selectedSightingId = null;
  clearFieldErrors();
  clearWarning();
  els.report.innerHTML = "";
  els.detailsPanel.hidden = true;
  const selectedOrigin = autocomplete.origin.resolved;
  state.currentLocation = selectedOrigin?.userLocation && selectedOrigin.name === els.origin.value.trim()
    ? { lat: selectedOrigin.lat, lng: selectedOrigin.lng }
    : null;
  if (state.mapAdapter) {
    state.mapAdapter.clear();
    if (state.currentLocation) state.mapAdapter.setCurrentLocation(state.currentLocation);
  }
  els.resultsList.className = "results-list empty";
  els.resultsList.innerHTML = `<div class="empty-state search-loading"><i data-lucide="loader"></i><p>${state.mode === "species" ? "Mapping sightings..." : state.mode === "area" ? "Searching area..." : "Searching route corridor..."}</p></div>`;
  // A failed search must not leave the previous search's summary, mileage,
  // or arrival-order toggle next to an empty results list.
  els.orderToggle.hidden = true;
  els.resultContext.textContent = "Searching...";
  els.routeDistance.textContent = "-";
  els.notableCount.textContent = "-";
  els.hotspotCount.textContent = "-";
  els.candidateCount.textContent = "-";
  els.liferCount.textContent = state.lifeList.species.size ? "0" : "-";
  renderInsights();
  renderRouteTradeoff();
  renderComparison();
  renderItineraryBuilder();
  if (window.lucide) window.lucide.createIcons();
}

function setBusy(isBusy) {
  const controls = [
    ...els.form.querySelectorAll("button, input, select, textarea"),
    els.shareTripButton,
    els.shareReportButton,
    els.downloadReportButton,
    els.settingsButton,
    els.tripName,
    els.savedTripSelect,
    els.saveTripButton,
    els.loadTripButton,
    els.deleteTripButton,
    els.clearComparisonButton,
    els.clearItinerary,
    els.downloadGpxButton
  ];

  controls.forEach((control) => {
    if (control === els.maxStops && state.mode === "find") {
      control.disabled = true;
      return;
    }
    if ((control === els.maxDetour || control === els.skipMiles || control === els.departTime) && state.mode !== "route") {
      control.disabled = true;
      return;
    }
    control.disabled = isBusy || (control === els.downloadReportButton && exportingReport);
  });
  if (!isBusy) {
    updateSavedTripControls();
    updateResultsActions();
  }
}

function setStatus(title, message) {
  els.progressTitle.textContent = title;
  els.progressMessage.textContent = message;
}

async function apiJson(url, options = {}) {
  const response = await fetch(url, {
    headers: {
      "accept": "application/json",
      ...(options.token ? { "x-ebird-api-token": options.token } : {})
    },
    signal: options.signal
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (
      String(url).startsWith("/api/ebird/")
      && [401, 403, 429].includes(response.status)
      && payload.code !== "RATE_LIMITED"
    ) {
      revealEbirdTokenForError(response.status, options.token ? "personal" : "shared", { prompt: !options.background });
    }
    const base = payload.error || response.statusText || "Request failed";
    const detail = detailText(payload.details);
    const error = new Error(detail ? `${base} — ${detail}` : base);
    error.status = response.status;
    error.code = payload.code;
    error.details = payload.details;
    throw error;
  }
  return payload;
}

function detailText(details) {
  if (!details) return "";
  if (typeof details === "string") return truncate(details, 240);
  if (typeof details === "object") {
    if (typeof details.message === "string" && details.message) return truncate(details.message, 240);
    if (typeof details.code === "string" && details.code) return details.code;
    try {
      return truncate(JSON.stringify(details), 240);
    } catch {
      return "";
    }
  }
  return truncate(String(details), 240);
}

function truncate(value, max) {
  const text = String(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

async function geocodeField(field, query, provider) {
  const currentLocation = parseCurrentLocationFallback(query, provider);
  if (currentLocation) return currentLocation;

  const cached = autocomplete[field]?.resolved;
  if (cached && cached.name === query && (cached.userLocation || cached.provider === provider)) {
    return cached;
  }
  let matches;
  try {
    matches = await apiJson(`/api/geocode?q=${encodeURIComponent(query)}&provider=${provider}`);
  } catch (error) {
    setFieldError(field, `Lookup failed: ${error.message}`);
    throw new Error(`${fieldLabel(field)} lookup failed`);
  }
  if (!matches.length) {
    setFieldError(field, `No match for "${query}". Try a more specific place or "City, ST".`);
    throw new Error(`Could not geocode ${field}: ${query}`);
  }
  return matches[0];
}

function formatCurrentLocationFallback(lat, lng) {
  return `Current location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
}

function parseCurrentLocationFallback(query, provider) {
  const match = String(query || "").trim().match(/^Current location \((-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\)$/);
  if (!match) return null;

  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }

  return {
    name: formatCurrentLocationFallback(lat, lng),
    lat,
    lng,
    provider,
    userLocation: true
  };
}

// Geolocation plus reverse geocoding can take ~30s, and a search's setBusy(false)
// re-enables the button meanwhile. Each lookup takes a ticket; one superseded
// by another click or abandoned by a search must not touch the origin.
let currentLocationRequestId = 0;

function abandonCurrentLocationLookup({ clearMarker = false } = {}) {
  if (clearMarker) {
    state.currentLocation = null;
    if (state.mapAdapter) state.mapAdapter.clearCurrentLocation();
  }
  currentLocationRequestId += 1;
  els.useCurrentLocationButton.disabled = false;
  const label = els.useCurrentLocationLabel;
  if (label.dataset.idleLabel) label.textContent = label.dataset.idleLabel;
}

async function useCurrentLocationForOrigin() {
  if (!("geolocation" in navigator)) {
    setFieldError("origin", "This browser does not support location access.");
    return;
  }
  const button = els.useCurrentLocationButton;
  const label = els.useCurrentLocationLabel;
  // Read once: a second click mid-lookup would otherwise save "Locating…".
  label.dataset.idleLabel ||= label.textContent;
  const requestId = ++currentLocationRequestId;
  const originBefore = els.origin.value;
  // Typing a different origin meanwhile also wins over a late location.
  const isCurrent = () => requestId === currentLocationRequestId && els.origin.value === originBefore;
  button.disabled = true;
  label.textContent = "Locating…";
  clearFieldErrors();
  try {
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 60000
      });
    });
    const lat = Number(position.coords.latitude);
    const lng = Number(position.coords.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error("Location coordinates were unavailable.");
    }
    if (!isCurrent()) return;
    state.currentLocation = { lat, lng };
    if (state.mapAdapter) state.mapAdapter.setCurrentLocation(state.currentLocation);
    const provider = providerFromInput();
    label.textContent = "Resolving…";
    let displayName = "";
    try {
      const reverse = await apiJson(
        `/api/reverse-geocode?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&provider=${provider}`
      );
      displayName = reverse && typeof reverse.name === "string" ? reverse.name.trim() : "";
    } catch {
      displayName = "";
    }
    if (!isCurrent()) return;
    if (!displayName) {
      displayName = formatCurrentLocationFallback(lat, lng);
    }
    els.origin.value = displayName;
    autocomplete.origin.resolved = {
      name: displayName,
      lat,
      lng,
      provider,
      userLocation: true
    };
    autocomplete.origin.items = [];
    autocomplete.origin.activeIndex = -1;
    autocomplete.origin.lastQuery = displayName;
    hideAutocomplete("origin");
    unlockSharedField("origin");
    updateInputSummaries();
    savePreferences();
    refreshSharedUrlIfPresent();
  } catch (error) {
    if (!isCurrent()) return;
    const message = describeGeolocationError(error);
    setFieldError("origin", message);
  } finally {
    if (requestId === currentLocationRequestId) {
      button.disabled = false;
      label.textContent = label.dataset.idleLabel;
    }
  }
}

function describeGeolocationError(error) {
  if (!error) return "Could not get current location.";
  if (typeof error.code === "number") {
    if (error.code === 1) return "Location permission was denied. Enable it in your browser settings to use this option.";
    if (error.code === 2) return "Could not determine your location right now. Try again or enter it manually.";
    if (error.code === 3) return "Location request timed out. Try again or enter your origin manually.";
  }
  return error.message || "Could not get current location.";
}

function setupLocationAutocomplete(field) {
  const inputEl = els[field];
  const listEl = els[`${field}Suggestions`];
  if (!inputEl || !listEl) return;
  const ctx = autocomplete[field];
  ctx.listEl = listEl;

  inputEl.addEventListener("input", () => {
    unlockSharedField(field);
    if (field === "origin") abandonCurrentLocationLookup({ clearMarker: true });
    ctx.resolved = null;
    // A highlight belongs to the text it was made against.
    setAutocompleteActive(field, -1);
    const value = inputEl.value.trim();
    if (ctx.timer) clearTimeout(ctx.timer);
    if (ctx.controller) {
      ctx.controller.abort();
      ctx.controller = null;
    }
    if (value.length < 3) {
      hideAutocomplete(field);
      return;
    }
    if (value === ctx.lastQuery && ctx.items.length) {
      // Re-render: the list may still show an aborted fetch's "Searching…".
      renderAutocompleteItems(field);
      return;
    }
    ctx.timer = setTimeout(() => fetchAutocomplete(field, value), 250);
  });

  inputEl.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (ctx.timer) clearTimeout(ctx.timer);
      ctx.controller?.abort();
      ctx.controller = null;
      hideAutocomplete(field);
      return;
    }
    // Items fetched for other text (still on screen, or hidden behind
    // "Searching…") must not be navigable or selectable with Enter.
    if (listEl.hidden || !ctx.items.length || inputEl.value.trim() !== ctx.lastQuery) {
      if (event.key === "ArrowDown" && inputEl.value.trim().length >= 3) {
        event.preventDefault();
        fetchAutocomplete(field, inputEl.value.trim());
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveAutocompleteSelection(field, 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveAutocompleteSelection(field, -1);
    } else if (event.key === "Enter") {
      if (ctx.activeIndex >= 0) {
        event.preventDefault();
        selectAutocompleteItem(field, ctx.activeIndex);
      }
    }
  });

  inputEl.addEventListener("blur", () => {
    // Defer so a click on a suggestion can register before we hide.
    // A quick return to the input has already reopened the menu.
    setTimeout(() => {
      if (document.activeElement !== inputEl) hideAutocomplete(field);
    }, 120);
  });

  inputEl.addEventListener("focus", () => {
    if (ctx.items.length && inputEl.value.trim() === ctx.lastQuery) {
      openAutocomplete(field);
    }
  });
}

async function fetchAutocomplete(field, query) {
  const ctx = autocomplete[field];
  const provider = providerFromInput();
  if (ctx.controller) ctx.controller.abort();
  const controller = new AbortController();
  ctx.controller = controller;
  renderAutocompleteStatus(field, "loading");
  try {
    const matches = await apiJson(
      `/api/geocode?q=${encodeURIComponent(query)}&provider=${provider}`,
      { signal: controller.signal }
    );
    if (ctx.controller !== controller) return;
    ctx.lastQuery = query;
    ctx.items = Array.isArray(matches) ? matches : [];
    ctx.activeIndex = -1;
    renderAutocompleteItems(field);
  } catch (error) {
    if (error.name === "AbortError") return;
    if (ctx.controller !== controller) return;
    ctx.items = [];
    ctx.activeIndex = -1;
    renderAutocompleteStatus(field, "empty");
  } finally {
    if (ctx.controller === controller) ctx.controller = null;
  }
}

function renderAutocompleteStatus(field, kind) {
  const ctx = autocomplete[field];
  const listEl = ctx.listEl;
  if (!listEl) return;
  listEl.innerHTML = "";
  const li = document.createElement("li");
  li.className = kind === "loading" ? "is-loading" : "is-empty";
  li.textContent = kind === "loading" ? "Searching…" : "No matches.";
  listEl.appendChild(li);
  openAutocomplete(field);
}

function renderAutocompleteItems(field) {
  const ctx = autocomplete[field];
  const listEl = ctx.listEl;
  if (!listEl) return;
  listEl.innerHTML = "";
  if (!ctx.items.length) {
    renderAutocompleteStatus(field, "empty");
    return;
  }
  ctx.items.forEach((item, index) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.id = `${field}AutocompleteOption${index}`;
    li.setAttribute("aria-selected", "false");
    li.dataset.index = String(index);
    li.innerHTML = `<i data-lucide="map-pin"></i><span class="ac-name"></span>`;
    li.querySelector(".ac-name").textContent = item.name || "";
    li.addEventListener("mousedown", (event) => {
      event.preventDefault();
      selectAutocompleteItem(field, index);
    });
    li.addEventListener("mouseenter", () => setAutocompleteActive(field, index));
    listEl.appendChild(li);
  });
  if (window.lucide) window.lucide.createIcons();
  openAutocomplete(field);
}

function openAutocomplete(field) {
  const ctx = autocomplete[field];
  const inputEl = els[field];
  if (!ctx.listEl) return;
  // A lookup that finishes after the user has left the field must not pop
  // the menu over other controls; focus reopens it from ctx.items.
  if (inputEl && document.activeElement !== inputEl) return;
  ctx.listEl.hidden = false;
  if (inputEl) inputEl.setAttribute("aria-expanded", "true");
}

function hideAutocomplete(field) {
  const ctx = autocomplete[field];
  const inputEl = els[field];
  if (ctx.listEl) ctx.listEl.hidden = true;
  if (inputEl) {
    inputEl.setAttribute("aria-expanded", "false");
    inputEl.removeAttribute("aria-activedescendant");
  }
  ctx.activeIndex = -1;
}

function moveAutocompleteSelection(field, delta) {
  const ctx = autocomplete[field];
  if (!ctx.items.length) return;
  setAutocompleteActive(field, steppedIndex(ctx.activeIndex, delta, ctx.items.length));
}

function setAutocompleteActive(field, index) {
  const ctx = autocomplete[field];
  const inputEl = els[field];
  if (!ctx.listEl) return;
  ctx.activeIndex = index;
  if (index < 0 && inputEl) inputEl.removeAttribute("aria-activedescendant");
  Array.from(ctx.listEl.children).forEach((li, i) => {
    const isActive = i === index;
    li.classList.toggle("is-active", isActive);
    li.setAttribute("aria-selected", String(isActive));
    if (isActive && inputEl && li.id) {
      inputEl.setAttribute("aria-activedescendant", li.id);
      li.scrollIntoView({ block: "nearest" });
    }
  });
}

function selectAutocompleteItem(field, index) {
  const ctx = autocomplete[field];
  const item = ctx.items[index];
  const inputEl = els[field];
  if (!item || !inputEl) return;
  if (field === "origin") abandonCurrentLocationLookup({ clearMarker: true });
  inputEl.value = item.name || "";
  ctx.resolved = item;
  ctx.lastQuery = item.name || "";
  hideAutocomplete(field);
  clearFieldErrors();
  if (inputEl === els.origin || inputEl === els.destination) {
    unlockSharedField(field);
    savePreferences();
  }
  // Accepting a suggestion assigns the value programmatically (no input
  // event), so invalidate any loaded /t/<slug> snapshot URL here too.
  refreshSharedUrlIfPresent();
}

function handleAutocompleteOutsideClick(event) {
  for (const field of ["origin", "destination"]) {
    const ctx = autocomplete[field];
    const inputEl = els[field];
    if (!ctx.listEl || ctx.listEl.hidden) continue;
    if (event.target === inputEl) continue;
    if (ctx.listEl.contains(event.target)) continue;
    hideAutocomplete(field);
  }
  if (els.speciesSuggestions && !els.speciesSuggestions.hidden
    && event.target !== els.speciesQuery
    && !els.speciesSuggestions.contains(event.target)) {
    hideSpeciesAutocomplete();
  }
}

function setupSpeciesAutocomplete() {
  const inputEl = els.speciesQuery;
  const listEl = els.speciesSuggestions;
  if (!inputEl || !listEl) return;
  const ctx = speciesAutocomplete;

  inputEl.addEventListener("input", () => {
    unlockSharedField("speciesQuery");
    state.species = null;
    clearSpeciesError();
    setSpeciesActive(-1);
    const value = inputEl.value.trim();
    if (ctx.timer) clearTimeout(ctx.timer);
    if (ctx.controller) {
      ctx.controller.abort();
      ctx.controller = null;
    }
    if (value.length < 2) {
      hideSpeciesAutocomplete();
      return;
    }
    if (value === ctx.lastQuery && ctx.items.length) {
      renderSpeciesItems();
      return;
    }
    ctx.timer = setTimeout(() => fetchSpeciesAutocomplete(value), 220);
  });

  inputEl.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (ctx.timer) clearTimeout(ctx.timer);
      ctx.controller?.abort();
      ctx.controller = null;
      hideSpeciesAutocomplete();
      return;
    }
    if (listEl.hidden || !ctx.items.length || inputEl.value.trim() !== ctx.lastQuery) {
      if (event.key === "ArrowDown" && inputEl.value.trim().length >= 2) {
        event.preventDefault();
        fetchSpeciesAutocomplete(inputEl.value.trim());
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveSpeciesSelection(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveSpeciesSelection(-1);
    } else if (event.key === "Enter") {
      if (ctx.activeIndex >= 0) {
        event.preventDefault();
        selectSpeciesItem(ctx.activeIndex);
      }
    }
  });

  inputEl.addEventListener("blur", () => {
    setTimeout(() => {
      if (document.activeElement !== inputEl) hideSpeciesAutocomplete();
    }, 120);
  });

  inputEl.addEventListener("focus", () => {
    if (ctx.items.length && inputEl.value.trim() === ctx.lastQuery) {
      listEl.hidden = false;
      inputEl.setAttribute("aria-expanded", "true");
    }
  });
}

async function fetchSpeciesAutocomplete(query) {
  const ctx = speciesAutocomplete;
  const listEl = els.speciesSuggestions;
  if (ctx.controller) ctx.controller.abort();
  const controller = new AbortController();
  ctx.controller = controller;
  listEl.innerHTML = '<li class="is-loading">Searching…</li>';
  openSpeciesAutocomplete();
  try {
    const matches = await apiJson(
      `/api/ebird/taxonomy/search?q=${encodeURIComponent(query)}`,
      { signal: controller.signal, token: els.apiToken.value.trim(), background: true }
    );
    if (ctx.controller !== controller) return;
    ctx.lastQuery = query;
    ctx.items = Array.isArray(matches) ? matches : [];
    ctx.activeIndex = -1;
    renderSpeciesItems();
  } catch (error) {
    if (error.name === "AbortError") return;
    if (ctx.controller !== controller) return;
    ctx.items = [];
    ctx.activeIndex = -1;
    listEl.innerHTML = '<li class="is-empty">No matches.</li>';
    openSpeciesAutocomplete();
  } finally {
    if (ctx.controller === controller) ctx.controller = null;
  }
}

function renderSpeciesItems() {
  const ctx = speciesAutocomplete;
  const listEl = els.speciesSuggestions;
  listEl.innerHTML = "";
  if (!ctx.items.length) {
    listEl.innerHTML = '<li class="is-empty">No matches.</li>';
    openSpeciesAutocomplete();
    return;
  }
  ctx.items.forEach((item, index) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.id = `speciesAutocompleteOption${index}`;
    li.setAttribute("aria-selected", "false");
    li.dataset.index = String(index);
    li.innerHTML = `<i data-lucide="bird"></i><span class="ac-name"></span>`;
    const text = item.sciName ? `${item.comName} · ${item.sciName}` : item.comName;
    li.querySelector(".ac-name").textContent = text;
    li.addEventListener("mousedown", (event) => {
      event.preventDefault();
      selectSpeciesItem(index);
    });
    li.addEventListener("mouseenter", () => setSpeciesActive(index));
    listEl.appendChild(li);
  });
  if (window.lucide) window.lucide.createIcons();
  openSpeciesAutocomplete();
}

function openSpeciesAutocomplete() {
  // Same rule as openAutocomplete: a late lookup stays closed after blur.
  if (document.activeElement !== els.speciesQuery) return;
  els.speciesSuggestions.hidden = false;
  els.speciesQuery.setAttribute("aria-expanded", "true");
}

function moveSpeciesSelection(delta) {
  const ctx = speciesAutocomplete;
  if (!ctx.items.length) return;
  setSpeciesActive(steppedIndex(ctx.activeIndex, delta, ctx.items.length));
}

// Arrow-key step through a suggestion list, wrapping at both ends. With
// nothing highlighted (-1), ArrowUp lands on the last item, not the one
// before it.
function steppedIndex(activeIndex, delta, length) {
  const start = activeIndex < 0 && delta < 0 ? 0 : activeIndex;
  return (((start + delta) % length) + length) % length;
}

function setSpeciesActive(index) {
  const ctx = speciesAutocomplete;
  const listEl = els.speciesSuggestions;
  ctx.activeIndex = index;
  if (index < 0) els.speciesQuery.removeAttribute("aria-activedescendant");
  Array.from(listEl.children).forEach((li, i) => {
    const isActive = i === index;
    li.classList.toggle("is-active", isActive);
    li.setAttribute("aria-selected", String(isActive));
    if (isActive && li.id) {
      els.speciesQuery.setAttribute("aria-activedescendant", li.id);
      li.scrollIntoView({ block: "nearest" });
    }
  });
}

function selectSpeciesItem(index) {
  const ctx = speciesAutocomplete;
  const item = ctx.items[index];
  if (!item) return;
  els.speciesQuery.value = item.comName;
  state.species = { speciesCode: item.speciesCode, comName: item.comName, sciName: item.sciName };
  ctx.lastQuery = item.comName;
  clearSpeciesError();
  hideSpeciesAutocomplete();
  unlockSharedField("speciesQuery");
  savePreferences();
  // Same as location autocomplete: programmatic assignment fires no event.
  refreshSharedUrlIfPresent();
}

function hideSpeciesAutocomplete() {
  const listEl = els.speciesSuggestions;
  if (listEl) listEl.hidden = true;
  if (els.speciesQuery) {
    els.speciesQuery.setAttribute("aria-expanded", "false");
    els.speciesQuery.removeAttribute("aria-activedescendant");
  }
  speciesAutocomplete.activeIndex = -1;
}

// --- Target species rows ---

const targetRowsState = {
  // Unbounded by design: one small server-capped array per distinct query.
  taxonomy: new Map(), // normalized name -> Promise<matches[]|null>
  contexts: new WeakMap() // row element -> { acTimer, valToken, items, activeIndex }
};

function targetRowContext(row) {
  let ctx = targetRowsState.contexts.get(row);
  if (!ctx) {
    ctx = { acTimer: 0, valToken: 0, items: [], activeIndex: -1 };
    targetRowsState.contexts.set(row, ctx);
  }
  return ctx;
}

function cleanTargetName(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function targetRowInputs() {
  return Array.from(els.targetRows.querySelectorAll(".target-row input"));
}

function serializeTargetRows() {
  return targetRowInputs()
    .map((input) => cleanTargetName(input.value))
    .filter(Boolean)
    .join("\n");
}

function syncTargetsFromRows() {
  els.targets.value = serializeTargetRows();
  unlockSharedField("targets");
  updateInputSummaries();
  // Every call site is a user edit in the target-row editor (typing, removal,
  // paste, autocomplete pick) — hydration writes els.targets directly and
  // renderTargetRows() never calls back here — so persist right away instead
  // of waiting for an unrelated savePreferences() trigger. The account write
  // this queues is debounced in queueProfileUpsert().
  savePreferences();
  // Row removal, list paste, and suggestion picks mutate the hidden textarea
  // programmatically (no form input/change event), so invalidate any loaded
  // /t/<slug> snapshot URL here. Hydration never calls this — it only renders
  // rows from the textarea — so an unedited shared trip keeps its short URL.
  refreshSharedUrlIfPresent();
}

function renderTargetRows() {
  if (!els.targetRows || !els.targets) return;
  const names = els.targets.value.split(/\n|,/).map(cleanTargetName).filter(Boolean);
  if (els.targetRows.childElementCount && serializeTargetRows() === names.join("\n")) return;
  els.targetRows.innerHTML = "";
  for (const name of names) els.targetRows.appendChild(createTargetRow(name));
  els.targetRows.appendChild(createTargetRow(""));
  if (window.lucide) window.lucide.createIcons();
}

function createTargetRow(name) {
  const row = document.createElement("div");
  row.className = "target-row";
  row.dataset.state = "empty";

  const wrap = document.createElement("div");
  wrap.className = "autocomplete";
  const input = document.createElement("input");
  input.type = "text";
  input.value = name;
  input.placeholder = "Add a species";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-label", "Target species");
  const status = document.createElement("span");
  status.className = "target-status";
  status.setAttribute("aria-hidden", "true");
  status.hidden = true;
  const list = document.createElement("ul");
  list.className = "autocomplete-list";
  list.setAttribute("role", "listbox");
  list.hidden = true;
  wrap.append(input, status, list);

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "target-remove";
  remove.setAttribute("aria-label", "Remove target species");
  remove.innerHTML = '<i data-lucide="x"></i>';

  const hint = document.createElement("small");
  hint.className = "target-hint";
  hint.hidden = true;

  row.append(wrap, remove, hint);

  input.addEventListener("input", () => handleTargetRowInput(row));
  input.addEventListener("keydown", (event) => handleTargetRowKeydown(row, event));
  input.addEventListener("blur", () => handleTargetRowBlur(row));
  input.addEventListener("paste", (event) => handleTargetRowPaste(row, event));
  remove.addEventListener("click", () => removeTargetRow(row));

  if (name) scheduleTargetRowValidation(row);
  return row;
}

function ensureTargetAddRow() {
  const inputs = targetRowInputs();
  const last = inputs[inputs.length - 1];
  if (!last || cleanTargetName(last.value)) {
    const row = createTargetRow("");
    els.targetRows.appendChild(row);
    if (window.lucide) window.lucide.createIcons();
  }
}

function removeTargetRow(row) {
  row.remove();
  syncTargetsFromRows();
  ensureTargetAddRow();
}

function commitTargetRow(row) {
  const input = row.querySelector("input");
  if (!cleanTargetName(input.value)) return;
  hideTargetRowAutocomplete(row);
  ensureTargetAddRow();
  const inputs = targetRowInputs();
  const next = inputs[inputs.indexOf(input) + 1];
  if (next) next.focus();
}

function handleTargetRowInput(row) {
  const ctx = targetRowContext(row);
  const input = row.querySelector("input");
  if (input.value.includes(",")) {
    hideTargetRowAutocomplete(row);
    splitTargetRowValue(row);
    return;
  }
  syncTargetsFromRows();
  scheduleTargetRowValidation(row);
  const value = cleanTargetName(input.value);
  if (ctx.acTimer) clearTimeout(ctx.acTimer);
  if (value.length < 2) {
    hideTargetRowAutocomplete(row);
    return;
  }
  ctx.acTimer = setTimeout(() => fetchTargetRowAutocomplete(row, value), 220);
}

function handleTargetRowKeydown(row, event) {
  const ctx = targetRowContext(row);
  const listEl = row.querySelector(".autocomplete-list");
  if (!listEl.hidden && ctx.items.length) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveTargetRowSelection(row, 1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveTargetRowSelection(row, -1);
      return;
    }
    if (event.key === "Escape") {
      hideTargetRowAutocomplete(row);
      return;
    }
    if (event.key === "Enter" && ctx.activeIndex >= 0) {
      event.preventDefault();
      selectTargetRowItem(row, ctx.activeIndex);
      commitTargetRow(row);
      return;
    }
  }
  if (event.key === "Enter") {
    event.preventDefault();
    commitTargetRow(row);
  }
}

function handleTargetRowBlur(row) {
  setTimeout(() => {
    hideTargetRowAutocomplete(row);
    const input = row.querySelector("input");
    if (!input || document.activeElement === input) return;
    if (!cleanTargetName(input.value) && row !== els.targetRows.lastElementChild) {
      removeTargetRow(row);
    } else {
      ensureTargetAddRow();
    }
  }, 120);
}

function handleTargetRowPaste(row, event) {
  const text = event.clipboardData?.getData("text") || "";
  if (!/[\n,]/.test(text)) return;
  event.preventDefault();
  const input = row.querySelector("input");
  // Newlines are stripped when assigned to an input's value; commas survive
  // and split identically.
  input.value = text.replace(/\r\n?|\n/g, ",");
  splitTargetRowValue(row);
}

function splitTargetRowValue(row) {
  const input = row.querySelector("input");
  const names = input.value.split(/\n|,/).map(cleanTargetName).filter(Boolean);
  input.value = names[0] || "";
  let anchor = row;
  for (const name of names.slice(1)) {
    const newRow = createTargetRow(name);
    anchor.after(newRow);
    anchor = newRow;
  }
  scheduleTargetRowValidation(row);
  syncTargetsFromRows();
  if (window.lucide) window.lucide.createIcons();
  if (cleanTargetName(anchor.querySelector("input").value)) {
    commitTargetRow(anchor);
  } else {
    ensureTargetAddRow();
  }
}

function hideTargetRowAutocomplete(row) {
  const ctx = targetRowContext(row);
  if (ctx.acTimer) {
    clearTimeout(ctx.acTimer);
    ctx.acTimer = 0;
  }
  const listEl = row.querySelector(".autocomplete-list");
  const input = row.querySelector("input");
  if (listEl) listEl.hidden = true;
  if (input) input.setAttribute("aria-expanded", "false");
  ctx.activeIndex = -1;
}

async function fetchTargetRowAutocomplete(row, query) {
  const ctx = targetRowContext(row);
  const input = row.querySelector("input");
  const listEl = row.querySelector(".autocomplete-list");
  listEl.innerHTML = '<li class="is-loading">Searching…</li>';
  listEl.hidden = false;
  input.setAttribute("aria-expanded", "true");
  const items = await targetTaxonomyLookup(query);
  if (cleanTargetName(input.value) !== query || listEl.hidden) return;
  if (!items || !items.length) {
    ctx.items = [];
    // Hide rather than show "No matches." — the dropdown would cover the
    // did-you-mean hint rendered directly below the input.
    hideTargetRowAutocomplete(row);
    return;
  }
  ctx.items = items;
  ctx.activeIndex = -1;
  listEl.innerHTML = "";
  items.forEach((item, index) => {
    const li = document.createElement("li");
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", "false");
    li.dataset.index = String(index);
    li.innerHTML = '<i data-lucide="bird"></i><span class="ac-name"></span>';
    li.querySelector(".ac-name").textContent = item.sciName
      ? `${item.comName} · ${item.sciName}`
      : item.comName;
    li.addEventListener("mousedown", (event) => {
      event.preventDefault();
      selectTargetRowItem(row, index);
    });
    li.addEventListener("mouseenter", () => setTargetRowActive(row, index));
    listEl.appendChild(li);
  });
  if (window.lucide) window.lucide.createIcons();
}

function moveTargetRowSelection(row, delta) {
  const ctx = targetRowContext(row);
  if (!ctx.items.length) return;
  setTargetRowActive(row, steppedIndex(ctx.activeIndex, delta, ctx.items.length));
}

function setTargetRowActive(row, index) {
  const ctx = targetRowContext(row);
  const listEl = row.querySelector(".autocomplete-list");
  ctx.activeIndex = index;
  Array.from(listEl.children).forEach((li, i) => {
    const isActive = i === index;
    li.classList.toggle("is-active", isActive);
    li.setAttribute("aria-selected", String(isActive));
    if (isActive) li.scrollIntoView({ block: "nearest" });
  });
}

function selectTargetRowItem(row, index) {
  const ctx = targetRowContext(row);
  const item = ctx.items[index];
  if (!item) return;
  const input = row.querySelector("input");
  input.value = item.comName;
  ctx.valToken += 1;
  hideTargetRowAutocomplete(row);
  syncTargetsFromRows();
  setTargetRowStatus(row, "valid", null);
}

function targetTaxonomyLookup(name) {
  const key = normalizeName(name);
  if (!key) return Promise.resolve([]);
  if (!targetRowsState.taxonomy.has(key)) {
    const promise = apiJson(
      `/api/ebird/taxonomy/search?q=${encodeURIComponent(name)}`,
      { token: els.apiToken.value.trim(), background: true }
    )
      .then((matches) => {
        if (!Array.isArray(matches)) {
          targetRowsState.taxonomy.delete(key);
          return null;
        }
        return matches;
      })
      .catch(() => {
        targetRowsState.taxonomy.delete(key);
        return null;
      });
    targetRowsState.taxonomy.set(key, promise);
  }
  return targetRowsState.taxonomy.get(key);
}

function scheduleTargetRowValidation(row) {
  const ctx = targetRowContext(row);
  const input = row.querySelector("input");
  const name = cleanTargetName(input.value);
  const token = ++ctx.valToken;
  if (!name) {
    setTargetRowStatus(row, "empty", null);
    return;
  }
  setTargetRowStatus(row, "pending", null);
  setTimeout(() => {
    if (ctx.valToken !== token) return;
    validateTargetRow(row, name, token);
  }, 300);
}

async function validateTargetRow(row, name, token) {
  const ctx = targetRowContext(row);
  const input = row.querySelector("input");
  const items = await targetTaxonomyLookup(name);
  if (ctx.valToken !== token || cleanTargetName(input.value) !== name) return;
  if (!items) {
    setTargetRowStatus(row, "unchecked", null);
    return;
  }
  const key = normalizeName(name);
  const exact = items.find((item) => normalizeName(item.comName) === key);
  let suggestion = exact ? null : items[0] || null;
  if (!exact && !suggestion) {
    suggestion = await findTargetSuggestion(name);
    if (ctx.valToken !== token || cleanTargetName(input.value) !== name) return;
  }
  setTargetRowStatus(row, exact ? "valid" : "unknown", suggestion);
}

// The server search is prefix/substring-only, so a typo near the end of a name
// ("Scarlet Tanger") returns nothing. Retry with shorter prefixes to find a
// did-you-mean candidate.
async function findTargetSuggestion(name) {
  for (let cut = name.length - 1; cut >= 3 && cut >= name.length - 6; cut -= 1) {
    const items = await targetTaxonomyLookup(name.slice(0, cut));
    if (items && items.length) return items[0];
  }
  return null;
}

function setTargetRowStatus(row, rowState, suggestion) {
  row.dataset.state = rowState;
  const status = row.querySelector(".target-status");
  const hint = row.querySelector(".target-hint");
  if (rowState === "valid") {
    status.innerHTML = '<i data-lucide="check"></i>';
    status.hidden = false;
  } else if (rowState === "unknown") {
    status.innerHTML = '<i data-lucide="triangle-alert"></i>';
    status.hidden = false;
  } else {
    status.innerHTML = "";
    status.hidden = true;
  }
  hint.textContent = "";
  if (rowState === "unknown" && suggestion?.comName) {
    hint.append("Not in the eBird taxonomy. Did you mean ");
    const fixButton = document.createElement("button");
    fixButton.type = "button";
    fixButton.className = "target-suggestion";
    fixButton.textContent = suggestion.comName;
    fixButton.addEventListener("mousedown", (event) => {
      event.preventDefault();
      applyTargetSuggestion(row, suggestion);
    });
    // Keyboard activation; can't double-fire after mousedown because applying detaches the button.
    fixButton.addEventListener("click", () => applyTargetSuggestion(row, suggestion));
    hint.append(fixButton, "?");
    hint.hidden = false;
  } else if (rowState === "unknown") {
    hint.textContent = "Not found in the eBird taxonomy. It will still be searched as typed.";
    hint.hidden = false;
  } else {
    hint.hidden = true;
  }
  if (window.lucide) window.lucide.createIcons();
}

function applyTargetSuggestion(row, item) {
  const ctx = targetRowContext(row);
  const input = row.querySelector("input");
  input.value = item.comName;
  ctx.valToken += 1;
  hideTargetRowAutocomplete(row);
  syncTargetsFromRows();
  setTargetRowStatus(row, "valid", null);
  ensureTargetAddRow();
}

function fieldLabel(field) {
  if (field === "origin" && state.mode !== "route") return "Location";
  return field === "origin" ? "Origin" : "Destination";
}

function setFieldError(field, message) {
  const errorEl = els[`${field}Error`];
  const inputEl = els[field];
  if (!errorEl) return;
  errorEl.textContent = message;
  errorEl.hidden = false;
  errorEl.setAttribute("role", "alert");
  if (inputEl) {
    inputEl.setAttribute("aria-invalid", "true");
    inputEl.setAttribute("aria-describedby", `${field}Error`);
  }
}

function clearFieldErrors() {
  clearSpeciesError();
  for (const field of ["origin", "destination"]) {
    const errorEl = els[`${field}Error`];
    const inputEl = els[field];
    if (errorEl) {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
    if (inputEl) {
      inputEl.removeAttribute("aria-invalid");
      inputEl.removeAttribute("aria-describedby");
    }
  }
}

function addWarning(message) {
  if (message && !state.warnings.includes(message)) state.warnings.push(message);
}

function renderWarnings() {
  if (!state.warnings.length) return clearWarning();
  els.warningMessage.textContent = state.warnings.join(" ");
  els.warningPanel.hidden = false;
}

// Weather is extra: load it after the results, and never hold up a search.
async function loadWeatherAlerts() {
  clearWeatherAlerts();
  const params = state.params;
  const route = params?.mode === "route" && state.route?.geometry?.coordinates ? state.route : null;
  const center = params?.mode === "area" ? state.areaCenter : null;
  if (!route && !center) return;
  const stops = displayOrderedResults();
  const points = route ? window.BirdtripWeather.routePoints(route, stops) : window.BirdtripWeather.areaPoints(center, stops);
  let result;
  try {
    result = await apiJson(`/api/weather-alerts?${new URLSearchParams(points.map(({ lat, lng }) => ["point", `${lng.toFixed(3)},${lat.toFixed(3)}`]))}`);
  } catch {
    result = { failed: points.length };
  }
  if (state.params !== params) return;
  state.weather = {
    points,
    alerts: Array.isArray(result?.alerts) ? result.alerts : [],
    failed: Number(result?.failed) || 0
  };
  renderWeatherAlerts();
  // The page's own print view was built before the alerts arrived.
  if (state.weather.alerts.length || state.weather.failed) renderReport();
}

function clearWeatherAlerts() {
  state.weather = null;
  renderWeatherAlerts();
}

function weatherAlertsMarkup() {
  const weather = state.weather;
  if (!weather) return "";
  const { when, where, forecastUrl } = window.BirdtripWeather;
  const items = weather.alerts.slice(0, 6).map((alert) => `<li>
    <a href="${escapeHtml(forecastUrl(alert, weather.points))}" target="_blank" rel="noreferrer">${escapeHtml(alert.event)}</a>, ${escapeHtml(when(alert))}
    <small>Covers ${escapeHtml(where(alert, weather.points))}</small>
  </li>`).join("");
  const more = weather.alerts.length - 6;
  const notes = [
    more > 0 ? `${more} more ${pluralize("alert", more)} not shown.` : "",
    weather.failed ? `Alerts could not be checked at ${weather.failed} of ${weather.points.length} places. Check weather.gov before you go.` : ""
  ].filter(Boolean).join(" ");
  return `${items ? `<ul>${items}</ul>` : ""}${notes ? `<p>${escapeHtml(notes)}</p>` : ""}`;
}

function renderWeatherAlerts() {
  const markup = weatherAlertsMarkup();
  els.weatherMessage.innerHTML = markup;
  els.weatherPanel.hidden = !markup;
}

function clearWarning() {
  els.warningMessage.textContent = "";
  els.warningPanel.hidden = true;
}

function routeUrl(path, origin, destination, via, provider) {
  const url = new URL(path, window.location.origin);
  url.searchParams.set("origin", `${origin.lng},${origin.lat}`);
  url.searchParams.set("destination", `${destination.lng},${destination.lat}`);
  if (via) url.searchParams.set("via", `${via.lng},${via.lat}`);
  url.searchParams.set("provider", provider);
  return `${url.pathname}${url.search}`;
}

function itineraryRouteUrl(origin, destination, stops, provider) {
  const url = new URL("/api/route-itinerary", window.location.origin);
  url.searchParams.set("origin", `${origin.lng},${origin.lat}`);
  url.searchParams.set("destination", `${destination.lng},${destination.lat}`);
  stops.forEach((stop) => url.searchParams.append("via", `${stop.lng},${stop.lat}`));
  url.searchParams.set("provider", provider);
  return `${url.pathname}${url.search}`;
}

function renderRoute(coordinates) {
  if (state.mapAdapter) state.mapAdapter.setRoute(coordinates);
}

function renderItineraryRoute(coordinates) {
  if (state.mapAdapter) state.mapAdapter.setItineraryRoute(coordinates);
}

function clearItineraryRoute() {
  if (state.mapAdapter) state.mapAdapter.clearItineraryRoute();
}

function renderArea(center, radiusKm) {
  if (state.mapAdapter) state.mapAdapter.setArea(center, radiusKm);
}

function updateRouteSummary(route) {
  els.routeDistance.textContent = miles(route.distanceMeters).toFixed(0);
  renderInsights();
}

function updateAreaSummary(radiusKm) {
  els.routeDistance.textContent = `${radiusKm} km`;
  renderInsights();
}

async function fetchRecentForSamples(samples, params, queryRadiusKm = params.radiusKm) {
  const chunks = [];
  for (let i = 0; i < samples.length; i += 4) chunks.push(samples.slice(i, i + 4));

  const all = [];
  for (let i = 0; i < chunks.length; i += 1) {
    setStatus(params.mode === "area" ? "Scanning area" : "Scanning route", `Requesting recent observations ${i * 4 + 1}-${Math.min((i + 1) * 4, samples.length)} of ${samples.length}.`);
    const batch = await Promise.all(chunks[i].map((sample) => {
      const url = `/api/ebird/recent?lat=${sample.lat}&lng=${sample.lng}&dist=${queryRadiusKm}&back=${params.recentDays}&maxResults=${ACTIVITY_MAX_RESULTS}`;
      return apiJson(url, { token: params.token })
        .then((observations) => ({
          sample,
          observations: Array.isArray(observations) ? observations : [],
          truncated: Array.isArray(observations) && observations.length >= ACTIVITY_MAX_RESULTS
        }))
        .catch((error) => ({ sample, observations: [], error }));
    }));
    all.push(...batch);
  }
  const failed = all.filter((entry) => entry.error).length;
  if (failed) {
    addWarning(`${failed} of ${all.length} recent-observation requests failed; ranking uses the data that loaded.`);
  }
  const truncated = all.filter((entry) => entry.truncated).length;
  if (truncated) {
    addWarning(`${truncated} recent-activity ${pluralize("sample", truncated)} reached eBird's ${ACTIVITY_MAX_RESULTS}-result limit; that activity prior was downweighted.`);
  }
  return all;
}

async function fetchHotspotDirectoryForRoute(samples, routeIndex, params, startProgress) {
  const chunks = [];
  for (let i = 0; i < samples.length; i += 4) chunks.push(samples.slice(i, i + 4));
  const byId = new Map();
  let failed = 0;

  for (let i = 0; i < chunks.length; i += 1) {
    setStatus("Discovering stops", `Checking corridor sections ${i * 4 + 1}-${Math.min((i + 1) * 4, samples.length)} of ${samples.length}.`);
    const batch = await Promise.all(chunks[i].map((sample) => (
      apiJson(
        `/api/ebird/hotspots?lat=${sample.lat}&lng=${sample.lng}&dist=${DISCOVERY_QUERY_RADIUS_KM}`,
        { token: params.token }
      ).catch(() => {
        failed += 1;
        return [];
      })
    )));
    for (const hotspots of batch) {
      for (const hotspot of Array.isArray(hotspots) ? hotspots : []) {
        if (!hotspot.locId || !Number.isFinite(hotspot.lat) || !Number.isFinite(hotspot.lng)) continue;
        byId.set(hotspot.locId, hotspot);
      }
    }
  }

  if (failed) {
    addWarning(`${failed} of ${samples.length} hotspot-directory requests failed; corridor discovery is partial.`);
  }

  return withoutRestrictedHotspots(
    ranking.filterHotspotsByCorridor(byId.values(), routeIndex, params.radiusKm, startProgress)
  );
}

// Leaves out hotspots you may not be able to enter, and names them so someone
// who does have permission can still go.
function withoutRestrictedHotspots(hotspots) {
  const list = Array.isArray(hotspots) ? hotspots : [];
  const nameOf = (hotspot) => hotspot.locName || hotspot.name || "";
  const restricted = list.filter((hotspot) => window.BirdtripFinder.restrictedAccess(nameOf(hotspot)));
  if (!restricted.length) return list;
  const names = restricted.sort((a, b) => (b.numSpeciesAllTime || 0) - (a.numSpeciesAllTime || 0)).slice(0, 3).map(nameOf);
  const more = restricted.length - names.length;
  addWarning(`Left out ${restricted.length} ${pluralize("hotspot", restricted.length)} whose ${restricted.length === 1 ? "name says" : "names say"} access is restricted: ${names.join("; ")}${more ? `; and ${more} more` : ""}.`);
  return list.filter((hotspot) => !restricted.includes(hotspot));
}

function applyActivityPrior(hotspots, observationsBySample, params) {
  const byLocation = new Map();
  for (const entry of observationsBySample) {
    const sampleFactor = entry.truncated ? 0.5 : 1;
    for (const obs of entry.observations || []) {
      if (!obs.locId) continue;
      if (!byLocation.has(obs.locId)) {
        byLocation.set(obs.locId, { species: new Map(), targets: new Set(), unseen: new Set() });
      }
      const activity = byLocation.get(obs.locId);
      const speciesName = normalizeName(obs.comName || obs.sciName);
      if (!speciesName) continue;
      const weight = observationFreshnessWeight(obs.obsDt) * sampleFactor;
      activity.species.set(speciesName, Math.max(activity.species.get(speciesName) || 0, weight));
      if (params.targets.includes(speciesName)) activity.targets.add(speciesName);
      if (params.lifeList?.size && !isSeenObservation(obs, params.lifeList)) activity.unseen.add(speciesName);
    }
  }

  const observedPriors = Array.from(byLocation.values())
    .map((activity) => Array.from(activity.species.values()).reduce((sum, weight) => sum + weight, 0))
    .sort((a, b) => a - b);
  const middle = Math.floor(observedPriors.length / 2);
  const neutralActivityPrior = observedPriors.length % 2
    ? observedPriors[middle]
    : (observedPriors[middle - 1] + observedPriors[middle]) / 2 || 0;

  for (const hotspot of Array.isArray(hotspots) ? hotspots : []) {
    const activity = byLocation.get(hotspot.locId);
    hotspot.activityObserved = Boolean(activity);
    hotspot.activityPrior = activity
      ? Array.from(activity.species.values()).reduce((sum, weight) => sum + weight, 0)
      : neutralActivityPrior;
    hotspot.activityTargetCount = activity?.targets.size || 0;
    hotspot.activityUnseenCount = activity?.unseen.size || 0;
  }
}

function rankAreaHotspots(hotspots, center, params) {
  if (!Array.isArray(hotspots)) return [];
  const limit = clamp(params.maxStops * 3, 30, 40);
  const prepared = hotspots
    .filter((hotspot) => hotspot.locId && Number.isFinite(hotspot.lat) && Number.isFinite(hotspot.lng))
    .map((hotspot) => ({
      ...hotspot,
      distanceKm: haversineKm(center, hotspot),
      routeDistanceKm: haversineKm(center, hotspot),
      areaAngle: Math.atan2(hotspot.lat - center.lat, hotspot.lng - center.lng)
    }));
  return shortlistHotspots(prepared, { ...params, shortlistLimit: limit }, "area");
}

function hotspotFetchPriority(hotspot, params) {
  const richness = ranking.richnessPrior(hotspot.numSpeciesAllTime);
  const distance = Number.isFinite(hotspot.routeDistanceKm) ? hotspot.routeDistanceKm : hotspot.distanceKm;
  const proximity = Math.max(0, 1 - distance / Math.max(params.radiusKm, 1));
  const activity = Math.min(Math.max(0, hotspot.activityPrior || 0), 40) / 40;
  const targetRescue = hotspot.activityTargetCount ? 0.3 : 0;
  const unseenRescue = hotspot.activityUnseenCount ? 0.15 : 0;
  return richness * 0.4 + proximity * 0.25 + activity * 0.35 + targetRescue + unseenRescue;
}

function shortlistHotspots(hotspots, params, mode) {
  const limit = Math.min(MAX_EVIDENCE_HOTSPOTS, params.shortlistLimit || MAX_EVIDENCE_HOTSPOTS);
  const ranked = Array.from(hotspots || [])
    .filter((hotspot) => hotspot.locId)
    .map((hotspot) => ({ ...hotspot, fetchPriority: hotspotFetchPriority(hotspot, params) }))
    .sort((a, b) => b.fetchPriority - a.fetchPriority);
  const selected = [];
  const selectedIds = new Set();
  const add = (hotspot) => {
    if (!hotspot || selectedIds.has(hotspot.locId) || selected.length >= limit) return;
    selectedIds.add(hotspot.locId);
    selected.push(hotspot);
  };

  ranked.filter((hotspot) => hotspot.explicitTargetRescue).forEach(add);
  ranked.filter((hotspot) => hotspot.activityTargetCount && !hotspot.explicitTargetRescue).forEach(add);
  ranked.filter((hotspot) => hotspot.activityUnseenCount).slice(0, params.maxStops).forEach(add);
  ranked.filter((hotspot) => hotspot.importedListProbe).slice(0, params.maxStops).forEach(add);

  const bandCount = Math.min(10, Math.max(4, params.maxStops));
  for (let band = 0; band < bandCount; band += 1) {
    const inBand = ranked.find((hotspot) => {
      if (selectedIds.has(hotspot.locId)) return false;
      const normalized = mode === "area"
        ? (hotspot.areaAngle + Math.PI) / (2 * Math.PI)
        : hotspot.searchProgress;
      return normalized >= band / bandCount && normalized <= (band + 1) / bandCount;
    });
    if (inBand) inBand.geographicRepresentative = true;
    add(inBand);
  }

  ranked.forEach(add);
  return selected;
}

function mergeUniqueHotspots(...groups) {
  const byId = new Map();
  for (const group of groups) {
    for (const hotspot of Array.isArray(group) ? group : []) {
      if (hotspot?.locId && !byId.has(hotspot.locId)) byId.set(hotspot.locId, hotspot);
    }
  }
  return Array.from(byId.values());
}

async function rescueTargetHotspots(hotspots, ranked, center, params) {
  if (!params.targets.length || !Array.isArray(hotspots)) return [];
  const rankedIds = new Set(ranked.map((hotspot) => hotspot.locId));
  const droppedByLocId = new Map();
  for (const hotspot of hotspots) {
    if (!hotspot.locId || !Number.isFinite(hotspot.lat) || !Number.isFinite(hotspot.lng)) continue;
    if (rankedIds.has(hotspot.locId) || droppedByLocId.has(hotspot.locId)) continue;
    droppedByLocId.set(hotspot.locId, hotspot);
  }
  if (!droppedByLocId.size) return [];

  const rescued = new Map();
  const feedMaxResults = 10000;
  let failed = 0;
  for (const target of params.targets) {
    setStatus("Scanning area", `Checking locations reporting target species: ${target}.`);
    try {
      const payload = await apiJson(
        `/api/ebird/species?lat=${center.lat}&lng=${center.lng}&dist=${params.radiusKm}&back=${params.recentDays}&maxResults=${feedMaxResults}&name=${encodeURIComponent(target)}`,
        { token: params.token }
      );
      const observations = Array.isArray(payload.observations) ? payload.observations : [];
      if (observations.length >= feedMaxResults) {
        addWarning(`"${target}" has more reports than eBird returns in one request; some of its locations may be missing from the ranking.`);
      }
      for (const obs of observations) {
        const hotspot = obs.locId ? droppedByLocId.get(obs.locId) : null;
        if (hotspot) rescued.set(hotspot.locId, hotspot);
      }
    } catch (error) {
      if (error.status !== 404) failed += 1;
    }
  }
  if (failed) {
    addWarning(`${failed} target-species lookups failed; some target locations may be missing from the ranking.`);
  }
  const limit = MAX_TARGET_RESCUE_HOTSPOTS;
  if (rescued.size > limit) {
    addWarning(`Target species were reported at ${rescued.size} additional hotspots; only the ${limit} closest were checked.`);
  }
  return Array.from(rescued.values())
    .sort((a, b) => haversineKm(center, a) - haversineKm(center, b))
    .slice(0, limit);
}

async function rescueRouteTargetHotspots(hotspots, ranked, samples, params) {
  if (!params.targets.length || !Array.isArray(hotspots) || !samples.length) return [];
  const rankedIds = new Set(ranked.map((hotspot) => hotspot.locId));
  const droppedByLocId = new Map();
  for (const hotspot of hotspots) {
    if (!hotspot.locId || rankedIds.has(hotspot.locId)) continue;
    droppedByLocId.set(hotspot.locId, hotspot);
  }
  if (!droppedByLocId.size) return [];

  const uniqueTargets = Array.from(new Set(params.targets));
  const targets = uniqueTargets.slice(0, MAX_ROUTE_TARGETS);
  if (uniqueTargets.length > targets.length) {
    addWarning(`Route target rescue is limited to ${MAX_ROUTE_TARGETS} species; ${uniqueTargets.length - targets.length} additional targets use the general activity prior only.`);
  }
  const samplesPerTarget = Math.max(1, Math.floor(MAX_ROUTE_TARGET_LOOKUPS / targets.length));
  const targetSamples = evenlySpacedItems(samples, samplesPerTarget);
  const jobs = targets.flatMap((target) => targetSamples.map((sample) => ({ target, sample })));
  const fullJobCount = targets.length * samples.length;
  if (jobs.length < fullJobCount) {
    addWarning(`Target rescue checked ${jobs.length} of ${fullJobCount} target corridor sections because of the ${MAX_ROUTE_TARGET_LOOKUPS}-request ceiling.`);
  }

  const rescued = new Map();
  let failed = 0;
  for (let index = 0; index < jobs.length; index += 2) {
    const batch = jobs.slice(index, index + 2);
    setStatus("Checking route targets", `Checking target reports ${index + 1}-${index + batch.length} of ${jobs.length}.`);
    const results = await Promise.all(batch.map(async ({ target, sample }) => {
      try {
        return await apiJson(
          `/api/ebird/species?lat=${sample.lat}&lng=${sample.lng}&dist=${ACTIVITY_QUERY_RADIUS_KM}&back=${params.recentDays}&maxResults=10000&name=${encodeURIComponent(target)}`,
          { token: params.token }
        );
      } catch (error) {
        if (error.status !== 404) failed += 1;
        return null;
      }
    }));
    for (const payload of results) {
      const observations = Array.isArray(payload?.observations) ? payload.observations : [];
      if (observations.length >= 10000) {
        addWarning("A route target lookup reached eBird's 10,000-result limit; some target locations may be missing.");
      }
      for (const obs of observations) {
        const hotspot = obs.locId ? droppedByLocId.get(obs.locId) : null;
        if (hotspot) rescued.set(hotspot.locId, hotspot);
      }
    }
  }
  if (failed) {
    addWarning(`${failed} route target lookups failed; some target locations may be missing from the shortlist.`);
  }
  if (rescued.size > MAX_TARGET_RESCUE_HOTSPOTS) {
    addWarning(`Targets were reported at ${rescued.size} additional route hotspots; only ${MAX_TARGET_RESCUE_HOTSPOTS} spread along the route can receive detailed evidence.`);
  }
  // Spread the rescues along the whole route rather than taking the first N,
  // which would cluster every rescued stop near the origin.
  return evenlySpacedItems(
    Array.from(rescued.values()).sort((a, b) => a.routeProgress - b.routeProgress),
    MAX_TARGET_RESCUE_HOTSPOTS
  );
}

function evenlySpacedItems(items, limit) {
  if (limit <= 0) return [];
  if (items.length <= limit) return Array.from(items);
  if (limit <= 1) return [items[Math.floor((items.length - 1) / 2)]];
  return Array.from({ length: limit }, (_, index) => (
    items[Math.round(index * (items.length - 1) / (limit - 1))]
  ));
}

function reserveRouteUnseenEvidence(hotspots, alreadySelected, params) {
  if (!params.lifeList?.size || hotspots.length <= alreadySelected.length) return [];
  const selectedIds = new Set(alreadySelected.map((hotspot) => hotspot.locId));
  const dropped = hotspots
    .filter((hotspot) => hotspot.locId && !selectedIds.has(hotspot.locId))
    .sort((a, b) => hotspotFetchPriority(b, params) - hotspotFetchPriority(a, params));
  const limit = Math.min(MAX_ROUTE_UNSEEN_PROBES, params.maxStops, dropped.length);
  if (!limit) return [];

  const probes = [];
  const probeIds = new Set();
  const add = (hotspot) => {
    if (!hotspot || probeIds.has(hotspot.locId) || probes.length >= limit) return;
    probeIds.add(hotspot.locId);
    probes.push(hotspot);
  };
  for (let band = 0; band < limit; band += 1) {
    add(dropped.find((hotspot) => (
      hotspot.searchProgress >= band / limit
      && hotspot.searchProgress <= (band + 1) / limit
    )));
  }
  dropped.forEach(add);
  addWarning(`Imported-list matching reserved ${probes.length} additional route hotspots for per-location evidence. Other corridor hotspots may also report species not on your list.`);
  return probes;
}

async function rescueLiferHotspots(hotspots, alreadyChosen, center, params) {
  if (!params.lifeList?.size || !Array.isArray(hotspots)) return [];
  const chosenIds = new Set(alreadyChosen.map((hotspot) => hotspot.locId));
  const droppedByLocId = new Map();
  for (const hotspot of hotspots) {
    if (!hotspot.locId || !Number.isFinite(hotspot.lat) || !Number.isFinite(hotspot.lng)) continue;
    if (chosenIds.has(hotspot.locId) || droppedByLocId.has(hotspot.locId)) continue;
    droppedByLocId.set(hotspot.locId, hotspot);
  }
  if (!droppedByLocId.size) return [];

  setStatus("Scanning area", "Checking for unseen species at additional hotspots.");
  const feedMaxResults = 10000;
  let feed;
  try {
    feed = await apiJson(
      `/api/ebird/recent?lat=${center.lat}&lng=${center.lng}&dist=${params.radiusKm}&back=${params.recentDays}&maxResults=${feedMaxResults}`,
      { token: params.token }
    );
  } catch {
    addWarning("Could not check the remaining hotspots for unseen species; imported-list coverage may be incomplete.");
    return [];
  }
  if (Array.isArray(feed) && feed.length >= feedMaxResults) {
    addWarning("The area has more recently reported species than eBird returns in one request; imported-list coverage may be incomplete.");
  }

  const rescued = new Map();
  for (const obs of Array.isArray(feed) ? feed : []) {
    const hotspot = obs.locId ? droppedByLocId.get(obs.locId) : null;
    if (!hotspot || rescued.has(obs.locId)) continue;
    if (!isSeenObservation(obs, params.lifeList)) rescued.set(obs.locId, hotspot);
  }
  const limit = 20;
  if (rescued.size > limit) {
    addWarning(`Unseen species were reported at ${rescued.size} additional hotspots; only the ${limit} closest were checked.`);
  }
  return Array.from(rescued.values())
    .sort((a, b) => haversineKm(center, a) - haversineKm(center, b))
    .slice(0, limit);
}

async function fetchRecentForHotspots(hotspots, params) {
  const chunks = [];
  for (let i = 0; i < hotspots.length; i += 4) chunks.push(hotspots.slice(i, i + 4));

  const evidence = [];
  let failed = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    setStatus("Checking current reports", `Checking hotspots ${i * 4 + 1}-${Math.min((i + 1) * 4, hotspots.length)} of ${hotspots.length}.`);
    const batch = await Promise.all(chunks[i].map((hotspot) => {
      const url = `/api/ebird/hotspot-recent?locId=${encodeURIComponent(hotspot.locId)}&back=${params.recentDays}`;
      return apiJson(url, { token: params.token })
        .then((results) => ({
          hotspot,
          observations: (Array.isArray(results) ? results : []).map((obs) => ({
            ...obs,
            locId: obs.locId || hotspot.locId,
            locName: obs.locName || hotspot.locName,
            lat: Number.isFinite(obs.lat) ? obs.lat : hotspot.lat,
            lng: Number.isFinite(obs.lng) ? obs.lng : hotspot.lng
          })),
          status: "complete"
        }))
        .catch((error) => {
          failed += 1;
          return { hotspot, observations: [], status: "failed", error };
        });
    }));
    evidence.push(...batch);
  }
  if (failed) {
    addWarning(`${failed} of ${hotspots.length} hotspot lookups failed; affected locations are ranked with lower confidence.`);
  }
  return evidence;
}

function buildCandidatesFromHotspots(evidence, params, routeIndex, areaCenter = null) {
  return evidence.map((entry) => {
    const hotspot = entry.hotspot;
    const observations = entry.observations.filter(isObjectRecord);
    const species = new Map();
    const seen = new Set();
    for (const obs of observations) {
      const speciesKey = normalizeName(obs.comName || obs.sciName || "Unknown species");
      if (speciesKey && !species.has(speciesKey)) species.set(speciesKey, obs);
      const obsKey = obs.subId && obs.speciesCode
        ? `${obs.subId}|${obs.speciesCode}`
        : `${speciesKey}|${obs.obsDt || ""}|${obs.howMany ?? ""}`;
      seen.add(obsKey);
    }
    const routeMatch = routeIndex
      ? Number.isFinite(hotspot.routeDistanceKm) && Number.isFinite(hotspot.routeProgress)
        ? { distanceKm: hotspot.routeDistanceKm, progress: hotspot.routeProgress }
        : routeIndex.distanceTo(hotspot)
      : { distanceKm: haversineKm(areaCenter, hotspot), progress: 0 };
    const targetMatches = params.targets.map((target) => species.get(target)).filter(Boolean);
    const liferSpecies = params.lifeList?.size
      ? Array.from(species.values()).filter((obs) => !isSeenObservation(obs, params.lifeList))
      : [];
    const candidate = {
      id: hotspot.locId,
      locId: hotspot.locId,
      name: hotspot.locName || "Unnamed birding location",
      lat: hotspot.lat,
      lng: hotspot.lng,
      countryCode: hotspot.countryCode || "",
      observations,
      seen,
      species,
      notable: [],
      routeDistanceKm: routeMatch.distanceKm,
      routeProgress: routeMatch.progress,
      targetMatches,
      liferSpecies,
      allTimeSpeciesCount: Number(hotspot.numSpeciesAllTime) || 0,
      latestObservationDate: hotspot.latestObsDt || "",
      activityPrior: hotspot.activityPrior || 0,
      activityObserved: Boolean(hotspot.activityObserved),
      explicitTargetRescue: Boolean(hotspot.explicitTargetRescue),
      geographicRepresentative: Boolean(hotspot.geographicRepresentative),
      discoverySources: ["ebird-hotspot"],
      evidence: {
        recent: {
          status: entry.status,
          windowDays: params.recentDays,
          fetchedAt: new Date().toISOString(),
          observations
        },
        seasonal: { status: "unavailable" },
        notableNearby: { status: "pending", observations: [] }
      }
    };
    candidate.preliminaryScore = preliminaryScore(candidate, params);
    return candidate;
  }).sort((a, b) => b.preliminaryScore - a.preliminaryScore);
}

function preliminaryScore(candidate, params) {
  const weightedSpecies = weightedUniqueSpecies(candidate.observations);
  const current = Math.min(weightedSpecies, 90) / 90;
  const stable = ranking.richnessPrior(candidate.allTimeSpeciesCount);
  const proximity = Math.max(0, 1 - candidate.routeDistanceKm / Math.max(params.radiusKm, 1));
  const personal = Math.min(1, candidate.targetMatches.length / 3 + candidate.liferSpecies.length / 10);
  return current * 0.45 + stable * 0.25 + proximity * 0.15 + personal * 0.15;
}

async function evaluateDetours(candidates, origin, destination, baseDurationSeconds, params) {
  const practical = [];
  const ordered = orderRoutingCandidates(candidates, params);
  // Spend the bounded route lookups on matching stops first. Keep the rest
  // available if the user turns off the filter after searching.
  if (state.birdLists.missingOnly) {
    ordered.sort((a, b) => Number(matchesListFilter(b)) - Number(matchesListFilter(a)));
  }
  const initialCount = Math.min(ordered.length, Math.max(params.maxStops, 15), MAX_INITIAL_DETOURS);
  // Evaluation-breadth target, separate from pool retention: keep
  // evaluating past the first round until max(2 × maxStops, 12) practical
  // members exist, so balance and list changes can promote candidates
  // from outside the top maxStops. Still capped by
  // MAX_TOTAL_DETOURS to bound route-API usage — at high maxStops the
  // practical set may stay smaller than the target.
  const refillTarget = Math.max(params.maxStops * 2, 12);
  let attempted = 0;
  let failed = 0;

  const evaluateRange = async (start, end, target = Infinity) => {
    for (let index = start; index < end; index += 3) {
      if (practical.length >= target) break;
      const batch = ordered.slice(index, Math.min(index + 3, end));
      setStatus("Checking detours", `Evaluating route impact ${index + 1}-${index + batch.length} of up to ${Math.min(ordered.length, MAX_TOTAL_DETOURS)}.`);
      const results = await Promise.all(batch.map(async (candidate) => {
        try {
          const viaRoute = await apiJson(routeUrl("/api/route-via", origin, destination, candidate, params.mapProvider));
          candidate.viaRoute = viaRoute;
          const impact = ranking.detourImpact(viaRoute, {
            durationSeconds: baseDurationSeconds,
            distanceMeters: state.route.distanceMeters
          });
          candidate.addedMinutes = impact.addedMinutes;
          candidate.addedMiles = impact.addedMiles;
          return candidate;
        } catch (error) {
          candidate.routeError = error.message;
          failed += 1;
          return null;
        }
      }));
      attempted += batch.length;
      practical.push(...results.filter((candidate) => candidate && candidate.addedMinutes <= params.maxDetour));
    }
  };

  await evaluateRange(0, initialCount);
  if (practical.length < refillTarget && attempted < Math.min(ordered.length, MAX_TOTAL_DETOURS)) {
    const refillEnd = Math.min(ordered.length, MAX_TOTAL_DETOURS);
    setStatus("Checking more detours", `The first round found ${practical.length} stops within budget; checking additional candidates.`);
    await evaluateRange(attempted, refillEnd, refillTarget);
  }
  if (failed) {
    addWarning(`${failed} of ${attempted} detour estimates failed and those stops were skipped.`);
  }
  return practical;
}

function orderRoutingCandidates(candidates, params) {
  const sorted = Array.from(candidates).sort((a, b) => b.preliminaryScore - a.preliminaryScore);
  const targetCount = Math.min(sorted.length, Math.max(params.maxStops, 15), MAX_INITIAL_DETOURS);
  const mainLimit = Math.ceil(targetCount * 0.6);
  const quietLimit = Math.ceil(targetCount * 0.2);
  const rescueLimit = Math.max(0, targetCount - mainLimit - quietLimit);
  const ordered = [];
  const ids = new Set();
  const addMany = (items, limit) => {
    if (limit <= 0) return;
    let added = 0;
    for (const candidate of items) {
      if (ids.has(candidate.id)) continue;
      ids.add(candidate.id);
      ordered.push(candidate);
      added += 1;
      if (added >= limit) break;
    }
  };
  addMany(sorted, mainLimit);
  addMany(
    sorted.filter((candidate) => !candidate.species.size)
      .sort((a, b) => b.allTimeSpeciesCount - a.allTimeSpeciesCount),
    quietLimit
  );
  const geographicLimit = Math.ceil(rescueLimit / 2);
  const geographicCandidates = sorted.filter((candidate) => (
    candidate.geographicRepresentative && !ids.has(candidate.id)
  ));
  addMany(evenlySpacedItems(
    geographicCandidates.sort((a, b) => a.routeProgress - b.routeProgress),
    geographicLimit
  ), geographicLimit);
  addMany(
    sorted.filter((candidate) => (
      candidate.explicitTargetRescue
      || candidate.targetMatches.length
      || candidate.liferSpecies.length
    )),
    rescueLimit - geographicLimit
  );
  addMany(sorted, sorted.length);
  return ordered;
}

function cleanChecklistVisits(visits) {
  if (!Array.isArray(visits)) return undefined;
  return visits.filter((visit) => isObjectRecord(visit) && Array.isArray(visit.species));
}

// Checks how often each reported species turned up on recent complete
// checklists, best-ranked stops first. A sample can move a stop down and let
// another in, so keep going until every visible stop has been checked or the
// limit is reached.
async function sampleTopChecklists(candidates, params) {
  if (!params.lifeList?.size) return;
  const limit = Math.min(MAX_CHECKLIST_STOPS, params.maxStops + 5);
  let checked = 0;
  let failed = 0;
  let blocked = false;
  while (checked < limit && !blocked) {
    const batch = candidates.filter(matchesListFilter).sort(compareByRankUtility).slice(0, params.maxStops)
      .filter((stop) => stop.liferSpecies.length && !stop.checklists && !stop.checklistsFailed)
      .slice(0, Math.min(CHECKLIST_BATCH, limit - checked));
    if (!batch.length) break;
    setStatus("Checking recent checklists", `Seeing how often the birds missing from your list turn up at stops ${checked + 1}-${checked + batch.length}.`);
    await Promise.all(batch.map(async (stop) => {
      try {
        const sample = await apiJson("/api/ebird/checklist-sample?" + new URLSearchParams({
          locId: stop.locId, back: params.recentDays, today: localDateStamp()
        }), { token: params.token, background: true });
        const visits = cleanChecklistVisits(sample?.visits);
        if (!visits) throw new Error("Unexpected checklist sample");
        // Keep only what this stop's own species list can use.
        const reported = new Set(stop.observations.map((obs) => obs.speciesCode));
        stop.checklists = visits.map(({ date, species }) => ({
          date, species: species.filter((code) => reported.has(code))
        }));
      } catch (error) {
        stop.checklistsFailed = true;
        failed += 1;
        if ([401, 403, 429].includes(error.status)) blocked = true;
      }
    }));
    checked += batch.length;
    scoreCandidates(candidates, params);
  }
  if (failed) {
    addWarning(`Recent checklists could not be loaded for ${failed} of ${checked} stops. Birdtrip ranked those stops without knowing how often each species turns up.`);
  }
}

// How many sampled checklists at this stop found the species, or null when
// there is nothing to go on.
function checklistHits(candidate, obs) {
  const visits = candidate.checklists;
  if (!visits?.length || !obs.speciesCode) return null;
  return { hits: visits.filter((visit) => visit.species.includes(obs.speciesCode)).length, visits: visits.length };
}

function checklistHitsText(candidate, obs) {
  const found = checklistHits(candidate, obs);
  return found ? `${found.hits} of ${found.visits} recent ${pluralize("checklist", found.visits)}` : "";
}

function unseenWeight(candidate, obs) {
  return ranking.encounterWeight({ freshness: observationFreshnessWeight(obs.obsDt), ...checklistHits(candidate, obs) });
}

async function loadNewlyVisibleNotables() {
  if (state.balanceLocked || state.params?.mode !== "route") return;
  const pending = state.results.filter(stop => stop.evidence?.notableNearby?.status === "pending");
  if (!pending.length) return;
  for (const stop of pending) stop.evidence.notableNearby.status = "loading";
  const params = state.params;
  await fetchNotablesPerCandidate(pending, params, true);
  if (params !== state.params) return;
  renderResultsIfPresent();
  renderWarnings();
}

async function fetchNotablesPerCandidate(list, params, background = false) {
  let failed = 0;
  for (let i = 0; i < list.length; i += 1) {
    const candidate = list[i];
    if (background && state.params !== params) return;
    if (!background) setStatus("Adding notable birds", `Checking notable reports ${i + 1} of ${list.length}.`);
    try {
      candidate.notable = await apiJson(
        `/api/ebird/notable?lat=${candidate.lat}&lng=${candidate.lng}&dist=${Math.min(params.radiusKm, 10)}&back=${params.recentDays}&maxResults=100`,
        { token: background ? els.apiToken.value.trim() : params.token }
      );
      if (candidate.evidence) {
        candidate.evidence.notableNearby = {
          status: "complete",
          radiusKm: Math.min(params.radiusKm, 10),
          observations: candidate.notable
        };
      }
    } catch {
      candidate.notable = [];
      if (candidate.evidence) candidate.evidence.notableNearby = { status: "failed", observations: [] };
      failed += 1;
    }
  }
  if (failed && (!background || state.params === params)) {
    addWarning(`${failed} of ${list.length} notable-report lookups failed; notable counts may be understated.`);
  }
}

async function addAreaNotableObservations(candidates, params) {
  const center = state.areaCenter;
  setStatus("Adding notable birds", "Checking recent notable reports across the area.");
  const feedDistKm = Math.min(params.radiusKm + 10, 50);
  const feedMaxResults = 10000;
  let feed = [];
  try {
    feed = await apiJson(
      `/api/ebird/notable?lat=${center.lat}&lng=${center.lng}&dist=${feedDistKm}&back=${params.recentDays}&maxResults=${feedMaxResults}`,
      { token: params.token }
    );
  } catch {
    // Fallback must cover the whole area pool, not the route-mode bound:
    // every area candidate stays rankable, so partial notable data would
    // bias re-ranking against the unfetched tail.
    await fetchNotablesPerCandidate(candidates, params);
    return;
  }
  if (Array.isArray(feed) && feed.length >= feedMaxResults) {
    addWarning("The area has more notable reports than eBird returns in one request; notable counts may be understated.");
  }
  const valid = (Array.isArray(feed) ? feed : []).filter((obs) => Number.isFinite(obs.lat) && Number.isFinite(obs.lng));
  const notableRadiusKm = Math.min(params.radiusKm, 10);
  const uncovered = [];
  for (const candidate of candidates) {
    if (haversineKm(center, candidate) + notableRadiusKm > feedDistKm) {
      uncovered.push(candidate);
    } else {
      candidate.notable = valid.filter((obs) => haversineKm(candidate, obs) <= notableRadiusKm);
      if (candidate.evidence) {
        candidate.evidence.notableNearby = {
          status: "complete",
          radiusKm: notableRadiusKm,
          observations: candidate.notable
        };
      }
    }
  }
  await fetchNotablesPerCandidate(uncovered, params);
}

function scoreCandidates(candidates, params) {
  const targetsEnabled = Boolean(params.targets.length);
  const unseenEnabled = Boolean(params.lifeList?.size);
  for (const candidate of candidates) {
    const weightedSpecies = weightedUniqueSpecies(candidate.observations);
    const weightedActivity = weightedObservationTotal(candidate.observations);
    const weightedTargets = weightedTargetTotal(candidate.observations, params.targets);
    const expectedUnseen = expectedUnseenTotal(candidate, params.lifeList);
    const result = ranking.calculateCandidateScore({
      mode: params.mode,
      weightedSpecies,
      weightedActivity,
      allTimeSpeciesCount: candidate.allTimeSpeciesCount,
      weightedTargets,
      expectedUnseen,
      targetSlots: params.targets.length,
      targetsEnabled,
      unseenEnabled,
      routeDistanceKm: candidate.routeDistanceKm,
      radiusKm: params.radiusKm,
      addedMinutes: candidate.addedMinutes,
      maxDetour: params.maxDetour
    });
    candidate.scoredWithLifeList = Boolean(params.lifeList?.size);
    candidate.scoringVersion = SCORING_VERSION;
    candidate.enabledScoreParts = result.enabledScoreParts;
    candidate.scoreParts = result.scoreParts;
    candidate.scoreMaxima = result.scoreMaxima;
    // siteQuality excludes personal value so targets/lifers can't mint a
    // "Top hotspot"; birdPoints is the personalized non-practicality total.
    candidate.siteQuality = result.siteQuality;
    candidate.birdPoints = result.scoreParts.current + result.scoreParts.stable + result.scoreParts.personal;
    candidate.birdMax = targetsEnabled || unseenEnabled ? 60 : 45;
  }
  // applyBalance recomputes candidate.score; at the default balance it matches
  // ranking.calculateCandidateScore's normalized score exactly.
  applyBalance(candidates);
}

function applyBalance(candidates, balanceIndex = state.balance) {
  const level = BALANCE_LEVELS[balanceIndex] || BALANCE_LEVELS[DEFAULT_BALANCE];
  for (const candidate of candidates) {
    const practicality = Number(candidate.scoreParts?.practicality) || 0;
    candidate.rankUtility = candidate.birdPoints + level.convMult * practicality;
    // Legacy-scored candidates (saved trips from older scoring models) keep
    // their saved score; the pill and tooltip present it on its legacy scale.
    if (candidate.scoringVersion !== SCORING_VERSION) continue;
    candidate.score = Math.round(candidate.rankUtility / (candidate.birdMax + level.convMult * 40) * 100);
  }
}

function compareByRankUtility(a, b) {
  return (b.rankUtility - a.rankUtility) || String(a.id).localeCompare(String(b.id));
}

// The visible list is always derived from the full scored pool so that
// re-ranking (balance changes, life-list updates) can admit candidates from
// outside the current top maxStops.
function deriveVisibleResults() {
  applyBalance(state.candidatePool);
  const maxStops = Number.isFinite(state.params?.maxStops)
    ? state.params.maxStops
    : clamp(Number(els.maxStops.value || 10), 3, 20);
  state.results = state.candidatePool.filter(matchesListFilter).sort(compareByRankUtility).slice(0, maxStops);
  loadNewlyVisibleNotables();
}

function candidateById(id) {
  return state.candidatePool.find((item) => item.id === id)
    || state.results.find((item) => item.id === id)
    || (state.restoredSelectedStop?.id === id ? state.restoredSelectedStop : null);
}

function setBalance(index, options = {}) {
  // Non-integer or out-of-range imported values fall back to the default
  // rather than clamping or rounding: a bogus balance=99 shouldn't read as
  // "Less driving" and balance=0.6 shouldn't read as "Leaning birding".
  const parsed = Number(index);
  state.balance = Number.isInteger(parsed) && parsed >= 0 && parsed < BALANCE_LEVELS.length
    ? parsed
    : DEFAULT_BALANCE;
  syncBalanceControls();
  if (options.skipRerank || state.balanceLocked || !state.candidatePool.length) return;
  deriveVisibleResults();
  renderResults();
  renderMarkers();
  renderReport();
  updateVisibleDetails();
  refreshSharedUrlIfPresent();
}

function syncBalanceControls() {
  if (!els.balanceSlider) return;
  const level = BALANCE_LEVELS[state.balance] || BALANCE_LEVELS[DEFAULT_BALANCE];
  const pairs = [
    [els.balanceSlider, els.balanceHint],
    [els.balanceSliderResults, els.balanceHintResults]
  ];
  for (const [slider, hint] of pairs) {
    if (!slider) continue;
    slider.value = String(state.balance);
    slider.disabled = state.balanceLocked;
    slider.setAttribute("aria-valuetext", level.label);
    if (hint) {
      hint.textContent = state.balanceLocked
        ? "Saved trips keep their original ranking."
        : level.label;
    }
  }
  if (els.balanceFieldResults) {
    els.balanceFieldResults.hidden = usesSpecies(state.mode) || !state.results.length;
  }
}

function weightedUniqueSpecies(observations) {
  const bySpecies = new Map();
  for (const obs of observations) {
    const species = normalizeName(obs.comName || obs.sciName);
    if (!species) continue;
    const weight = observationFreshnessWeight(obs.obsDt);
    bySpecies.set(species, Math.max(bySpecies.get(species) || 0, weight));
  }
  return Array.from(bySpecies.values()).reduce((sum, weight) => sum + weight, 0);
}

function weightedObservationTotal(observations) {
  return observations.reduce((sum, obs) => sum + observationFreshnessWeight(obs.obsDt), 0);
}

function weightedTargetTotal(observations, targets) {
  if (!targets.length) return 0;
  const targetSet = new Set(targets);
  const byTarget = new Map();
  for (const obs of observations) {
    const species = normalizeName(obs.comName || obs.sciName);
    if (!targetSet.has(species)) continue;
    const weight = observationFreshnessWeight(obs.obsDt);
    byTarget.set(species, Math.max(byTarget.get(species) || 0, weight));
  }
  return Array.from(byTarget.values()).reduce((sum, weight) => sum + weight, 0);
}

function expectedUnseenTotal(candidate, lifeList) {
  if (!lifeList?.size) return 0;
  const bySpecies = new Map();
  for (const obs of candidate.observations) {
    if (isSeenObservation(obs, lifeList)) continue;
    const species = normalizeName(obs.comName || obs.sciName);
    if (!species) continue;
    const weight = unseenWeight(candidate, obs);
    bySpecies.set(species, Math.max(bySpecies.get(species) || 0, weight));
  }
  return Array.from(bySpecies.values()).reduce((sum, weight) => sum + weight, 0);
}

function observationFreshnessWeight(obsDt) {
  return ranking.observationFreshnessWeight(obsDt, { halfLifeDays: 7 });
}

function parseObservationDate(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!match) return null;
  const [, year, month, day, hour = "0", minute = "0"] = match;
  const parsed = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute)
  );
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function pinnedStops() {
  const source = state.candidatePool.length ? state.candidatePool : state.results;
  const byId = new Map(source.map((candidate) => [candidate.id, candidate]));
  // A restored trip has a truncated pool, so its out-of-rank selected stop
  // lives only in restoredSelectedStop; without it a pin would be pruned.
  const restored = state.restoredSelectedStop;
  if (restored && !byId.has(restored.id)) byId.set(restored.id, restored);
  const stops = state.pinnedIds.map((id) => byId.get(id)).filter(Boolean);
  if (stops.length !== state.pinnedIds.length) {
    state.pinnedIds = stops.map((stop) => stop.id);
  }
  return stops;
}

function isPinned(id) {
  return state.pinnedIds.includes(id);
}

function togglePinned(id) {
  const candidate = candidateById(id);
  if (!candidate) return;
  if (isPinned(id)) {
    state.pinnedIds = state.pinnedIds.filter((pinnedId) => pinnedId !== id);
  } else {
    if (state.pinnedIds.length >= 5) {
      setStatus("Itinerary full", "Remove a pinned stop before adding another.");
      return;
    }
    state.pinnedIds.push(id);
  }
  state.itinerary = null;
  renderResults();
  renderItineraryBuilder();
  renderMarkers();
  updateVisibleDetails();
  recalculateItinerary();
  refreshSharedUrlIfPresent();
}

function clearPinnedStops() {
  state.pinnedIds = [];
  state.itinerary = null;
  state.itineraryRequestId += 1;
  clearItineraryRoute();
  renderResults();
  renderItineraryBuilder();
  renderMarkers();
  updateVisibleDetails();
  renderInsights();
  renderReport();
  refreshSharedUrlIfPresent();
}

function movePinnedStop(id, direction) {
  const index = state.pinnedIds.indexOf(id);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= state.pinnedIds.length) return;
  const next = [...state.pinnedIds];
  [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
  state.pinnedIds = next;
  state.itinerary = null;
  renderItineraryBuilder();
  renderResults();
  renderMarkers();
  updateVisibleDetails();
  recalculateItinerary();
  refreshSharedUrlIfPresent();
}

function removePinnedStop(id) {
  if (!isPinned(id)) return;
  state.pinnedIds = state.pinnedIds.filter((pinnedId) => pinnedId !== id);
  state.itinerary = null;
  renderItineraryBuilder();
  renderResults();
  renderMarkers();
  updateVisibleDetails();
  recalculateItinerary();
  refreshSharedUrlIfPresent();
}

async function recalculateItinerary() {
  const stops = pinnedStops();
  const requestId = state.itineraryRequestId + 1;
  state.itineraryRequestId = requestId;

  if (!state.route || !state.origin || !state.destination || stops.length < 2) {
    state.itinerary = null;
    clearItineraryRoute();
    renderItineraryBuilder();
    renderInsights();
    renderReport();
    return;
  }

  clearItineraryRoute();
  state.itinerary = { status: "loading" };
  renderItineraryBuilder();
  renderInsights();

  try {
    const routeProvider = state.route.provider || state.params?.mapProvider || state.provider;
    const route = await apiJson(itineraryRouteUrl(state.origin, state.destination, stops, routeProvider));
    if (requestId !== state.itineraryRequestId) return;
    const addedMinutes = Math.max(0, (route.durationSeconds - state.route.durationSeconds) / 60);
    const addedMiles = Math.max(0, miles(route.distanceMeters - state.route.distanceMeters));
    state.itinerary = {
      status: "ready",
      route,
      addedMinutes,
      addedMiles
    };
    renderItineraryRoute(route.geometry.coordinates);
  } catch (error) {
    if (requestId !== state.itineraryRequestId) return;
    state.itinerary = { status: "error", error: error.message || "Could not calculate the multi-stop route." };
    clearItineraryRoute();
  }

  renderItineraryBuilder();
  renderInsights();
  renderReport();
}

function renderRouteTradeoff() {
  const mode = state.params?.mode || state.mode;
  const isArea = mode === "area";
  const maxDetour = currentRouteTradeoffMaxDetour();
  if (!els.routeTradeoffPanel || isArea || !state.route || !state.results.length) {
    if (els.routeTradeoffPanel) els.routeTradeoffPanel.hidden = true;
    if (els.budgetUnlocks) els.budgetUnlocks.innerHTML = "";
    return;
  }

  const best = bestBirdingRouteCandidate();
  if (!best) {
    els.routeTradeoffPanel.hidden = true;
    return;
  }

  const directMinutes = state.route.durationSeconds / 60;
  const birdingMinutes = best.viaRoute?.durationSeconds
    ? best.viaRoute.durationSeconds / 60
    : directMinutes + best.addedMinutes;
  const stats = tradeoffStats(state.results);
  const notableText = stats.notableCount ? `, ${stats.notableCount} notable` : "";
  const targetText = stats.targetCount ? `, ${stats.targetCount} target` : "";
  const liferText = state.lifeList.species.size ? `, ${stats.liferCount} unseen recent species` : "";
  const tenMinute = bestWithinBudget(10);
  const tenMinuteText = tenMinute
    ? ` At +10m, ${tenMinute.name} is already on the table.`
    : "";

  els.routeTradeoffPanel.hidden = false;
  els.routeTradeoffTitle.textContent = `+${Math.round(best.addedMinutes)}m can route you through ${best.name}`;
  els.routeTradeoffSummary.textContent = `${maxDetour}m of flexibility unlocks ${state.results.length} ranked stops with ${stats.speciesCount} recent species${notableText}${targetText}${liferText}.${tenMinuteText}`;
  els.fastestRouteTime.textContent = formatMinutes(directMinutes);
  els.fastestRouteMeta.textContent = `${miles(state.route.distanceMeters).toFixed(0)} mi direct drive`;
  els.birdingRouteTime.textContent = formatMinutes(birdingMinutes);
  els.birdingRouteMeta.textContent = `${best.name}; ${best.species.size} species, ${uniqueNotableCount(best)} notable`;
  els.birdingRouteExtra.textContent = `+${formatMinutes(best.addedMinutes)}`;
  els.birdingValuePerMinute.textContent = `${birdingValuePerMinute(best).toFixed(1)} score/min`;

  setTradeoffButtonState(best);
  renderBudgetUnlocks();
  if (window.lucide) window.lucide.createIcons();
}

function setTradeoffButtonState(best) {
  const buttons = [
    els.previewBirdingRouteButton,
    els.pinBirdingRouteButton,
    els.compareBirdingRouteButton
  ];
  buttons.forEach((button) => {
    button.dataset.bestId = best.id;
  });

  els.previewBirdingRouteButton.disabled = !best.viaRoute?.geometry?.coordinates?.length;
  els.previewBirdingRouteButton.title = els.previewBirdingRouteButton.disabled
    ? "No route preview geometry is available for this stop"
    : `Preview the route through ${best.name}`;

  const pinned = isPinned(best.id);
  els.pinBirdingRouteButton.disabled = !pinned && state.pinnedIds.length >= 5;
  els.pinBirdingRouteButton.setAttribute("aria-pressed", String(pinned));
  els.pinBirdingRouteButton.title = pinned
    ? `${best.name} is already pinned`
    : "Pin the best birding option to the itinerary";
  els.pinBirdingRouteButton.innerHTML = pinned
    ? '<i data-lucide="pin"></i>Pinned'
    : '<i data-lucide="pin"></i>Pin Best';

  const compared = state.comparisonIds.includes(best.id);
  els.compareBirdingRouteButton.setAttribute("aria-pressed", String(compared));
  els.compareBirdingRouteButton.innerHTML = compared
    ? '<i data-lucide="columns-3"></i>Compared'
    : '<i data-lucide="columns-3"></i>Compare';
}

function renderBudgetUnlocks() {
  const steps = tradeoffBudgetSteps();
  if (!steps.length) {
    els.budgetUnlocks.innerHTML = "";
    return;
  }

  els.budgetUnlocks.innerHTML = steps.map((minutes) => {
    const candidate = bestWithinBudget(minutes);
    const isCurrent = Math.round(minutes) === currentRouteTradeoffMaxDetour();
    if (!candidate) {
      return `
        <div class="budget-unlock is-empty">
          <span>+${Math.round(minutes)}m</span>
          <b>No ranked stop</b>
          <small>Try a wider corridor or longer recent window</small>
        </div>
      `;
    }
    const notableCount = uniqueNotableCount(candidate);
    return `
      <button type="button" class="budget-unlock${isCurrent ? " is-current" : ""}" data-select-id="${escapeHtml(candidate.id)}">
        <span>+${Math.round(minutes)}m</span>
        <b>${escapeHtml(candidate.name)}</b>
        <small>${candidate.species.size} species${notableCount ? `, ${notableCount} notable` : ""}; score ${candidate.score}</small>
      </button>
    `;
  }).join("");

  els.budgetUnlocks.querySelectorAll("[data-select-id]").forEach((button) => {
    button.addEventListener("click", () => selectCandidate(button.dataset.selectId));
  });
}

function tradeoffBudgetSteps() {
  const max = currentRouteTradeoffMaxDetour();
  if (max <= 0) return [];
  const presets = [10, 20, 30, 45, 60, 90, 120]
    .filter((minutes) => minutes < max);
  const sorted = [...new Set([...presets, max])].sort((a, b) => a - b);
  if (sorted.length <= 6) return sorted;
  return [...sorted.filter((minutes) => minutes !== max).slice(0, 5), max];
}

function currentRouteTradeoffMaxDetour() {
  return Math.round(Number.isFinite(state.params?.maxDetour)
    ? state.params.maxDetour
    : clamp(Number(els.maxDetour?.value || 60), 0, 240));
}

function bestBirdingRouteCandidate() {
  return [...state.results]
    .filter((candidate) => Number.isFinite(candidate.addedMinutes))
    .sort(compareBirdingRouteValue)[0] || null;
}

function bestWithinBudget(minutes) {
  return [...state.results]
    .filter((candidate) => Number.isFinite(candidate.addedMinutes) && candidate.addedMinutes <= minutes)
    .sort(compareBirdingRouteValue)[0] || null;
}

function compareBirdingRouteValue(a, b) {
  if (b.rankUtility !== a.rankUtility) return b.rankUtility - a.rankUtility;
  const bValue = birdingValuePerMinute(b);
  const aValue = birdingValuePerMinute(a);
  if (bValue !== aValue) return bValue - aValue;
  return a.addedMinutes - b.addedMinutes;
}

function birdingValuePerMinute(candidate) {
  return candidate.score / Math.max(candidate.addedMinutes, 1);
}

function tradeoffStats(candidates) {
  const species = new Set();
  const notable = new Set();
  const targets = new Set();
  const lifers = new Set();
  for (const candidate of candidates) {
    for (const speciesKey of candidate.species.keys()) species.add(speciesKey);
    for (const obs of candidate.notable || []) {
      const key = normalizeName(obs.comName || obs.sciName);
      if (key) notable.add(key);
    }
    for (const obs of candidate.targetMatches || []) {
      const key = normalizeName(obs.comName || obs.sciName);
      if (key) targets.add(key);
    }
    for (const obs of candidate.liferSpecies || []) {
      const key = normalizeName(obs.comName || obs.sciName || obs.speciesCode);
      if (key) lifers.add(key);
    }
  }
  return {
    speciesCount: species.size,
    notableCount: notable.size,
    targetCount: targets.size,
    liferCount: lifers.size
  };
}

function tradeoffBestCandidateFromButton(button) {
  const id = button?.dataset?.bestId;
  return state.results.find((candidate) => candidate.id === id) || bestBirdingRouteCandidate();
}

function previewBestBirdingRoute() {
  const best = tradeoffBestCandidateFromButton(els.previewBirdingRouteButton);
  if (!best?.viaRoute?.geometry?.coordinates?.length) {
    setStatus("No preview available", "This stop does not have route geometry to preview.");
    return;
  }
  selectCandidate(best.id);
  renderItineraryRoute(best.viaRoute.geometry.coordinates);
  setStatus("Previewing birding route", `${best.name} adds ${formatMinutes(best.addedMinutes)} to the direct drive.`);
}

function pinBestBirdingRoute() {
  const best = tradeoffBestCandidateFromButton(els.pinBirdingRouteButton);
  if (!best) return;
  if (isPinned(best.id)) {
    selectCandidate(best.id);
    setStatus("Already pinned", `${best.name} is already in the itinerary.`);
    return;
  }
  togglePinned(best.id);
}

function compareBestBirdingRoute() {
  const best = tradeoffBestCandidateFromButton(els.compareBirdingRouteButton);
  if (!best) return;
  if (!state.comparisonIds.includes(best.id)) {
    toggleComparison(best.id);
  } else {
    setStatus("Already compared", `${best.name} is already in the stop comparison.`);
  }
}

function renderItineraryBuilder() {
  const stops = pinnedStops();
  els.itineraryStopCount.textContent = `${stops.length}/5`;
  els.clearItinerary.hidden = stops.length === 0;

  if (state.itinerary?.status === "ready") {
    els.itineraryAddedTime.textContent = `+${formatMinutes(state.itinerary.addedMinutes)}`;
    els.itineraryTotalDrive.textContent = formatMinutes(state.itinerary.route.durationSeconds / 60);
    els.itinerarySummary.textContent = `${stops.length} stops pinned; full route adds ${formatMinutes(state.itinerary.addedMinutes)} and ${state.itinerary.addedMiles.toFixed(1)} mi.`;
  } else if (state.itinerary?.status === "loading") {
    els.itineraryAddedTime.textContent = "...";
    els.itineraryTotalDrive.textContent = "...";
    els.itinerarySummary.textContent = "Calculating the full ordered route.";
  } else if (state.itinerary?.status === "error") {
    els.itineraryAddedTime.textContent = "-";
    els.itineraryTotalDrive.textContent = "-";
    els.itinerarySummary.textContent = state.itinerary.error;
  } else {
    els.itineraryAddedTime.textContent = "-";
    els.itineraryTotalDrive.textContent = "-";
    els.itinerarySummary.textContent = stops.length === 1
      ? "Pin one more stop to calculate the full multi-stop route."
      : "Pin 2-5 ranked stops to build a full multi-stop route.";
  }

  if (!stops.length) {
    els.itineraryList.innerHTML = '<div class="itinerary-empty">Pinned stops appear here in route order.</div>';
  } else {
    els.itineraryList.innerHTML = stops.map((stop, index) => `
      <article class="itinerary-stop">
        <span class="itinerary-rank">${index + 1}</span>
        <button type="button" class="itinerary-name" data-select-id="${escapeHtml(stop.id)}">${escapeHtml(stop.name)}</button>
        <span class="itinerary-stop-meta">single +${Math.round(stop.addedMinutes)}m</span>
        <div class="itinerary-controls">
          <button type="button" title="Move earlier" data-move-id="${escapeHtml(stop.id)}" data-direction="-1" ${index === 0 ? "disabled" : ""}><i data-lucide="arrow-up"></i></button>
          <button type="button" title="Move later" data-move-id="${escapeHtml(stop.id)}" data-direction="1" ${index === stops.length - 1 ? "disabled" : ""}><i data-lucide="arrow-down"></i></button>
          <button type="button" title="Remove stop" data-remove-id="${escapeHtml(stop.id)}"><i data-lucide="x"></i></button>
        </div>
      </article>
    `).join("");
  }

  els.itineraryList.querySelectorAll("[data-select-id]").forEach((button) => {
    button.addEventListener("click", () => selectCandidate(button.dataset.selectId));
  });
  els.itineraryList.querySelectorAll("[data-move-id]").forEach((button) => {
    button.addEventListener("click", () => movePinnedStop(button.dataset.moveId, Number(button.dataset.direction)));
  });
  els.itineraryList.querySelectorAll("[data-remove-id]").forEach((button) => {
    button.addEventListener("click", () => removePinnedStop(button.dataset.removeId));
  });
  renderNavigationExport(stops);
  if (window.lucide) window.lucide.createIcons();
}

function navigationRoutePoints(stops = pinnedStops()) {
  const points = [];
  if (state.origin) {
    points.push({
      ...state.origin,
      name: state.origin.name || state.params?.origin || "Start",
      type: "Start"
    });
  }
  stops.forEach((stop, index) => {
    points.push({ ...stop, name: `Stop ${index + 1}: ${stop.name}`, type: "Birding stop" });
  });
  if (state.destination) {
    points.push({
      ...state.destination,
      name: state.destination.name || state.params?.destination || "Destination",
      type: "Destination"
    });
  }
  return points;
}

function navigationTrackCoordinates(stops = pinnedStops()) {
  if (state.itinerary?.status === "ready") {
    return state.itinerary.route?.geometry?.coordinates || [];
  }
  if (stops.length === 1) {
    return stops[0].viaRoute?.geometry?.coordinates || [];
  }
  if (!stops.length) return state.route?.geometry?.coordinates || [];
  return [];
}

function renderNavigationExport(stops = pinnedStops()) {
  const routeMode = (state.params?.mode || state.mode) === "route";
  const points = navigationRoutePoints(stops);
  const canExport = routeMode && Boolean(state.route) && points.length >= 2;
  els.navigationExport.hidden = !routeMode;
  els.downloadGpxButton.disabled = !canExport;

  const googleMapsUrl = canExport ? navigationExport.buildGoogleMapsUrl(points) : "";
  if (googleMapsUrl) {
    els.googleMapsRouteLink.href = googleMapsUrl;
    els.googleMapsRouteLink.removeAttribute("aria-disabled");
    els.googleMapsRouteLink.removeAttribute("tabindex");
    els.googleMapsRouteLink.title = "Open this route in Google Maps";
  } else {
    els.googleMapsRouteLink.removeAttribute("href");
    els.googleMapsRouteLink.setAttribute("aria-disabled", "true");
    els.googleMapsRouteLink.tabIndex = -1;
    els.googleMapsRouteLink.title = canExport && stops.length > 3
      ? "Google Maps mobile links support at most 3 waypoints; use GPX to export every stop"
      : "Run a route search to open directions";
  }

  els.navigationExportSummary.textContent = stops.length > 3
    ? `GPX includes all ${stops.length} pinned stops. Google Maps is limited to 3 waypoints on mobile.`
    : stops.length
    ? `${stops.length} pinned ${pluralize("stop", stops.length)} will be exported in this order.`
    : canExport
      ? "Exports the direct route. Pin birding stops to add waypoints."
      : "Run a route search to create navigation files."
}

function downloadGpxRoute() {
  const stops = pinnedStops();
  const points = navigationRoutePoints(stops);
  if (!state.route || points.length < 2) {
    setStatus("Nothing to export", "Run a route search before downloading a navigation file.");
    return;
  }

  const name = state.routeName || `${state.params?.origin || "Start"} to ${state.params?.destination || "Destination"}`;
  const gpx = navigationExport.buildGpxDocument({
    name,
    points,
    trackPoints: navigationTrackCoordinates(stops)
  });
  downloadBlob(gpx, "application/gpx+xml;charset=utf-8", navigationFileName(name));
  setStatus("GPX downloaded", `${stops.length ? `${stops.length} pinned ${pluralize("stop", stops.length)} and ` : ""}the route endpoints are ready to import into a navigation app.`);
}

// YYYY-MM-DD on the user's own calendar; toISOString() is UTC and names an
// evening export in the Americas after tomorrow.
function localDateStamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function navigationFileName(name) {
  const base = slugify(name) || "route";
  const date = localDateStamp();
  return `birdtrip-${base}-navigation-${date}.gpx`;
}

function downloadBlob(contents, type, fileName) {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderResults() {
  pinnedStops();
  const isArea = state.params?.mode === "area";
  els.candidateCount.textContent = String(state.results.length);
  els.hotspotCount.textContent = String(state.results.filter(isHotspot).length);
  // Nearby stops share the same notable reports, so count distinct species.
  els.notableCount.textContent = String(tradeoffStats(state.results).notableCount);
  els.liferCount.textContent = state.lifeList.species.size
    ? String(uniqueLiferCount(state.results))
    : "-";
  els.resultContext.textContent = isArea
    ? `${state.routeName}; ${state.results.length} stops within ${state.params.radiusKm} km.`
    : `${state.routeName}; ${state.results.length} stops within budget.`;
  renderInsights();
  renderRouteTradeoff();
  els.resultsList.className = "results-list";
  els.resultsList.innerHTML = "";

  if (!state.results.length) {
    renderEmptyResults("search-x", state.birdLists.missingOnly
      ? `No stops with recent reports of species missing from ${state.lifeList.name}. Turn off the list filter or widen your search.`
      : "No stops matched the current constraints.");
    renderComparison();
    syncBalanceControls();
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  const orderableByArrival = !isArea && state.results.some((candidate) => Number.isFinite(candidate.routeProgress));
  els.orderToggle.hidden = !orderableByArrival;
  const byArrival = orderableByArrival && state.resultOrder === "arrival";
  const displayResults = displayOrderedResults();
  const outOfRankPinned = outOfRankPinnedStops();
  // The pill scale must cover every rendered card, including out-of-rank pins.
  const scale = scoreScale(state.results.concat(outOfRankPinned));
  displayResults.forEach((candidate, index) => {
    els.resultsList.appendChild(buildStopCard(candidate, index, { outOfRank: false, scale, byArrival }));
  });

  if (outOfRankPinned.length) {
    const heading = document.createElement("p");
    heading.className = "out-of-rank-heading";
    heading.textContent = "Pinned — outside current top results";
    els.resultsList.appendChild(heading);
    outOfRankPinned.forEach((candidate, offset) => {
      // Give each out-of-rank card a distinct index so candidateSpeciesPreview
      // derives unique tooltip IDs (duplicate IDs break aria-describedby).
      els.resultsList.appendChild(buildStopCard(candidate, state.results.length + offset, { outOfRank: true, scale, byArrival: false }));
    });
  }

  renderComparison();
  syncBalanceControls();
  if (window.lucide) window.lucide.createIcons();
}

function outOfRankPinnedStops() {
  return pinnedStops().filter(matchesListFilter).filter((stop) => !state.results.some((item) => item.id === stop.id));
}

function buildStopCard(candidate, index, { outOfRank, scale, byArrival }) {
  const isArea = state.params?.mode === "area";
  const node = els.resultTemplate.content.cloneNode(true);
  {
    const card = node.querySelector(".stop-card");
    card.dataset.id = candidate.id;
    if (candidate.id === state.selectedId) card.classList.add("is-selected");
    if (isPinned(candidate.id)) card.classList.add("is-pinned");
    if (outOfRank) card.classList.add("is-out-of-rank");
    const rank = node.querySelector(".rank");
    rank.textContent = outOfRank ? "📌" : String(index + 1);
    rank.title = outOfRank
      ? "Pinned stop outside the current top results"
      : byArrival
        ? `Stop ${index + 1} of ${state.results.length} in drive order`
        : `Rank ${index + 1} of ${state.results.length} by score`;
    node.querySelector(".stop-name").textContent = candidate.name;
    node.querySelector(".stop-preview").textContent = speciesPreview(candidate);
    node.querySelector(".stop-chips").innerHTML = candidateChips(candidate, index);
    const scorePill = node.querySelector(".score-pill");
    scorePill.querySelector("b").textContent = candidate.score;
    scorePill.querySelector("small").textContent = candidate.scoringVersion === SCORING_VERSION ? "score" : "legacy";
    scorePill.title = scoreTooltip(candidate, isArea, scale);
    node.querySelector(".stop-reason p").textContent = candidateReasonText(candidate, isArea);
    const detourWrap = node.querySelector(".metric-detour-wrap");
    const offrouteWrap = node.querySelector(".metric-offroute-wrap");
    const speciesWrap = node.querySelector(".metric-species-wrap");
    const notableWrap = node.querySelector(".metric-notable-wrap");
    const targetsWrap = node.querySelector(".metric-targets-wrap");
    const recentDays = state.params?.recentDays || 14;
    if (isArea) {
      const centerDistanceMiles = formatMiles(kmToMiles(candidate.routeDistanceKm));
      node.querySelector(".metric-detour").textContent = `${centerDistanceMiles} mi`;
      node.querySelector(".metric-offroute").textContent = `${state.params.radiusKm} km`;
      setMetricTooltip(
        detourWrap,
        `Distance from center: ${centerDistanceMiles} mi in a straight line from the search center to this stop.`
      );
      setMetricTooltip(
        offrouteWrap,
        `Search radius: stops were searched for within ${state.params.radiusKm} km of the center.`
      );
    } else {
      node.querySelector(".metric-detour").textContent = `+${Math.round(candidate.addedMinutes)}m`;
      node.querySelector(".metric-offroute").textContent = `${formatMiles(kmToMiles(candidate.routeDistanceKm))} mi`;
      setMetricTooltip(
        detourWrap,
        `Added drive time: about ${Math.round(candidate.addedMinutes)} extra minutes for a route via this stop instead of the direct route.`
      );
      setMetricTooltip(
        offrouteWrap,
        `Distance off route: about ${formatMiles(kmToMiles(candidate.routeDistanceKm))} miles from the nearest point on the complete route geometry.`
      );
    }
    node.querySelector(".metric-species").textContent = candidate.species.size;
    node.querySelector(".metric-notable").textContent = uniqueNotableCount(candidate);
    node.querySelector(".metric-targets").textContent = candidate.targetMatches.length;
    setMetricTooltip(
      speciesWrap,
      `Species reported recently: ${candidate.species.size} distinct ${pluralize("species", candidate.species.size)} reported at this stop in the last ${recentDays} ${pluralize("day", recentDays)}. This is recent evidence, not an encounter prediction.`
    );
    setMetricTooltip(
      notableWrap,
      `Nearby notable species: ${uniqueNotableCount(candidate)} distinct ${pluralize("species", uniqueNotableCount(candidate))} from eBird's notable reports within ${Math.min(state.params.radiusKm, 10)} km in the last ${recentDays} ${pluralize("day", recentDays)}.`
    );
    setMetricTooltip(
      targetsWrap,
      `Target matches: ${candidate.targetMatches.length} ${pluralize("species", candidate.targetMatches.length)} from your target list reported at this stop in the last ${recentDays} ${pluralize("day", recentDays)}.`
    );
    const links = candidateLinks(candidate);
    const pin = node.querySelector(".stop-pin");
    const compareButton = node.querySelector(".compare-toggle");
    const dir = node.querySelector(".stop-dir");
    const ebird = node.querySelector(".stop-ebird");
    const pinned = isPinned(candidate.id);
    const compared = state.comparisonIds.includes(candidate.id);
    pin.classList.toggle("is-active", pinned);
    pin.hidden = isArea;
    pin.disabled = isArea || (!pinned && state.pinnedIds.length >= 5);
    pin.title = pinned ? "Remove from itinerary" : "Pin stop to itinerary";
    pin.setAttribute("aria-pressed", String(pinned));
    pin.querySelector("span").textContent = pinned ? "Pinned" : "Pin";
    pin.addEventListener("click", () => togglePinned(candidate.id));
    compareButton.classList.toggle("is-active", compared);
    compareButton.setAttribute("aria-pressed", String(compared));
    compareButton.setAttribute("aria-label", `${compared ? "Remove" : "Add"} ${candidate.name} ${compared ? "from" : "to"} comparison`);
    compareButton.querySelector("span").textContent = compared ? "Compared" : "Compare";
    compareButton.addEventListener("click", () => toggleComparison(candidate.id));
    dir.href = links.mapsUrl;
    ebird.href = links.ebirdUrl;
    dir.setAttribute("aria-label", `Directions to ${candidate.name}`);
    ebird.setAttribute("aria-label", `${candidate.name} on eBird`);
    const mainButton = node.querySelector(".stop-main");
    mainButton.setAttribute("aria-label", outOfRank
      ? `View ${candidate.name}, pinned outside current top results, score ${candidate.score} of ${scale.max}`
      : `View ${candidate.name}, ${byArrival ? "stop" : "rank"} ${index + 1} of ${state.results.length}, score ${candidate.score} of ${scale.max}`);
    mainButton.addEventListener("click", () => selectCandidate(candidate.id));
    setupCandidateSpeciesPreviews(card);
  }
  return node;
}

function setMetricTooltip(element, text) {
  element.dataset.tooltip = text;
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", text);
  element.tabIndex = 0;
}

// Single source of truth for result ordering so card ordinals and map marker
// numbers always agree, whichever order toggle is active.
function displayOrderedResults() {
  const byArrival = state.params?.mode !== "area"
    && state.resultOrder === "arrival"
    && state.results.some((candidate) => Number.isFinite(candidate.routeProgress));
  if (!byArrival) return state.results;
  return [...state.results].sort((a, b) => (Number.isFinite(a.routeProgress) ? a.routeProgress : 1) - (Number.isFinite(b.routeProgress) ? b.routeProgress : 1));
}

function renderMarkers() {
  if (!state.mapAdapter) return;
  const markers = displayOrderedResults().concat(outOfRankPinnedStops());
  // Re-ranking can push the selected, unpinned stop out of the visible top N
  // while its detail panel stays open (see updateVisibleDetails). Include it
  // alongside the out-of-rank pins so its marker survives the rebuild.
  const selected = state.selectedId && !markers.some((item) => item.id === state.selectedId)
    ? candidateById(state.selectedId)
    : null;
  state.mapAdapter.setMarkers(selected ? markers.concat(selected) : markers, state.selectedId, selectCandidate);
}

function selectCandidate(id) {
  const candidate = candidateById(id);
  if (!candidate) return;
  state.selectedId = id;
  renderDetails(candidate);
  els.detailsPanel.hidden = false;
  updateSelectedCard();
  renderMarkers();
  if (state.mapAdapter) state.mapAdapter.flyTo(candidate, 11);
}

function renderDetails(candidate) {
  const isArea = state.params?.mode === "area";
  const species = groupSpecies(candidate).slice(0, 80);
  const notable = prioritizedNotableReports(candidate, 20);
  const lifers = orderedUnseenSpecies(candidate).slice(0, 30);
  const unseenNearbyNotables = unseenNotableSpecies(candidate);
  const nearbyRadiusKm = notableSearchRadiusKm();
  const links = candidateLinks(candidate);
  const offRouteMi = formatMiles(kmToMiles(candidate.routeDistanceKm));
  const pinned = isPinned(candidate.id);
  const pinDisabled = isArea || (!pinned && state.pinnedIds.length >= 5);
  const evidenceNote = candidate.evidence?.recent?.status === "failed"
    ? "Recent reports could not be loaded for this hotspot; its score has lower confidence."
    : candidate.species.size
      ? `These are reports from the selected ${state.params?.recentDays || 14}-day window, not encounter predictions.`
      : `No species reports were returned for this hotspot in the selected ${state.params?.recentDays || 14}-day window.`;
  const stopTiming = candidateTiming(candidate);

  els.detailsContent.innerHTML = `
    <h3>${escapeHtml(candidate.name)}</h3>
    <p class="detail-subtitle">${candidate.score} score; ${isArea ? `${offRouteMi} mi from ${escapeHtml(state.routeName)}.` : `+${Math.round(candidate.addedMinutes)} min and +${candidate.addedMiles.toFixed(1)} mi detour.`}</p>
    <section class="reason-line">
      <h4>Why This Stop?</h4>
      <p>${escapeHtml(candidateReasonText(candidate, isArea))}</p>
      <p><small>${escapeHtml(evidenceNote)}</small></p>
    </section>
    ${stopTiming ? `
      <section class="reason-line timing-line timing-${stopTiming.assessment.quality}">
        <h4>Arrival Timing</h4>
        <p>${escapeHtml(timingSentence(stopTiming))}</p>
        <p><small>Estimated from your departure time plus driving along the route; time spent birding at earlier stops is not included.</small></p>
      </section>
    ` : ""}
    <div class="detail-grid">
      <div><b>${candidate.species.size}</b><small>recent species</small></div>
      <div><b>${candidate.observations.length}</b><small>records</small></div>
      <div><b>${uniqueNotableCount(candidate)}</b><small>notable species</small></div>
      <div><b>${candidate.targetMatches.length}</b><small>target matches</small></div>
      <div><b>${candidate.liferSpecies.length}</b><small>unseen recent species</small></div>
      ${state.lifeList.species.size ? `<div><b>${unseenNearbyNotables.length}</b><small>unseen nearby</small></div>` : ""}
    </div>
    <section class="score-line">
      <h4>${isArea ? "Area position" : "Route impact"}</h4>
      <div class="impact-list">
        ${isArea ? `
          <div class="impact-row"><span>Distance from center</span><b>~${offRouteMi} mi</b></div>
          <div class="impact-row"><span>Search radius</span><b>${state.params.radiusKm} km</b></div>
        ` : `
          <div class="impact-row"><span>Added time</span><b>+${Math.round(candidate.addedMinutes)} min</b></div>
          <div class="impact-row"><span>Added distance</span><b>+${candidate.addedMiles.toFixed(1)} mi</b></div>
          <div class="impact-row"><span>Off route (approx.)</span><b>~${offRouteMi} mi</b></div>
        `}
      </div>
    </section>
    <section class="score-line">
      <h4>Score</h4>
      <div class="score-bars">
        ${scoreComponents(candidate, isArea).map((part) => scoreRow(part.label, part.value, part.max)).join("")}
      </div>
    </section>
    ${lifers.length ? `
      <section class="species-list">
        <h4>Unseen Species Reported Recently</h4>
        ${candidate.checklists?.length ? '<p class="species-list-note">Checklist counts use the latest complete checklists here, at most one per day and four in all.</p>' : ""}
        <ul>${lifers.map((obs) => `<li>${escapeHtml(obs.comName || obs.sciName || "")} <small>${escapeHtml([checklistHitsText(candidate, obs), obs.obsDt].filter(Boolean).join(" · "))}</small>${abaCodeBadge(obs, candidate)}</li>`).join("")}</ul>
      </section>
    ` : ""}
    ${candidate.targetMatches.length ? `
      <section class="species-list">
        <h4>Targets</h4>
        <ul>${candidate.targetMatches.map((obs) => `<li>${escapeHtml(obs.comName)} <small>${escapeHtml(obs.obsDt || "")}</small></li>`).join("")}</ul>
      </section>
    ` : ""}
    ${notable.length ? `
      <section class="species-list">
        <h4>Nearby Notable Reports</h4>
        <p class="species-list-note">Reported within ${nearbyRadiusKm} km of this stop; reports may be from other nearby locations.</p>
        <ul>${notable.map((obs) => `<li>${escapeHtml(obs.comName || obs.sciName || "")} <small>${escapeHtml(obs.obsDt || "")}</small>${abaCodeBadge(obs, candidate)}${notableUnseenBadge(obs)}</li>`).join("")}</ul>
      </section>
    ` : ""}
    ${species.length ? `
      <section class="species-list">
        <h4>Species Reported Recently <small>(${candidate.species.size} grouped by common name)</small></h4>
        <ul>${species.map((sp) => `<li>${escapeHtml(sp.name)} <small>×${sp.count}${sp.latest ? ` · ${escapeHtml(sp.latest)}` : ""}</small></li>`).join("")}</ul>
      </section>
    ` : `
      <section class="species-list">
        <h4>No Recent Species List</h4>
        <p>${escapeHtml(evidenceNote)}</p>
      </section>
    `}
    <div class="detail-actions">
      ${isArea ? "" : `<button type="button" class="detail-pin" aria-pressed="${pinned}" ${pinDisabled ? "disabled" : ""}>${pinned ? "Remove from itinerary" : pinDisabled ? "Itinerary full" : "Pin to itinerary"}</button>`}
      <a href="${links.mapsUrl}" target="_blank" rel="noreferrer">Directions</a>
      <a href="${links.ebirdUrl}" target="_blank" rel="noreferrer">eBird</a>
    </div>
  `;
  const pinButton = els.detailsContent.querySelector(".detail-pin");
  if (pinButton && !pinButton.disabled) pinButton.addEventListener("click", () => togglePinned(candidate.id));
  if (window.lucide) window.lucide.createIcons();
}

function updateSelectedCard() {
  els.resultsList.querySelectorAll(".stop-card").forEach((card) => {
    card.classList.toggle("is-selected", card.dataset.id === state.selectedId);
  });
}

function toggleComparison(id) {
  const candidate = candidateById(id);
  if (!candidate) return;
  if (state.comparisonIds.includes(id)) {
    state.comparisonIds = state.comparisonIds.filter((item) => item !== id);
  } else {
    state.comparisonIds = [...state.comparisonIds, id].slice(-4);
  }
  syncComparisonButtons();
  renderComparison();
  renderRouteTradeoff();
  if (window.lucide) window.lucide.createIcons();
}

function clearComparison() {
  state.comparisonIds = [];
  syncComparisonButtons();
  renderComparison();
  renderRouteTradeoff();
  if (window.lucide) window.lucide.createIcons();
}

function syncComparisonButtons() {
  els.resultsList.querySelectorAll(".stop-card").forEach((card) => {
    const candidate = candidateById(card.dataset.id);
    const button = card.querySelector(".compare-toggle");
    if (!candidate || !button) return;
    const isCompared = state.comparisonIds.includes(candidate.id);
    button.classList.toggle("is-active", isCompared);
    button.setAttribute("aria-pressed", String(isCompared));
    button.setAttribute("aria-label", `${isCompared ? "Remove" : "Add"} ${candidate.name} ${isCompared ? "from" : "to"} comparison`);
    const label = button.querySelector("span");
    if (label) label.textContent = isCompared ? "Compared" : "Compare";
  });
}

function renderComparison() {
  // Resolve through candidateById so out-of-rank pinned stops stay comparable.
  state.comparisonIds = state.comparisonIds.filter((id) => {
    const candidate = candidateById(id);
    return candidate && matchesListFilter(candidate);
  });
  if (!state.results.length) {
    els.comparisonPanel.hidden = true;
    els.comparisonContent.innerHTML = "";
    return;
  }

  els.comparisonPanel.hidden = false;
  const compared = state.comparisonIds
    .map((id) => candidateById(id))
    .filter(Boolean);

  els.comparisonSummary.textContent = compared.length
    ? `${compared.length} selected; add up to ${Math.max(0, 4 - compared.length)} more.`
    : "Select stops from the ranked list to compare route cost and birding value.";

  if (!compared.length) {
    els.comparisonContent.innerHTML = `
      <div class="comparison-empty">
        <i data-lucide="columns-3"></i>
        <p>Choose Compare on any ranked stop to build a side-by-side view.</p>
      </div>
    `;
    return;
  }

  const gridTemplate = `minmax(128px, 0.72fr) repeat(${compared.length}, minmax(190px, 1fr))`;
  els.comparisonContent.innerHTML = `
    <div class="comparison-table" style="grid-template-columns: ${gridTemplate}">
      <div class="comparison-label comparison-sticky">Metric</div>
      ${compared.map((candidate) => `
        <div class="comparison-stop comparison-sticky">
          <b>${escapeHtml(candidate.name)}</b>
          <button type="button" class="comparison-remove" data-id="${escapeHtml(candidate.id)}" title="Remove ${escapeHtml(candidate.name)} from comparison" aria-label="Remove ${escapeHtml(candidate.name)} from comparison">
            <i data-lucide="x"></i>
          </button>
        </div>
      `).join("")}
      ${comparisonRow("Detour", compared.map(compareDetourCell))}
      ${comparisonRow("Species Count", compared.map((candidate) => `${candidate.species.size} species<br><small>${candidate.observations.length} records</small>`))}
      ${comparisonRow("Nearby Notables", compared.map(compareNotablesCell))}
      ${comparisonRow("Targets", compared.map(compareTargetsCell))}
      ${comparisonRow("Observation Freshness", compared.map(compareFreshnessCell))}
      ${comparisonRow("Score Breakdown", compared.map(compareScoreCell))}
    </div>
  `;

  els.comparisonContent.querySelectorAll(".comparison-remove").forEach((button) => {
    button.addEventListener("click", () => toggleComparison(button.dataset.id));
  });
}

function comparisonRow(label, cells) {
  return `
    <div class="comparison-label">${escapeHtml(label)}</div>
    ${cells.map((cell) => `<div class="comparison-cell">${cell}</div>`).join("")}
  `;
}

function compareDetourCell(candidate) {
  const isArea = state.params?.mode === "area";
  return isArea
    ? `
      <b>${formatMiles(kmToMiles(candidate.routeDistanceKm))} mi</b>
      <small>from search center</small>
      <small>${state.params.radiusKm} km radius</small>
    `
    : `
      <b>+${Math.round(candidate.addedMinutes)} min</b>
      <small>+${candidate.addedMiles.toFixed(1)} mi detour</small>
      <small>~${formatMiles(kmToMiles(candidate.routeDistanceKm))} mi off route</small>
    `;
}

function compareNotablesCell(candidate) {
  const prioritizedNotables = prioritizedNotableReports(candidate, candidate.notable.length);
  const notableNames = uniqueObservationNames(prioritizedNotables).slice(0, 4);
  const unseenCount = unseenNotableSpecies(candidate).length;
  return `
    <b>${uniqueNotableCount(candidate)} nearby notable</b>
    ${state.lifeList.species.size ? `<small>${unseenCount} new for ${escapeHtml(state.lifeList.name)}</small>` : ""}
    <small>${notableNames.length ? notableNames.map(escapeHtml).join(", ") : "No notable reports loaded"}</small>
  `;
}

function compareTargetsCell(candidate) {
  const targets = candidate.targetMatches
    .map((obs) => obs.comName || obs.sciName)
    .filter(Boolean)
    .slice(0, 4);
  return `
    <b>${candidate.targetMatches.length} targets</b>
    <small>${targets.length ? targets.map(escapeHtml).join(", ") : "No target matches"}</small>
  `;
}

function compareFreshnessCell(candidate) {
  const latest = latestObservationDate(candidate);
  return `
    <b>${escapeHtml(formatFreshness(latest))}</b>
    <small>${latest ? escapeHtml(latest) : "No dated observations"}</small>
  `;
}

function compareScoreCell(candidate) {
  const isArea = state.params?.mode === "area";
  // Legacy-scored candidates (restored trips) keep their saved score, so label
  // it with its own legacy maximum instead of pretending it is out of 100.
  const scale = scoreScale([candidate]);
  return `
    <b>${candidate.score} of ${scale.max}</b>
    ${scale.legacy ? "<small>legacy scoring model</small>" : ""}
    <div class="comparison-score">
      ${scoreComponents(candidate, isArea).map((part) => compactScorePart(part.label, part.value, part.max)).join("")}
    </div>
  `;
}

function compactScorePart(label, value, max) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const width = Math.max(0, Math.min(100, safeValue / max * 100));
  return `
    <span>
      <small>${escapeHtml(label)} ${safeValue.toFixed(1)}/${max}</small>
      <i><i style="width: ${width.toFixed(0)}%"></i></i>
    </span>
  `;
}

function updateVisibleDetails() {
  if (els.detailsPanel.hidden || !state.selectedId) return;
  // Resolve through the pool: re-ranking can push the selected stop out of the
  // visible top N while its detail panel stays open.
  const candidate = candidateById(state.selectedId);
  if (candidate) renderDetails(candidate);
}

const LEGACY_SCORE_COMPONENTS = [
  { key: "species", label: "Species", max: 45 },
  { key: "activity", label: "Activity", max: 15 },
  { key: "notable", label: "Notable", max: 20 },
  { key: "targets", label: "Targets", max: 15 },
  { key: "lifers", label: "Lifers", max: 18 },
  { key: "practicality", label: "Route", areaLabel: "Proximity", max: 20 }
];

const SCORE_COMPONENTS = [
  { key: "current", label: "Recent evidence", max: 35 },
  { key: "stable", label: "Hotspot history", max: 10 },
  { key: "personal", label: "Personal value", max: 15 },
  { key: "practicality", label: "Route", areaLabel: "Proximity", max: 40 }
];

function scoreComponents(candidate, isArea) {
  const parts = candidate.scoreParts || {};
  const components = candidate.scoringVersion === SCORING_VERSION
    ? SCORE_COMPONENTS.filter((part) => candidate.enabledScoreParts?.includes(part.key))
    : LEGACY_SCORE_COMPONENTS;
  return components.map((part) => ({
    key: part.key,
    label: isArea && part.areaLabel ? part.areaLabel : part.label,
    max: Number(candidate.scoreMaxima?.[part.key]) || part.max,
    value: Number.isFinite(parts[part.key]) ? parts[part.key] : 0
  }));
}

// Read from the scoring context each candidate was scored in, not the current life
// list: saved trips keep the scores they were built with, so a life list imported or
// cleared since then would otherwise put the pill on a scale its own numbers can
// exceed. Trips saved before that context was recorded fall back to the scores
// themselves, which can understate the scale but can never contradict it.
function scoreScale(candidates) {
  const current = candidates.every((candidate) => candidate.scoringVersion === SCORING_VERSION);
  if (current) return { includesLifers: false, max: 100, legacy: false };
  const includesLifers = candidates.some((candidate) => (
    typeof candidate.scoredWithLifeList === "boolean"
      ? candidate.scoredWithLifeList
      : Number(candidate.scoreParts?.lifers) > 0
  ));
  const max = LEGACY_SCORE_COMPONENTS.reduce(
    (sum, part) => sum + (part.key === "lifers" && !includesLifers ? 0 : part.max),
    0
  );
  return { includesLifers, max, legacy: true };
}

// For current-model candidates, Overall is the balance-weighted blend of the two
// normalized subscores; the raw component breakdown explains the Birding side
// without needing to sum to the headline. Legacy candidates (restored trips
// scored under an older model) keep their saved score and scale.
function scoreTooltip(candidate, isArea, scale) {
  const breakdown = scoreComponents(candidate, isArea)
    .filter((part) => part.key !== "lifers" || part.value > 0)
    .map((part) => `${part.label} ${part.value.toFixed(1)}/${part.max}`)
    .join(", ");
  if (candidate.scoringVersion !== SCORING_VERSION) {
    return `Legacy score ${candidate.score} of ${scale.max} — ${breakdown}`;
  }
  const birdPct = Math.round((Number(candidate.birdPoints) || 0) / (Number(candidate.birdMax) || 45) * 100);
  const convPct = Math.round((Number(candidate.scoreParts?.practicality) || 0) / 40 * 100);
  const level = BALANCE_LEVELS[state.balance] || BALANCE_LEVELS[DEFAULT_BALANCE];
  return `Overall ${candidate.score} of 100 — Birding ${birdPct}/100, Convenience ${convPct}/100, Preference: ${level.label} — ${breakdown}`;
}

function scoreRow(label, value, max) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const width = Math.max(0, Math.min(100, safeValue / max * 100));
  return `
    <div class="score-row">
      <span>${escapeHtml(label)}</span>
      <span class="score-track"><span style="width: ${width.toFixed(0)}%"></span></span>
      <b>${safeValue.toFixed(1)}</b>
    </div>
  `;
}

function markerClass(candidate) {
  if (isPinned(candidate.id)) return "marker-pinned";
  if (candidate.targetMatches.length) return "marker-low";
  if (candidate.liferSpecies.length) return "marker-lifer";
  if (uniqueNotableCount(candidate)) return "marker-mid";
  return isHotspot(candidate) ? "marker-high" : "marker-standard";
}

function speciesPreview(candidate) {
  const names = Array.from(candidate.species.values())
    .slice(0, 4)
    .map((obs) => obs.comName || obs.sciName)
    .filter(Boolean);
  if (names.length) return names.join(", ");
  return candidate.evidence?.recent?.status === "failed"
    ? "Recent reports unavailable"
    : "No reports in the selected window";
}

function candidateReasonText(candidate, isArea = state.params?.mode === "area") {
  const reasons = [];
  const targetCount = candidate.targetMatches.length;
  const liferCount = candidate.liferSpecies.length;
  const notableCount = uniqueNotableCount(candidate);
  const unseenNearbyCount = unseenNotableSpecies(candidate).length;
  const otherNearbyNotableCount = Math.max(0, notableCount - unseenNearbyCount);

  if (targetCount) reasons.push(`${targetCount} ${pluralize("target", targetCount)}`);
  if (liferCount) reasons.push(`${liferCount} recently reported ${pluralize("species", liferCount)} not on your list${likelyUnseenText(candidate)}`);
  if (unseenNearbyCount) reasons.push(`${unseenNearbyCount} unseen ${pluralize("notable", unseenNearbyCount)} nearby`);
  if (otherNearbyNotableCount) {
    if (unseenNearbyCount) {
      const rarityLabel = otherNearbyNotableCount === 1 ? "rarity" : "rarities";
      reasons.push(`${otherNearbyNotableCount} other nearby recent ${rarityLabel}`);
    } else if (otherNearbyNotableCount === 1) {
      reasons.push("nearby recent rarity");
    } else {
      reasons.push(`${otherNearbyNotableCount} nearby recent rarities`);
    }
  }

  if (!reasons.length) {
    if (candidate.species.size) {
      reasons.push(`${candidate.species.size} recently reported ${pluralize("species", candidate.species.size)}`);
    } else if (candidate.allTimeSpeciesCount) {
      reasons.push(`established hotspot with ${candidate.allTimeSpeciesCount} species reported all time`);
    } else {
      reasons.push("known public eBird hotspot");
    }
  }

  if (isArea) {
    reasons.push(`~${formatMiles(kmToMiles(candidate.routeDistanceKm))} mi from center`);
  } else {
    const addedMinutes = Math.round(candidate.addedMinutes);
    const lowImpact = addedMinutes <= 20 || addedMinutes <= Math.round((state.params?.maxDetour || 0) / 2);
    reasons.push(`${lowImpact ? "only " : ""}+${addedMinutes} min`);
  }

  return `Best for: ${reasons.join(", ")}`;
}

// The missing species found most often on recent checklists here.
function likelyUnseenText(candidate) {
  const likely = candidate.liferSpecies
    .filter((obs) => checklistHits(candidate, obs)?.hits)
    .sort((a, b) => unseenWeight(candidate, b) - unseenWeight(candidate, a))
    .slice(0, 2);
  if (!likely.length) return "";
  return ` (${likely.map((obs) => `${obs.comName || obs.sciName} on ${checklistHitsText(candidate, obs)}`).join(", ")})`;
}

function pluralize(noun, count) {
  if (noun === "species") return "species";
  return count === 1 ? noun : `${noun}s`;
}

function candidateChips(candidate, index) {
  const chips = [];
  if (state.params?.skipMiles && state.route && Number.isFinite(candidate.routeProgress)) {
    const mile = formatMiles(miles(state.route.distanceMeters) * candidate.routeProgress);
    chips.push(`<span class="stop-chip" title="Nearest point on the direct route">Mile ${mile}</span>`);
  }
  if (candidate.evidence?.recent?.status === "failed") {
    chips.push('<span class="stop-chip">limited evidence</span>');
  } else if (!candidate.species.size) {
    chips.push('<span class="stop-chip">no recent reports</span>');
  }
  if (candidate.targetMatches.length) chips.push(`<span class="stop-chip chip-target">${candidate.targetMatches.length} target</span>`);
  const liferNames = uniqueObservationNames(candidate.liferSpecies);
  if (liferNames.length) {
    chips.push(candidateSpeciesPreview({
      count: liferNames.length,
      index,
      kind: "lifer",
      label: `new for ${state.lifeList.name}`,
      names: liferNames,
      title: "Unseen recent species at this stop"
    }));
  }

  const unseenNearby = unseenNotableSpecies(candidate);
  const unseenNearbyNames = uniqueObservationNames(unseenNearby);
  const unseenNearbyKeys = new Set(unseenNearbyNames.map(normalizeName));
  const otherNearbyNames = uniqueObservationNames(candidate.notable.filter((obs) => {
    const key = normalizeName(obs.comName || obs.sciName || obs.speciesCode);
    return key && !unseenNearbyKeys.has(key);
  }));

  if (unseenNearbyNames.length) {
    chips.push(candidateSpeciesPreview({
      count: unseenNearbyNames.length,
      index,
      kind: "unseen-nearby",
      label: "unseen nearby",
      names: unseenNearbyNames,
      title: "Unseen nearby notables"
    }));
  }
  if (otherNearbyNames.length) {
    chips.push(candidateSpeciesPreview({
      count: otherNearbyNames.length,
      index,
      kind: "notable",
      label: unseenNearbyNames.length ? "other notable nearby" : "notable nearby",
      names: otherNearbyNames,
      title: unseenNearbyNames.length ? "Other nearby notables" : "Nearby notables"
    }));
  }
  if (isHotspot(candidate)) chips.push('<span class="stop-chip chip-hotspot">top hotspot</span>');
  const stopTiming = candidateTiming(candidate);
  if (stopTiming) {
    chips.push(`<span class="stop-chip chip-time-${stopTiming.assessment.quality}" title="${escapeHtml(timingSentence(stopTiming))}">~${escapeHtml(arrivalClockLabel(stopTiming))} · ${escapeHtml(timingChipLabel(stopTiming))}</span>`);
  }
  return chips.join("");
}

function candidateSpeciesPreview({ count, index, kind, label, names, title }) {
  const previewId = `stop-${index}-${kind}-preview`;
  return `
    <div class="stop-chip-menu preview-${kind}">
      <button
        type="button"
        class="stop-chip chip-${kind}"
        aria-describedby="${previewId}"
        aria-label="${count} ${escapeHtml(label)}. Show ${escapeHtml(title.toLowerCase())}."
      >${count} ${escapeHtml(label)}</button>
      <div id="${previewId}" class="stop-chip-dropdown" role="tooltip">
        <strong>${escapeHtml(title)}</strong>
        <small>${count} species</small>
        <ul>${names.map((name) => `<li>${escapeHtml(name)}</li>`).join("")}</ul>
      </div>
    </div>`;
}

function setupCandidateSpeciesPreviews(card) {
  card.querySelectorAll(".stop-chip-menu").forEach((menu) => {
    const trigger = menu.querySelector("button.stop-chip");
    const activate = () => {
      card.classList.add("has-active-species-preview");
      positionCandidateSpeciesPreview(menu);
    };
    const deactivate = () => {
      if (!card.querySelector(".stop-chip-menu:hover, .stop-chip-menu:focus-within")) {
        card.classList.remove("has-active-species-preview");
      }
    };
    menu.addEventListener("pointerenter", activate);
    menu.addEventListener("pointerleave", deactivate);
    trigger?.addEventListener("focus", activate);
    trigger?.addEventListener("blur", () => requestAnimationFrame(deactivate));
  });
}

function positionCandidateSpeciesPreview(menu) {
  const dropdown = menu.querySelector(".stop-chip-dropdown");
  if (!dropdown || !els.resultsList) return;
  menu.classList.remove("opens-up");
  const triggerRect = menu.getBoundingClientRect();
  const resultsRect = els.resultsList.getBoundingClientRect();
  const gap = 7;
  const edgePadding = 8;
  const dropdownWidth = Math.max(0, Math.min(280, resultsRect.width - edgePadding * 2));
  const dropdownLeft = Math.min(
    Math.max(triggerRect.left, resultsRect.left + edgePadding),
    resultsRect.right - edgePadding - dropdownWidth
  );
  const desiredHeight = Math.min(dropdown.scrollHeight, 250);
  const spaceBelow = Math.max(0, resultsRect.bottom - triggerRect.bottom - gap - edgePadding);
  const spaceAbove = Math.max(0, triggerRect.top - resultsRect.top - gap - edgePadding);
  const opensUp = spaceBelow < desiredHeight && spaceAbove > spaceBelow;
  const availableHeight = Math.max(80, opensUp ? spaceAbove : spaceBelow);
  const dropdownOffset = dropdownLeft - triggerRect.left;
  const bridgeLeft = Math.min(0, dropdownOffset);
  const bridgeRight = Math.max(triggerRect.width, dropdownOffset + dropdownWidth);
  menu.classList.toggle("opens-up", opensUp);
  menu.style.setProperty("--stop-chip-dropdown-left", `${dropdownOffset}px`);
  menu.style.setProperty("--stop-chip-dropdown-width", `${dropdownWidth}px`);
  menu.style.setProperty("--stop-chip-dropdown-max-height", `${Math.min(250, availableHeight)}px`);
  menu.style.setProperty("--stop-chip-bridge-left", `${bridgeLeft}px`);
  menu.style.setProperty("--stop-chip-bridge-width", `${bridgeRight - bridgeLeft}px`);
  menu.style.setProperty("--stop-chip-bridge-trigger-left", `${-bridgeLeft}px`);
  menu.style.setProperty("--stop-chip-bridge-trigger-right", `${triggerRect.width - bridgeLeft}px`);
  menu.style.setProperty("--stop-chip-bridge-dropdown-left", `${dropdownOffset - bridgeLeft}px`);
  menu.style.setProperty("--stop-chip-bridge-dropdown-right", `${dropdownOffset + dropdownWidth - bridgeLeft}px`);
}

// Classification uses siteQuality (recent evidence + hotspot history, /45 in
// the current model; species + activity + notable, /80 in the legacy model),
// never the balance-weighted display score: sliding toward convenience or
// importing a life list must not mint or revoke "Top hotspot".
function isHotspot(candidate) {
  return siteQualityOf(candidate) >= 55 || candidate.species.size >= 40;
}

function siteQualityOf(candidate) {
  if (Number.isFinite(candidate.siteQuality)) return candidate.siteQuality;
  const parts = candidate.scoreParts || {};
  if (Number.isFinite(parts.current) || Number.isFinite(parts.stable)) {
    return Math.round(((Number(parts.current) || 0) + (Number(parts.stable) || 0)) / 45 * 100);
  }
  const raw = (Number(parts.species) || 0) + (Number(parts.activity) || 0) + (Number(parts.notable) || 0);
  return Math.round(raw / 80 * 100);
}

function uniqueNotableCount(candidate) {
  return new Set(candidate.notable.map((obs) => normalizeName(obs.comName || obs.sciName))).size;
}

function unseenNotableSpecies(candidate, lifeList = state.lifeList.species) {
  if (!lifeList?.size) return [];
  const unseen = new Map();
  for (const obs of candidate.notable || []) {
    if (isSeenObservation(obs, lifeList)) continue;
    const key = normalizeName(obs.comName || obs.sciName || obs.speciesCode);
    if (key && !unseen.has(key)) unseen.set(key, obs);
  }
  return Array.from(unseen.values());
}

// Puts the reports most worth a look first: one report of each ABA Code 3 to 5
// species (rarest first), then one report of each species not on the life
// list. Every other report keeps eBird's order, so a rarity that many people
// reported cannot push the rest of the list out of view.
function prioritizedNotableReports(candidate, limit) {
  const lifeList = state.lifeList.species;
  const listed = new Set();
  const ranked = (candidate.notable || []).map((obs, index) => {
    const key = normalizeName(obs.comName || obs.sciName || obs.speciesCode);
    const first = Boolean(key) && !listed.has(key);
    if (first) listed.add(key);
    const code = first ? abaCodeOf(obs, candidate) : 0;
    return {
      obs,
      index,
      rarity: code >= 3 ? code : 0,
      unseen: first && lifeList.size > 0 && !isSeenObservation(obs, lifeList) ? 1 : 0
    };
  });
  ranked.sort((a, b) => b.rarity - a.rarity || b.unseen - a.unseen || a.index - b.index);
  return ranked.slice(0, limit).map((entry) => entry.obs);
}

// ABA codes rate a species across the US and Canada, so they are shown only
// at stops there. A trip saved before stops recorded a country shows none.
function abaCodeOf(obs, candidate) {
  return abaCodes.isAbaAreaCountry(candidate?.countryCode) ? abaCodes.flaggedCode(obs) : 0;
}

function abaRarestFirst(observations, candidate) {
  return observations.slice().sort((a, b) => abaCodeOf(b, candidate) - abaCodeOf(a, candidate));
}

// Rarest first, then the species most likely to be found.
function orderedUnseenSpecies(candidate) {
  return abaRarestFirst(candidate.liferSpecies.slice()
    .sort((a, b) => unseenWeight(candidate, b) - unseenWeight(candidate, a)), candidate);
}

function abaCodeBadge(obs, candidate) {
  const code = abaCodeOf(obs, candidate);
  if (!code) return "";
  return `<span class="aba-code-badge aba-code-${code}" title="${escapeHtml(abaCodes.describe(code))}">ABA ${code}</span>`;
}

function abaCodeNote(obs, candidate) {
  const code = abaCodeOf(obs, candidate);
  return code ? ` — ABA Code ${code}` : "";
}

function notableUnseenBadge(obs) {
  if (!state.lifeList.species.size || isSeenObservation(obs, state.lifeList.species)) return "";
  return '<span class="unseen-nearby-badge">Unseen nearby</span>';
}

function notableSearchRadiusKm(params = state.params) {
  const radius = Number(params?.radiusKm);
  return Math.min(Number.isFinite(radius) && radius > 0 ? radius : 10, 10);
}

function uniqueObservationNames(observations) {
  const names = new Map();
  for (const obs of observations) {
    const name = obs.comName || obs.sciName;
    const key = normalizeName(name);
    if (key && !names.has(key)) names.set(key, name);
  }
  return Array.from(names.values());
}

function latestObservationDate(candidate) {
  return candidate.observations
    .map((obs) => obs.obsDt || "")
    .filter(Boolean)
    .map((obsDt) => {
      const observedAt = parseObservationDate(obsDt);
      return { obsDt, time: observedAt ? observedAt.getTime() : NaN };
    })
    .filter((entry) => Number.isFinite(entry.time))
    .sort((a, b) => a.time - b.time)
    .at(-1)?.obsDt || "";
}

function formatFreshness(obsDt) {
  const ageDays = observationAgeDays(obsDt);
  if (ageDays === null) return obsDt || "No date";
  if (ageDays === 0) return "Today";
  if (ageDays === 1) return "1 day ago";
  return `${ageDays} days ago`;
}

function observationAgeDays(obsDt) {
  const observedAt = parseObservationDate(obsDt);
  if (!observedAt) return null;
  const today = new Date();
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const observedMidnight = new Date(
    observedAt.getFullYear(),
    observedAt.getMonth(),
    observedAt.getDate()
  ).getTime();
  // Round, not floor: a span that includes a 23-hour spring-forward day is
  // an hour short of a whole number of days.
  return Math.max(0, Math.round((todayMidnight - observedMidnight) / 86400000));
}

function isSeenObservation(obs, lifeList) {
  // Non-species reports can never be ticked, so they must not count as unseen.
  if (obs.comName && !ranking.isCountableSpeciesName(obs.comName)) return true;
  return observationAliases(obs).some((alias) => lifeList.has(alias) || lifeList.has(window.BirdLists.nameKey(alias)));
}

function observationAliases(obs) {
  return [
    obs.comName,
    obs.sciName,
    obs.speciesCode
  ].map((value) => normalizeName(value)).filter(Boolean);
}

function renderInsights() {
  updateResultsActions();
  const liveDetour = clamp(Number(els.maxDetour.value || 60), 0, 240);
  const liveTargets = parseTargetsInput();
  const canAttemptSearch = shouldAttemptEbirdSearch();
  const lifeListCount = state.lifeList.displayNames.length || state.lifeList.species.size;
  if (state.mode === "find") return;
  if (state.mode === "species") {
    const radius = state.params?.radiusKm || els.radiusKm.value || 25;
    const recent = state.params?.recentDays || els.recentDays.value || 14;
    const speciesLabel = state.species?.comName || els.speciesQuery.value.trim();
    els.tripPlanSummary.textContent = speciesLabel
      ? `${speciesLabel}: mapping recent sightings within ${radius} km${state.areaCenter ? ` of ${shortName(state.areaCenter.name) || ""}` : ""}.`
      : "Pick a species and a location to map every recent sighting nearby.";
    els.targetSpeciesSummary.textContent = state.species?.sciName
      ? `${state.species.comName} (${state.species.sciName}).`
      : speciesLabel
        ? `Showing matches for "${speciesLabel}".`
        : "Choose a species to begin.";
    if (state.sightingLocations.length) {
      els.sightingSummary.textContent = `${state.sightingLocations.length} ${pluralize("location", state.sightingLocations.length)} with recent sightings in the last ${recent} days (latest observation per location).`;
    } else {
      els.sightingSummary.textContent = canAttemptSearch
        ? "Recent sightings appear after you map a species."
        : "Add a personal eBird token in Settings (the gear icon) to map recent species sightings.";
    }
    return;
  }
  if (state.mode === "area") {
    els.tripPlanSummary.textContent = state.areaCenter
      ? `${state.routeName}: searching hotspots within ${state.params?.radiusKm || els.radiusKm.value || 25} km.`
      : "Set a city, park, or lodging location to rank nearby birding stops.";
  } else {
    let routeText = state.route
      ? `${state.routeName}: ${miles(state.route.distanceMeters).toFixed(0)} miles, ${formatMinutes(state.route.durationSeconds / 60)} drive time, ${liveDetour} min detour budget.`
      : "Set a route to compare drive time, detour budget, and ranked birding stops.";
    if (state.itinerary?.status === "ready") {
      routeText = `${state.routeName}: ${state.pinnedIds.length} pinned stops add ${formatMinutes(state.itinerary.addedMinutes)}; total drive ${formatMinutes(state.itinerary.route.durationSeconds / 60)}.`;
    }
    if (state.route && state.params?.skipMiles) routeText += ` Skipping the first ${state.params.skipMiles} mi.`;
    els.tripPlanSummary.textContent = routeText;
  }

  if (liveTargets.length || lifeListCount) {
    const targetText = liveTargets.length
      ? `${liveTargets.length} target species queued`
      : "No target species queued";
    const lifeText = lifeListCount
      ? `${lifeListCount} species on ${state.lifeList.name} will be treated as already seen`
      : "no list selected";
    els.targetSpeciesSummary.textContent = `${targetText}; ${lifeText}.`;
  } else {
    els.targetSpeciesSummary.textContent = `Add targets or select a list to highlight matching reports ${state.mode === "area" ? "nearby" : "along the corridor"}.`;
  }

  if (state.results.length) {
    const { speciesCount, notableCount } = tradeoffStats(state.results);
    const liferCount = uniqueLiferCount(state.results);
    const unseenNearbyCount = uniqueUnseenNotableCount(state.results);
    const unseenNearbyText = state.lifeList.species.size && unseenNearbyCount
      ? ` and ${unseenNearbyCount} unseen species in nearby notable reports`
      : "";
    els.sightingSummary.textContent = `${speciesCount} recently reported species across ${state.results.length} ranked stops, including ${notableCount} nearby notable species${state.lifeList.species.size ? ` and ${liferCount} species not on your imported list` : ""}${unseenNearbyText}.`;
  } else {
    const searchedWithoutToken = state.mode === "area" ? state.areaCenter && !canAttemptSearch : state.route && !canAttemptSearch;
    els.sightingSummary.textContent = searchedWithoutToken
      ? `${state.mode === "area" ? "Area" : "Route"} is ready. Add a personal eBird token in Settings (the gear icon) to load recent sightings and notable reports.`
      : "Recent eBird activity and notable reports appear after search.";
  }
}

function formatMinutes(minutes) {
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (!hours) return `${mins}m`;
  return `${hours}h ${mins}m`;
}

function miles(meters) {
  return meters / 1609.344;
}

function kmToMiles(km) {
  return Number.isFinite(km) ? km / 1.609344 : 0;
}

function formatMiles(value) {
  if (!Number.isFinite(value)) return "0";
  return value < 10 ? value.toFixed(1) : String(Math.round(value));
}

function candidateLinks(candidate) {
  const provider = state.params?.mapProvider || state.provider;
  return {
    ebirdUrl: candidate.locId
      ? `https://ebird.org/hotspot/${encodeURIComponent(candidate.locId)}`
      : `https://ebird.org/map?lat=${candidate.lat}&lng=${candidate.lng}`,
    mapsUrl: directionsUrlForPoints([state.origin, candidate].filter(Boolean), provider)
  };
}

function directionsUrlForPoints(points, provider) {
  const coords = points
    .filter((point) => Number.isFinite(point?.lat) && Number.isFinite(point?.lng))
    .map((point) => ({ lat: point.lat, lng: point.lng }));
  if (!coords.length) return "";
  if (provider === "google") {
    const url = new URL("https://www.google.com/maps/dir/");
    url.searchParams.set("api", "1");
    if (coords.length > 1) {
      const [origin, ...rest] = coords;
      const destination = rest.at(-1);
      const waypoints = rest.slice(0, -1);
      url.searchParams.set("origin", `${origin.lat},${origin.lng}`);
      url.searchParams.set("destination", `${destination.lat},${destination.lng}`);
      if (waypoints.length) {
        url.searchParams.set("waypoints", waypoints.map((point) => `${point.lat},${point.lng}`).join("|"));
      }
    } else {
      url.searchParams.set("destination", `${coords[0].lat},${coords[0].lng}`);
    }
    return url.toString();
  }

  // openstreetmap.org/directions only reads the first two route= points, so
  // multi-stop routes go to the OSRM demo map, which takes any number of locs.
  if (coords.length > 2) {
    const url = new URL("https://map.project-osrm.org/");
    for (const point of coords) url.searchParams.append("loc", `${point.lat},${point.lng}`);
    return url.toString();
  }
  const url = new URL("https://www.openstreetmap.org/directions");
  if (coords.length > 1) {
    url.searchParams.set("route", coords.map((point) => `${point.lat},${point.lng}`).join(";"));
  } else {
    url.searchParams.set("to", `${coords[0].lat},${coords[0].lng}`);
  }
  return url.toString();
}

function groupSpecies(candidate) {
  const groups = new Map();
  for (const obs of candidate.observations) {
    const name = obs.comName || obs.sciName || "Unknown species";
    const norm = normalizeName(name);
    let group = groups.get(norm);
    if (!group) {
      group = { name, count: 0, latest: "" };
      groups.set(norm, group);
    }
    group.count += 1;
    const when = obs.obsDt || "";
    if (when > group.latest) group.latest = when;
  }
  return Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function uniqueLiferCount(candidates) {
  const seen = new Set();
  for (const candidate of candidates) {
    for (const obs of candidate.liferSpecies || []) {
      const key = normalizeName(obs.comName || obs.sciName || obs.speciesCode);
      if (key) seen.add(key);
    }
  }
  return seen.size;
}

function uniqueUnseenNotableCount(candidates) {
  const unseen = new Set();
  for (const candidate of candidates) {
    for (const obs of unseenNotableSpecies(candidate)) {
      const key = normalizeName(obs.comName || obs.sciName || obs.speciesCode);
      if (key) unseen.add(key);
    }
  }
  return unseen.size;
}

function reportOrderedStops(isArea) {
  return isArea ? state.results : pinnedStops();
}

function reportDirectionsLink(points, label = "Open directions") {
  const url = directionsUrlForPoints(points, state.params?.mapProvider || state.provider);
  if (!url) return "";
  return `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>`;
}

function reportCoordinate(candidate) {
  return `${candidate.lat.toFixed(5)}, ${candidate.lng.toFixed(5)}`;
}

function reportRoutePoints(stops) {
  const points = [];
  if (state.origin) points.push(state.origin);
  points.push(...stops);
  if (state.destination) points.push(state.destination);
  return points;
}

// Ranked maps show every result along the plain route so the offline plan can
// hide lower-ranked pins. Pins are laid out in rank order, so hiding later
// ranks leaves earlier badges where they are.
function reportMapLayout(stops = null, ranked = false) {
  const isArea = state.params.mode === "area";
  if (!isArea && state.params.mode !== "route") return null;
  stops ??= reportOrderedStops(isArea);
  const route = !ranked && state.itinerary?.status === "ready" ? state.itinerary.route : state.route;
  const coordinates = isArea ? [] : route?.geometry?.coordinates || [];
  const center = isArea ? state.areaCenter : null;
  const pins = [
    center ? { ...center, label: "C", name: "Search center" } : null,
    !isArea && state.origin ? { ...state.origin, label: "S", name: "Start" } : null,
    !isArea && state.destination ? { ...state.destination, label: "E", name: "End" } : null,
    ...(stops.length ? stops : state.results).map(({ lat, lng, name }, index) => ({
      lat, lng, name, label: String(index + 1), stop: true
    }))
  ].filter(Boolean);
  return window.BirdtripReportMap?.layout({
    pins, center, radiusKm: Number(state.params.radiusKm),
    route: coordinates.map(([lng, lat]) => ({ lat, lng }))
  });
}

// Each map's layout is pushed onto `maps` so an export can add a background
// map to the matching SVG (data-map is its index).
function buildReportMapMarkup(isArea, orderedStops, maps = [], ranked = false) {
  const map = reportMapLayout(orderedStops, ranked);
  if (!map) return "<p>Map unavailable. Use the coordinates listed below.</p>";
  maps.push(map);
  const { width, height, circle, route, markers } = map;
  const rank = pin => ranked && pin.stop ? ` data-rank="${pin.label}"` : "";
  const routePath = route.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const leaders = markers.filter(pin => pin.moved && pin.badge).map((pin) => `
    <g class="report-map-leader"${rank(pin)}>
      <line x1="${pin.x}" y1="${pin.y}" x2="${pin.badge.x}" y2="${pin.badge.y}" stroke="white" stroke-width="4"/>
      <line x1="${pin.x}" y1="${pin.y}" x2="${pin.badge.x}" y2="${pin.badge.y}" stroke="#13483d" stroke-width="1.8"/>
      <circle cx="${pin.x}" cy="${pin.y}" r="4" fill="#13483d" stroke="white" stroke-width="1.5"/>
    </g>`).join("");
  const badges = markers.map(pin => {
    const badge = pin.badge || pin;
    return `
    <g class="report-map-${pin.stop ? "stop" : "endpoint"}"${rank(pin)} transform="translate(${badge.x.toFixed(1)} ${badge.y.toFixed(1)})">
      <title>${pin.stop ? pin.label + ". " : ""}${escapeHtml(pin.name)} (${reportCoordinate(pin)})</title>
      ${pin.stop ? '<circle r="14"/>' : '<rect x="-13" y="-13" width="26" height="26" rx="5"/>'}
      <text y="5">${pin.label}</text>
    </g>`;
  }).join("");

  return `
    <section class="report-map-card">
      <div class="report-section-heading">
        <h2>Offline map</h2>
        ${ranked && !isArea ? '<a id="planDirections" hidden>Directions via selected stops</a>' : ""}
        ${!ranked && !isArea ? reportDirectionsLink(reportRoutePoints(orderedStops), "Full route directions") : ""}
      </div>
      <svg class="report-map" data-map="${maps.length - 1}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${isArea ? "Search area" : "Route"} and numbered stops">
        <rect class="report-map-bg" width="${width}" height="${height}"></rect>
        ${circle ? `<circle class="report-map-radius" cx="${circle.x}" cy="${circle.y}" r="${circle.r}"/>` : ""}
        ${routePath ? `<polyline class="report-map-route" points="${routePath}"/>` : ""}
        ${leaders}
        ${badges}
      </svg>
      <p class="report-note">${isArea ? "C marks the search center. The dashed circle shows the search radius." : "S marks the start and E marks the end."}
        ${leaders ? "Lines connect offset numbers or letters to their locations." : ""}
        <span class="map-credit">Location diagram only. The background map is unavailable.</span>
      </p>
    </section>`;
}

function buildStopOrderBlock(isArea, orderedStops, ranked = false) {
  if (isArea || ranked) {
    if (!orderedStops.length) return "";
    return `
      <h2>${ranked ? "Selected stops by rank" : "Ranked visit order"}</h2>
      <ol class="report-stop-order">
        ${orderedStops.map((candidate, index) => `
          <li value="${index + 1}" data-rank="${index + 1}">
            <b>${ranked ? `<a href="#stop-${index + 1}">${escapeHtml(candidate.name)}</a>` : escapeHtml(candidate.name)}</b>
            <span>${reportCoordinate(candidate)} · ${candidate.score} score · ${candidate.species.size} species${isArea ? "" : ` · +${Math.round(candidate.addedMinutes)} min detour`}</span>
            ${reportDirectionsLink([candidate], "Map link")}
          </li>`).join("")}
      </ol>`;
  }

  if (!orderedStops.length) {
    return `
      <h2>Stop order</h2>
      <p class="report-note">No stops were pinned before export. Use the ranked stops below as the fallback priority order.</p>`;
  }

  const legs = [];
  if (state.origin) {
    legs.push({ label: "Start", name: state.origin.name || state.params.origin, point: state.origin, directionsFrom: null });
  }
  orderedStops.forEach((candidate, index) => {
    const previous = index === 0 ? state.origin : orderedStops[index - 1];
    legs.push({
      label: `Stop ${index + 1}`,
      name: candidate.name,
      point: candidate,
      directionsFrom: previous ? [previous, candidate] : [candidate],
      meta: `+${Math.round(candidate.addedMinutes)} min single-stop detour · ${candidate.species.size} species`
    });
  });
  if (state.destination) {
    const previous = orderedStops.at(-1) || state.origin;
    legs.push({
      label: "End",
      name: state.destination.name || state.params.destination,
      point: state.destination,
      directionsFrom: previous ? [previous, state.destination] : [state.destination]
    });
  }

  return `
    <h2>Stop order</h2>
    <ol class="report-stop-order">
      ${legs.map((leg) => `
        <li>
          <b>${escapeHtml(leg.label)}: ${escapeHtml(leg.name || "")}</b>
          <span>${reportCoordinate(leg.point)}${leg.meta ? ` · ${escapeHtml(leg.meta)}` : ""}</span>
          ${leg.directionsFrom ? reportDirectionsLink(leg.directionsFrom, "Leg directions") : ""}
        </li>`).join("")}
    </ol>`;
}

function buildTargetCoverageBlock(interactive) {
  const targets = state.params?.targets || [];
  if (!targets.length) {
    return `
      <h2>Species targets</h2>
      <p class="report-note">No target species were entered for this search. Use unseen recent reports, notable birds, and recent species lists as field priorities.</p>`;
  }

  const matchedTargets = targets.map((target) => {
    const matches = [];
    for (const [index, candidate] of state.results.entries()) {
      const obs = candidate.targetMatches.find((item) => normalizeName(item.comName || item.sciName) === target);
      if (obs) matches.push({ candidate, index, obs });
    }
    return {
      target,
      display: targetDisplayName(target, matches),
      matches
    };
  });

  return `
    <h2>Species targets</h2>
    <ul class="report-target-list">
      ${matchedTargets.map((entry) => `
        <li>
          <b>${escapeHtml(entry.display)}</b>
          ${entry.matches.slice(0, interactive ? undefined : 4).map(({ candidate, index, obs }) =>
            `<span data-rank="${index + 1}">#${index + 1} ${escapeHtml(candidate.name)}${obs.obsDt ? ` (${escapeHtml(obs.obsDt)})` : ""}</span>`).join("")}
          ${!entry.matches.length || interactive ? `<span class="no-target-match"${entry.matches.length ? " hidden" : ""}>No match in the selected stops.</span>` : ""}
        </li>`).join("")}
    </ul>`;
}

function targetDisplayName(target, matches) {
  const observedName = matches.find(({ obs }) => obs.comName || obs.sciName)?.obs;
  if (observedName) return observedName.comName || observedName.sciName;
  return target.split(" ").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

function buildFallbackNotesBlock(isArea, orderedStops) {
  const notes = [
    "Coordinates, stop order, species lists, and the map are saved in this packet for no-signal use.",
    "External map, directions, and eBird links are included for reconnecting later; if they do not load, navigate by the listed coordinates.",
    "Recent sightings are a planning snapshot. Check access signs, closures, daylight, weather, and safety before birding a stop."
  ];
  if (!isArea && !orderedStops.length) {
    notes.push("No itinerary stops were pinned, so the ranked stop list is the fallback order.");
  }
  if (state.warnings.length) {
    notes.push(`Search warnings: ${state.warnings.join(" ")}`);
  }

  return `
    <h2>Fallback notes</h2>
    <ul class="report-fallback-list">
      ${notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}
    </ul>`;
}

function renderReport() {
  if (!els.report) return;
  if (!hasReportableSearch()) {
    els.report.innerHTML = "";
    return;
  }
  els.report.innerHTML = buildReportMarkup();
}

// `maps` collects the layout of each map in the markup, in data-map order.
function buildReportMarkup(standalone = false, maps = []) {
  const interactive = standalone && state.results.length > 1;
  const p = state.params;
  if (p.mode === "find") return finderView(true).html;
  if (p.mode === "species") return buildSpeciesReportMarkup();
  const route = state.route;
  const isArea = p.mode === "area";
  const generated = new Date().toLocaleString();
  const orderedStops = reportOrderedStops(isArea);
  const param = (label, value, options = {}) => {
    const renderedValue = options.raw ? String(value) : escapeHtml(String(value));
    return `<div><dt>${escapeHtml(label)}</dt><dd>${renderedValue}</dd></div>`;
  };

  const departureMs = isArea ? null : departureTimestamp();
  const departParam = departureMs
    ? param("Leave at", `${formatClock(departureMs)}${routeTimeContext(departureMs).approximate ? " (approximate local time at the origin)" : ""}`)
    : "";
  const paramsBlock = `
    <h2>Search parameters</h2>
    <dl class="report-params">
      ${param(isArea ? "Location" : "Origin", p.origin)}
      ${isArea ? "" : param("Destination", p.destination)}
      ${departParam}
      ${param("Map service", providerLabel(p.mapProvider))}
      ${isArea ? "" : param("Max added", `${p.maxDetour} min`)}
      ${!isArea && p.skipMiles ? param("Skip first", `${p.skipMiles} mi`) : ""}
      ${param(isArea ? "Area radius" : "Corridor radius", `${p.radiusKm} km`)}
      ${param("Recent window", `${p.recentDays} days`)}
      ${param("Max stops", p.maxStops)}
      ${param("Targets", p.targets.length ? p.targets.join(", ") : "none")}
      ${param("Compare against", state.lifeList.species.size ? `${state.lifeList.displayNames.length || state.lifeList.species.size} species from ${state.lifeList.name}${state.birdLists.missingOnly ? " (matching stops only)" : ""}` : "none")}
    </dl>`;

  const allRoutePoints = reportRoutePoints(orderedStops);
  const summaryBlock = isArea ? `
    <h2>Area summary</h2>
    <dl class="report-route">
      ${param("Location", state.routeName || p.origin)}
      ${param("Radius", `${p.radiusKm} km`)}
      ${param("Original results", state.results.length)}
      ${state.areaCenter ? param("Center coordinates", `${state.areaCenter.lat.toFixed(5)}, ${state.areaCenter.lng.toFixed(5)}`) : ""}
    </dl>` : `
    <h2>Route summary</h2>
    <dl class="report-route">
      ${param("Route", state.routeName || `${p.origin} to ${p.destination}`)}
      ${param("Distance", `${miles(route.distanceMeters).toFixed(0)} mi`)}
      ${param("Drive time", formatMinutes(route.durationSeconds / 60))}
      ${param("Original results", state.results.length)}
      ${param("Pinned stops", state.pinnedIds.length)}
      ${state.itinerary?.status === "ready" ? param("Pinned route added", `+${formatMinutes(state.itinerary.addedMinutes)} / +${state.itinerary.addedMiles.toFixed(1)} mi`) : ""}
      ${param(orderedStops.length ? "Pinned directions" : "Direct route", reportDirectionsLink(allRoutePoints, "Open route"), { raw: true })}
    </dl>`;

  const stopsBlock = state.results.length
    ? `<h2>Ranked stops</h2>${state.results.map((candidate, index) => {
        const species = groupSpecies(candidate).slice(0, 40);
        const notable = prioritizedNotableReports(candidate, 12);
        const unseenNearbyCount = unseenNotableSpecies(candidate).length;
        const links = candidateLinks(candidate);
        const stopTiming = candidateTiming(candidate);
        return `
          <div class="report-stop" id="stop-${index + 1}" data-rank="${index + 1}">
            <h3>${index + 1}. ${escapeHtml(candidate.name)}</h3>
            <p class="report-stop-meta">
              Score ${candidate.score} ·
              ${stopTiming ? `arrive ~${escapeHtml(arrivalClockLabel(stopTiming))} (${escapeHtml(timingChipLabel(stopTiming))}) ·` : ""}
              ${isArea
                ? `~${formatMiles(kmToMiles(candidate.routeDistanceKm))} mi from center ·`
                : `+${Math.round(candidate.addedMinutes)} min · +${candidate.addedMiles.toFixed(1)} mi detour · ~${formatMiles(kmToMiles(candidate.routeDistanceKm))} mi off route ·`}
              ${candidate.species.size} species ·
              ${uniqueNotableCount(candidate)} nearby notable ·
              ${candidate.targetMatches.length} targets ·
              ${candidate.liferSpecies.length} unseen recent species at stop${state.lifeList.species.size ? ` · ${unseenNearbyCount} unseen nearby` : ""}
            </p>
            <p class="report-stop-reason">${escapeHtml(candidateReasonText(candidate, isArea))}</p>
            <dl class="report-stop-route">
              ${param("Coordinates", `${candidate.lat.toFixed(5)}, ${candidate.lng.toFixed(5)}`)}
              ${param("Directions", `<a href="${escapeHtml(links.mapsUrl)}">${escapeHtml(links.mapsUrl)}</a>`, { raw: true })}
              ${param("eBird", `<a href="${escapeHtml(links.ebirdUrl)}">${escapeHtml(links.ebirdUrl)}</a>`, { raw: true })}
            </dl>
            ${candidate.targetMatches.length ? `<h4>Species targets</h4><ul>${candidate.targetMatches.map((obs) => `<li>${escapeHtml(obs.comName || obs.sciName || "")}${obs.obsDt ? ` <small>${escapeHtml(obs.obsDt)}</small>` : ""}</li>`).join("")}</ul>` : ""}
            ${candidate.liferSpecies.length ? `<h4>Unseen species reported recently at this stop</h4><ul>${orderedUnseenSpecies(candidate).slice(0, 20).map((obs) => `<li>${escapeHtml(obs.comName || obs.sciName || "")}${checklistHits(candidate, obs) ? ` <small>${escapeHtml(checklistHitsText(candidate, obs))}</small>` : ""}${abaCodeNote(obs, candidate)}</li>`).join("")}</ul>` : ""}
            ${notable.length ? `<h4>Nearby notable reports (within ${notableSearchRadiusKm(p)} km)</h4><ul>${notable.map((obs) => `<li>${escapeHtml(obs.comName || obs.sciName || "")} <small>${escapeHtml(obs.obsDt || "")}</small>${abaCodeNote(obs, candidate)}${state.lifeList.species.size && !isSeenObservation(obs, state.lifeList.species) ? " — unseen nearby" : ""}</li>`).join("")}</ul>` : ""}
            <h4>Recent species</h4>
            <ul>${species.map((sp) => `<li>${escapeHtml(sp.name)} <small>×${sp.count}</small></li>`).join("")}</ul>
          </div>`;
      }).join("")}`
    : `<h2>Ranked stops</h2><p>No stops matched the current ${isArea ? "area settings" : "detour budget"}.</p>`;

  let itinerary = "";
  if (!interactive || (!isArea && orderedStops.length)) {
    itinerary = buildReportMapMarkup(isArea, orderedStops, maps) + buildStopOrderBlock(isArea, orderedStops);
    if (interactive) itinerary = `<details><summary>Original pinned itinerary (${orderedStops.length})</summary>${itinerary}</details>`;
  }
  const plan = interactive ? buildReportPlan(isArea, maps) : "";
  const weatherMarkup = weatherAlertsMarkup();
  return `
    <h1>Birdtrip ${isArea ? "Area" : "Trip"} Report</h1>
    <p class="report-sub">${escapeHtml(state.routeName || "")} · Generated ${escapeHtml(generated)}</p>
    ${weatherMarkup ? `<h2>Weather alerts</h2>${weatherMarkup}<p class="report-note">Alerts as of when this report was made. Check weather.gov before you go.</p>` : ""}
    ${plan}
    ${paramsBlock}
    ${summaryBlock}
    ${itinerary}
    ${buildTargetCoverageBlock(interactive)}
    ${buildFallbackNotesBlock(isArea, orderedStops)}
    ${stopsBlock}
  `;
}

function buildSpeciesReportMarkup() {
  const p = state.params;
  const generated = new Date().toLocaleString();
  const center = state.areaCenter;
  const speciesLabel = state.species?.comName || p.speciesQuery || "Species";
  const locations = state.sightingLocations;
  const provider = p.mapProvider || state.provider;
  const param = (label, value, options = {}) => {
    const renderedValue = options.raw ? String(value) : escapeHtml(String(value));
    return `<div><dt>${escapeHtml(label)}</dt><dd>${renderedValue}</dd></div>`;
  };

  const paramsBlock = `
    <h2>Search parameters</h2>
    <dl class="report-params">
      ${param("Species", state.species?.sciName ? `${speciesLabel} (${state.species.sciName})` : speciesLabel)}
      ${param("Location", p.origin)}
      ${param("Map service", providerLabel(p.mapProvider))}
      ${param("Search radius", `${p.radiusKm} km`)}
      ${param("Recent window", `${p.recentDays} days`)}
    </dl>`;

  const summaryBlock = `
    <h2>Species summary</h2>
    <dl class="report-route">
      ${param("Species", speciesLabel)}
      ${param("Location", state.routeName || p.origin)}
      ${param("Radius", `${p.radiusKm} km`)}
      ${param("Locations with recent sightings", locations.length)}
      ${param("Records", `${locations.length} (latest observation per location)`)}
      ${center ? param("Center coordinates", `${center.lat.toFixed(5)}, ${center.lng.toFixed(5)}`) : ""}
    </dl>`;

  const locationsBlock = locations.length
    ? `<h2>Sighting locations</h2>${locations.map((loc, index) => {
        const ebirdUrl = loc.locId
          ? `https://ebird.org/hotspot/${encodeURIComponent(loc.locId)}`
          : `https://ebird.org/map?lat=${loc.lat}&lng=${loc.lng}`;
        const mapsUrl = directionsUrlForPoints([center, loc].filter(Boolean), provider);
        const { countText, checklistUrl } = sightingDetails(loc);
        const howManyText = countText ? `${countText} counted · ` : "";
        return `
          <div class="report-stop">
            <h3>${index + 1}. ${escapeHtml(loc.name)}</h3>
            <p class="report-stop-meta">Latest observation · ${escapeHtml(howManyText)}${escapeHtml(formatFreshness(loc.latest))}${loc.latest ? ` <small>${escapeHtml(loc.latest)}</small>` : ""}</p>
            <dl class="report-stop-route">
              ${param("Coordinates", `${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`)}
              ${mapsUrl ? param("Directions", `<a href="${escapeHtml(mapsUrl)}">${escapeHtml(mapsUrl)}</a>`, { raw: true }) : ""}
              ${checklistUrl ? param("eBird checklist", `<a href="${checklistUrl}">${checklistUrl}</a>`, { raw: true }) : ""}
              ${param("eBird", `<a href="${escapeHtml(ebirdUrl)}">${escapeHtml(ebirdUrl)}</a>`, { raw: true })}
            </dl>
          </div>`;
      }).join("")}`
    : `<h2>Sighting locations</h2><p>No recent ${escapeHtml(speciesLabel)} sightings within ${escapeHtml(String(p.radiusKm))} km.</p>`;

  return `
    <h1>Birdtrip Species Report</h1>
    <p class="report-sub">${escapeHtml(state.routeName || speciesLabel)} · Generated ${escapeHtml(generated)}</p>
    ${paramsBlock}
    ${summaryBlock}
    ${locationsBlock}
  `;
}

async function embedMap(report, map, index = 0) {
  const card = report.querySelector(`svg[data-map="${index}"]`).closest(".report-map-card");
  const image = document.createElementNS("http://www.w3.org/2000/svg", "image");
  image.setAttribute("width", map.width);
  image.setAttribute("height", map.height);
  image.setAttribute("href", await window.BirdtripReportMap.basemap(map));
  await image.decode?.();
  card.querySelector(".report-map-bg").after(image);
  card.querySelector(".map-credit").innerHTML = `
    <a href="https://openfreemap.org/">OpenFreeMap</a>
    © <a href="https://openmaptiles.org/">OpenMapTiles</a>
    © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>`;
}

let exportingReport = false;

async function exportReport(print) {
  if (exportingReport) return;
  if (!hasReportableSearch()) {
    setStatus("Nothing to export", `Run a ${reportModeNoun()} search before exporting a report.`);
    return;
  }

  // Freeze the report before fetching tiles. A later search or a changed
  // itinerary must never put one trip's markers on another trip's map.
  // Printing uses the static report; the download gets the offline stop plan.
  const params = state.params;
  const maps = [];
  const report = document.createElement("div");
  report.innerHTML = buildReportMarkup(!print, maps);
  const fileName = reportFileName();
  const title = reportTitle();
  let mapUnavailable = false;
  exportingReport = true;
  els.downloadReportButton.disabled = els.printButton.disabled = true;
  try {
    if (!print && params.mode === "route") await addReportDriveTimes(report);
    if (maps.length) {
      setStatus("Preparing offline map", "Saving roads, water, and place names with your stops.");
      for (const [index, map] of maps.entries()) {
        try {
          await embedMap(report, map, index);
        } catch (error) {
          mapUnavailable = true;
          console.warn("Exporting the stop diagram without a background map", error);
        }
      }
    }
    if (print) {
      els.report.replaceChildren(...report.childNodes);
      window.print();
    } else {
      downloadBlob(buildStandaloneReportDocument(report.innerHTML, title), "text/html;charset=utf-8", fileName);
    }
    if (state.params === params && !state.searchInFlight) {
      setStatus(print ? "Report ready" : "Report downloaded",
        mapUnavailable
          ? "The background map was unavailable. The report includes a stop diagram."
          : "Your report is ready for offline reference.");
    }
  } finally {
    exportingReport = false;
    els.downloadReportButton.disabled = state.searchInFlight;
    els.printButton.disabled = false;
  }
}

// Works from the frozen report, like the maps. Only OpenStreetMap trips get
// drive times: they come from the same router as the rest of the trip.
async function addReportDriveTimes(report) {
  const plan = report.querySelector("#reportPlan");
  const route = plan && JSON.parse(plan.dataset.route);
  if (!route || route.provider !== "osm") return;
  setStatus("Checking drive times", "Working out how the stops combine into one drive.");
  route.matrix = await window.BirdtripDrivePlan.fetchMatrix([route.origin, ...route.stops, route.destination]);
  plan.dataset.route = JSON.stringify(route);
}

function buildReportPlan(isArea, maps = []) {
  // Include only the routing inputs needed offline, never the search credentials.
  const point = (place) => place && ({ lat: place.lat, lng: place.lng });
  const route = isArea ? null : {
    origin: point(state.origin),
    destination: point(state.destination),
    provider: state.params.mapProvider || state.provider,
    stops: state.results.map((stop, i) => ({
      ...point(stop),
      index: i + 1,
      progress: Number.isFinite(stop.routeProgress) ? stop.routeProgress : 1,
      minutes: stop.addedMinutes
    }))
  };
  const count = state.results.length;
  return `
    <section id="reportPlan" data-route="${escapeHtml(JSON.stringify(route))}">
      <div class="plan-controls" hidden>
        <div class="plan-heading">
          <label for="planCount">How many stops?</label>
          <output for="planCount planVisit planBudget" id="planTotal"></output>
        </div>
        <div class="plan-inputs">
          <input type="range" id="planCount" min="1" max="${count}" value="${count}" step="1">
          <div class="plan-options">
            <label>Birding per stop
              <select id="planVisit">
                ${[15, 30, 45, 60, 90, 120].map(m => `<option value="${m}"${m === 60 ? " selected" : ""}>${m} min</option>`).join("")}
              </select>
            </label>
            ${isArea ? "" : `<label>Extra driving (min)
              <input id="planBudget" type="number" min="0" step="1" placeholder="No limit">
            </label>`}
          </div>
        </div>
        <p class="report-note">${isArea
          ? "Highest-ranked stops first. Birding time excludes travel."
          : 'We add stops in rank order and skip any that exceed your budget. <span id="planDriving">Extra driving adds up single-stop detours, so stops near each other can take less.</span> Birding time excludes travel. Directions visit selected stops in drive order.'}</p>
        <p id="planPick" class="report-note" hidden>Top pick · <a></a></p>
        <p id="planEmpty" hidden>No stop fits this driving budget. Increase the limit or clear it to see more.</p>
        ${isArea ? "" : '<p id="planDirectionsLimit" class="report-note" hidden>Google Maps links support at most 3 stops. Narrow the selection to get directions.</p>'}
      </div>
      ${buildReportMapMarkup(isArea, state.results, maps, true)}
      <div id="planOrder">${buildStopOrderBlock(isArea, state.results, true)}</div>
    </section>`;
}

// Serialized into the downloaded file. Keep this independent of app state and
// network services so a saved report works without a connection.
function initReportPlan(directions, drivePlan) {
  const plan = document.getElementById("reportPlan");
  const route = JSON.parse(plan.dataset.route);
  const count = plan.querySelector("#planCount");
  const visit = plan.querySelector("#planVisit");
  const budget = plan.querySelector("#planBudget");
  const total = plan.querySelector("#planTotal");
  const ranked = document.querySelectorAll("[data-rank]");
  function duration(minutes) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (!hours) return rest + "m";
    return hours + "h" + (rest ? " " + rest + "m" : "");
  }

  // Map badges are laid out ahead of time in rank order, so hiding
  // lower-ranked stops leaves earlier badges and their leader lines in place.
  function update() {
    const limit = budget && Number.isFinite(budget.valueAsNumber) ? Math.max(0, budget.valueAsNumber) : Infinity;
    const selected = new Set();
    let drive = { order: [], minutes: 0, combined: false };
    for (let rank = 1; rank <= Number(count.max) && selected.size < count.valueAsNumber; rank++) {
      if (route) {
        const next = drivePlan(route.matrix, [...drive.order, route.stops[rank - 1]]);
        if (Number.isFinite(limit) && !(Math.round(next.minutes) <= limit)) continue;
        drive = next;
      }
      selected.add(rank);
    }
    for (const element of ranked) {
      element.toggleAttribute("hidden", !selected.has(Number(element.dataset.rank)));
    }
    for (const message of document.querySelectorAll(".no-target-match")) {
      message.hidden = Boolean(message.parentElement.querySelector("[data-rank]:not([hidden])"));
    }
    const n = selected.size;
    const first = plan.querySelector("#planOrder li:not([hidden]) b a");
    const pick = plan.querySelector("#planPick");
    pick.hidden = !first;
    if (first) pick.querySelector("a").replaceWith(first.cloneNode(true));
    const label = n + (n === 1 ? " stop" : " stops") + " · " + duration(n * Number(visit.value)) + " birding";
    total.textContent = label + (route && n ? " · ~" + duration(Math.round(drive.minutes)) + " extra driving" : "");
    count.setAttribute("aria-valuetext", n === count.valueAsNumber ? label : "Up to " + count.value + " stops. " + label);
    plan.querySelector("#planEmpty").hidden = n > 0;
    plan.querySelector("#planOrder").hidden = !n;
    if (route) {
      // Say which estimate the total uses: missing drive times for a selected
      // stop fall back to summed detours even when the report has a matrix.
      plan.querySelector("#planDriving").textContent = drive.combined
        ? "Extra driving covers the whole trip through the selected stops, without traffic."
        : "Extra driving adds up single-stop detours, so stops near each other can take less.";
      const link = plan.querySelector("#planDirections");
      const stops = drive.order;
      // Google Maps mobile links accept at most 3 waypoints (see
      // navigation-export.js); beyond that it drops stops, so offer no link.
      const tooMany = route.provider === "google" && stops.length > 3;
      const note = plan.querySelector("#planDirectionsLimit");
      if (note) note.hidden = !tooMany;
      if (link) {
        link.hidden = !n || tooMany;
        if (tooMany) link.removeAttribute("href");
        else link.href = directions([route.origin, ...stops, route.destination], route.provider);
      }
    }
  }

  plan.addEventListener("input", update);
  update();
  plan.querySelector(".plan-controls").hidden = false;
}

function reportTitle() {
  const mode = state.params?.mode;
  return state.routeName
    ? `Birdtrip - ${state.routeName}`
    : `Birdtrip ${mode === "area" ? "Area" : mode === "species" ? "Species" : "Trip"} Report`;
}

function buildStandaloneReportDocument(reportMarkup, title = reportTitle()) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
${reportDocumentCss()}
  </style>
</head>
<body>
  <main class="report">
${reportMarkup}
  </main>
  ${reportMarkup.includes('id="reportPlan"') ? `<script>(${initReportPlan})(${directionsUrlForPoints}, ${window.BirdtripDrivePlan.drivePlan});</script>` : ""}
</body>
</html>
`;
}

function reportDocumentCss() {
  return `
:root {
  --line: #d9e2ec;
  --line-strong: #b8c4d2;
  --text: #10201a;
  --muted: #64748b;
  --muted-strong: #405569;
  --panel-soft: #f8fafc;
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  color: var(--text);
  background: #f8fafc;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.45;
}

a {
  color: #065f46;
  overflow-wrap: anywhere;
}

.report {
  max-width: 960px;
  margin: 0 auto;
  padding: 32px 22px 48px;
  background: white;
}

.report h1 {
  font-size: 1.5rem;
  margin: 0 0 4px;
}

.report .report-sub {
  color: var(--muted);
  margin: 0 0 18px;
}

.report h2 {
  font-size: 1.05rem;
  margin: 22px 0 8px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--line-strong);
}

.report .report-section-heading {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  margin: 22px 0 8px;
  border-bottom: 1px solid var(--line-strong);
}

.report .report-section-heading h2 {
  margin: 0;
  border-bottom: 0;
}

.report .report-section-heading a {
  color: #065f46;
  font-size: 0.85rem;
  font-weight: 800;
}

.report .report-params,
.report .report-route,
.report .report-stop-route {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px 18px;
  margin: 0;
}

.report .report-stop-route {
  grid-template-columns: minmax(120px, 0.6fr) repeat(2, minmax(0, 1fr));
  padding: 8px;
  border-radius: 8px;
  background: var(--panel-soft);
}

.report dt {
  color: var(--muted);
  font-size: 0.72rem;
  text-transform: uppercase;
  font-weight: 800;
}

.report dd {
  margin: 1px 0 0;
  font-weight: 700;
}

.report .report-map-card {
  break-inside: avoid;
}

.report .report-map {
  width: 100%;
  height: auto;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  overflow: hidden;
}

.report .report-map-bg {
  fill: #eef6f1;
}

.report .report-map-radius {
  fill: none;
  stroke: #3b82f6;
  stroke-dasharray: 7 6;
  stroke-width: 2;
}

.report .report-map-route {
  fill: none;
  stroke: #2563eb;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 5;
}

.report .report-map-stop circle {
  fill: #065f46;
  stroke: white;
  stroke-width: 3;
}

.report .report-map-endpoint rect {
  fill: #10201a;
  stroke: white;
  stroke-width: 3;
}

.report .report-map-stop text,
.report .report-map-endpoint text {
  fill: white;
  font-size: 14px;
  font-weight: 900;
  text-anchor: middle;
}

.report .report-note {
  color: var(--muted-strong);
  font-size: 0.88rem;
  margin: 6px 0 0;
}

.report .report-stop-order,
.report .report-target-list,
.report .report-fallback-list {
  margin: 6px 0 0;
  padding-left: 22px;
  font-size: 0.9rem;
}

.report .report-stop-order li,
.report .report-target-list li,
.report .report-fallback-list li {
  margin: 5px 0;
}

.report .report-stop-order span,
.report .report-target-list span {
  display: block;
  color: var(--muted-strong);
}

.report .report-stop-order a {
  color: #065f46;
  font-weight: 800;
}

.report .report-stop {
  break-inside: avoid;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  padding: 10px 12px;
  margin: 10px 0;
}

.report .finder-context,
.report .finder-times,
.report .finder-links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
}

.report .finder-context,
.report .finder-notes {
  color: var(--muted-strong);
  font-size: 0.9rem;
}

.report .finder-label {
  color: #065f46;
  font-weight: 700;
  margin-bottom: 4px;
}

.report .first-choice {
  border-top: 3px solid #10b981;
}

.report .finder-times {
  padding: 10px;
  margin: 10px 0;
  background: #ecfdf5;
}

.report .finder-times b {
  display: block;
}

.report .finder-card p {
  margin: 4px 0;
}

.report .finder-links {
  margin-top: 10px;
}

.report .report-stop h3 {
  margin: 0 0 4px;
  font-size: 1rem;
}

.report .report-stop .report-stop-meta {
  color: var(--muted-strong);
  font-size: 0.85rem;
  margin: 0 0 8px;
}

.report .report-stop ul {
  margin: 4px 0 0;
  padding-left: 18px;
  font-size: 0.85rem;
  columns: 2;
}

.report .report-stop h4 {
  margin: 10px 0 2px;
  font-size: 0.82rem;
  text-transform: uppercase;
  color: var(--muted);
}

.report [hidden] {
  display: none !important;
}

.plan-controls {
  border: 1px solid #a7d9c8;
  border-radius: 12px;
  padding: 16px;
  background: #effaf5;
}

.plan-heading,
.plan-options,
.plan-options label {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  font-weight: 700;
}

.plan-heading {
  justify-content: space-between;
}

#planPick a {
  font-weight: 700;
}

#planTotal {
  color: #065f46;
  font-variant-numeric: tabular-nums;
}

#planCount {
  width: 100%;
  height: 36px;
  margin: 4px 0;
  accent-color: #047857;
  cursor: pointer;
}

.plan-options {
  font-size: 0.875rem;
}

.plan-options input,
.plan-options select {
  width: 7rem;
  font: inherit;
  color: var(--text);
  background: white;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  padding: 6px;
}

.report details {
  margin-top: 18px;
}

.report summary {
  cursor: pointer;
  font-weight: 700;
}

@media print {
  .plan-inputs, .plan-heading label {
    display: none;
  }
}

@media (max-width: 720px) {
  .report .report-params,
  .report .report-route,
  .report .report-stop-route {
    grid-template-columns: 1fr;
  }

  .report .report-section-heading {
    display: block;
  }

  .report .report-stop ul {
    columns: 1;
  }
}

@media print {
  body {
    background: white;
  }

  .report {
    max-width: none;
    padding: 0;
  }
}
`;
}

function reportFileName() {
  const mode = state.params?.mode;
  const fallback = mode === "area"
    ? state.params.origin
    : mode === "species"
      ? `${state.species?.comName || state.params.speciesQuery || "species"} ${state.params.origin}`
      : `${state.params.origin} to ${state.params.destination}`;
  const base = slugify(state.routeName || fallback)
    || `${mode === "area" ? "area" : mode === "species" ? "species" : "trip"}-report`;
  const date = localDateStamp();
  return `birdtrip-${base}-${date}.html`;
}

function reportModeNoun() {
  if (state.mode === "area") return "area";
  if (usesSpecies(state.mode)) return "species";
  return "route";
}

function hasReportableSearch() {
  if (!state.params) return false;
  if (state.params.mode === "find") return Boolean(state.params.findSummary);
  if (state.params.mode === "area") return Boolean(state.areaCenter);
  if (state.params.mode === "species") return Boolean(state.areaCenter);
  return Boolean(state.route);
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

class LeafletMapAdapter {
  constructor(container) {
    this.provider = "osm";
    this.container = container;
    this.map = null;
    this.routeLayer = null;
    this.itineraryLayer = null;
    this.areaLayer = null;
    this.markerLayer = null;
    this.pendingPopupId = null;
    this.currentLocationMarker = null;
  }

  init() {
    this.map = L.map(this.container, { zoomControl: true }).setView([33.45, -112.07], 7);
    this.map.attributionControl.setPrefix(false);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(this.map);
    this.markerLayer = L.layerGroup().addTo(this.map);
  }

  setRoute(coordinates) {
    if (this.areaLayer) {
      this.map.removeLayer(this.areaLayer);
      this.areaLayer = null;
    }
    this.clearItineraryRoute();
    if (this.routeLayer) this.map.removeLayer(this.routeLayer);
    const latLngs = coordinates.map(([lng, lat]) => [lat, lng]);
    this.routeLayer = L.polyline(latLngs, {
      color: "#3b82f6",
      weight: 5,
      opacity: 0.86
    }).addTo(this.map);
    this.map.fitBounds(this.routeLayer.getBounds(), { padding: [34, 34] });
  }

  setItineraryRoute(coordinates) {
    if (this.itineraryLayer) this.map.removeLayer(this.itineraryLayer);
    const latLngs = coordinates.map(([lng, lat]) => [lat, lng]);
    this.itineraryLayer = L.polyline(latLngs, {
      color: "#f59e0b",
      weight: 5,
      opacity: 0.92,
      dashArray: "8 7"
    }).addTo(this.map);
    this.map.fitBounds(this.itineraryLayer.getBounds(), { padding: [42, 42] });
  }

  clearItineraryRoute() {
    if (this.itineraryLayer) {
      this.map.removeLayer(this.itineraryLayer);
      this.itineraryLayer = null;
    }
  }

  resize() {
    this.map.invalidateSize({ animate: false });
  }

  setArea(center, radiusKm) {
    if (this.routeLayer) {
      this.map.removeLayer(this.routeLayer);
      this.routeLayer = null;
    }
    this.clearItineraryRoute();
    if (this.areaLayer) this.map.removeLayer(this.areaLayer);
    const circle = L.circle([center.lat, center.lng], {
      radius: radiusKm * 1000,
      color: "#3b82f6",
      weight: 2,
      opacity: 0.75,
      fillColor: "#3b82f6",
      fillOpacity: 0.08
    });
    const centerMarker = L.circleMarker([center.lat, center.lng], {
      radius: 6,
      color: "#065f46",
      weight: 3,
      fillColor: "#10b981",
      fillOpacity: 0.95
    }).bindPopup(`<strong>${escapeHtml(shortName(center.name) || "Search center")}</strong>`);
    this.areaLayer = L.featureGroup([circle, centerMarker]).addTo(this.map);
    this.map.fitBounds(circle.getBounds(), { padding: [34, 34] });
  }

  setMarkers(results, selectedId, onSelect, popupId = this.pendingPopupId) {
    this.markerLayer.clearLayers();
    results.forEach((candidate, index) => {
      const marker = L.marker([candidate.lat, candidate.lng], {
        icon: L.divIcon({
          className: "",
          html: markerHtml(candidate, index, selectedId),
          iconSize: [32, 32],
          iconAnchor: [16, 16]
        })
      });
      marker.bindPopup(markerPopup(candidate));
      marker.on("click", () => {
        // onSelect re-renders the markers, and removing the clicked marker
        // closes the popup Leaflet just opened; reopen it on the replacement.
        this.pendingPopupId = candidate.id;
        try {
          onSelect(candidate.id);
        } finally {
          this.pendingPopupId = null;
        }
      });
      marker.addTo(this.markerLayer);
      if (popupId !== null && candidate.id === popupId) marker.openPopup();
    });
  }

  clearCurrentLocation() {
    if (this.currentLocationMarker) {
      this.map.removeLayer(this.currentLocationMarker);
      this.currentLocationMarker = null;
    }
  }

  setCurrentLocation(position) {
    if (this.currentLocationMarker) this.map.removeLayer(this.currentLocationMarker);
    this.currentLocationMarker = L.circleMarker([position.lat, position.lng], {
      radius: 8,
      color: "#fff",
      weight: 3,
      fillColor: "#2563eb",
      fillOpacity: 1,
      className: "current-location-marker"
    }).bindPopup("Your current location").addTo(this.map);
    this.flyTo(position, 12);
  }

  flyTo(candidate, minZoom) {
    this.map.flyTo([candidate.lat, candidate.lng], Math.max(this.map.getZoom(), minZoom), { duration: 0.6 });
  }

  clear() {
    if (this.routeLayer) {
      this.map.removeLayer(this.routeLayer);
      this.routeLayer = null;
    }
    this.clearItineraryRoute();
    if (this.areaLayer) {
      this.map.removeLayer(this.areaLayer);
      this.areaLayer = null;
    }
    if (this.markerLayer) this.markerLayer.clearLayers();
    this.clearCurrentLocation();
  }

  destroy() {
    this.clear();
    if (this.map) {
      this.map.remove();
      this.map = null;
    }
  }
}

class GoogleMapAdapter {
  constructor(container) {
    this.provider = "google";
    this.container = container;
    this.map = null;
    this.routeLayer = null;
    this.itineraryLayer = null;
    this.areaCircle = null;
    this.areaMarker = null;
    this.markers = [];
    this.infoWindow = null;
    this.currentLocationMarker = null;
  }

  init() {
    const maps = window.google.maps;
    this.map = new maps.Map(this.container, {
      center: { lat: 33.45, lng: -112.07 },
      zoom: 7,
      mapTypeControl: false,
      fullscreenControl: false,
      streetViewControl: false
    });
    this.infoWindow = new maps.InfoWindow();
  }

  setRoute(coordinates) {
    if (this.areaCircle) {
      this.areaCircle.setMap(null);
      this.areaCircle = null;
    }
    if (this.areaMarker) {
      this.areaMarker.setMap(null);
      this.areaMarker = null;
    }
    this.clearItineraryRoute();
    if (this.routeLayer) this.routeLayer.setMap(null);
    const path = coordinates.map(([lng, lat]) => ({ lat, lng }));
    const maps = window.google.maps;
    this.routeLayer = new maps.Polyline({
      path,
      geodesic: true,
      strokeColor: "#3b82f6",
      strokeOpacity: 0.86,
      strokeWeight: 5,
      map: this.map
    });
    const bounds = new maps.LatLngBounds();
    path.forEach((point) => bounds.extend(point));
    this.map.fitBounds(bounds, 34);
  }

  setItineraryRoute(coordinates) {
    if (this.itineraryLayer) this.itineraryLayer.setMap(null);
    const path = coordinates.map(([lng, lat]) => ({ lat, lng }));
    const maps = window.google.maps;
    this.itineraryLayer = new maps.Polyline({
      path,
      geodesic: true,
      strokeColor: "#f59e0b",
      strokeOpacity: 0.92,
      strokeWeight: 5,
      icons: [{
        icon: { path: "M 0,-1 0,1", strokeOpacity: 1, scale: 3 },
        offset: "0",
        repeat: "18px"
      }],
      map: this.map
    });
    const bounds = new maps.LatLngBounds();
    path.forEach((point) => bounds.extend(point));
    this.map.fitBounds(bounds, 42);
  }

  clearItineraryRoute() {
    if (this.itineraryLayer) {
      this.itineraryLayer.setMap(null);
      this.itineraryLayer = null;
    }
  }

  setArea(center, radiusKm) {
    if (this.routeLayer) {
      this.routeLayer.setMap(null);
      this.routeLayer = null;
    }
    this.clearItineraryRoute();
    if (this.areaCircle) this.areaCircle.setMap(null);
    if (this.areaMarker) this.areaMarker.setMap(null);
    const maps = window.google.maps;
    this.areaCircle = new maps.Circle({
      strokeColor: "#3b82f6",
      strokeOpacity: 0.75,
      strokeWeight: 2,
      fillColor: "#3b82f6",
      fillOpacity: 0.08,
      map: this.map,
      center: { lat: center.lat, lng: center.lng },
      radius: radiusKm * 1000
    });
    this.areaMarker = new maps.Marker({
      position: { lat: center.lat, lng: center.lng },
      map: this.map,
      title: shortName(center.name) || "Search center"
    });
    this.map.fitBounds(this.areaCircle.getBounds(), 34);
  }

  openPopup(candidate) {
    this.infoWindow.setContent(markerPopup(candidate));
    this.infoWindow.setPosition({ lat: candidate.lat, lng: candidate.lng });
    this.infoWindow.open({ map: this.map });
  }

  setMarkers(results, selectedId, onSelect, popupId = null) {
    this.markers.forEach((marker) => marker.setMap(null));
    const HtmlMarker = ensureGoogleHtmlMarkerClass();
    this.markers = results.map((candidate, index) => {
      const marker = new HtmlMarker({
        position: { lat: candidate.lat, lng: candidate.lng },
        html: markerHtml(candidate, index, selectedId),
        onClick: () => {
          this.openPopup(candidate);
          onSelect(candidate.id);
        }
      });
      marker.setMap(this.map);
      if (popupId !== null && candidate.id === popupId) this.openPopup(candidate);
      return marker;
    });
  }

  clearCurrentLocation() {
    if (this.currentLocationMarker) {
      this.currentLocationMarker.setMap(null);
      this.currentLocationMarker = null;
    }
  }

  setCurrentLocation(position) {
    if (this.currentLocationMarker) this.currentLocationMarker.setMap(null);
    const maps = window.google.maps;
    this.currentLocationMarker = new maps.Marker({
      position: { lat: position.lat, lng: position.lng },
      map: this.map,
      title: "Your current location",
      icon: {
        path: maps.SymbolPath.CIRCLE,
        scale: 8,
        strokeColor: "#fff",
        strokeWeight: 3,
        fillColor: "#2563eb",
        fillOpacity: 1
      }
    });
    this.flyTo(position, 12);
  }

  flyTo(candidate, minZoom) {
    this.map.panTo({ lat: candidate.lat, lng: candidate.lng });
    if (this.map.getZoom() < minZoom) this.map.setZoom(minZoom);
  }

  clear() {
    if (this.routeLayer) {
      this.routeLayer.setMap(null);
      this.routeLayer = null;
    }
    this.clearItineraryRoute();
    if (this.areaCircle) {
      this.areaCircle.setMap(null);
      this.areaCircle = null;
    }
    if (this.areaMarker) {
      this.areaMarker.setMap(null);
      this.areaMarker = null;
    }
    this.markers.forEach((marker) => marker.setMap(null));
    this.markers = [];
    if (this.infoWindow) this.infoWindow.close();
    this.clearCurrentLocation();
  }

  destroy() {
    this.clear();
    this.map = null;
    this.container.innerHTML = "";
  }
}

let GoogleHtmlMarkerClass = null;

function ensureGoogleHtmlMarkerClass() {
  if (GoogleHtmlMarkerClass) return GoogleHtmlMarkerClass;
  GoogleHtmlMarkerClass = class extends window.google.maps.OverlayView {
    constructor({ position, html, onClick }) {
      super();
      this.position = position;
      this.html = html;
      this.onClick = onClick;
      this.el = null;
    }

    onAdd() {
      this.el = document.createElement("button");
      this.el.type = "button";
      this.el.className = "google-html-marker";
      this.el.innerHTML = this.html;
      this.el.addEventListener("click", this.onClick);
      this.getPanes().overlayMouseTarget.appendChild(this.el);
    }

    draw() {
      if (!this.el) return;
      const position = new window.google.maps.LatLng(this.position.lat, this.position.lng);
      const point = this.getProjection().fromLatLngToDivPixel(position);
      if (!point) return;
      this.el.style.left = `${point.x}px`;
      this.el.style.top = `${point.y}px`;
    }

    onRemove() {
      if (!this.el) return;
      this.el.removeEventListener("click", this.onClick);
      this.el.remove();
      this.el = null;
    }
  };
  return GoogleHtmlMarkerClass;
}

function markerHtml(candidate, index, selectedId) {
  if (candidate.__sighting) {
    const label = candidate.visit ? index + 1 : candidate.count > 1 ? candidate.count : "";
    const marker = candidate.visit?.reason ? "marker-unavailable" : "marker-sighting";
    return `<div class="bird-marker ${marker} ${candidate.id === selectedId ? "marker-selected" : ""}">${label}</div>`;
  }
  const pinnedIndex = state.pinnedIds.indexOf(candidate.id);
  // Unpinned candidates past the visible list (the selected out-of-rank stop)
  // have no rank, so a rank-style number would be misleading.
  const label = pinnedIndex >= 0 ? `P${pinnedIndex + 1}` : index < state.results.length ? index + 1 : "•";
  return `<div class="bird-marker ${markerClass(candidate)} ${candidate.id === selectedId ? "marker-selected" : ""}">${label}</div>`;
}

function markerPopup(candidate) {
  if (candidate.__sighting) {
    const { summary, checklistUrl } = sightingDetails(candidate);
    return `<div class="sighting-popup">
      <strong>${escapeHtml(candidate.name)}</strong>
      <span>${escapeHtml(summary)}</span>
      ${sightingChecklistLink(checklistUrl, candidate.name)}
    </div>`;
  }
  const pinnedIndex = state.pinnedIds.indexOf(candidate.id);
  const pinnedText = pinnedIndex >= 0 ? `<br>Pinned stop ${pinnedIndex + 1}` : "";
  const impact = state.params?.mode === "area"
    ? `${formatMiles(kmToMiles(candidate.routeDistanceKm))} mi from center`
    : `+${Math.round(candidate.addedMinutes)} min`;
  return `<strong>${escapeHtml(candidate.name)}</strong><br>${candidate.score} score; ${impact}<br>${candidate.species.size} recent species${pinnedText}`;
}

function haversineKm(a, b) {
  const radiusKm = 6371;
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * radiusKm * Math.asin(Math.sqrt(h));
}

function toRadians(degrees) {
  return degrees * Math.PI / 180;
}

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function normalizeName(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function shortName(displayName) {
  return String(displayName || "").split(",").slice(0, 2).join(",").trim();
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

init().catch((error) => console.error(error));
