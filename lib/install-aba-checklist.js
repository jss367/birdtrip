"use strict";

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const { unzipSync } = require("fflate");
const { checklistPath, parseAbaChecklist } = require("./aba-checklist");

const release = {
  url: "https://www.aba.org/wp-content/uploads/2026/03/ABA_Checklist-8.19.csv.zip",
  sha256: "f036c47429585a00ff16417fc4d6d152fd3b600044e7b283c6371718d7c91e07"
};

async function installChecklist(source = release, destination = checklistPath) {
  const response = await fetch(source.url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error("checklist archive exceeds 1 MiB");
    chunks.push(chunk);
  }
  const archive = Buffer.concat(chunks);
  if (createHash("sha256").update(archive).digest("hex") !== source.sha256) {
    throw new Error("unexpected checklist archive checksum");
  }

  // The ZIP also contains macOS metadata with a similar filename.
  const name = source.url.split("/").pop().slice(0, -4);
  const csv = unzipSync(archive)[name];
  if (!csv) throw new Error(`missing ${name} in checklist archive`);
  const checklist = parseAbaChecklist(Buffer.from(csv).toString("utf8"));
  if (!checklist.speciesCount) throw new Error("empty checklist");

  const temp = `${destination}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temp, csv);
    fs.renameSync(temp, destination);
  } finally {
    fs.rmSync(temp, { force: true });
  }
  console.log(`[aba] installed ABA Checklist ${checklist.version} with ${checklist.speciesCount} species`);
}

if (require.main === module) {
  installChecklist().catch((error) => {
    console.warn(`[aba] checklist download failed (${error.message}). Continuing with any existing copy.`);
  });
}

module.exports = { installChecklist };
