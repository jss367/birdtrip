const test = require("node:test");
const assert = require("node:assert/strict");

require("../public/ranking.js");

const ranking = globalThis.BirdtripRanking;

test("coverage sampling scales with route length and reports partial coverage", () => {
  const route = [[0, 0], [45, 0]];
  const result = ranking.sampleRouteForCoverage(route, {
    corridorRadiusKm: 25,
    queryRadiusKm: 200,
    maxSamples: 16
  });

  assert.equal(result.samples.length, 16);
  assert.equal(result.coverageComplete, true);
  assert.ok(result.totalKm > 4990 && result.totalKm < 5010);

  const partial = ranking.sampleRouteForCoverage([[0, 0], [60, 0]], {
    corridorRadiusKm: 50,
    queryRadiusKm: 200,
    maxSamples: 16
  });
  assert.equal(partial.coverageComplete, false);
  assert.ok(partial.requiredSamples > 16);
});

test("skipping early miles reallocates samples while preserving full-route progress", () => {
  const coordinates = [[0, 0], [1, 0], [1, 1]];
  const options = { corridorRadiusKm: 25, queryRadiusKm: 50, maxSamples: 3 };
  const full = ranking.sampleRouteForCoverage(coordinates, options);
  const remaining = ranking.sampleRouteForCoverage(coordinates, { ...options, startProgress: 0.75 });
  assert.equal(full.coverageComplete, false);
  assert.equal(remaining.coverageComplete, true);
  assert.equal(remaining.totalKm, full.totalKm);
  assert.equal(remaining.samples.length, 3);
  assert.ok(Math.abs(remaining.samples[0].lat - 0.5) < 1e-8);
  assert.equal(remaining.samples[0].lng, 1);
  assert.deepEqual(remaining.samples.map(p => Number(p.progress.toFixed(3))), [0.75, 0.875, 1]);
});

test("the cutoff uses distance along the original route and includes the boundary", () => {
  // The route doubles back. The final hotspot is closer to home than the early one.
  const route = ranking.createRouteIndex([[0, 0], [1, 0], [1, 0.1], [0, 0.1]]);
  const hotspots = [
    { locId: "early", lat: 0, lng: 0.8 },
    { locId: "boundary", lat: 0.05, lng: 1 },
    { locId: "late", lat: 0.1, lng: 0.1 }
  ];
  const start = route.distanceTo(hotspots[1]).progress;
  const hits = ranking.filterHotspotsByCorridor(hotspots, route, 25, start);
  assert.deepEqual(hits.map(h => h.locId), ["boundary", "late"]);
  assert.equal(hits[0].searchProgress, 0);
  assert.equal(hits[0].routeProgress, start);
  assert.ok(hits[1].routeProgress > 0.95);
  assert.ok(hits[1].searchProgress < hits[1].routeProgress);
  assert.deepEqual(ranking.filterHotspotsByCorridor(hotspots, route, 25, 1), []);
});

test("coverage sampling preserves an infeasible query radius", () => {
  const result = ranking.sampleRouteForCoverage([[0, 0], [1, 0]], {
    corridorRadiusKm: 25,
    queryRadiusKm: 25,
    maxSamples: 14
  });

  assert.equal(result.queryRadiusKm, 25);
  assert.equal(result.coverageFeasible, false);
  assert.equal(result.coverageComplete, false);
  assert.equal(result.requiredSamples, Infinity);
  assert.equal(result.samples.length, 14);
});

test("distance to route uses the polyline rather than sample points", () => {
  const route = [[0, 0], [10, 0], [10, 10]];
  const horizontal = ranking.distanceToRouteKm({ lng: 5, lat: 1 }, route);
  const vertical = ranking.distanceToRouteKm({ lng: 9, lat: 7 }, route);

  assert.ok(horizontal.distanceKm > 109 && horizontal.distanceKm < 112);
  assert.ok(vertical.distanceKm > 109 && vertical.distanceKm < 112);
  assert.ok(horizontal.progress < vertical.progress);
});

