const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  acquireSeasonalityBuildSlot,
  buildSeasonality,
  clientAddress,
  consumeRateLimit,
  fetchJson,
  logApiRequest,
  nearestHotspotRegion,
  pruneResponseCache,
  pruneSeasonalityCache,
  rateLimitKey,
  seasonalitySampleDates
} = require("../server.js");

test("seasonality samples roughly weekly across common and leap years", () => {
  const dayMs = 24 * 60 * 60 * 1000;
  for (const year of [2024, 2025, 2026]) {
    const dates = seasonalitySampleDates(year);
    assert.equal(dates.length, 53);
    assert.deepEqual(dates[0], { month: 1, day: 1 });
    assert.deepEqual(dates[dates.length - 1], { month: 12, day: 31 });
    assert.equal(new Set(dates.map((date) => date.month)).size, 12);
    const weekdayCounts = Array(7).fill(0);
    let previousTime;
    dates.forEach(({ month, day }, index) => {
      const time = Date.UTC(year, month - 1, day);
      const dayOfYear = (time - Date.UTC(year, 0, 1)) / dayMs;
      assert.equal(Math.floor(dayOfYear / 7), index, "one sample per weekly block");
      assert.equal(new Date(time).getUTCFullYear(), year);
      if (previousTime !== undefined) {
        const gap = (time - previousTime) / dayMs;
        assert.ok(gap >= 3 && gap <= 9, `unexpected sampling gap: ${gap}`);
      }
      weekdayCounts[new Date(time).getUTCDay()] += 1;
      previousTime = time;
    });
    for (const count of weekdayCounts) assert.ok(count >= 7 && count <= 9);
  }
});

const appSource = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");

test("seasonality build gate limits global build concurrency", async () => {
  const firstRelease = await acquireSeasonalityBuildSlot();
  const secondRelease = await acquireSeasonalityBuildSlot();
  let thirdStarted = false;
  const third = acquireSeasonalityBuildSlot().then((release) => {
    thirdStarted = true;
    return release;
  });

  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(thirdStarted, false);
  firstRelease();
  const thirdRelease = await third;
  assert.equal(thirdStarted, true);
  secondRelease();
  thirdRelease();
});

test("seasonality uses the nearest hotspot region instead of the modal region", () => {
  const hotspots = [
    { lat: 32.001, lng: -117, subnational2Code: "US-CA-073" },
    { lat: 32.08, lng: -117, subnational2Code: "US-CA-065" },
    { lat: 32.09, lng: -117, subnational2Code: "US-CA-065" },
    { lat: 32.1, lng: -117, subnational2Code: "US-CA-065" }
  ];

  assert.equal(nearestHotspotRegion(hotspots, 32, -117), "US-CA-073");
});

test("nearest hotspot falls back to its most specific available region", () => {
  const hotspots = [
    { lat: "invalid", lng: -117, subnational2Code: "US-CA-999" },
    { lat: 32.01, lng: -117, subnational1Code: "US-CA", countryCode: "US" },
    { lat: 32.02, lng: -117, countryCode: "US" }
  ];

  assert.equal(nearestHotspotRegion(hotspots, 32, -117), "US-CA");
});

test("seasonality cache pruning expires old entries and enforces a size bound", () => {
  const now = Date.UTC(2026, 7, 24);
  const day = 24 * 60 * 60 * 1000;
  const cache = new Map([
    ["expired", { time: now - day - 1, value: {} }],
    ["fresh", { time: now, value: {} }]
  ]);
  for (let index = 0; index < 105; index += 1) {
    cache.set(`region-${index}`, { time: now, value: {} });
  }

  pruneSeasonalityCache(cache, now);

  assert.equal(cache.has("expired"), false);
  assert.equal(cache.has("fresh"), false);
  assert.equal(cache.size, 100);
  assert.equal(cache.has("region-104"), true);
});

test("cache-disabled upstream requests do not retain raw responses", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return {
      ok: true,
      text: async () => JSON.stringify([{ speciesCode: "test" }])
    };
  };

  try {
    const url = "https://example.test/historic/2025/1/5";
    await fetchJson(url, {}, { cache: false });
    await fetchJson(url, {}, { cache: false });
    assert.equal(calls, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test("concurrent cacheable upstream requests share one fetch and cache null responses", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    await new Promise((resolve) => setImmediate(resolve));
    return {
      ok: true,
      text: async () => "null"
    };
  };

  try {
    const url = `https://example.test/coalesced-${Date.now()}`;
    const [first, second] = await Promise.all([fetchJson(url), fetchJson(url)]);
    const third = await fetchJson(url);
    assert.equal(first, null);
    assert.equal(second, null);
    assert.equal(third, null);
    assert.equal(calls, 1);
  } finally {
    global.fetch = originalFetch;
  }
});

