const test = require("node:test");
const { before, after } = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");

const { server, setAbaChecklist } = require("../server.js");
const { parseAbaChecklist } = require("../lib/aba-checklist.js");

let port;

before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = server.address().port;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

// Send a raw request so the test can control the exact bytes on the wire,
// including values that a URL-aware client would refuse to emit.
function rawRequest(lines) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1", () => {
      socket.write(`${lines.join("\r\n")}\r\n\r\n`);
    });
    let data = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      data += chunk;
    });
    socket.on("end", () => resolve(data));
    socket.on("error", reject);
  });
}

async function healthy() {
  const response = await fetch(`http://127.0.0.1:${port}/healthz`);
  return response.status === 200 && (await response.text()) === "ok";
}

test("malformed percent-encoding in a static path returns 400 instead of crashing", async () => {
  const response = await rawRequest([
    "GET /%E0%A4%A HTTP/1.1",
    "Host: localhost",
    "Connection: close"
  ]);
  assert.match(response, /^HTTP\/1\.1 400 /);
  assert.equal(await healthy(), true);
});

test("a NUL byte in a static path returns 400 instead of crashing", async () => {
  const response = await rawRequest([
    "GET /%00 HTTP/1.1",
    "Host: localhost",
    "Connection: close"
  ]);
  assert.match(response, /^HTTP\/1\.1 400 /);
  assert.equal(await healthy(), true);
});

test("route coordinates must be exactly two numbers", async () => {
  for (const origin of [",", "1,", ",2", "1,2,3"]) {
    const response = await fetch(`http://127.0.0.1:${port}/api/route?origin=${encodeURIComponent(origin)}&destination=1,2`);
    assert.equal(response.status, 400, origin);
  }
});

// The server never reads the Host header (URLs are parsed against a fixed
// base), so a garbage value is simply ignored rather than crashing the process.
test("unparsable Host header is ignored instead of crashing", async () => {
  const response = await rawRequest([
    "GET /healthz HTTP/1.1",
    "Host: [",
    "Connection: close"
  ]);
  assert.match(response, /^HTTP\/1\.1 200 /);
  assert.equal(await healthy(), true);
});

test("static paths still resolve after the URL guards", async () => {
  const response = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  const outside = await fetch(`http://127.0.0.1:${port}/..%2F..%2Fpackage.json`);
  assert.notEqual(outside.status, 200);
});

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port: free } = probe.address();
      probe.close(() => resolve(free));
    });
  });
}

// In Docker node is PID 1, where an unhandled SIGTERM is ignored and
// `docker stop` ends in SIGKILL; the server must exit cleanly on its own.
test("SIGTERM drains active requests within Docker grace and exits cleanly", async () => {
  const childPort = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, "../server.js")], {
    env: { ...process.env, PORT: String(childPort), DATABASE_URL: "" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  const exited = new Promise((resolve) => {
    child.on("exit", (code, signal) => resolve({ code, signal }));
  });
  let activeSocket;
  try {
    await new Promise((resolve, reject) => {
      let output = "";
      child.stdout.on("data", (chunk) => {
        output += chunk;
        if (output.includes("Birdtrip running")) resolve();
      });
      exited.then(() => reject(new Error(`server exited before listening: ${output}`)));
    });
    // Leave a keep-alive connection open; it must not hold up shutdown.
    const response = await fetch(`http://127.0.0.1:${childPort}/healthz`);
    assert.equal(await response.text(), "ok");

    // Hold a request open by sending only part of its declared body.
    // It cannot complete naturally before Docker's stop grace expires.
    activeSocket = net.createConnection({ host: "127.0.0.1", port: childPort });
    await new Promise((resolve, reject) => {
      activeSocket.once("connect", resolve);
      activeSocket.once("error", reject);
    });
    activeSocket.write("POST /api/trips HTTP/1.1\r\nHost: localhost\r\nContent-Length: 100\r\n\r\n{");
    await new Promise((resolve) => setTimeout(resolve, 100));
    const started = Date.now();
    child.kill("SIGTERM");
    const result = await Promise.race([
      exited,
      new Promise((resolve) => setTimeout(() => resolve("timeout"), 5000))
    ]);
    assert.deepEqual(result, { code: 0, signal: null });
    assert.ok(Date.now() - started < 5000);
  } finally {
    activeSocket?.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
});

test("finder validates dates, coordinates and checklist queries before upstream calls", async () => {
  const today = new Date().toISOString().slice(0, 10);
  for (const path of [
    "/api/tides?destination=20,120&date=2026-12-20",
    "/api/tides?destination=20,45&date=2026-02-29",
    `/api/ebird/checklist-sample?locId=bad&speciesCode=snoplo5&back=5&today=${today}`,
    `/api/ebird/checklist-sample?locId=L1&speciesCode=snoplo5&back=40&today=${today}`
  ]) {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { "x-ebird-api-token": "test" } });
    assert.equal(response.status, 400, path);
  }
});

test("drive times validate points and return minutes between them", async (t) => {
  const request = global.fetch;
  const urls = [];
  t.mock.method(global, "fetch", async (url) => {
    urls.push(String(url));
    return Response.json({ code: "Ok", durations: [[0, 90, null], [94, 0, 60], [61, 120, 0]] });
  });
  const get = (points) => request(`http://127.0.0.1:${port}/api/drive-times?${points.map((point) => `point=${point}`).join("&")}`);
  assert.equal((await get(["-117,32", "-117,33"])).status, 400);
  assert.equal((await get(Array(28).fill("-117,32"))).status, 400);
  assert.equal((await get(["-117,32", "-117,95", "-117,34"])).status, 400);
  assert.deepEqual(urls, []);
  const response = await get(["-117,32", "-117.5,33", "-117,34"]);
  assert.deepEqual(await response.json(), { minutes: [[0, 1.5, null], [1.6, 0, 1], [1, 2, 0]] });
  assert.match(urls[0], /\/table\/v1\/driving\/-117,32;-117\.5,33;-117,34\?annotations=duration$/);
});