test("a route index reuses geometry without changing distance results", () => {
  const route = [[0, 0], [10, 0], [10, 10]];
  const point = { lng: 9, lat: 7 };
  const direct = ranking.distanceToRouteKm(point, route);
  const indexed = ranking.createRouteIndex(route).distanceTo(point);

  assert.deepEqual(indexed, direct);
});

test("corridor filtering includes the boundary and annotates route position", () => {
  const routeIndex = {
    distanceTo(hotspot) {
      return { distanceKm: hotspot.lat, progress: hotspot.lng / 10 };
    }
  };
  const hotspots = [
    { locId: "inside", lat: 4.9, lng: 2 },
    { locId: "boundary", lat: 5, lng: 5 },
    { locId: "outside", lat: 5.1, lng: 8 },
    { locId: "invalid", lat: "4", lng: 3 },
    { lat: 1, lng: 1 }
  ];

  const filtered = ranking.filterHotspotsByCorridor(hotspots, routeIndex, 5);

  assert.deepEqual(filtered.map((hotspot) => hotspot.locId), ["inside", "boundary"]);
  assert.deepEqual(
    filtered.map(({ routeDistanceKm, routeProgress }) => ({ routeDistanceKm, routeProgress })),
    [
      { routeDistanceKm: 4.9, routeProgress: 0.2 },
      { routeDistanceKm: 5, routeProgress: 0.5 }
    ]
  );
});

test("backfilling route metrics reconstructs missing progress from geometry", () => {
  const route = [[0, 0], [10, 0], [10, 10]];
  const legacy = { lat: 1, lng: 5, routeDistanceKm: 111 };
  const bare = { lat: 7, lng: 9 };
  const modern = { lat: 3, lng: 3, routeDistanceKm: 42, routeProgress: 0.25 };
  const unlocated = { routeDistanceKm: 1 };

  const result = ranking.backfillRouteMetrics([legacy, bare, modern, unlocated], route);

  assert.equal(result.length, 4);
  const expectedLegacy = ranking.distanceToRouteKm(legacy, route);
  assert.equal(legacy.routeProgress, expectedLegacy.progress);
  assert.equal(legacy.routeDistanceKm, 111);
  const expectedBare = ranking.distanceToRouteKm(bare, route);
  assert.equal(bare.routeProgress, expectedBare.progress);
  assert.equal(bare.routeDistanceKm, expectedBare.distanceKm);
  assert.deepEqual(modern, { lat: 3, lng: 3, routeDistanceKm: 42, routeProgress: 0.25 });
  assert.deepEqual(unlocated, { routeDistanceKm: 1 });
});

test("backfilling route metrics leaves candidates untouched without geometry", () => {
  const legacy = { lat: 1, lng: 5, routeDistanceKm: 111 };

  ranking.backfillRouteMetrics([legacy], null);

  assert.deepEqual(legacy, { lat: 1, lng: 5, routeDistanceKm: 111 });
});

test("route sampling and distance use the short path across the antimeridian", () => {
  const route = [[179, 0], [-179, 0]];
  const samples = ranking.sampleRouteForCoverage(route, {
    corridorRadiusKm: 25,
    queryRadiusKm: 200,
    maxSamples: 4
  }).samples;
  const midpoint = ranking.distanceToRouteKm({ lng: 180, lat: 0 }, route);

  assert.ok(midpoint.distanceKm < 0.001);
  assert.ok(samples.every((sample) => Math.abs(sample.lng) > 170));
});

test("freshness has a fixed seven-day half-life and rejects unknown dates", () => {
  const now = new Date(2026, 7, 8);
  assert.equal(ranking.observationFreshnessWeight("2026-08-08", { now }), 1);
  assert.equal(ranking.observationFreshnessWeight("not-a-date", { now }), 0);
  assert.ok(Math.abs(ranking.observationFreshnessWeight("2026-07-31", { now }) - 0.5) < 0.001);
});

