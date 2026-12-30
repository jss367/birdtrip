const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../public/timing");
require("../public/ranking");
require("../public/finder");
const finder = globalThis.BirdtripFinder;
const { validDate, checklistSample, tidePredictions } = require("../lib/find-bird");
const params = {
  timeZone: "America/Los_Angeles", visitDate: "2026-12-20", leaveAfter: "06:00", backBy: "09:00", radiusKm: 25
};
const now = Date.parse("2026-12-20T03:30Z");
const window = finder.tripWindow(params, now);
const center = { lat: 32.72, lng: -117.16 };
const river = {
  name: "San Diego River mouth", lat: 32.75663, lng: -117.24219, locId: "L1",
  latest: "2026-12-19 09:04", maxCount: 45, observations: [{ locationPrivate: false }]
};
const events = [
  { at: Date.parse("2026-12-20T13:33Z"), type: "H" },
  { at: Date.parse("2026-12-20T20:53Z"), type: "L" }
];
const request = {
  params, now, locations: [river], center, species: "Snowy Plover",
  drive: async (from) => from === center ? 14 : 13,
  tides: async () => ({ events }),
  sample: async () => ({ visits: [] })
};

test("the outing uses the origin's date and local time, including on DST transitions", () => {
  assert.equal(window.start, Date.parse("2026-12-20T14:00Z"));
  assert.equal(window.today, "2026-12-19");
  const summer = finder.tripWindow({ ...params, visitDate: "2027-07-01" }, now);
  assert.equal(summer.start, Date.parse("2027-07-01T13:00Z"));
  assert.throws(() => finder.tripWindow({ ...params, visitDate: "2027-03-14", leaveAfter: "02:15" }, now), /valid/);
  assert.throws(() => finder.tripWindow({ ...params, backBy: "04:00" }, now), /after/);
  assert.throws(() => finder.tripWindow(params, window.end), /passed/);
  assert.equal(finder.tripWindow(params, window.start + 1234).start, window.start + 60000);
});

test("Snowy Plover at the river mouth favors lower water, allowing for the drive back", async () => {
  const { stops: [loc] } = await finder.plan(request);
  assert.equal(loc.rule, "flats");
  assert.equal(loc.visit.tide.falling, true);
  assert.equal(loc.visit.back, window.end);
  assert.equal(loc.visit.leave, window.end - 13 * 60000);
  assert.equal(loc.visit.arrive, window.end - 73 * 60000);
  assert.equal(loc.visit.depart, window.end - 87 * 60000);
  const rising = events.map((event) => ({ ...event, type: event.type === "H" ? "L" : "H" }));
  const early = finder.schedule({ ...loc, tides: { events: rising } }, window);
  assert.ok(early.arrive < loc.visit.arrive);
  assert.ok(early.depart >= window.start);
  assert.equal(early.tide.falling, false);
});

test("night and daylight searches honor light, both travel legs, and the minimum visit", () => {
  const dark = finder.tripWindow({ ...params, leaveAfter: "20:00", backBy: "21:00" }, now);
  const loc = { ...river, rule: "daylight", out: 10, home: 30 };
  assert.match(finder.schedule(loc, dark).reason, /daylight/);
  const owl = { ...loc, rule: finder.timingRule("Barn Owl", loc.name) };
  assert.equal(finder.schedule(owl, dark).arrive, dark.start + 10 * 60000);
  assert.match(finder.schedule({ ...owl, home: 31 }, dark).reason, /driving/);
  assert.match(finder.schedule({ ...loc, out: null }, window).reason, /unavailable/);
});

test("never route to flagged or personal sites, bound requests, and retain a nearby alternative", async () => {
  const flagged = ["Naval base (restricted access)", "Marsh (limited access)", "Private property", "Trail closed"]
    .map((name) => ({ ...river, name, maxCount: 500 }));
  flagged.push({ ...river, observations: [{ locationPrivate: true }] });
  const many = Array.from({ length: 10 }, (_, i) => ({ ...river, locId: "L" + i }));
  const nearest = { ...river, ...center, locId: "L99", maxCount: 1 };
  let routes = 0;
  let samples = 0;
  const { stops, excluded } = await finder.plan({
    ...request, locations: [...flagged, ...many, nearest],
    drive: async () => { routes++; return 12; },
    sample: async () => { samples++; return { visits: [] }; }
  });
  assert.equal(excluded, flagged.length);
  assert.ok(stops.some((spot) => spot.locId === "L99"));
  assert.equal(routes, 10);
  assert.equal(samples, 3);
  assert.equal(stops.length, 5);
});

test("frequency changes rank and sample gaps do not count as misses", async () => {
  const second = { ...river, locId: "L2", maxCount: 30 };
  const { stops } = await finder.plan({
    ...request, locations: [river, second],
    sample: async (loc) => ({ visits: Array.from({ length: 4 }, () => ({ found: loc.locId === "L2" })) })
  });
  assert.equal(stops[0].locId, "L2");
  const fail = async () => { throw new Error("offline"); };
  const { stops: [loc] } = await finder.plan({ ...request, sample: fail, tides: fail });
  assert.ok(loc.visit.arrive);
  assert.equal(loc.visit.tide, null);
  assert.deepEqual(loc.sample, { partial: true, visits: [] });
  assert.equal(finder.evidence(loc, window.today), finder.evidence(river, window.today));
});

