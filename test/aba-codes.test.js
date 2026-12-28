const test = require("node:test");
const assert = require("node:assert/strict");

require("../public/aba-codes.js");

const abaCodes = globalThis.BirdtripAbaCodes;

test("only Codes 2 through 5 are worth showing", () => {
  assert.deepEqual([2, 3, 4, 5].map((abaCode) => abaCodes.flaggedCode({ abaCode })), [2, 3, 4, 5]);
  for (const abaCode of [1, 6, 0, -3, 2.5, "4", null, undefined, NaN]) {
    assert.equal(abaCodes.flaggedCode({ abaCode }), 0, String(abaCode));
  }
  assert.equal(abaCodes.flaggedCode(null), 0);
});

test("the ABA Area is the United States, Canada, and Saint-Pierre and Miquelon", () => {
  for (const country of ["US", "CA", "PM", "us"]) assert.equal(abaCodes.isAbaAreaCountry(country), true, country);
  for (const country of ["MX", "ES", "PR", "GL", "", undefined, null, 7]) {
    assert.equal(abaCodes.isAbaAreaCountry(country), false, String(country));
  }
});

test("every shown code has a description", () => {
  for (const code of [2, 3, 4, 5]) assert.match(abaCodes.describe(code), new RegExp(`^ABA Code ${code}\\b`));
  assert.equal(abaCodes.describe(1), "");
  assert.equal(abaCodes.describe(6), "");
});