test("score normalization removes disabled component maxima", () => {
  const parts = { practicality: 20, current: 17.5, stable: 5, personal: 0 };
  assert.equal(ranking.normalizedScore(parts, {
    practicality: 40,
    current: 35,
    stable: 10
  }), 50);
  assert.equal(ranking.normalizedScore(parts, {
    practicality: 40,
    current: 35,
    stable: 10,
    personal: 15
  }), 43);
});

test("personal scoring gives either enabled input the full component", () => {
  assert.equal(ranking.personalValueScore({
    weightedTargets: 5,
    targetsEnabled: true
  }), 15);
  assert.equal(ranking.personalValueScore({
    expectedUnseen: Infinity,
    unseenEnabled: true
  }), 40);
  assert.equal(ranking.personalValueScore({
    weightedTargets: 5,
    expectedUnseen: Infinity,
    targetsEnabled: true,
    unseenEnabled: true
  }), 40);
  assert.equal(ranking.personalValueScore({ unseenEnabled: true }), 0);
});

test("encounter weight follows checklist hits and shrinks small samples", () => {
  const weight = (hits, visits) => ranking.encounterWeight({ freshness: 1, hits, visits });
  assert.equal(weight(), 0.2);
  assert.ok(weight(0, 4) < weight(0, 1));
  assert.ok(weight(0, 1) < weight());
  assert.ok(weight(1, 1) < weight(3, 3));
  assert.ok(weight(4, 4) < 1);
  assert.equal(ranking.encounterWeight({ freshness: 0.5, hits: 3, visits: 3 }), weight(3, 3) / 2);
  assert.equal(ranking.encounterWeight({ hits: 3, visits: 3 }), 0);
});

test("a reliable new bird outranks a busier hotspot full of long shots", () => {
  const score = (weightedSpecies, expectedUnseen) => ranking.calculateCandidateScore({
    mode: "route", maxDetour: 60, addedMinutes: 15, weightedActivity: weightedSpecies,
    allTimeSpeciesCount: 200, unseenEnabled: true, weightedSpecies, expectedUnseen
  });
  const reliable = score(30, ranking.encounterWeight({ freshness: 1, hits: 3, visits: 3 }) * 2);
  const busy = score(80, ranking.encounterWeight({ freshness: 1, hits: 0, visits: 4 }) * 5);
  assert.ok(reliable.score > busy.score);
  assert.ok(reliable.siteQuality < busy.siteQuality);
  assert.deepEqual(reliable.scoreMaxima, { practicality: 40, current: 15, stable: 5, personal: 40 });
});

test("choosing a list does not change a hotspot's site quality", () => {
  const options = { mode: "area", radiusKm: 25, routeDistanceKm: 5, weightedSpecies: 45, weightedActivity: 60, allTimeSpeciesCount: 200 };
  assert.equal(
    ranking.calculateCandidateScore(options).siteQuality,
    ranking.calculateCandidateScore({ ...options, unseenEnabled: true, expectedUnseen: 1 }).siteQuality
  );
});

test("target credit normalizes to the requested target count", () => {
  assert.equal(ranking.personalValueScore({
    weightedTargets: 1,
    targetSlots: 1,
    targetsEnabled: true
  }), 15);
  assert.equal(ranking.personalValueScore({
    weightedTargets: 1,
    targetSlots: 2,
    targetsEnabled: true
  }), 7.5);
  // More than five requested targets still normalizes to five slots.
  assert.equal(ranking.personalValueScore({
    weightedTargets: 5,
    targetSlots: 9,
    targetsEnabled: true
  }), 15);
});

test("detour impact converts route deltas and never reports a negative detour", () => {
  const detour = ranking.detourImpact(
    { durationSeconds: 5400, distanceMeters: 11609.344 },
    { durationSeconds: 3600, distanceMeters: 10000 }
  );
  assert.equal(detour.addedMinutes, 30);
  assert.ok(Math.abs(detour.addedMiles - 1) < Number.EPSILON * 4);
  assert.deepEqual(
    ranking.detourImpact(
      { durationSeconds: 3000, distanceMeters: 9000 },
      { durationSeconds: 3600, distanceMeters: 10000 }
    ),
    { addedMinutes: 0, addedMiles: 0 }
  );
});

