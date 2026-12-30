const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const path = require("path");
const timeZoneAt = require("@photostructure/tz-lookup");
const { validDate, checklistSample, tidePredictions } = require("./lib/find-bird");
const { createTripStore, SLUG_PATTERN } = require("./lib/trip-store");
const { annotateObservations, loadAbaChecklist } = require("./lib/aba-checklist");
const { MAX_POINTS: MAX_WEATHER_POINTS, weatherAlerts } = require("./lib/weather-alerts");

const PORT = Number(process.env.PORT || 4177);
const PUBLIC_DIR = path.join(__dirname, "public");
const CACHE_TTL_MS = envInteger("CACHE_TTL_MS", 10 * 60 * 1000, 1000);
const EBIRD_CACHE_TTL_MS = envInteger("EBIRD_CACHE_TTL_MS", CACHE_TTL_MS, 1000);
const GEOCODING_CACHE_TTL_MS = envInteger("GEOCODING_CACHE_TTL_MS", 24 * 60 * 60 * 1000, 1000);
const ROUTING_CACHE_TTL_MS = envInteger("ROUTING_CACHE_TTL_MS", CACHE_TTL_MS, 1000);
const CACHE_MAX_ENTRIES = envInteger("CACHE_MAX_ENTRIES", 1000, 1);
const CACHE_MAX_BYTES = envInteger("CACHE_MAX_BYTES", 32 * 1024 * 1024, 1);
const CACHE_MAX_ENTRY_BYTES = envInteger("CACHE_MAX_ENTRY_BYTES", 2 * 1024 * 1024, 1);
const API_RATE_LIMIT_WINDOW_MS = envInteger("API_RATE_LIMIT_WINDOW_MS", 60 * 1000, 1000);
const API_RATE_LIMIT_MAX = envInteger("API_RATE_LIMIT_MAX", 300, 0);
const API_RATE_LIMIT_MAX_CLIENTS = envInteger("API_RATE_LIMIT_MAX_CLIENTS", 10000, 1);
const TRUST_PROXY = /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || "");
const TRUST_PROXY_HOPS = envInteger("TRUST_PROXY_HOPS", 1, 1);
const SEASONALITY_TTL_MS = 24 * 60 * 60 * 1000;
const SEASONALITY_CACHE_MAX_ENTRIES = 100;
// One eBird historic request per sampled day, so this interval is the main cost
// of a region build: 7 days gives about 53 requests a year.
const SEASONALITY_SAMPLE_INTERVAL_DAYS = 7;
const SEASONALITY_MIN_SAMPLED_DAYS = 35;
const SEASONALITY_CHUNK_SIZE = 6;
const SEASONALITY_MAX_CONCURRENT_BUILDS = 2;
const SEASONALITY_MAX_QUEUED_BUILDS = 20;
const UPSTREAM_TIMEOUT_MS = 15000;
const TAXONOMY_TIMEOUT_MS = 60000;
// A start, a destination, 20 stops, and 5 pinned stops outside the results.
const MAX_DRIVE_TIME_POINTS = 27;
const MAP_PROVIDERS = new Set(["osm", "google"]);
const DEFAULT_MAP_PROVIDER = MAP_PROVIDERS.has(process.env.MAP_PROVIDER)
  ? process.env.MAP_PROVIDER
  : "osm";
const GOOGLE_MAPS_BROWSER_KEY = process.env.GOOGLE_MAPS_BROWSER_KEY || process.env.GOOGLE_MAPS_API_KEY || "";
const GOOGLE_MAPS_SERVER_KEY = process.env.GOOGLE_MAPS_SERVER_KEY || process.env.GOOGLE_MAPS_API_KEY || "";
const SUPABASE_URL = process.env.SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "";
const TRIP_BODY_LIMIT_BYTES = 150 * 1024;
const TRIP_CREATE_LIMIT = 30;
const TRIP_CREATE_WINDOW_MS = 60 * 60 * 1000;
const SHUTDOWN_DRAIN_MS = 3000;
const SHUTDOWN_TIMEOUT_MS = 4000;
const SHARED_TRIP_PAGE_PATTERN = /^\/t\/[A-Za-z0-9]{8,64}\/?$/;
let tripStore = process.env.DATABASE_URL
  ? createTripStore({ connectionString: process.env.DATABASE_URL })
  : null;
let abaChecklist = loadAbaChecklist();
const tripCreatesByIp = new Map();
const cache = new Map();
const pendingUpstreamRequests = new Map();
const rateLimitBuckets = new Map();
const rateLimitMetadata = new WeakMap();
const seasonalityCache = new Map();
const seasonalityBuilds = new Map();
const seasonalityBuildQueue = [];
let activeSeasonalityBuilds = 0;

const CACHE_MISS = Symbol("cache-miss");

function envInteger(name, fallback, minimum) {
  const raw = process.env[name];
  if (typeof raw !== "string" || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isInteger(value) && value >= minimum ? value : fallback;
}

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};