test("finder uses the origin time zone, limits checklist data, and keeps eBird tokens off NOAA requests", async (t) => {
  const today = new Date().toISOString().slice(0, 10);
  const request = global.fetch;
  const calls = [];
  t.mock.method(global, "fetch", async (url, options) => {
    const { hostname, pathname } = new URL(url);
    calls.push({ hostname, pathname, key: options.headers["x-ebirdapitoken"] });
    if (pathname.includes("/taxonomy/")) return Response.json(new URL(url).searchParams.get("cat") === "species"
      ? [{ speciesCode: "snoplo5", comName: "Snowy Plover" }]
      : [{ speciesCode: "snoplo1", reportAs: "snoplo5" }]);
    if (pathname.includes("/geo/recent/")) return Response.json([]);
    if (pathname.endsWith("/lists/L123")) return Response.json([
      { locId: "L123", isoObsDate: today, subId: "S456", userDisplayName: "Omitted" }
    ]);
    if (pathname.endsWith("/view/S456")) return Response.json({
      locId: "L123", subId: "S456", allObsReported: true, subComments: "Omitted",
      obs: [{ speciesCode: "snoplo1", howManyStr: "45" }]
    });
    if (pathname.endsWith("/stations.json")) return Response.json({ stations: [
      { lat: 32.76, lng: -117.24, id: "TWC0413", name: "Quivira Basin" }
    ] });
    if (pathname.endsWith("/datagetter")) return Response.json({ predictions: [{ t: today + " 13:00", type: "H" }] });
    throw new Error("Unexpected request");
  });
  async function get(path) {
    const response = await request(`http://127.0.0.1:${port}/api/${path}`, { headers: { "x-ebird-api-token": "test" } });
    assert.equal(response.status, 200);
    return response.json();
  }
  const search = await get("ebird/species?lat=32.72&lng=-117.16&name=Snowy+Plover&plan=1");
  assert.equal(search.timeZone, "America/Los_Angeles");
  const samplePath = `ebird/checklist-sample?locId=L123&speciesCode=snoplo5&back=7&today=${today}`;
  const [a, b] = await Promise.all([get(samplePath), get(samplePath)]);
  assert.deepEqual(a, { visits: [{ date: today, found: true, count: 45 }], partial: false });
  assert.deepEqual(a, b);
  const all = await get(`ebird/checklist-sample?locId=L123&back=7&today=${today}`);
  assert.deepEqual(all, { visits: [{ date: today, species: ["snoplo5"] }], partial: false });
  assert.equal(calls.filter((x) => x.pathname.endsWith("/view/S456")).length, 1);
  const tides = await get(`tides?destination=-117.24,32.76&date=${today}`);
  assert.equal(tides.station.name, "Quivira Basin");
  assert.equal(tides.events.length, 1);
  for (const call of calls) assert.equal(call.key, call.hostname === "api.ebird.org" ? "test" : undefined);
});

test("weather alerts validate points and pass on what the weather service reports", async (t) => {
  const request = global.fetch;
  const calls = [];
  t.mock.method(global, "fetch", async (url, options) => {
    calls.push({ url: String(url), headers: options.headers });
    return Response.json({ features: [] });
  });
  const get = (query) => request(`http://127.0.0.1:${port}/api/weather-alerts?${query}`, { headers: { "x-ebird-api-token": "test" } });
  for (const query of ["", "point=1", "point=-117,95", Array(25).fill("point=-117,32").join("&")]) assert.equal((await get(query)).status, 400, query);
  assert.deepEqual(calls, []);
  const response = await get("point=-117.16114,32.71572");
  assert.deepEqual(await response.json(), { alerts: [], covered: 1, failed: 0 });
  assert.equal(calls[0].url, "https://api.weather.gov/alerts/active?point=32.716,-117.161");
  assert.equal(calls[0].headers["x-ebirdapitoken"], undefined);
});

test("eBird observation endpoints attach ABA codes only when a checklist is loaded", async (t) => {
  const request = global.fetch;
  const upstream = [
    { comName: "Common Testbird", sciName: "Fixturus communis" },
    { comName: "Rare Testbird", sciName: "Fixturus rarus" }
  ];
  t.mock.method(global, "fetch", async () => Response.json(upstream));
  t.after(() => setAbaChecklist(null));
  const paths = [
    "ebird/recent?lat=47.61&lng=-122.33",
    "ebird/notable?lat=47.61&lng=-122.33",
    "ebird/hotspot-recent?locId=L987654"
  ];
  async function codes(path) {
    const response = await request(`http://127.0.0.1:${port}/api/${path}`, { headers: { "x-ebird-api-token": "test" } });
    assert.equal(response.status, 200, path);
    return (await response.json()).map((obs) => obs.abaCode);
  }

  for (const path of paths) assert.deepEqual(await codes(path), [undefined, undefined], path);

  setAbaChecklist(parseAbaChecklist([
    ",Common Testbird,,Fixturus communis,COTE,1",
    ",Rare Testbird,,Fixturus rarus,RATE,3"
  ].join("\n")));
  // The upstream responses are now cached; codes are added per response, so
  // the cached copies must still come back annotated.
  for (const path of paths) assert.deepEqual(await codes(path), [undefined, 3], path);
});
