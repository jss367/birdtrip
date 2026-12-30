const { test, expect } = require("@playwright/test");
const { HOTSPOTS, hotspotList } = require("./fixtures");
const { runAreaSearch, runRouteSearch } = require("./helpers");

for (const [mode, search] of [["Route", runRouteSearch], ["Area", runAreaSearch]]) {
  test(`${mode} leaves out hotspots with restricted access and names them`, async ({ page }) => {
    await search(page, { maxStops: HOTSPOTS.length - 1, beforeSubmit: () => page.route("**/api/ebird/hotspots**", (route) => route.fulfill({
      json: hotspotList().map((spot) => (spot.locId === "L1" ? { ...spot, locName: `${spot.locName} (permission required)` } : spot))
    })) });
    await expect(page.locator("#resultsList")).not.toContainText("City Park Alpha");
    await expect(page.locator("#warningMessage")).toContainText(
      "Left out 1 hotspot whose name says access is restricted: City Park Alpha (permission required)."
    );
  });
}
