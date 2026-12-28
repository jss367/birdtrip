(function exposeBirdtripAbaCodes(root) {
  "use strict";

  // The server attaches abaCode to observations when it has the ABA Checklist
  // (see lib/aba-checklist.js). A code says how hard a species is to find
  // across the ABA Area as a whole, so it means nothing at a stop outside that
  // area: Graylag Goose is Code 5 and common across Europe.
  //
  // These are the eBird country codes inside the ABA Area: the United States
  // (eBird's "US" is the fifty states), Canada, and Saint-Pierre and Miquelon.
  const ABA_AREA_COUNTRIES = new Set(["US", "CA", "PM"]);

  const DESCRIPTIONS = {
    2: "ABA Code 2: found regularly in the US and Canada, but in a small range, in low numbers, or hard to detect.",
    3: "ABA Code 3 (rare): found in the US and Canada every year, in very small numbers.",
    4: "ABA Code 4 (casual): not found in the US and Canada every year.",
    5: "ABA Code 5 (accidental): five or fewer records in the US and Canada, or fewer than three in the past 30 years."
  };

  function isAbaAreaCountry(countryCode) {
    return ABA_AREA_COUNTRIES.has(String(countryCode || "").toUpperCase());
  }

  // Returns 2 through 5, or 0 when the observation has no code worth showing.
  // Saved trips are user-editable JSON, so the value is checked here.
  function flaggedCode(obs) {
    const code = obs ? obs.abaCode : 0;
    return Number.isInteger(code) && code >= 2 && code <= 5 ? code : 0;
  }

  function describe(code) {
    return DESCRIPTIONS[code] || "";
  }

  root.BirdtripAbaCodes = Object.freeze({
    describe,
    flaggedCode,
    isAbaAreaCountry
  });
}(globalThis));
