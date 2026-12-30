const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../public/ranking");
require("../public/weather");
const weather = globalThis.BirdtripWeather;
const { weatherAlerts } = require("../lib/weather-alerts");

const now = Date.parse("2026-12-30T10:00:00-08:00");
const storm = {
  event: "Winter Storm Watch", severity: "Severe", status: "Actual", messageType: "Update",
  onset: "2026-12-31T16:00:00-08:00", expires: "2026-12-30T14:30:00-08:00", ends: "2027-01-02T10:00:00-08:00"
};
const surf = {
  event: "High Surf Advisory", severity: "Minor", status: "Actual", messageType: "Alert",
  onset: "2026-12-29T23:57:00-08:00", ends: "2027-01-01T16:30:00-08:00"
};
const reply = (...alerts) => ({ features: alerts.map((properties) => ({ properties })) });
const fail = (status) => Object.assign(new Error("Upstream"), { status });

test("alerts are merged across places, most severe first", async () => {
  const replies = [reply(surf), reply({ ...storm }), reply(surf, storm)];
  const points = replies.map((_, i) => ({ lat: 34 + i, lng: -117.123456 }));
  const get = async (url) => {
    assert.match(url, /point=3\d,-117\.123$/);
    return replies[url.match(/point=3(\d)/)[1] - 4];
  };
  assert.deepEqual(await weatherAlerts({ points, get, now }), {
    alerts: [
      { event: "Winter Storm Watch", severity: "Severe", starts: storm.onset, ends: storm.ends, points: [1, 2] },
      { event: "High Surf Advisory", severity: "Minor", starts: surf.onset, ends: surf.ends, points: [0, 2] }
    ],
    covered: 3, failed: 0
  });
});

test("tests, cancellations and finished alerts are dropped", async () => {
  const get = async () => reply(
    { ...storm, status: "Test" }, { ...storm, messageType: "Cancel" }, { ...storm, ends: "2026-12-30T09:00:00-08:00" }
  );
  assert.deepEqual((await weatherAlerts({ points: [{ lat: 34, lng: -117 }], get, now })).alerts, []);
});

test("places outside the US are skipped, while outages are reported", async () => {
  const get = async (url) => {
    if (url.includes("=48,")) throw fail(400);
    if (url.includes("=34,")) throw fail(503);
    return url.includes("=35,") ? {} : reply();
  };
  const points = [48, 34, 35, 36].map((lat) => ({ lat, lng: -117 }));
  assert.deepEqual(await weatherAlerts({ points, get, now }), { alerts: [], covered: 1, failed: 2 });
});

test("alert times use the clock where the alert applies", () => {
  assert.equal(weather.when({ starts: storm.onset, ends: storm.ends }, now), "Thu, Dec 31, 4 PM to Sat, Jan 2, 10 AM");
  assert.equal(weather.when({ starts: surf.onset, ends: surf.ends }, now), "now until Fri, Jan 1, 4:30 PM");
});

test("route checks cover the ends, the road and the stops, and say which are affected", () => {
  const route = { distanceMeters: 160934.4, geometry: { coordinates: [[-117, 33], [-117, 34.4]] } };
  const stops = Array.from({ length: 12 }, (_, i) => ({ lat: 33.5, lng: -117, name: `Pond ${i + 1}` }));
  const points = weather.routePoints(route, stops);
  assert.equal(points.length, 17);
  assert.equal(points[0].kind, "start");
  assert.equal(points[6].kind, "end");
  assert.deepEqual([points[1].mile, points[5].mile], [17, 83]);
  assert.equal(weather.where({ points: [6] }, points), "the destination");
  assert.equal(weather.where({ points: [1] }, points), "the road near mile 17");
  assert.equal(weather.where({ points: [0, 1, 2, 6, 7, 8, 9] }, points),
    "the start, the road between miles 17 and 33, the destination, Pond 1, Pond 2 and 1 more stop");
  assert.equal(weather.where({ points: [0, 1] }, weather.areaPoints({ lat: 33, lng: -117 }, stops)), "the search center and Pond 1");
});
