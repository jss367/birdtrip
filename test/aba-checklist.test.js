const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  abaCodeFor,
  annotateObservations,
  loadAbaChecklist,
  parseAbaChecklist
} = require("../lib/aba-checklist.js");

// Invented species in the layout of the CSV that aba.org publishes. The real
// checklist is copyrighted and may not be reproduced, so no row of it is here.
const CHECKLIST_CSV = [
  ',"Version 9.99 - 01/2099 - 9 species - Notice text, with commas.',
  'A second line inside the same quoted cell.",,,,',
  ",,,,,",
  '"Testbirds, Fixtures, and Allies (Fixturidae)",,,,,',
  ",Common Testbird,Oiseau commun,Fixturus communis,COTE,1",
  ",Marsh Testbird,Oiseau des marais,Fixturus palustris,MATE,2",
  ",Rare Testbird,Oiseau rare,Fixturus rarus,RATE,3",
  ",Eastern (Common) Driftbird,Oiseau d'Orient,Driftus orientalis (communis),CODR,4",
  ",Stray Testbird (Strayling),Oiseau égaré,Fixturus vagans,STTE,5",
  ',"Lost Testbird (extinct, 1900)",Oiseau perdu,Fixturus perditus,LOTE,6',
  ",Cage Testbird (1970-1990),Oiseau de cage,Fixturus caveatus,CATE,6",
  ",Fea\u2019s Testbird,Oiseau de Fea,Oldgenus feae,FETE,3",
  ",Renamed Testbird,Oiseau renommé,Fixturus renominatus,RETE,4",
  ",,,,,",
  ",Provisional Testbird*,,Fixturus provisorius,,"
].join("\r\n");

const checklist = parseAbaChecklist(CHECKLIST_CSV);

test("reads the version and only the rows that carry an ABA code", () => {
  assert.equal(checklist.version, "9.99");
  assert.equal(checklist.speciesCount, 9);
  assert.equal(abaCodeFor(checklist, { comName: "Provisional Testbird", sciName: "Fixturus provisorius" }), null);
  assert.equal(abaCodeFor(checklist, { comName: "Testbirds, Fixtures, and Allies", sciName: "" }), null);
});

test("matches the eBird name printed outside the checklist's parentheses", () => {
  assert.equal(abaCodeFor(checklist, { comName: "Eastern Driftbird", sciName: "Driftus orientalis" }), 4);
  assert.equal(abaCodeFor(checklist, { comName: "Stray Testbird", sciName: "Fixturus vagans" }), 5);
  assert.equal(abaCodeFor(checklist, { comName: "Lost Testbird", sciName: "Fixturus perditus" }), 6);
  assert.equal(abaCodeFor(checklist, { comName: "Cage Testbird", sciName: "Fixturus caveatus" }), 6);
});

test("falls back to the other name when eBird and the checklist disagree on one", () => {
  // Different genus, same English name (and a straight apostrophe for a curly one).
  assert.equal(abaCodeFor(checklist, { comName: "Fea's Testbird", sciName: "Newgenus feae" }), 3);
  // Different English name, same scientific name.
  assert.equal(abaCodeFor(checklist, { comName: "Relabelled Testbird", sciName: "Fixturus renominatus" }), 4);
  assert.equal(abaCodeFor(checklist, { comName: "Unknown Bird", sciName: "Ignotus ignotus" }), null);
});

test("gives a subspecies, form, or intergrade its species' code", () => {
  assert.equal(abaCodeFor(checklist, { comName: "Rare Testbird (Northern)", sciName: "Fixturus rarus borealis" }), 3);
  assert.equal(abaCodeFor(checklist, { comName: "Rare Testbird (Pale/Dark)", sciName: "Fixturus rarus pallidus/obscurus" }), 3);
  assert.equal(abaCodeFor(checklist, { comName: "Rare Testbird (Pale x Dark)", sciName: "Fixturus rarus pallidus x obscurus" }), 3);
  assert.equal(abaCodeFor(checklist, { comName: "Other Name (Northern)", sciName: "Fixturus rarus [borealis Group]" }), 3);
});

test("gives no code to slashes, spuhs, hybrids, domestic types, or escapees", () => {
  for (const obs of [
    { comName: "Rare/Stray Testbird", sciName: "Fixturus rarus/vagans" },
    { comName: "testbird sp.", sciName: "Fixturus sp." },
    { comName: "Rare x Stray Testbird (hybrid)", sciName: "Fixturus rarus x vagans" },
    { comName: "Stray Testbird (Domestic type)", sciName: "Fixturus vagans (Domestic type)" },
    { comName: "Stray Testbird", sciName: "Fixturus vagans", exoticCategory: "X" },
    { sciName: "Fixturus rarus x vagans" },
    {},
    null
  ]) {
    assert.equal(abaCodeFor(checklist, obs), null, JSON.stringify(obs));
  }
  // Naturalized and provisional exotics are countable, so they keep a code.
  assert.equal(abaCodeFor(checklist, { comName: "Marsh Testbird", sciName: "Fixturus palustris", exoticCategory: "N" }), 2);
});

test("attaches only Codes 2 through 5 and leaves the input untouched", () => {
  const observations = [
    { comName: "Common Testbird", sciName: "Fixturus communis" },
    { comName: "Marsh Testbird", sciName: "Fixturus palustris" },
    { comName: "Stray Testbird", sciName: "Fixturus vagans" },
    { comName: "Lost Testbird", sciName: "Fixturus perditus" }
  ];
  const before = JSON.stringify(observations);
  const annotated = annotateObservations(checklist, observations);
  assert.deepEqual(annotated.map((obs) => obs.abaCode), [undefined, 2, 5, undefined]);
  assert.equal(JSON.stringify(observations), before);
});

test("passes responses through unchanged without a checklist or a list", () => {
  const observations = [{ comName: "Marsh Testbird", sciName: "Fixturus palustris" }];
  assert.strictEqual(annotateObservations(null, observations), observations);
  const upstreamError = { message: "not a list" };
  assert.strictEqual(annotateObservations(checklist, upstreamError), upstreamError);
});

test("loads a checklist file, and turns codes off when the file is unusable", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "birdtrip-aba-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const good = path.join(dir, "checklist.csv");
  const empty = path.join(dir, "empty.csv");
  fs.writeFileSync(good, `\uFEFF${CHECKLIST_CSV}`);
  fs.writeFileSync(empty, "name,code\nnothing,here\n");
  const logs = t.mock.method(console, "log", () => {});
  const errors = t.mock.method(console, "error", () => {});

  assert.equal(loadAbaChecklist(""), null);
  assert.equal(logs.mock.callCount() + errors.mock.callCount(), 0);

  assert.equal(loadAbaChecklist(good).speciesCount, 9);
  assert.match(logs.mock.calls[0].arguments[0], /ABA Checklist 9\.99 with 9 species/);

  assert.equal(loadAbaChecklist(path.join(dir, "missing.csv")), null);
  assert.equal(loadAbaChecklist(empty), null);
  assert.equal(errors.mock.callCount(), 2);
});
