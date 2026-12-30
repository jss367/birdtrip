const { test } = require("node:test");
const assert = require("node:assert/strict");
globalThis.window = globalThis;
require("../public/old-names");
require("../public/bird-lists");
const { oldNames, sharedEnding } = require("../lib/build-old-names");
const { seen, splitNames } = globalThis.BirdLists;

const list = (...species) => ({ species });

test("an old name for a split species covers everything it could mean", () => {
  const names = seen(list("willet", "marsh wren", "mallard"));
  for (const name of ["willet", "prairie willet", "saltmarsh willet", "western marsh wren", "eastern marsh wren", "mallard"]) assert.ok(names.has(name), name);
  assert.deepEqual(splitNames(list("willet", "mallard")), [{ name: "willet", now: ["Prairie Willet", "Saltmarsh Willet"] }]);
});

test("naming one of the new species settles an old name", () => {
  const settled = list("willet", "prairie willet");
  assert.equal(seen(settled).has("saltmarsh willet"), false);
  assert.deepEqual(splitNames(settled), []);
});

test("renamed species match without a note, and one bird is noted once", () => {
  assert.ok(seen(list("gray jay")).has("canada jay"));
  assert.deepEqual(splitNames(list("gray jay")), []);
  assert.equal(splitNames(list("northern goshawk", "accipiter gentilis")).length, 1);
});

test("hyphens and missing lists are tolerated", () => {
  assert.ok(seen(list("black-crowned night-heron")).has("black crowned night heron"));
  assert.ok(seen(list("western scrub-jay")).has("california scrub jay"));
  assert.equal(seen(undefined).size, 0);
  assert.deepEqual(splitNames(list("constructor")), []);
});

test("the generator finds splits and leaves names still in use alone", () => {
  const species = (speciesCode, comName, sciName) => ({ speciesCode, comName, sciName, category: "species" });
  const form = (speciesCode, reportAs) => ({ speciesCode, reportAs, comName: speciesCode, sciName: speciesCode, category: "issf" });
  const current = [
    species("willet2", "Saltmarsh Willet", "Tringa semipalmata"), species("willet3", "Prairie Willet", "Tringa inornata"),
    species("amhgul", "American Herring Gull", "Larus smithsonianus"), species("vergul", "Vega Gull", "Larus vegae"),
    species("ribgul", "Ring-billed Gull", "Larus delawarensis"),
    species("easmea", "Eastern Meadowlark", "Sturnella magna"), species("chimea", "Chihuahuan Meadowlark", "Sturnella lilianae"),
    species("wesmea", "Western Meadowlark", "Sturnella neglecta"), form("easmea2", "easmea")
  ];
  const earlier = [
    species("willet1", "Saltmarsh/Prairie Willet", "Tringa semipalmata"), form("willet2", "willet1"), form("willet3", "willet1"),
    species("hergul", "Herring Gull-", "Larus argentatus"), form("amhgul", "hergul"), form("vergul", "hergul"),
    species("easmea", "Eastern Meadowlark", "Sturnella magna"), form("chimea", "easmea"), form("easmea2", "easmea")
  ];
  assert.deepEqual(oldNames(current, [earlier], { "Old Lark": ["Eastern Meadowlark"] }), {
    "herring gull": ["American Herring Gull", "Vega Gull"],
    "larus argentatus": ["American Herring Gull", "Vega Gull"],
    "old lark": ["Eastern Meadowlark"],
    willet: ["Prairie Willet", "Saltmarsh Willet"]
  });
  assert.throws(() => oldNames(current, [], { "Old Lark": ["Missing Lark"] }), /Missing Lark/);
  assert.equal(sharedEnding(["Western Marsh Wren", "Eastern Marsh Wren"]), "Marsh Wren");
  assert.equal(sharedEnding(["Redpoll", "Redpoll"]), "");
});
