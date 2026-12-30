"use strict";

// Writes public/old-names.js: bird names that eBird no longer uses for a
// species, with the species they became. Run `npm run build:names` after
// eBird's yearly taxonomy update, then commit the result.
const fs = require("node:fs");
const path = require("node:path");

const API = "https://api.ebird.org/v2/ref/taxonomy";
const OUTPUT = path.join(__dirname, "..", "public", "old-names.js");
const OLDEST = 2017;

// eBird's older taxonomies list old species under later names, so changes that
// can't be worked out from those names are listed here.
const BY_HAND = {
  "Blue Grouse": ["Dusky Grouse", "Sooty Grouse"],
  "Common Moorhen": ["Common Gallinule", "Eurasian Moorhen"],
  "Common Redpoll": ["Redpoll"],
  "Cordilleran Flycatcher": ["Western Flycatcher"],
  "Gray Jay": ["Canada Jay"],
  "Green Violetear": ["Mexican Violetear", "Lesser Violetear"],
  "Hoary Redpoll": ["Redpoll"],
  "House Wren": [
    "Northern House Wren", "Southern House Wren", "Cozumel Wren", "Grenada Wren", "Kalinago Wren", "St. Lucia Wren", "St. Vincent Wren"
  ],
  "Lesser Sand-Plover": ["Siberian Sand-Plover", "Tibetan Sand-Plover"],
  "Magnificent Hummingbird": ["Rivoli's Hummingbird", "Talamanca Hummingbird"],
  "McCown's Longspur": ["Thick-billed Longspur"],
  "Mew Gull": ["Short-billed Gull", "Common Gull"],
  "Northern Goshawk": ["American Goshawk", "Eurasian Goshawk"],
  "Northwestern Crow": ["American Crow"],
  "Pacific-slope Flycatcher": ["Western Flycatcher"],
  "Painted Redstart": ["Painted Whitestart"],
  "Sage Sparrow": ["Sagebrush Sparrow", "Bell's Sparrow"],
  "Slate-throated Redstart": ["Slate-throated Whitestart"],
  "Western Scrub-Jay": ["California Scrub-Jay", "Woodhouse's Scrub-Jay"],
  "Whip-poor-will": ["Eastern Whip-poor-will", "Mexican Whip-poor-will"]
};

const keyOf = (name) => name.toLowerCase().replace(/-/g, " ").replace(/\s+/g, " ").trim();

// "Prairie Willet" and "Saltmarsh Willet" were both "Willet".
function sharedEnding(names) {
  const words = names.map((name) => name.split(" "));
  const shared = [];
  while (words.every((list) => list.length > 1) && new Set(words.map((list) => list.at(-1))).size === 1) {
    shared.unshift(words[0].at(-1));
    words.forEach((list) => list.pop());
  }
  return shared.join(" ");
}

function oldNames(current, earlier, byHand = BY_HAND) {
  const species = new Map(current.filter((taxon) => taxon.category === "species").map((taxon) => [taxon.speciesCode, taxon]));
  const nowUnder = new Map(current.filter((taxon) => taxon.reportAs).map((taxon) => [taxon.speciesCode, taxon.reportAs]));
  const names = new Set([...species.values()].flatMap((taxon) => [keyOf(taxon.comName), keyOf(taxon.sciName)]));
  const splits = new Map();
  for (const taxonomy of earlier) {
    const forms = new Map();
    for (const taxon of taxonomy) {
      if (taxon.reportAs) forms.set(taxon.reportAs, [...(forms.get(taxon.reportAs) || []), taxon.speciesCode]);
    }
    for (const taxon of taxonomy) {
      if (taxon.category !== "species") continue;
      // A split raises some of a species' forms to species of their own.
      const codes = [taxon.speciesCode, ...(forms.get(taxon.speciesCode) || [])]
        .map((code) => (species.has(code) ? code : nowUnder.get(code)))
        .filter((code) => species.has(code));
      if (new Set(codes).size < 2) continue;
      const split = splits.get(taxon.speciesCode) || { names: new Set(), codes: new Set() };
      split.names.add(taxon.sciName);
      // A trailing dash marks a retired name, as in "Herring Gull-".
      if (taxon.comName.endsWith("-")) split.names.add(taxon.comName.slice(0, -1));
      codes.forEach((code) => split.codes.add(code));
      splits.set(taxon.speciesCode, split);
    }
  }

  const result = new Map();
  const add = (name, now) => {
    const key = keyOf(name);
    if (key && !names.has(key)) result.set(key, [...new Set([...(result.get(key) || []), ...now])].sort());
  };
  for (const { names: retired, codes } of splits.values()) {
    const now = [...codes].map((code) => species.get(code).comName);
    for (const name of retired) add(name, now);
    const common = sharedEnding(now);
    // A single word such as "Flycatcher" names a whole group, unless every
    // species that ends with it came from this split.
    const others = [...names].filter((name) => name.endsWith(` ${keyOf(common)}`)).length > now.length;
    if (common.includes(" ") || (common && !others)) add(common, now);
  }
  const currentNames = new Set([...species.values()].map((taxon) => taxon.comName));
  for (const [name, now] of Object.entries(byHand)) {
    const unknown = now.filter((item) => !currentNames.has(item));
    if (unknown.length) throw new Error(`${name}: eBird has no species named ${unknown.join(", ")}`);
    result.set(keyOf(name), [...now].sort());
  }
  return Object.fromEntries([...result].sort(([a], [b]) => (a < b ? -1 : 1)));
}

async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json();
}

async function main() {
  const versions = (await getJson(`${API}/versions`)).map((item) => item.authorityVer)
    .filter((version) => Number.isInteger(version) && version >= OLDEST).sort((a, b) => b - a);
  const [current, ...earlier] = await Promise.all(versions.map((version) => (
    getJson(`${API}/ebird?fmt=json&locale=en&cat=species,issf&version=${version}`)
  )));
  const names = oldNames(current, earlier);
  const lines = Object.entries(names).map(([name, now]) => `  ${JSON.stringify(name)}: ${JSON.stringify(now)}`);
  fs.writeFileSync(OUTPUT, `// Generated by lib/build-old-names.js from eBird taxonomy ${versions[0]}. Do not edit.
globalThis.BirdtripOldNames = Object.freeze({
${lines.join(",\n")}
});
`);
  console.log(`Wrote ${lines.length} old names for eBird taxonomy ${versions[0]}.`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { oldNames, sharedEnding };