function logApiRequest(req, res, url) {
  const started = Date.now();
  res.on("finish", () => {
    const elapsed = Date.now() - started;
    const logUrl = new URL(url);
    // Coordinates and free-text places can be the user's home, so keep them
    // out of logs on every endpoint that accepts them.
    const redacted = ["lat", "lng", "origin", "destination", "via", "point"];
    if (logUrl.pathname === "/api/geocode") redacted.push("q");
    for (const param of redacted) {
      if (logUrl.searchParams.has(param)) logUrl.searchParams.set(param, "redacted");
    }
    // The slug is the bearer credential for a shared trip, so it must not
    // land in logs — mirror the lat/lng redaction above.
    const logPathname = logUrl.pathname
      .replace(/^\/api\/trips\/[^/]+/, "/api/trips/:slug")
      .replace(/^\/t\/[^/]+/, "/t/:slug");
    console.log(`[api] ${req.method} ${logPathname}${logUrl.search} ${res.statusCode} ${elapsed}ms`);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, status, message, details, code) {
  sendJson(res, status, {
    error: message,
    ...(code ? { code } : {}),
    details
  });
}

function responseCacheEntryBytes(entry) {
  if (Number.isFinite(entry.sizeBytes)) return entry.sizeBytes;
  const serialized = typeof entry.value === "string" ? entry.value : JSON.stringify(entry.value) || "";
  return Buffer.byteLength(serialized);
}

function pruneResponseCache(
  target = cache,
  now = Date.now(),
  maxEntries = CACHE_MAX_ENTRIES,
  maxBytes = CACHE_MAX_BYTES
) {
  let totalBytes = 0;
  for (const [key, entry] of target) {
    if (entry.expiresAt <= now) {
      target.delete(key);
    } else {
      totalBytes += responseCacheEntryBytes(entry);
    }
  }
  while (target.size > maxEntries || totalBytes > maxBytes) {
    const oldestKey = target.keys().next().value;
    const oldest = target.get(oldestKey);
    totalBytes -= responseCacheEntryBytes(oldest);
    target.delete(oldestKey);
  }
}

function cached(key, now = Date.now()) {
  const hit = cache.get(key);
  if (!hit) return CACHE_MISS;
  if (hit.expiresAt <= now) {
    cache.delete(key);
    return CACHE_MISS;
  }
  // Refresh insertion order so the size bound evicts the least-recently-used item.
  cache.delete(key);
  cache.set(key, hit);
  return hit.value;
}

function setCached(key, value, ttlMs) {
  const serialized = typeof value === "string" ? value : JSON.stringify(value) || "";
  const sizeBytes = Buffer.byteLength(serialized);
  if (sizeBytes > CACHE_MAX_ENTRY_BYTES || sizeBytes > CACHE_MAX_BYTES) return value;
  pruneResponseCache();
  cache.delete(key);
  cache.set(key, { expiresAt: Date.now() + ttlMs, sizeBytes, value });
  pruneResponseCache();
  return value;
}

function fingerprint(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function upstreamCacheKey(method, url, headers = {}, payload) {
  const endpoint = new URL(url);
  if (endpoint.searchParams.has("key")) {
    endpoint.searchParams.set("key", fingerprint(endpoint.searchParams.get("key")));
  }
  endpoint.searchParams.sort();
  const cacheHeaders = Object.entries(headers)
    .map(([name, value]) => {
      const normalized = name.toLowerCase();
      const safeValue = normalized === "x-ebirdapitoken" || normalized === "x-goog-api-key"
        ? fingerprint(value)
        : String(value);
      return [normalized, safeValue];
    })
    .sort(([left], [right]) => left.localeCompare(right));
  return JSON.stringify([method, endpoint.toString(), cacheHeaders, payload ?? null]);
}

function upstreamCacheTtl(url) {
  const endpoint = new URL(url);
  if (endpoint.hostname === "api.tidesandcurrents.noaa.gov") return 24 * 60 * 60 * 1000;
  if (endpoint.hostname === "api.ebird.org") return EBIRD_CACHE_TTL_MS;
  if (
    endpoint.hostname === "nominatim.openstreetmap.org"
    || (endpoint.hostname === "maps.googleapis.com" && endpoint.pathname.includes("/geocode/"))
  ) {
    return GEOCODING_CACHE_TTL_MS;
  }
  if (endpoint.hostname === "router.project-osrm.org" || endpoint.hostname === "routes.googleapis.com") {
    return ROUTING_CACHE_TTL_MS;
  }
  return CACHE_TTL_MS;
}

function clientAddress(req, options = {}) {
  const trustProxy = options.trustProxy ?? TRUST_PROXY;
  const trustedHops = options.trustedHops ?? TRUST_PROXY_HOPS;
  if (trustProxy) {
    const forwarded = String(req.headers["x-forwarded-for"] || "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (forwarded.length) return forwarded[Math.max(0, forwarded.length - trustedHops)];
  }
  return req.socket.remoteAddress || "unknown";
}

// Expand a validated IPv6 address into its eight 16-bit groups, resolving
// "::" compression and a trailing dotted quad (e.g. ::ffff:1.2.3.4).
function ipv6Groups(address) {
  let text = address;
  const dotted = text.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    text = `${text.slice(0, dotted.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? [] : new Array(8 - headGroups.length - tailGroups.length).fill("0");
  return [...headGroups, ...zeros, ...tailGroups].map((group) => parseInt(group, 16));
}

// Rate limits key on the client's network rather than its exact address: an
// IPv6 subscriber is typically handed a whole /64, so per-address buckets
// would give one client ~2^64 fresh identities (and let it fill the bucket
// maps until real users are refused). IPv4 and IPv4-mapped IPv6 addresses key
// on the IPv4 address; anything unparsable is used as-is.
function rateLimitKey(address) {
  const raw = String(address || "");
  const value = raw.split("%")[0];
  if (net.isIPv4(value)) return value;
  if (!net.isIPv6(value)) return raw;
  const groups = ipv6Groups(value);
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join(".");
  }
  return `${groups.slice(0, 4).map((group) => group.toString(16)).join(":")}::/64`;
}

function rateLimitState(buckets) {
  let state = rateLimitMetadata.get(buckets);
  if (state) return state;
  const resetTimes = [...buckets.values()].map((entry) => entry.resetAt);
  state = { nextExpiry: resetTimes.length ? Math.min(...resetTimes) : Infinity };
  rateLimitMetadata.set(buckets, state);
  return state;
}

function pruneExpiredRateLimitBuckets(buckets, state, now) {
  if (state.nextExpiry > now) return;
  let nextExpiry = Infinity;
  for (const [bucketKey, entry] of buckets) {
    if (entry.resetAt <= now) buckets.delete(bucketKey);
    else nextExpiry = Math.min(nextExpiry, entry.resetAt);
  }
  state.nextExpiry = nextExpiry;
}

function consumeRateLimit(key, options = {}) {
  const buckets = options.buckets || rateLimitBuckets;
  const now = options.now ?? Date.now();
  const max = options.max ?? API_RATE_LIMIT_MAX;
  const windowMs = options.windowMs ?? API_RATE_LIMIT_WINDOW_MS;
  const maxClients = options.maxClients ?? API_RATE_LIMIT_MAX_CLIENTS;
  const state = rateLimitState(buckets);
  pruneExpiredRateLimitBuckets(buckets, state, now);
  let bucket = buckets.get(key);
  if (!bucket) {
    if (buckets.size >= maxClients) {
      const resetAt = state.nextExpiry;
      return {
        allowed: false,
        limit: max,
        remaining: 0,
        resetAt,
        retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000))
      };
    }
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
    state.nextExpiry = Math.min(state.nextExpiry, bucket.resetAt);
  }
  const allowed = max === 0 || bucket.count < max;
  if (allowed) bucket.count += 1;
  return {
    allowed,
    limit: max,
    remaining: max === 0 ? 0 : Math.max(0, max - bucket.count),
    resetAt: bucket.resetAt,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
  };
}

function applyApiRateLimit(req, res) {
  if (API_RATE_LIMIT_MAX === 0) return true;
  const result = consumeRateLimit(rateLimitKey(clientAddress(req)));
  res.setHeader("ratelimit-limit", String(result.limit));
  res.setHeader("ratelimit-remaining", String(result.remaining));
  res.setHeader("ratelimit-reset", String(result.retryAfterSeconds));
  if (result.allowed) return true;
  res.setHeader("retry-after", String(result.retryAfterSeconds));
  sendError(res, 429, "Too many API requests", {
    retryAfterSeconds: result.retryAfterSeconds
  }, "RATE_LIMITED");
  return false;
}

function pruneSeasonalityCache(target = seasonalityCache, now = Date.now()) {
  for (const [key, entry] of target) {
    if (now - entry.time > SEASONALITY_TTL_MS) target.delete(key);
  }
  while (target.size > SEASONALITY_CACHE_MAX_ENTRIES) {
    target.delete(target.keys().next().value);
  }
}

function setCachedSeasonality(key, value) {
  pruneSeasonalityCache();
  seasonalityCache.delete(key);
  seasonalityCache.set(key, { time: Date.now(), value });
  pruneSeasonalityCache();
}

function releaseSeasonalityBuildSlot() {
  const next = seasonalityBuildQueue.shift();
  if (next) next(releaseSeasonalityBuildSlot);
  else activeSeasonalityBuilds -= 1;
}

function acquireSeasonalityBuildSlot() {
  if (activeSeasonalityBuilds < SEASONALITY_MAX_CONCURRENT_BUILDS) {
    activeSeasonalityBuilds += 1;
    return Promise.resolve(releaseSeasonalityBuildSlot);
  }
  if (seasonalityBuildQueue.length >= SEASONALITY_MAX_QUEUED_BUILDS) {
    const error = new Error("Too many seasonal data requests are already in progress");
    error.status = 429;
    return Promise.reject(error);
  }
  return new Promise((resolve) => seasonalityBuildQueue.push(resolve));
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let failed = false;
    req.on("data", (chunk) => {
      if (failed) return;
      total += chunk.length;
      if (total > maxBytes) {
        failed = true;
        const error = new Error("Request body is too large");
        error.status = 413;
        reject(error);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (failed) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        const error = new Error("Request body must be valid JSON");
        error.status = 400;
        reject(error);
      }
    });
    req.on("error", (error) => {
      if (failed) return;
      failed = true;
      reject(error);
    });
  });
}

function requestClientIp(req) {
  // The leftmost x-forwarded-for entries are client-controlled, so only the
  // entries appended by trusted proxies in front of us are safe to use — and
  // only when we know such proxies exist (TRUST_PROXY is set, as in
  // render.yaml). Delegates to clientAddress for the shared hop-selection
  // logic, but reads the environment per-request so tests can toggle it.
  return clientAddress(req, {
    trustProxy: /^(1|true|yes)$/i.test(process.env.TRUST_PROXY || ""),
    trustedHops: envInteger("TRUST_PROXY_HOPS", 1, 1)
  });
}

function enforceTripCreateLimit(req) {
  const now = Date.now();
  const ip = rateLimitKey(requestClientIp(req));
  const existing = tripCreatesByIp.get(ip);
  const recent = (existing || []).filter(
    (time) => now - time < TRIP_CREATE_WINDOW_MS
  );
  if (recent.length >= TRIP_CREATE_LIMIT) {
    const error = new Error("Too many share links created; try again later");
    error.status = 429;
    throw error;
  }
  // Mirror the general API limiter's hard client cap: prune expired buckets,
  // and if the map is still full, refuse NEW clients rather than growing
  // without bound under rotating addresses.
  if (existing === undefined && tripCreatesByIp.size >= API_RATE_LIMIT_MAX_CLIENTS) {
    for (const [key, times] of tripCreatesByIp) {
      if (!times.some((time) => now - time < TRIP_CREATE_WINDOW_MS)) tripCreatesByIp.delete(key);
    }
    if (tripCreatesByIp.size >= API_RATE_LIMIT_MAX_CLIENTS) {
      const error = new Error("The share service is busy; try again later");
      error.status = 429;
      throw error;
    }
  }
  recent.push(now);
  tripCreatesByIp.set(ip, recent);
}

function requireTripStore() {
  if (!tripStore) {
    const error = new Error("Trip sharing is not configured");
    error.status = 503;
    error.details = "Set DATABASE_URL to enable shared trip links.";
    throw error;
  }
  return tripStore;
}

function parseCoordPair(value, name) {
  if (!value) throwClientInputError(`${name} is required`);
  const parts = value.split(",");
  const [lng, lat] = parts.map((part) => (part.trim() === "" ? NaN : Number(part)));
  if (parts.length !== 2 || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    throwClientInputError(`${name} must be "lng,lat"`);
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throwClientInputError(`${name} is outside valid coordinate bounds`);
  }
  return { lat, lng };
}

function throwClientInputError(message) {
  const error = new Error(message);
  error.status = 400;
  throw error;
}

function boundedNumber(value, fallback, min, max) {
  const raw = typeof value === "string" && value.trim() === "" ? fallback : value ?? fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

async function fetchJson(url, headers = {}, options = {}) {
  const cacheKey = upstreamCacheKey("GET", url, headers);
  const timeoutMs = options.timeoutMs === undefined ? UPSTREAM_TIMEOUT_MS : Number(options.timeoutMs) || 0;
  const pendingKey = `${cacheKey} timeout=${timeoutMs}`;
  const shouldCache = options.cache !== false;
  const hit = shouldCache ? cached(cacheKey) : null;
  if (shouldCache && hit !== CACHE_MISS) return hit;
  if (shouldCache && pendingUpstreamRequests.has(pendingKey)) {
    return pendingUpstreamRequests.get(pendingKey);
  }

  const request = (async () => {
    const controller = timeoutMs > 0 ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let response;
    let text;
    try {
      response = await fetch(url, {
        signal: controller?.signal,
        headers: {
          "accept": "application/json",
          "user-agent": "birdtrip/0.1 local personal app",
          ...headers
        }
      });
      text = await response.text();
    } catch (error) {
      if (error.name === "AbortError" && controller?.signal.aborted) {
        const timeoutError = new Error("Upstream request timed out");
        timeoutError.status = 504;
        timeoutError.details = { timeoutMs };
        throw timeoutError;
      }
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
    }

    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }

    if (!response.ok) {
      const message = typeof body === "object" && body && body.message ? body.message : response.statusText;
      const error = new Error(message || "Upstream request failed");
      error.status = response.status;
      error.details = body;
      throw error;
    }

    const cacheIf = typeof options.cacheIf === "function" ? options.cacheIf : () => true;
    return shouldCache && cacheIf(body) ? setCached(cacheKey, body, upstreamCacheTtl(url)) : body;
  })();
  if (shouldCache) pendingUpstreamRequests.set(pendingKey, request);
  try {
    return await request;
  } finally {
    if (pendingUpstreamRequests.get(pendingKey) === request) pendingUpstreamRequests.delete(pendingKey);
  }
}

async function postJson(url, payload, headers = {}) {
  const cacheKey = upstreamCacheKey("POST", url, headers, payload);
  const hit = cached(cacheKey);
  if (hit !== CACHE_MISS) return hit;
  if (pendingUpstreamRequests.has(cacheKey)) return pendingUpstreamRequests.get(cacheKey);

  const request = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    let response;
    let text;
    try {
      response = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: {
          "accept": "application/json",
          "content-type": "application/json",
          "user-agent": "birdtrip/0.1 local personal app",
          ...headers
        },
        body: JSON.stringify(payload)
      });
      text = await response.text();
    } catch (error) {
      if (error.name === "AbortError") {
        const timeoutError = new Error("Upstream request timed out");
        timeoutError.status = 504;
        timeoutError.details = { timeoutMs: UPSTREAM_TIMEOUT_MS };
        throw timeoutError;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }

    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }

    if (!response.ok) {
      const message = typeof body === "object" && body && body.error?.message
        ? body.error.message
        : response.statusText;
      const error = new Error(message || "Upstream request failed");
      error.status = response.status;
      error.details = body;
      throw error;
    }

    return setCached(cacheKey, body, upstreamCacheTtl(url));
  })();
  pendingUpstreamRequests.set(cacheKey, request);
  try {
    return await request;
  } finally {
    if (pendingUpstreamRequests.get(cacheKey) === request) pendingUpstreamRequests.delete(cacheKey);
  }
}

function mapProviderFrom(url) {
  const provider = String(url.searchParams.get("provider") || DEFAULT_MAP_PROVIDER).toLowerCase();
  return MAP_PROVIDERS.has(provider) ? provider : DEFAULT_MAP_PROVIDER;
}

function requireGoogleServerKey() {
  if (!GOOGLE_MAPS_SERVER_KEY) {
    const error = new Error("Google Maps server key is not configured");
    error.status = 400;
    error.details = "Set GOOGLE_MAPS_SERVER_KEY or GOOGLE_MAPS_API_KEY before using Google geocoding or routing.";
    throw error;
  }
  return GOOGLE_MAPS_SERVER_KEY;
}

async function geocodeOsm(q) {
  const endpoint = new URL("https://nominatim.openstreetmap.org/search");
  endpoint.searchParams.set("format", "jsonv2");
  endpoint.searchParams.set("limit", "5");
  endpoint.searchParams.set("addressdetails", "1");
  endpoint.searchParams.set("q", q);
  const results = await fetchJson(endpoint.toString());
  return results.map((item) => ({
    name: item.display_name,
    lat: Number(item.lat),
    lng: Number(item.lon),
    type: item.type,
    importance: item.importance,
    provider: "osm"
  }));
}

async function geocodeGoogle(q) {
  const endpoint = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  endpoint.searchParams.set("address", q);
  endpoint.searchParams.set("key", requireGoogleServerKey());
  const result = await fetchJson(endpoint.toString(), {}, {
    cacheIf: (body) => body?.status === "OK" || body?.status === "ZERO_RESULTS"
  });
  if (result.status !== "OK" && result.status !== "ZERO_RESULTS") {
    const error = new Error(result.error_message || result.status || "Google geocoding failed");
    error.status = 502;
    error.details = result;
    throw error;
  }
  return (result.results || []).slice(0, 5).map((item) => ({
    name: item.formatted_address,
    lat: Number(item.geometry?.location?.lat),
    lng: Number(item.geometry?.location?.lng),
    type: Array.isArray(item.types) ? item.types[0] : "",
    importance: item.geometry?.location_type === "ROOFTOP" ? 1 : 0.7,
    placeId: item.place_id,
    provider: "google"
  })).filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng));
}

async function reverseGeocodeOsm(lat, lng) {
  const endpoint = new URL("https://nominatim.openstreetmap.org/reverse");
  endpoint.searchParams.set("format", "jsonv2");
  endpoint.searchParams.set("addressdetails", "1");
  endpoint.searchParams.set("lat", String(lat));
  endpoint.searchParams.set("lon", String(lng));
  const result = await fetchJson(endpoint.toString());
  if (!result || !result.display_name) return null;
  return {
    name: result.display_name,
    lat: Number(result.lat ?? lat),
    lng: Number(result.lon ?? lng),
    type: result.type,
    provider: "osm"
  };
}

async function reverseGeocodeGoogle(lat, lng) {
  const endpoint = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  endpoint.searchParams.set("latlng", `${lat},${lng}`);
  endpoint.searchParams.set("key", requireGoogleServerKey());
  const result = await fetchJson(endpoint.toString(), {}, {
    cacheIf: (body) => body?.status === "OK" || body?.status === "ZERO_RESULTS"
  });
  if (result.status !== "OK" && result.status !== "ZERO_RESULTS") {
    const error = new Error(result.error_message || result.status || "Google reverse geocoding failed");
    error.status = 502;
    error.details = result;
    throw error;
  }
  const first = (result.results || [])[0];
  if (!first) return null;
  return {
    name: first.formatted_address,
    lat: Number(first.geometry?.location?.lat ?? lat),
    lng: Number(first.geometry?.location?.lng ?? lng),
    type: Array.isArray(first.types) ? first.types[0] : "",
    placeId: first.place_id,
    provider: "google"
  };
}

async function routeOsm(origin, destination, viaPoints = []) {
  const coords = [`${origin.lng},${origin.lat}`];
  viaPoints.forEach((via) => coords.push(`${via.lng},${via.lat}`));
  coords.push(`${destination.lng},${destination.lat}`);

  const endpoint = new URL(`https://router.project-osrm.org/route/v1/driving/${coords.join(";")}`);
  endpoint.searchParams.set("overview", "full");
  endpoint.searchParams.set("geometries", "geojson");
  endpoint.searchParams.set("steps", "false");
  endpoint.searchParams.set("alternatives", "false");
  const result = await fetchJson(endpoint.toString());
  if (result.code !== "Ok" || !result.routes?.length) {
    const error = new Error("No route found");
    error.status = 502;
    error.details = result;
    throw error;
  }
  const route = result.routes[0];
  return {
    distanceMeters: route.distance,
    durationSeconds: route.duration,
    geometry: route.geometry,
    provider: "osm"
  };
}

// Minutes between every pair of points, or null where no road connects them.
async function driveTimesOsm(points) {
  const coords = points.map((point) => `${point.lng},${point.lat}`).join(";");
  const result = await fetchJson(`https://router.project-osrm.org/table/v1/driving/${coords}?annotations=duration`);
  if (result?.code !== "Ok" || !Array.isArray(result.durations)) {
    const error = new Error("Drive times unavailable");
    error.status = 502;
    throw error;
  }
  return result.durations.map((row) => row.map((seconds) => (
    Number.isFinite(seconds) ? Math.round(seconds / 6) / 10 : null
  )));
}

function googleWaypoint(point) {
  return {
    location: {
      latLng: {
        latitude: point.lat,
        longitude: point.lng
      }
    }
  };
}

function parseGoogleDuration(value) {
  if (typeof value !== "string" || !/^\d+(\.\d+)?s$/.test(value)) return null;
  const seconds = Number(value.replace(/s$/, ""));
  return Number.isFinite(seconds) ? seconds : null;
}

async function routeGoogle(origin, destination, viaPoints = []) {
  const payload = {
    origin: googleWaypoint(origin),
    destination: googleWaypoint(destination),
    travelMode: "DRIVE",
    routingPreference: "TRAFFIC_UNAWARE",
    computeAlternativeRoutes: false,
    polylineQuality: "HIGH_QUALITY",
    polylineEncoding: "GEO_JSON_LINESTRING",
    units: "IMPERIAL"
  };
  if (viaPoints.length) {
    payload.intermediates = viaPoints.map((via) => ({ ...googleWaypoint(via), via: true }));
  }

  const result = await postJson(
    "https://routes.googleapis.com/directions/v2:computeRoutes",
    payload,
    {
      "x-goog-api-key": requireGoogleServerKey(),
      "x-goog-fieldmask": "routes.duration,routes.distanceMeters,routes.polyline.geoJsonLinestring"
    }
  );
  if (!result.routes?.length) {
    const error = new Error("No route found");
    error.status = 502;
    error.details = result;
    throw error;
  }
  const route = result.routes[0];
  const distanceMeters = Number(route.distanceMeters);
  const durationSeconds = parseGoogleDuration(route.duration);
  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    const error = new Error("Google route did not include usable distance/duration");
    error.status = 502;
    error.details = result;
    throw error;
  }
  const coordinates = route.polyline?.geoJsonLinestring?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) {
    const error = new Error("Google route did not include a usable geometry");
    error.status = 502;
    error.details = result;
    throw error;
  }
  return {
    distanceMeters,
    durationSeconds,
    geometry: {
      type: "LineString",
      coordinates
    },
    provider: "google"
  };
}

let taxonomyCache = null;
let taxonomyPromise = null;

async function loadTaxonomy(token) {
  if (taxonomyCache) return taxonomyCache;
  if (taxonomyPromise) return taxonomyPromise;
  taxonomyPromise = (async () => {
    const endpoint = new URL("https://api.ebird.org/v2/ref/taxonomy/ebird");
    endpoint.searchParams.set("fmt", "json");
    endpoint.searchParams.set("cat", "species");
    endpoint.searchParams.set("locale", "en");
    const headers = token ? { "x-ebirdapitoken": String(token) } : {};
    // The full taxonomy is several MB, so give it more room than a normal call.
    const data = await fetchJson(endpoint.toString(), headers, { timeoutMs: TAXONOMY_TIMEOUT_MS });
    if (!Array.isArray(data)) {
      const error = new Error("eBird taxonomy response was not a list");
      error.status = 502;
      throw error;
    }
    const list = [];
    const byCode = new Map();
    for (const item of data) {
      const code = item.speciesCode;
      const comName = item.comName;
      if (!code || !comName) continue;
      const sciName = item.sciName || "";
      const entry = {
        code,
        comName,
        sciName,
        comLower: comName.toLowerCase(),
        sciLower: sciName.toLowerCase()
      };
      list.push(entry);
      byCode.set(code, entry);
    }
    taxonomyCache = { list, byCode };
    return taxonomyCache;
  })();
  try {
    return await taxonomyPromise;
  } catch (error) {
    taxonomyPromise = null;
    throw error;
  }
}

// Subspecies, forms and intergrades have codes of their own on checklists.
// Maps each of them to the species it counts as.
let reportAsCache = null;
let reportAsPromise = null;

async function loadReportAs(token) {
  if (reportAsCache) return reportAsCache;
  reportAsPromise ||= (async () => {
    const endpoint = new URL("https://api.ebird.org/v2/ref/taxonomy/ebird");
    endpoint.searchParams.set("fmt", "json");
    endpoint.searchParams.set("cat", "issf,form,intergrade,domestic");
    const headers = token ? { "x-ebirdapitoken": String(token) } : {};
    const data = await fetchJson(endpoint.toString(), headers, { timeoutMs: UPSTREAM_TIMEOUT_MS, cache: false });
    if (!Array.isArray(data)) throw new Error("eBird taxonomy response was not a list");
    reportAsCache = new Map(data
      .filter((item) => item?.speciesCode && item.reportAs)
      .map((item) => [item.speciesCode, item.reportAs]));
    return reportAsCache;
  })();
  try {
    return await reportAsPromise;
  } finally {
    reportAsPromise = null;
  }
}

function searchTaxonomy(taxonomy, query, limit = 12) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  const starts = [];
  const contains = [];
  for (const entry of taxonomy.list) {
    if (entry.comLower.startsWith(q) || entry.sciLower.startsWith(q)) {
      starts.push(entry);
    } else if (entry.comLower.includes(q) || entry.sciLower.includes(q)) {
      contains.push(entry);
    }
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains]
    .slice(0, limit)
    .map((entry) => ({ speciesCode: entry.code, comName: entry.comName, sciName: entry.sciName }));
}

function resolveSpecies(taxonomy, name) {
  const norm = String(name || "").trim().toLowerCase();
  if (!norm) return null;
  for (const entry of taxonomy.list) {
    if (entry.comLower === norm || entry.sciLower === norm) return entry;
  }
  const starts = taxonomy.list.filter(
    (entry) => entry.comLower.startsWith(norm) || entry.sciLower.startsWith(norm)
  );
  return starts.length === 1 ? starts[0] : null;
}

// Mirrored in public/ranking.js for the life-list checks.
function isCountableSpeciesName(comName) {
  const name = String(comName || "");
  if (!name) return false;
  if (name.includes("/")) return false;
  if (/\bsp\.\)?$/.test(name)) return false;
  if (/\bx\b/i.test(name)) return false;
  if (/\((?:domestic|hybrid)/i.test(name)) return false;
  return true;
}

function hotspotRegionCode(hotspot) {
  if (!hotspot) return "";
  return ["subnational2Code", "subnational1Code", "countryCode"]
    .map((field) => hotspot[field])
    .find((code) => typeof code === "string" && code) || "";
}

function coordinateDistanceKm(a, b) {
  const toRadians = (degrees) => degrees * Math.PI / 180;
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const deltaLat = lat2 - lat1;
  const deltaLng = toRadians(b.lng - a.lng);
  const h = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function nearestHotspotRegion(hotspots, lat, lng) {
  const selected = { lat: Number(lat), lng: Number(lng) };
  let nearestRegion = "";
  let nearestDistance = Infinity;
  for (const spot of hotspots) {
    const region = hotspotRegionCode(spot);
    const spotLat = Number(spot?.lat);
    const spotLng = Number(spot?.lng);
    if (!region || !Number.isFinite(spotLat) || !Number.isFinite(spotLng)) continue;
    const distance = coordinateDistanceKm(selected, { lat: spotLat, lng: spotLng });
    if (distance >= nearestDistance) continue;
    nearestRegion = region;
    nearestDistance = distance;
  }
  return nearestRegion;
}

async function inferEbirdRegion(lat, lng, token) {
  const endpoint = new URL("https://api.ebird.org/v2/ref/hotspot/geo");
  endpoint.searchParams.set("lat", String(lat));
  endpoint.searchParams.set("lng", String(lng));
  endpoint.searchParams.set("dist", "25");
  endpoint.searchParams.set("fmt", "json");
  const hotspots = await fetchJson(
    endpoint.toString(),
    { "x-ebirdapitoken": String(token) },
    { timeoutMs: UPSTREAM_TIMEOUT_MS }
  );
  if (!Array.isArray(hotspots) || !hotspots.length) {
    const error = new Error("No eBird hotspots were found near that location");
    error.status = 404;
    throw error;
  }
  const region = nearestHotspotRegion(hotspots, lat, lng);
  if (!region) {
    const error = new Error("Could not resolve an eBird region for that location");
    error.status = 502;
    throw error;
  }
  return region;
}

async function regionDisplayName(regionCode, token) {
  try {
    const info = await fetchJson(
      `https://api.ebird.org/v2/ref/region/info/${encodeURIComponent(regionCode)}`,
      { "x-ebirdapitoken": String(token) },
      { timeoutMs: UPSTREAM_TIMEOUT_MS }
    );
    return info && typeof info.result === "string" && info.result ? info.result : regionCode;
  } catch {
    return regionCode;
  }
}

async function buildSeasonality(regionCode, token) {
  const year = new Date().getFullYear() - 1;
  const cacheKey = `${regionCode}:${year}`;
  pruneSeasonalityCache();
  const hit = seasonalityCache.get(cacheKey);
  if (hit && Date.now() - hit.time <= SEASONALITY_TTL_MS) return hit.value;

  const pending = seasonalityBuilds.get(cacheKey);
  if (pending) return pending;
  const build = runSeasonalityBuild(regionCode, token, year, cacheKey);
  seasonalityBuilds.set(cacheKey, build);
  try {
    return await build;
  } finally {
    if (seasonalityBuilds.get(cacheKey) === build) seasonalityBuilds.delete(cacheKey);
  }
}

async function runSeasonalityBuild(regionCode, token, year, cacheKey) {
  const release = await acquireSeasonalityBuildSlot();
  try {
    return await buildSeasonalityUncached(regionCode, token, year, cacheKey);
  } finally {
    release();
  }
}

// Sample once per seven-day block, rotating offsets to cover every weekday
// without long gaps. The final partial block stays within the requested year.
function seasonalitySampleDates(year) {
  const dates = [];
  const dayMs = 24 * 60 * 60 * 1000;
  const step = SEASONALITY_SAMPLE_INTERVAL_DAYS * dayMs;
  const end = Date.UTC(year + 1, 0, 1);
  const offsets = [0, 2, 4, 6, 5, 3, 1];
  for (let time = Date.UTC(year, 0, 1); time < end; time += step) {
    const offset = offsets[dates.length % offsets.length] * dayMs;
    const date = new Date(Math.min(time + offset, end - dayMs));
    dates.push({ month: date.getUTCMonth() + 1, day: date.getUTCDate() });
  }
  return dates;
}

async function buildSeasonalityUncached(regionCode, token, year, cacheKey) {
  const sampleDates = seasonalitySampleDates(year);

  const sampledDays = Array(12).fill(0);
  const species = new Map();
  for (let i = 0; i < sampleDates.length; i += SEASONALITY_CHUNK_SIZE) {
    const chunk = sampleDates.slice(i, i + SEASONALITY_CHUNK_SIZE);
    const settled = await Promise.allSettled(chunk.map(({ month, day }) => {
      const endpoint = new URL(
        `https://api.ebird.org/v2/data/obs/${encodeURIComponent(regionCode)}/historic/${year}/${month}/${day}`
      );
      endpoint.searchParams.set("cat", "species");
      endpoint.searchParams.set("detail", "simple");
      return fetchJson(
        endpoint.toString(),
        { "x-ebirdapitoken": String(token) },
        { timeoutMs: UPSTREAM_TIMEOUT_MS, cache: false }
      );
    }));
    settled.forEach((result, index) => {
      if (result.status !== "fulfilled" || !Array.isArray(result.value)) return;
      const monthIndex = chunk[index].month - 1;
      sampledDays[monthIndex] += 1;
      const seenToday = new Set();
      for (const obs of result.value) {
        const code = obs && obs.speciesCode;
        if (!code || seenToday.has(code) || !isCountableSpeciesName(obs && obs.comName)) continue;
        seenToday.add(code);
        let entry = species.get(code);
        if (!entry) {
          entry = {
            speciesCode: code,
            comName: obs.comName,
            sciName: obs.sciName || "",
            months: Array(12).fill(0)
          };
          species.set(code, entry);
        }
        entry.months[monthIndex] += 1;
      }
    });
  }

  const totalSampled = sampledDays.reduce((sum, value) => sum + value, 0);
  if (totalSampled < SEASONALITY_MIN_SAMPLED_DAYS || sampledDays.some((count) => count < 1)) {
    const error = new Error("eBird historic data was unavailable for too many of the sampled days");
    error.status = 502;
    error.details = { regionCode, year, sampledDays };
    throw error;
  }

  const value = {
    regionCode,
    year,
    requestedSampleDays: sampleDates.length,
    sampledDays,
    // Keep species seen on any sampled day so the client can say how rarely
    // they showed up, rather than treating them as not reported at all.
    species: [...species.values()]
  };
  setCachedSeasonality(cacheKey, value);
  return value;
}

async function handleApi(req, res, url) {
  try {
    if (url.pathname === "/api/config") {
      return sendJson(res, 200, {
        defaultMapProvider: DEFAULT_MAP_PROVIDER,
        ebirdConfigured: Boolean(process.env.EBIRD_API_KEY),
        providers: {
          osm: {
            enabled: true
          },
          google: {
            enabled: Boolean(GOOGLE_MAPS_BROWSER_KEY && GOOGLE_MAPS_SERVER_KEY),
            browserKey: GOOGLE_MAPS_BROWSER_KEY || "",
            serverConfigured: Boolean(GOOGLE_MAPS_SERVER_KEY)
          }
        },
        ebird: {
          serverConfigured: Boolean(process.env.EBIRD_API_KEY)
        },
        supabase: {
          enabled: Boolean(SUPABASE_URL && SUPABASE_ANON_KEY),
          url: SUPABASE_URL,
          anonKey: SUPABASE_ANON_KEY
        },
        tripSharing: {
          enabled: Boolean(tripStore)
        }
      });
    }

    if (url.pathname === "/api/trips") {
      if (req.method !== "POST") return sendError(res, 405, "Use POST to create a shared trip");
      // application/json is not a CORS-simple content type, so requiring it
      // forces cross-origin browsers into a preflight we never approve. That
      // stops third-party pages from using visitors' browsers to fill the
      // trip store with no-cors text/plain POSTs.
      const contentType = String(req.headers["content-type"] || "");
      if (!/^application\/json\b/i.test(contentType)) {
        return sendError(res, 415, "Content-Type must be application/json");
      }
      const store = requireTripStore();
      enforceTripCreateLimit(req);
      const data = await readJsonBody(req, TRIP_BODY_LIMIT_BYTES);
      const { slug } = await store.createTrip(data);
      return sendJson(res, 201, { slug, path: data.report ? `/report.html#${slug}` : `/t/${slug}` });
    }

    const tripMatch = url.pathname.match(/^\/api\/trips\/([A-Za-z0-9]+)$/);
    if (tripMatch) {
      const store = requireTripStore();
      if (!SLUG_PATTERN.test(tripMatch[1])) {
        return sendError(res, 404, "This shared trip was not found or has expired");
      }
      const data = await store.getTrip(tripMatch[1]);
      if (!data) return sendError(res, 404, "This shared trip was not found or has expired");
      return sendJson(res, 200, { slug: tripMatch[1], data });
    }

    if (url.pathname === "/api/geocode") {
      const q = String(url.searchParams.get("q") || "").trim();
      if (q.length < 2) return sendError(res, 400, "Search text is too short");
      const provider = mapProviderFrom(url);
      const results = provider === "google"
        ? await geocodeGoogle(q)
        : await geocodeOsm(q);
      return sendJson(res, 200, results);
    }

    if (url.pathname === "/api/reverse-geocode") {
      const latRaw = url.searchParams.get("lat");
      const lngRaw = url.searchParams.get("lng");
      const lat = Number(latRaw);
      const lng = Number(lngRaw);
      if (
        latRaw === null ||
        lngRaw === null ||
        latRaw.trim() === "" ||
        lngRaw.trim() === "" ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        return sendError(res, 400, "lat and lng are required and must be within valid ranges");
      }
      const provider = mapProviderFrom(url);
      const result = provider === "google"
        ? await reverseGeocodeGoogle(lat, lng)
        : await reverseGeocodeOsm(lat, lng);
      return sendJson(res, 200, result || {});
    }

    if (url.pathname === "/api/route" || url.pathname === "/api/route-via" || url.pathname === "/api/route-itinerary") {
      const origin = parseCoordPair(url.searchParams.get("origin"), "origin");
      const destination = parseCoordPair(url.searchParams.get("destination"), "destination");
      let viaPoints = [];
      if (url.pathname === "/api/route-via") {
        viaPoints = [parseCoordPair(url.searchParams.get("via"), "via")];
      }
      if (url.pathname === "/api/route-itinerary") {
        const viaValues = url.searchParams.getAll("via");
        if (viaValues.length < 1 || viaValues.length > 5) {
          return sendError(res, 400, "Itinerary routes require 1 to 5 stops");
        }
        viaPoints = viaValues.map((value, index) => parseCoordPair(value, `via ${index + 1}`));
      }
      const provider = mapProviderFrom(url);
      const route = provider === "google"
        ? await routeGoogle(origin, destination, viaPoints)
        : await routeOsm(origin, destination, viaPoints);
      return sendJson(res, 200, route);
    }

    if (url.pathname === "/api/drive-times") {
      const values = url.searchParams.getAll("point");
      if (values.length < 3 || values.length > MAX_DRIVE_TIME_POINTS) {
        return sendError(res, 400, `Drive times require 3 to ${MAX_DRIVE_TIME_POINTS} points`);
      }
      const points = values.map((value, index) => parseCoordPair(value, `point ${index + 1}`));
      return sendJson(res, 200, { minutes: await driveTimesOsm(points) });
    }

    if (url.pathname === "/api/ebird/recent" || url.pathname === "/api/ebird/notable") {
      const token = req.headers["x-ebird-api-token"] || process.env.EBIRD_API_KEY;
      if (!token) return sendError(res, 401, "An eBird API token is required");

      const lat = boundedNumber(url.searchParams.get("lat"), NaN, -90, 90);
      const lng = boundedNumber(url.searchParams.get("lng"), NaN, -180, 180);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return sendError(res, 400, "lat and lng are required");
      }

      const dist = boundedNumber(url.searchParams.get("dist"), 25, 1, 50);
      const back = boundedNumber(url.searchParams.get("back"), 14, 1, 30);
      const maxResults = boundedNumber(url.searchParams.get("maxResults"), 500, 1, 10000);
      const isNotable = url.pathname.endsWith("/notable");
      const endpoint = new URL(
        isNotable
          ? "https://api.ebird.org/v2/data/obs/geo/recent/notable"
          : "https://api.ebird.org/v2/data/obs/geo/recent"
      );
      endpoint.searchParams.set("lat", String(lat));
      endpoint.searchParams.set("lng", String(lng));
      endpoint.searchParams.set("dist", String(dist));
      endpoint.searchParams.set("back", String(back));
      endpoint.searchParams.set("maxResults", String(maxResults));
      endpoint.searchParams.set("hotspot", "true");
      if (isNotable) {
        endpoint.searchParams.set("detail", "simple");
      } else {
        endpoint.searchParams.set("includeProvisional", "true");
        endpoint.searchParams.set("sort", "date");
      }

      const data = await fetchJson(endpoint.toString(), { "x-ebirdapitoken": String(token) });
      return sendJson(res, 200, annotateObservations(abaChecklist, data));
    }

    if (url.pathname === "/api/ebird/hotspots") {
      const token = req.headers["x-ebird-api-token"] || process.env.EBIRD_API_KEY;
      if (!token) return sendError(res, 401, "An eBird API token is required");

      const lat = boundedNumber(url.searchParams.get("lat"), NaN, -90, 90);
      const lng = boundedNumber(url.searchParams.get("lng"), NaN, -180, 180);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return sendError(res, 400, "lat and lng are required");
      }

      const dist = boundedNumber(url.searchParams.get("dist"), 25, 1, 500);
      const backValue = url.searchParams.get("back");
      const back = backValue === null ? null : boundedNumber(backValue, 14, 1, 30);
      const endpoint = new URL("https://api.ebird.org/v2/ref/hotspot/geo");
      endpoint.searchParams.set("lat", String(lat));
      endpoint.searchParams.set("lng", String(lng));
      endpoint.searchParams.set("dist", String(dist));
      if (back !== null) endpoint.searchParams.set("back", String(back));
      endpoint.searchParams.set("fmt", "json");

      const data = await fetchJson(endpoint.toString(), { "x-ebirdapitoken": String(token) });
      return sendJson(res, 200, data);
    }

    if (url.pathname === "/api/ebird/hotspot-recent") {
      const token = req.headers["x-ebird-api-token"] || process.env.EBIRD_API_KEY;
      if (!token) return sendError(res, 401, "An eBird API token is required");

      const locId = String(url.searchParams.get("locId") || "");
      if (!/^L\d+$/.test(locId)) {
        return sendError(res, 400, "locId must be an eBird location code like L123456");
      }

      const back = boundedNumber(url.searchParams.get("back"), 14, 1, 30);
      const endpoint = new URL(`https://api.ebird.org/v2/data/obs/${locId}/recent`);
      endpoint.searchParams.set("back", String(back));
      endpoint.searchParams.set("includeProvisional", "true");

      const data = await fetchJson(endpoint.toString(), { "x-ebirdapitoken": String(token) });
      return sendJson(res, 200, annotateObservations(abaChecklist, data));
    }

    if (url.pathname === "/api/ebird/checklist-sample") {
      const token = req.headers["x-ebird-api-token"] || process.env.EBIRD_API_KEY;
      if (!token) return sendError(res, 401, "An eBird API token is required");
      const locId = url.searchParams.get("locId") || "";
      const speciesCode = url.searchParams.get("speciesCode") || "";
      const today = url.searchParams.get("today") || "";
      const back = Number(url.searchParams.get("back"));
      if (!/^L\d+$/.test(locId) || !/^[a-z0-9]*$/i.test(speciesCode)
          || !validDate(today) || Math.abs(Date.parse(today) - Date.now()) > 2 * 86400000
          || !Number.isInteger(back) || back < 1 || back > 30) {
        return sendError(res, 400, "Expected a location, local date, recent window and optional species code");
      }
      const get = (endpoint) => fetchJson(endpoint, { "x-ebirdapitoken": String(token) }, { timeoutMs: 3500 });
      try {
        return sendJson(res, 200, await checklistSample({
          locId, speciesCode, today, back, get, reportAs: await loadReportAs(token)
        }));
      } catch {
        return sendError(res, 502, "Checklist sample unavailable");
      }
    }

    if (url.pathname === "/api/weather-alerts") {
      const values = url.searchParams.getAll("point");
      if (!values.length || values.length > MAX_WEATHER_POINTS) {
        return sendError(res, 400, `Weather alerts require 1 to ${MAX_WEATHER_POINTS} points`);
      }
      const points = values.map((value, index) => parseCoordPair(value, `point ${index + 1}`));
      const get = (endpoint) => fetchJson(endpoint, {}, { timeoutMs: 6000 });
      return sendJson(res, 200, await weatherAlerts({ points, get }));
    }

    if (url.pathname === "/api/tides") {
      const point = parseCoordPair(url.searchParams.get("destination"), "destination");
      const date = url.searchParams.get("date") || "";
      if (!validDate(date)) return sendError(res, 400, "Expected a date in YYYY-MM-DD format");
      const get = (endpoint) => fetchJson(endpoint, {}, { timeoutMs: 4500 });
      try {
        return sendJson(res, 200, await tidePredictions({ point, date, get, distanceKm: coordinateDistanceKm }));
      } catch {
        return sendError(res, 502, "Tide predictions unavailable");
      }
    }

    if (url.pathname === "/api/ebird/seasonality") {
      const token = req.headers["x-ebird-api-token"] || process.env.EBIRD_API_KEY;
      if (!token) return sendError(res, 401, "An eBird API token is required");

      const latValue = url.searchParams.get("lat");
      const lngValue = url.searchParams.get("lng");
      const lat = Number(latValue);
      const lng = Number(lngValue);
      if (
        latValue === null || lngValue === null
        || latValue.trim() === "" || lngValue.trim() === ""
        || !Number.isFinite(lat) || !Number.isFinite(lng)
        || lat < -90 || lat > 90 || lng < -180 || lng > 180
      ) {
        return sendError(res, 400, "lat and lng are required and must be within valid ranges");
      }

      const regionCode = await inferEbirdRegion(lat, lng, token);
      const [seasonality, regionName] = await Promise.all([
        buildSeasonality(regionCode, token),
        regionDisplayName(regionCode, token)
      ]);
      return sendJson(res, 200, { ...seasonality, regionName });
    }

    if (url.pathname === "/api/ebird/taxonomy/search") {
      const token = req.headers["x-ebird-api-token"] || process.env.EBIRD_API_KEY;
      const q = String(url.searchParams.get("q") || "").trim();
      if (q.length < 1) return sendJson(res, 200, []);
      const taxonomy = await loadTaxonomy(token);
      return sendJson(res, 200, searchTaxonomy(taxonomy, q));
    }

    if (url.pathname === "/api/ebird/species") {
      const token = req.headers["x-ebird-api-token"] || process.env.EBIRD_API_KEY;
      if (!token) return sendError(res, 401, "An eBird API token is required");

      const lat = boundedNumber(url.searchParams.get("lat"), NaN, -90, 90);
      const lng = boundedNumber(url.searchParams.get("lng"), NaN, -180, 180);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return sendError(res, 400, "lat and lng are required");
      }

      let speciesCode = String(url.searchParams.get("speciesCode") || "").trim();
      let resolved = null;
      if (speciesCode) {
        const taxonomy = await loadTaxonomy(token).catch(() => null);
        if (taxonomy) resolved = taxonomy.byCode.get(speciesCode) || null;
      } else {
        const name = String(url.searchParams.get("name") || "").trim();
        if (!name) return sendError(res, 400, "A species code or name is required");
        const taxonomy = await loadTaxonomy(token);
        resolved = resolveSpecies(taxonomy, name);
        if (!resolved) {
          return sendError(res, 404, `No eBird species matched "${name}"`, {
            suggestions: searchTaxonomy(taxonomy, name, 6)
          });
        }
        speciesCode = resolved.code;
      }
      if (!/^[a-z0-9]+$/i.test(speciesCode)) {
        return sendError(res, 400, "Invalid species code");
      }

      const dist = boundedNumber(url.searchParams.get("dist"), 25, 1, 50);
      const back = boundedNumber(url.searchParams.get("back"), 14, 1, 30);
      const maxResults = boundedNumber(url.searchParams.get("maxResults"), 1000, 1, 10000);
      const endpoint = new URL(
        `https://api.ebird.org/v2/data/obs/geo/recent/${encodeURIComponent(speciesCode)}`
      );
      endpoint.searchParams.set("lat", String(lat));
      endpoint.searchParams.set("lng", String(lng));
      endpoint.searchParams.set("dist", String(dist));
      endpoint.searchParams.set("back", String(back));
      endpoint.searchParams.set("maxResults", String(maxResults));
      endpoint.searchParams.set("includeProvisional", "true");

      const observations = await fetchJson(endpoint.toString(), { "x-ebirdapitoken": String(token) });
      return sendJson(res, 200, {
        speciesCode,
        ...(url.searchParams.get("plan") === "1" ? { timeZone: timeZoneAt(lat, lng) } : {}),
        species: resolved
          ? { speciesCode: resolved.code, comName: resolved.comName, sciName: resolved.sciName }
          : null,
        observations: Array.isArray(observations) ? observations : []
      });
    }

    return sendError(res, 404, "Unknown API endpoint");
  } catch (error) {
    if (!error.status) {
      // No status means an unexpected failure (e.g. a Postgres or network
      // error) whose message can name internal hosts or users.
      console.error(`[api] ${req.method} ${url.pathname.replace(/^\/api\/trips\/[^/]+/, "/api/trips/:slug")} failed:`, error);
      return sendError(res, 500, "Request failed");
    }
    return sendError(res, error.status, error.message || "Request failed", error.details);
  }
}

