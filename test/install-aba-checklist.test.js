"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { zipSync } = require("fflate");
const { installChecklist } = require("../lib/install-aba-checklist");
const { loadAbaChecklist, annotateObservations } = require("../lib/aba-checklist");

const filename = "ABA_Checklist-9.99.csv";
const csv = "Version 9.99\n,Rare Testbird,,Fixturus rarus,RATE,4\n";
const archive = zipSync({
  [`__MACOSX/._${filename}`]: Buffer.from("metadata"),
  [filename]: Buffer.from(csv)
});

function fixture(t, data = archive) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "birdtrip-install-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = {
    url: `https://example.org/${filename}.zip`,
    sha256: createHash("sha256").update(data).digest("hex")
  };
  return { source, destination: path.join(dir, "ABA_Checklist.csv") };
}

test("installs the verified CSV for the server without extracting other ZIP entries", async (t) => {
  const { source, destination } = fixture(t);
  t.mock.method(global, "fetch", async (url, { signal }) => {
    assert.equal(url, source.url);
    assert.ok(signal instanceof AbortSignal);
    return new Response(archive);
  });
  await installChecklist(source, destination);

  assert.deepEqual(fs.readdirSync(path.dirname(destination)), ["ABA_Checklist.csv"]);
  const checklist = loadAbaChecklist(destination);
  assert.equal(checklist.version, "9.99");
  const [obs] = annotateObservations(checklist, [{ comName: "Rare Testbird" }]);
  assert.equal(obs.abaCode, 4);
});

test("an outage or unverified download leaves a working checklist untouched", async (t) => {
  const { source, destination } = fixture(t);
  fs.writeFileSync(destination, csv);
  const responses = [
    [new Response(null, { status: 503 }), /HTTP 503/],
    [new Response("a replacement"), /checksum/],
    [new Response(new Uint8Array(1024 * 1024 + 1)), /exceeds/]
  ];
  for (const [response, reason] of responses) {
    t.mock.method(global, "fetch", async () => response);
    await assert.rejects(installChecklist(source, destination), reason);
    assert.equal(fs.readFileSync(destination, "utf8"), csv);
    t.mock.restoreAll();
  }
});

test("a release without usable species does not create a checklist", async (t) => {
  const data = zipSync({ [filename]: Buffer.from("header only") });
  const { source, destination } = fixture(t, data);
  t.mock.method(global, "fetch", async () => new Response(data));
  await assert.rejects(installChecklist(source, destination), /empty checklist/);
  assert.equal(fs.existsSync(destination), false);
});