test("candidate scoring protects practicality and optional personalization behavior", () => {
  const base = {
    mode: "route",
    weightedSpecies: 45,
    weightedActivity: 125,
    allTimeSpeciesCount: 250,
    addedMinutes: 30,
    maxDetour: 60
  };
  const general = ranking.calculateCandidateScore(base);
  const personalized = ranking.calculateCandidateScore({
    ...base,
    weightedTargets: 5,
    targetsEnabled: true
  });
  const atBudget = ranking.calculateCandidateScore({
    ...base,
    addedMinutes: 60
  });

  assert.equal(general.scoreParts.current, 17.5);
  assert.equal(general.scoreParts.practicality, 20);
  assert.deepEqual(general.enabledScoreParts, ["practicality", "current", "stable"]);
  assert.deepEqual(personalized.enabledScoreParts, ["practicality", "current", "stable", "personal"]);
  assert.equal(personalized.scoreParts.personal, 15);
  assert.ok(personalized.score > general.score);
  assert.equal(atBudget.scoreParts.practicality, 0);
  assert.ok(atBudget.score < general.score);
});

test("area practicality falls to zero at the corridor boundary", () => {
  assert.equal(ranking.practicalityScore({
    mode: "area",
    routeDistanceKm: 5,
    radiusKm: 10
  }), 20);
  assert.equal(ranking.practicalityScore({
    mode: "area",
    routeDistanceKm: 10,
    radiusKm: 10
  }), 0);
});

test("all-time richness prior preserves ordering without a hard cap", () => {
  assert.ok(ranking.richnessPrior(1000) < 1);
  assert.ok(ranking.richnessPrior(1000) > ranking.richnessPrior(500));
  assert.ok(ranking.richnessPrior(500) > ranking.richnessPrior(400));
  assert.ok(ranking.richnessPrior(400) > ranking.richnessPrior(100));
});

test("notable pool keeps rescued candidates beyond the visible set", () => {
  const candidates = [];
  for (let i = 0; i < 20; i += 1) candidates.push({ id: `plain-${i}`, targetMatches: [], liferSpecies: [] });
  candidates.push(
    { id: "rescue-target", explicitTargetRescue: true, targetMatches: [], liferSpecies: [] },
    { id: "rescue-match", targetMatches: [{ comName: "Eurasian Hoopoe" }], liferSpecies: [] },
    { id: "rescue-lifer", targetMatches: [], liferSpecies: [{ comName: "Iberian Magpie" }] }
  );

  const pool = ranking.selectNotableCandidates(candidates, { maxStops: 3 });
  const ids = new Set(pool.map((candidate) => candidate.id));

  // Without balance utilities the union is a single ID-ordered visible
  // set (maxStops = 3 plain candidates), plus the rescues.
  assert.equal(pool.length, 6);
  assert.ok(ids.has("rescue-target"));
  assert.ok(ids.has("rescue-match"));
  assert.ok(ids.has("rescue-lifer"));
});

test("notable pool bounds organic rescue extras but keeps all explicit rescues", () => {
  const candidates = [];
  for (let i = 0; i < 12; i += 1) candidates.push({ id: `plain-${i}`, targetMatches: [], liferSpecies: [] });
  for (let i = 0; i < 5; i += 1) {
    candidates.push({ id: `explicit-${i}`, explicitTargetRescue: true, targetMatches: [], liferSpecies: [] });
  }
  for (let i = 0; i < 5; i += 1) {
    candidates.push({ id: `match-${i}`, targetMatches: [{ comName: "Great Bustard" }], liferSpecies: [] });
  }
  for (let i = 0; i < 5; i += 1) {
    candidates.push({ id: `lifer-${i}`, targetMatches: [], liferSpecies: [{ comName: "Wallcreeper" }] });
  }

  const pool = ranking.selectNotableCandidates(candidates, { maxStops: 2 });
  const ids = pool.map((candidate) => candidate.id);

  assert.equal(ids.filter((id) => id.startsWith("explicit-")).length, 5);
  assert.equal(ids.filter((id) => id.startsWith("match-")).length, 2);
  assert.equal(ids.filter((id) => id.startsWith("lifer-")).length, 2);
  assert.equal(new Set(ids).size, pool.length);
});