test("checklist sample includes complete visits with and without target, one per date", async () => {
  const feed = [15, 16, 17, 18, 19, 19, 2].map((d, i) => ({
    locId: "L1", isoObsDate: "2026-12-" + String(d).padStart(2, "0"), subId: "S" + i
  }));
  const calls = [];
  const get = async (url) => {
    if (url.includes("/lists/")) return feed;
    const subId = url.split("/").pop();
    calls.push(subId);
    return { subId, locId: "L1", allObsReported: subId !== "S3", userDisplayName: "Person",
      obs: [{ speciesCode: subId === "S2" ? "other" : "snoplo5", howManyStr: subId === "S1" ? "X" : "25" }] };
  };
  const sample = await checklistSample({ locId: "L1", speciesCode: "snoplo5", back: 7, today: "2026-12-19", get });
  assert.deepEqual(calls, ["S4", "S3", "S2", "S1"]);
  assert.deepEqual(sample, { partial: false, visits: [
    { date: "2026-12-19", found: true, count: 25 },
    { date: "2026-12-17", found: false, count: null },
    { date: "2026-12-16", found: true, count: null }
  ] });
});

test("a sample without a species lists what each visit found, with subspecies under their species", async () => {
  const get = async (url) => {
    if (url.includes("/lists/")) return ["18", "19"].map((d) => ({ subId: "S" + d, locId: "L1", isoObsDate: "2026-12-" + d }));
    const subId = url.split("/").pop();
    return { subId, locId: "L1", allObsReported: true, userDisplayName: "Person", obs: subId === "S19"
      ? [{ speciesCode: "foxsp2", howManyStr: "2" }, { speciesCode: "foxspa", howManyStr: "3" }, { speciesCode: "clagre" }]
      : [{ speciesCode: "foxsp2", howManyStr: "2" }] };
  };
  const request = { locId: "L1", back: 7, today: "2026-12-19", get, reportAs: new Map([["foxsp2", "foxspa"]]) };
  assert.deepEqual(await checklistSample(request), { partial: false, visits: [
    { date: "2026-12-19", species: ["foxspa", "clagre"] },
    { date: "2026-12-18", species: ["foxspa"] }
  ] });
  const { visits } = await checklistSample({ ...request, speciesCode: "foxspa" });
  assert.deepEqual(visits.map(({ found, count }) => [found, count]), [[true, 3], [true, 2]]);
});

test("a missing checklist and an out-of-window submission never become misses", async () => {
  let calls = 0;
  const get = async (url) => {
    if (url.includes("/lists/")) return ["17", "18", "19"].map((d) => ({
      subId: "S" + d, locId: "L2", isoObsDate: "2026-12-" + d
    }));
    calls++;
    if (url.endsWith("S19")) return { subId: "S19", locId: "L2", allObsReported: true };
    throw new Error("Rate limited");
  };
  const sample = await checklistSample({ locId: "L2", speciesCode: "test", back: 2, today: "2026-12-19", get });
  assert.deepEqual(sample, { visits: [], partial: true });
  assert.equal(calls, 2);
});

test("a sample keeps finished visits and says when eBird refuses more requests", async () => {
  const get = async (url) => {
    if (url.includes("/lists/")) return ["18", "19"].map((d) => ({ subId: "S" + d, locId: "L1", isoObsDate: "2026-12-" + d }));
    if (url.endsWith("S18")) throw Object.assign(new Error("Too many requests"), { status: 429 });
    return { subId: "S19", locId: "L1", allObsReported: true, obs: [{ speciesCode: "clagre" }] };
  };
  assert.deepEqual(await checklistSample({ locId: "L1", back: 7, today: "2026-12-19", get }), {
    visits: [{ date: "2026-12-19", species: ["clagre"] }], partial: true, blocked: true
  });
});

test("NOAA uses a nearby station, UTC and adjacent days, never an inland guess", async () => {
  assert.equal(validDate("2026-02-29"), false);
  const get = async (url) => {
    if (url.includes("stations.json")) return { stations: [
      { ...center, id: "1234" }, { ...river, id: "TWC0413" }
    ] };
    const q = new URL(url).searchParams;
    assert.equal(q.get("station"), "TWC0413");
    assert.equal(q.get("time_zone"), "gmt");
    assert.equal(q.get("begin_date"), "20261219");
    assert.equal(q.get("end_date"), "20261221");
    return { predictions: [{ t: "2026-12-20 13:33", type: "H" }] };
  };
  const input = { get, point: river, date: params.visitDate, distanceKm: globalThis.BirdtripRanking.haversineKm };
  assert.deepEqual((await tidePredictions(input)).events, [events[0]]);
  assert.equal((await tidePredictions({ ...input, point: { lat: 45, lng: 30 } })).station, null);
});