function serveStatic(req, res, url) {
  let requested;
  try {
    requested = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  } catch {
    // Malformed percent-encoding (e.g. /%E0%A4%A) throws a URIError; without
    // this guard a single request would take the whole process down.
    res.writeHead(400);
    return res.end("Bad request");
  }
  // fs.readFile throws synchronously (not via its callback) on a NUL byte,
  // which would escape this handler and take the process down.
  if (requested.includes("\0")) {
    res.writeHead(400);
    return res.end("Bad request");
  }
  const filePath = path.normalize(path.join(PUBLIC_DIR, requested));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end("Not found");
    }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      "content-type": contentTypes[ext] || "application/octet-stream",
      "cache-control": "no-cache"
    });
    res.end(data);
  });
}

// Only the path and query are ever read from the parsed URL, so a fixed base
// is used rather than the Host header: an unparsable Host value (e.g. "[")
// would otherwise throw out of the request handler and crash the server.
function parseRequestUrl(req) {
  try {
    return new URL(req.url, "http://localhost");
  } catch {
    return null;
  }
}

const server = http.createServer((req, res) => {
  const url = parseRequestUrl(req);
  if (!url) {
    res.writeHead(400);
    return res.end("Bad request");
  }
  if (url.pathname === "/healthz") {
    res.writeHead(200, {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store"
    });
    res.end("ok");
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    logApiRequest(req, res, url);
    if (!applyApiRateLimit(req, res)) return;
    handleApi(req, res, url);
    return;
  }
  // Shared trip links are client-side routes: serve the app shell and let
  // app.js fetch the trip for the slug in the path.
  if (SHARED_TRIP_PAGE_PATTERN.test(url.pathname)) {
    url.pathname = "/";
  }
  serveStatic(req, res, url);
});

