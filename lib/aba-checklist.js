"use strict";

const fs = require("fs");

// The ABA Checklist is copyrighted, and its own notice forbids reproducing it
// without the American Birding Association's written permission. This
// repository therefore holds no checklist data. Whoever runs the server
// supplies the CSV that aba.org publishes and puts its path in
// ABA_CHECKLIST_CSV. Without it, observations simply carry no ABA code.

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') {
        field += char;
      } else if (text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        quoted = false;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

// The checklist prints the Clements/eBird name first and puts the AOS name,
// an extinction date, or a date range in parentheses, as in
// "Eurasian (Common) Moorhen" and "Porphyrio martinica (martinicus)". eBird
// adds its own parentheses and brackets for subspecies groups and forms.
// Dropping both leaves the species-level eBird name on each side.
function nameKey(name) {
  return String(name || "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\*/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function parseAbaChecklist(text) {
  const rows = parseCsv(String(text || "").replace(/^\uFEFF/, ""));
  const byScientificName = new Map();
  const byCommonName = new Map();
  let version = "";
  let speciesCount = 0;
  for (const row of rows) {
    if (!version) {
      const match = /Version\s+(\d[\w.]*)/.exec(row.join(" "));
      if (match) version = match[1];
    }
    // A species row has an empty first cell, then the English name, French
    // name, scientific name, four-letter code, and ABA code. Family headings
    // fill the first cell, and the provisional species at the end of the file
    // have no ABA code.
    if (row.length < 6 || row[0].trim()) continue;
    const codeText = row[5].trim();
    if (!/^[1-6]$/.test(codeText)) continue;
    const common = nameKey(row[1]);
    const scientific = nameKey(row[3]);
    if (!common && !scientific) continue;
    const code = Number(codeText);
    if (common) byCommonName.set(common, code);
    if (scientific) byScientificName.set(scientific, code);
    speciesCount += 1;
  }
  return { version, speciesCount, byScientificName, byCommonName };
}

// Slashes, "sp." entries, hybrids, and domestic types are not one wild
// species, so none of them has an ABA code. A slash or an "x" inside
// parentheses names a subspecies group or an intergrade within one species,
// which keeps the species' code.
function isSingleWildSpecies(name) {
  const raw = String(name || "");
  if (/\((?:domestic|hybrid)/i.test(raw)) return false;
  const base = nameKey(raw);
  return Boolean(base) && !base.includes("/") && !/\bsp\.$/.test(base) && !/\bx\b/.test(base);
}

function abaCodeFor(checklist, obs) {
  if (!checklist || !obs || typeof obs !== "object") return null;
  // eBird marks escaped cage birds with exoticCategory "X".
  if (obs.exoticCategory === "X") return null;
  if (!isSingleWildSpecies(obs.comName || obs.sciName)) return null;
  const scientific = nameKey(obs.sciName);
  // eBird and the checklist sometimes disagree on a genus or on an English
  // name, but rarely on both, so try each. The two-word fallback covers a
  // subspecies reported under its three-part scientific name.
  return checklist.byScientificName.get(scientific)
    ?? checklist.byCommonName.get(nameKey(obs.comName))
    ?? checklist.byScientificName.get(scientific.split(" ").slice(0, 2).join(" "))
    ?? null;
}

// Only Codes 2 through 5 are attached. Code 1 covers most reports and would
// only pad responses and saved trips. Code 6 species are extinct or
// extirpated, so a live report of one is a released or escaped bird.
function annotateObservations(checklist, observations) {
  if (!checklist || !Array.isArray(observations)) return observations;
  return observations.map((obs) => {
    const code = abaCodeFor(checklist, obs);
    return code >= 2 && code <= 5 ? { ...obs, abaCode: code } : obs;
  });
}

function loadAbaChecklist(filePath) {
  if (!filePath) return null;
  let text;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    console.error(`[aba] could not read ABA_CHECKLIST_CSV (${error.code || error.message}); ABA codes are off`);
    return null;
  }
  const checklist = parseAbaChecklist(text);
  if (!checklist.speciesCount) {
    console.error("[aba] ABA_CHECKLIST_CSV has no species rows with an ABA code; ABA codes are off");
    return null;
  }
  console.log(`[aba] loaded ABA Checklist ${checklist.version || "(version not found)"} with ${checklist.speciesCount} species`);
  return checklist;
}

module.exports = {
  abaCodeFor,
  annotateObservations,
  loadAbaChecklist,
  parseAbaChecklist
};