test("notable pool without balance utilities truncates by the ID tie-break", () => {
  const candidates = [];
  for (let i = 0; i < 20; i += 1) candidates.push({ id: `ranked-${i}`, targetMatches: [], liferSpecies: [] });

  const pool = ranking.selectNotableCandidates(candidates, { maxStops: 3 });

  // A single all-ties ordering: the union is exactly the visible set the
  // shared comparator produces — the top maxStops = 3 under the ID
  // tie-break compareByRankUtility applies (localeCompare, so ranked-10
  // sorts before ranked-2).
  assert.deepEqual(
    pool.map((candidate) => candidate.id),
    [...candidates]
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
      .slice(0, 3)
      .map((candidate) => candidate.id)
  );
});

// Mirrors runRouteSearch's all-levels pool selection: rankUtility at any
// slider position is birdPoints + convMult * practicality, and the slider
// offers only the discrete BALANCE_LEVELS presets (convMult 0, 0.5, 1, 2, 5).
// The pool is exactly the union of every selectable level's top maxStops
// (its visible set) plus rescues, so each position the user can pick has
// its full visible set in the pool by construction.
const utilityAt = (convMult) => (candidate) => candidate.birdPoints + convMult * candidate.practicality;
const BALANCE_CONV_MULTS = [0, 0.5, 1, 2, 5];
const balanceUtilities = BALANCE_CONV_MULTS.map(utilityAt);
const rankAt = (candidates, convMult) => [...candidates].sort((a, b) => (
  utilityAt(convMult)(b) - utilityAt(convMult)(a)
  || String(a.id).localeCompare(String(b.id))
));

test("all-levels pool keeps birding-favored stops from a birding-start search", () => {
  const candidates = [
    { id: "remote-reserve", birdPoints: 50, practicality: 0, targetMatches: [], liferSpecies: [] }
  ];
  for (let i = 0; i < 12; i += 1) {
    candidates.push({ id: `roadside-${i}`, birdPoints: 20, practicality: 40, targetMatches: [], liferSpecies: [] });
  }

  // The reserve loses at Recommended and beyond (50 < 20 + 40) but wins
  // the birding endpoint, so the union keeps it wherever the search
  // started.
  const pool = ranking.selectNotableCandidates(rankAt(candidates, 0), { maxStops: 3, balanceUtilities });
  assert.ok(pool.some((candidate) => candidate.id === "remote-reserve"));
  assert.equal(rankAt(pool, 0)[0].id, "remote-reserve");
});

test("all-levels pool keeps a birding outlier from a Recommended-start search", () => {
  // Mirror case: the search ran at Recommended (convMult 1), so the caller's
  // order buries the remote outlier behind 12 convenient stops — under
  // single-order truncation it would be discarded permanently and sliding to
  // "Prioritize birding" could never surface it. The birding endpoint of the
  // union rescues it.
  const candidates = [];
  for (let i = 0; i < 12; i += 1) {
    candidates.push({ id: `roadside-${i}`, birdPoints: 20, practicality: 40, targetMatches: [], liferSpecies: [] });
  }
  candidates.push({ id: "remote-reserve", birdPoints: 50, practicality: 0, targetMatches: [], liferSpecies: [] });

  const recommendedOrder = rankAt(candidates, 1);
  assert.equal(recommendedOrder[recommendedOrder.length - 1].id, "remote-reserve");

  const pool = ranking.selectNotableCandidates(recommendedOrder, { maxStops: 3, balanceUtilities });
  assert.ok(pool.some((candidate) => candidate.id === "remote-reserve"));
  // Re-ranked at "Prioritize birding", the rescued outlier is the top result.
  assert.equal(rankAt(pool, 0)[0].id, "remote-reserve");
  // The convenience endpoint still holds its own extreme's favorites.
  assert.ok(rankAt(pool, 5)[0].id.startsWith("roadside-"));
});