if (require.main === module) {
  // Make process-level failures visible in the logs before the host restarts
  // the service. The exit preserves Node's default fail-fast behaviour; the
  // logging is what was missing. stderr is written synchronously because
  // console.error can be asynchronous when piped, and process.exit would
  // otherwise drop the message.
  const fatal = (label, error) => {
    const detail = error instanceof Error ? error.stack || error.message : String(error);
    fs.writeSync(2, `[fatal] ${label}\n${detail}\n`);
    process.exit(1);
  };
  process.on("uncaughtException", (error) => fatal("uncaught exception", error));
  process.on("unhandledRejection", (reason) => fatal("unhandled promise rejection", reason));
  // In the container node runs as PID 1, where the kernel ignores SIGTERM
  // unless a handler is installed, so `docker stop` would wait out its grace
  // period and SIGKILL in-flight requests. Stop accepting connections, let
  // open requests finish, release the database pool, then exit. The unref'd
  // timer is a backstop for a request that never finishes.
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] ${signal} received; shutting down`);
    setTimeout(() => {
      fs.writeSync(2, "[server] shutdown timed out; forcing exit\n");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();
    // Bound draining below Docker's five-second stop grace period. Closing
    // active HTTP connections lets server.close finish and releases the pool.
    const drainTimer = setTimeout(() => server.closeAllConnections?.(), SHUTDOWN_DRAIN_MS).unref();
    // Start pool shutdown immediately, so no request or background sweep
    // can acquire new database work during the HTTP drain. Bound active
    // query sockets to the same deadline instead of waiting ten seconds.
    const storeClosed = Promise.resolve(tripStore?.close?.({ forceAfterMs: SHUTDOWN_DRAIN_MS }))
      .catch((error) => console.error(`[trips] closing database pool failed: ${error.message}`));
    server.close(() => {
      clearTimeout(drainTimer);
      storeClosed
        .finally(() => process.exit(0));
    });
    server.closeIdleConnections?.();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
  server.listen(PORT, () => {
    console.log(`Birdtrip running at http://localhost:${PORT}`);
  });
  if (tripStore) {
    // Warm the schema and sweep expired trips at boot; failures leave the
    // rest of the app working and the trip endpoints retrying lazily. The
    // hourly timer keeps retention honest even when no new trips are being
    // created; unref so it never holds the process open.
    const runTripSweep = () => tripStore
      .sweepExpired()
      .then((removed) => {
        if (removed > 0) console.log(`[trips] removed ${removed} expired shared trips`);
      })
      .catch((error) => {
        console.error(`[trips] retention sweep failed: ${error.message}`);
      });
    runTripSweep();
    setInterval(runTripSweep, 60 * 60 * 1000).unref();
  }
}

function setTripStore(store) {
  tripStore = store;
}

function setAbaChecklist(checklist) {
  abaChecklist = checklist;
}

module.exports = {
  acquireSeasonalityBuildSlot,
  buildSeasonality,
  seasonalitySampleDates,
  clientAddress,
  consumeRateLimit,
  fetchJson,
  logApiRequest,
  nearestHotspotRegion,
  pruneResponseCache,
  pruneSeasonalityCache,
  rateLimitKey,
  readJsonBody,
  server,
  setAbaChecklist,
  setTripStore
};
