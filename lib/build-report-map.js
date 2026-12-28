const fs = require("node:fs");
const { buildSync } = require("esbuild");

const notices = [
  "@mapbox/vector-tile/LICENSE.txt",
  "@mapbox/point-geometry/LICENSE",
  "pbf/LICENSE"
].map(file => fs.readFileSync("node_modules/" + file, "utf8"));

buildSync({
  entryPoints: ["lib/report-map.mjs"],
  bundle: true,
  minify: true,
  globalName: "BirdtripReportMap",
  outfile: "public/report-map.js",
  footer: { js: "/*\n" + notices.join("\n") + "*/" }
});