test("cache admission rejects transient application errors and retains later success", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return {
      ok: true,
      text: async () => JSON.stringify(calls === 1
        ? { status: "OVER_QUERY_LIMIT" }
        : { status: "OK", results: [] })
    };
  };

  try {
    const url = `https://example.test/cache-admission-${Date.now()}`;
    const options = { cacheIf: (body) => body.status === "OK" };
    assert.equal((await fetchJson(url, {}, options)).status, "OVER_QUERY_LIMIT");
    assert.equal((await fetchJson(url, {}, options)).status, "OK");
    assert.equal((await fetchJson(url, {}, options)).status, "OK");
    assert.equal(calls, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test("concurrent callers with different timeout policies use separate fetches", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async (_url, options) => {
    calls += 1;
    if (options.signal) {
      return new Promise((resolve, reject) => {
        options.signal.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        }, { once: true });
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    return {
      ok: true,
      text: async () => "[]"
    };
  };

  try {
    const url = `https://example.test/timeout-policy-${Date.now()}`;
    const [unbounded, bounded] = await Promise.allSettled([
      fetchJson(url, {}, { timeoutMs: 0 }),
      fetchJson(url, {}, { timeoutMs: 5 })
    ]);
    assert.equal(unbounded.status, "fulfilled");
    assert.equal(bounded.status, "rejected");
    assert.equal(bounded.reason.status, 504);
    assert.equal(calls, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test("upstream fetches get a timeout unless one is explicitly disabled", async () => {
  const originalFetch = global.fetch;
  const signals = [];
  global.fetch = async (_url, options) => {
    signals.push(options.signal);
    return { ok: true, text: async () => "[]" };
  };
  try {
    await fetchJson(`https://example.test/default-timeout-${Date.now()}`);
    await fetchJson(`https://example.test/no-timeout-${Date.now()}`, {}, { timeoutMs: 0 });
    assert.ok(signals[0], "default call should carry an abort signal");
    assert.equal(signals[1], undefined);
  } finally {
    global.fetch = originalFetch;
  }
});

test("response cache pruning removes expired and least-recent entries", () => {
  const cache = new Map([
    ["expired", { expiresAt: 999, value: 1 }],
    ["oldest", { expiresAt: 2000, value: 2 }],
    ["newest", { expiresAt: 2000, value: 3 }]
  ]);

  pruneResponseCache(cache, 1000, 1);

  assert.deepEqual([...cache.keys()], ["newest"]);
});

test("response cache pruning enforces its total byte budget", () => {
  const cache = new Map([
    ["oldest", { expiresAt: 2000, sizeBytes: 4, value: "aaaa" }],
    ["newest", { expiresAt: 2000, sizeBytes: 4, value: "bbbb" }]
  ]);

  pruneResponseCache(cache, 1000, 10, 5);

  assert.deepEqual([...cache.keys()], ["newest"]);
});

test("rate limiter rejects excess requests and resets after its window", () => {
  const buckets = new Map();
  const options = { buckets, max: 2, windowMs: 1000, now: 5000 };

  assert.deepEqual(consumeRateLimit("client", options), {
    allowed: true,
    limit: 2,
    remaining: 1,
    resetAt: 6000,
    retryAfterSeconds: 1
  });
  assert.equal(consumeRateLimit("client", options).allowed, true);
  assert.equal(consumeRateLimit("client", options).allowed, false);

  const reset = consumeRateLimit("client", { ...options, now: 6000 });
  assert.equal(reset.allowed, true);
  assert.equal(reset.remaining, 1);
});

test("client keeps local rate limits out of the eBird credential flow", () => {
  assert.match(appSource, /payload\.code !== "RATE_LIMITED"/);
  assert.match(appSource, /error\.code = payload\.code/);
});

test("trusted proxy hop count selects the client before the known proxy chain", () => {
  const req = {
    headers: { "x-forwarded-for": "203.0.113.10, 198.51.100.20" },
    socket: { remoteAddress: "192.0.2.30" }
  };

  assert.equal(clientAddress(req, { trustProxy: false }), "192.0.2.30");
  assert.equal(clientAddress(req, { trustProxy: true, trustedHops: 1 }), "198.51.100.20");
  assert.equal(clientAddress(req, { trustProxy: true, trustedHops: 2 }), "203.0.113.10");
});

test("rate limiter rejects new clients instead of evicting active buckets at capacity", () => {
  const buckets = new Map();
  const options = { buckets, max: 2, windowMs: 1000, maxClients: 2, now: 5000 };

  assert.equal(consumeRateLimit("first", options).allowed, true);
  assert.equal(consumeRateLimit("second", options).allowed, true);
  assert.equal(consumeRateLimit("overflow", options).allowed, false);
  assert.equal(buckets.has("overflow"), false);
  assert.equal(consumeRateLimit("first", options).allowed, true);
  assert.equal(consumeRateLimit("first", options).allowed, false);

  assert.equal(consumeRateLimit("overflow", { ...options, now: 6000 }).allowed, true);
  assert.equal(buckets.has("overflow"), true);
});

test("rate limit keys collapse IPv6 to its /64 and leave IPv4 alone", () => {
  assert.equal(rateLimitKey("203.0.113.9"), "203.0.113.9");
  assert.equal(rateLimitKey("::ffff:203.0.113.9"), "203.0.113.9");
  assert.equal(rateLimitKey("::ffff:cb00:7109"), "203.0.113.9");
  assert.equal(rateLimitKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd"), "2001:db8:1:2::/64");
  assert.equal(rateLimitKey("2001:DB8:1:2::1"), "2001:db8:1:2::/64");
  assert.equal(rateLimitKey("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(rateLimitKey("2001:db8:1::"), "2001:db8:1:0::/64");
  assert.equal(rateLimitKey("fe80::1%eth0"), rateLimitKey("fe80::2"));
  assert.equal(rateLimitKey("unknown"), "unknown");
});

// One IPv6 subscriber usually controls a whole /64, so keying on the exact
// address would hand them unlimited fresh buckets.
test("IPv6 clients in one /64 share a rate-limit bucket; other networks do not", () => {
  const buckets = new Map();
  const options = { buckets, max: 2, windowMs: 1000, now: 5000 };
  const consume = (address) => consumeRateLimit(rateLimitKey(address), options).allowed;

  assert.equal(consume("2001:db8:1:2::1"), true);
  assert.equal(consume("2001:db8:1:2::2"), true);
  assert.equal(consume("2001:db8:1:2:ffff:ffff:ffff:ffff"), false);
  assert.equal(consume("2001:db8:1:3::1"), true);
  assert.equal(consume("198.51.100.1"), true);
  assert.equal(consume("198.51.100.2"), true);
  assert.equal(buckets.size, 4);
});

test("concurrent cold seasonality requests share one upstream build", async () => {
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    await new Promise((resolve) => setImmediate(resolve));
    return {
      ok: true,
      text: async () => "[]"
    };
  };

  try {
    const region = `TEST-${Date.now()}`;
    const [first, second] = await Promise.all([
      buildSeasonality(region, "token-a"),
      buildSeasonality(region, "token-b")
    ]);
    assert.equal(calls, 53);
    assert.strictEqual(first, second);
  } finally {
    global.fetch = originalFetch;
  }
});

test("api logs redact coordinates and geocode queries", () => {
  const { EventEmitter } = require("node:events");
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    for (const path of [
      "/api/route?origin=-117.16,32.71&destination=-116.5,33.8&via=-117,33",
      "/api/ebird/hotspots?lat=32.71&lng=-117.16&dist=5",
      "/api/geocode?q=123+Main+St",
      "/api/drive-times?point=-117.16,32.71&point=-116.5,33.8&point=-117,33",
      "/api/weather-alerts?point=-117.16,32.71&point=-117,33"
    ]) {
      const res = new EventEmitter();
      res.statusCode = 200;
      logApiRequest({ method: "GET" }, res, `http://localhost${path}`);
      res.emit("finish");
    }
  } finally {
    console.log = original;
  }
  assert.equal(lines.length, 5);
  for (const line of lines) {
    assert.doesNotMatch(line, /32\.71|117|Main/);
  }
  assert.match(lines[1], /dist=5/);
});

test("api logs redact shared trip slugs", () => {
  const { EventEmitter } = require("node:events");
  const slug = "AbCdEfGh1234567890IjKl";
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    for (const pathname of [`/api/trips/${slug}`, `/t/${slug}`]) {
      const res = new EventEmitter();
      res.statusCode = 200;
      logApiRequest({ method: "GET" }, res, `http://localhost${pathname}`);
      res.emit("finish");
    }
  } finally {
    console.log = original;
  }
  assert.equal(lines.length, 2);
  assert.match(lines[0], /GET \/api\/trips\/:slug /);
  assert.match(lines[1], /GET \/t\/:slug /);
  for (const line of lines) assert.doesNotMatch(line, new RegExp(slug));
});