test("all-levels pool keeps a candidate that peaks only at an intermediate level", () => {
  // Regression for the endpoint-only union: linear blends bound scores, not
  // ranks, so a candidate can rank 7th at BOTH endpoints yet 1st at an
  // intermediate level. Six birding-heavy and six convenience-heavy stops
  // fill an endpoint-only pool and the balanced stop — the top result at
  // Recommended (convMult 1) — would be discarded. Drawing every
  // selectable level's visible set keeps it by construction.
  const candidates = [];
  for (let i = 0; i < 6; i += 1) {
    candidates.push({ id: `birding-${i}`, birdPoints: 60, practicality: 0, targetMatches: [], liferSpecies: [] });
  }
  for (let i = 0; i < 6; i += 1) {
    candidates.push({ id: `convenient-${i}`, birdPoints: 0, practicality: 40, targetMatches: [], liferSpecies: [] });
  }
  candidates.push({ id: "balanced", birdPoints: 50, practicality: 20, targetMatches: [], liferSpecies: [] });

  // 7th at both endpoints, so an endpoint-only union (cap 12) drops it...
  assert.equal(rankAt(candidates, 0)[6].id, "balanced");
  assert.equal(rankAt(candidates, 5)[6].id, "balanced");
  // ...yet it is the single best stop at Recommended.
  assert.equal(rankAt(candidates, 1)[0].id, "balanced");

  const pool = ranking.selectNotableCandidates(candidates, { maxStops: 3, balanceUtilities });
  assert.ok(pool.some((candidate) => candidate.id === "balanced"));
  assert.equal(rankAt(pool, 1)[0].id, "balanced");
});

test("all-levels pool keeps every level's full visible set, not a capped share", () => {
  // Regression for the capped round-robin union: with 5 levels and a
  // max(2 * maxStops, 12) cap, each level was guaranteed only ~cap/5
  // slots, so a level's own top maxStops — the exact set
  // deriveVisibleResults shows there — could be displaced. Here, with
  // maxStops = 5 and 13 candidates (cap would be 12), the fifth-ranked
  // "Less driving" (convMult 5) candidate is the one round-robin
  // interleaving exhausts the cap before reaching: the other levels'
  // orderings fill all 12 slots (birdy and filler stops for the three
  // birding-leaning levels, freeway stops for Leaning convenience and
  // Less driving) while its own level's cursor is still inside its top
  // four. The uncapped per-level union keeps it by construction.
  const candidates = [];
  for (let i = 0; i < 4; i += 1) {
    candidates.push({ id: `birdy-${i}`, birdPoints: 100, practicality: 0, targetMatches: [], liferSpecies: [] });
  }
  for (let i = 0; i < 4; i += 1) {
    candidates.push({ id: `freeway-${i}`, birdPoints: 30, practicality: 40, targetMatches: [], liferSpecies: [] });
  }
  for (let i = 0; i < 2; i += 1) {
    candidates.push({ id: `filler-${i}`, birdPoints: 75, practicality: 0, targetMatches: [], liferSpecies: [] });
  }
  for (let i = 0; i < 2; i += 1) {
    candidates.push({ id: `minor-${i}`, birdPoints: 50, practicality: 5, targetMatches: [], liferSpecies: [] });
  }
  candidates.push({ id: "fifth-at-less-driving", birdPoints: 20, practicality: 35, targetMatches: [], liferSpecies: [] });

  // The candidate ranks 5th at Less driving (only the four freeway stops
  // score higher: 230 > 195) and outside the top five everywhere else.
  assert.equal(rankAt(candidates, 5)[4].id, "fifth-at-less-driving");
  for (const convMult of [0, 0.5, 1, 2]) {
    assert.ok(rankAt(candidates, convMult)
      .slice(0, 5)
      .every((candidate) => candidate.id !== "fifth-at-less-driving"));
  }

  const pool = ranking.selectNotableCandidates(candidates, { maxStops: 5, balanceUtilities });

  // It survives and is visible in the top five at Less driving.
  assert.ok(pool.some((candidate) => candidate.id === "fifth-at-less-driving"));
  assert.equal(rankAt(pool, 5)[4].id, "fifth-at-less-driving");
  // The pool is exactly the union of the five visible sets — ten distinct
  // candidates here — with no padding back up to a fixed floor.
  assert.equal(pool.length, 10);
  const ids = new Set(pool.map((candidate) => candidate.id));
  for (const convMult of BALANCE_CONV_MULTS) {
    for (const candidate of rankAt(candidates, convMult).slice(0, 5)) {
      assert.ok(ids.has(candidate.id));
    }
  }
});

test("all-levels pool breaks ties with the visible ranking's ID tie-break", () => {
  // Regression for the caller-order tie-break: two candidates tie on
  // rankUtility at the birding endpoint (convMult 0), a level that is NOT
  // the active one. The caller's order is the ACTIVE level's ranking
  // (Recommended, convMult 1), which puts z-marsh first — but the visible
  // ranking breaks the tie by candidate ID and shows a-marsh at the
  // birding endpoint. With maxStops = 1, a caller-order tie-break would
  // keep only z-marsh, so the level's visible winner a-marsh would be
  // missing from the pool, breaking "pool contains each level's visible
  // set" exactly at ties.
  const tieWinner = { id: "a-marsh", birdPoints: 50, practicality: 5, targetMatches: [], liferSpecies: [] };
  const tieLoser = { id: "z-marsh", birdPoints: 50, practicality: 10, targetMatches: [], liferSpecies: [] };

  // The active-level (Recommended) caller order puts z-marsh first...
  const callerOrder = rankAt([tieWinner, tieLoser], 1);
  assert.deepEqual(callerOrder.map((candidate) => candidate.id), ["z-marsh", "a-marsh"]);
  // ...both tie at the birding endpoint...
  assert.equal(utilityAt(0)(tieWinner), utilityAt(0)(tieLoser));
  // ...where the visible ranking's ID tie-break shows a-marsh first.
  assert.equal(rankAt([tieWinner, tieLoser], 0)[0].id, "a-marsh");

  const pool = ranking.selectNotableCandidates(callerOrder, { maxStops: 1, balanceUtilities });

  // The ID-tie-break winner is in the pool and visible at that level.
  assert.ok(pool.some((candidate) => candidate.id === "a-marsh"));
  assert.equal(rankAt(pool, 0)[0].id, "a-marsh");
});

test("notable pool does not duplicate rescued candidates already in the top slice", () => {
  const candidates = [
    { id: "a-top-rescue", explicitTargetRescue: true, targetMatches: [], liferSpecies: [] }
  ];
  for (let i = 0; i < 11; i += 1) candidates.push({ id: `plain-${i}`, targetMatches: [], liferSpecies: [] });

  // maxStops = 1 keeps only the ID-tie-break top candidate, which is
  // itself the explicit rescue — it must appear exactly once.
  const pool = ranking.selectNotableCandidates(candidates, { maxStops: 1 });
  assert.equal(pool.length, 1);
  assert.equal(pool.filter((candidate) => candidate.id === "a-top-rescue").length, 1);
});

test("non-species report categories are not countable species", () => {
  const { isCountableSpeciesName } = ranking;
  for (const name of [
    "gull sp.",
    "Aythya sp.",
    "Western/Glaucous-winged Gull",
    "Western x Glaucous-winged Gull (hybrid)",
    "Mallard (Domestic type)",
    ""
  ]) {
    assert.equal(isCountableSpeciesName(name), false, name);
  }
  for (const name of ["Mallard", "Western Gull", "Black-crowned Night Heron", "Lesser Sand-Plover"]) {
    assert.equal(isCountableSpeciesName(name), true, name);
  }
});
