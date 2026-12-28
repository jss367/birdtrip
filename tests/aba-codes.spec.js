const { test, expect } = require("@playwright/test");
const { runAreaSearch, runRouteSearch } = require("./helpers");
const { CENTER, hotspotList, recentFor } = require("./fixtures");

// The server adds abaCode to observations when it has the ABA Checklist; these
// stubs stand in for that. One feed at the center is within 10 km of every
// city park, so City Park Alpha lists all six reports.
function notableFeed() {
  const report = (comName, abaCode, minute) => ({
    comName,
    sciName: comName,
    locId: "L0",
    locName: "Center",
    obsDt: `2026-01-01 09:0${minute}`,
    howMany: 1,
    ...CENTER,
    ...(abaCode ? { abaCode } : {})
  });
  return [
    report("Late Warbler", 0, 0),
    report("Staked Rarity", 4, 1),
    report("Marsh Skulker", 2, 2),
    report("Staked Rarity", 4, 3),
    report("Staked Rarity", 4, 4),
    report("Mega Vagrant", 5, 5)
  ];
}

function recentWithCodes(locId) {
  const codes = { "City Park Alpha Species 40": 2, "City Park Alpha Species 50": 3 };
  return recentFor(locId).map((obs) => (codes[obs.comName] ? { ...obs, abaCode: codes[obs.comName] } : obs));
}

async function searchIn(page, countryCode, { run = runAreaSearch, stop = "City Park Alpha" } = {}) {
  await run(page, {
    beforeSubmit: async () => {
      await page.route("**/api/ebird/hotspots**", (route) => route.fulfill({
        json: hotspotList().map((hotspot) => ({ ...hotspot, countryCode }))
      }));
      await page.route("**/api/ebird/notable**", (route) => route.fulfill({ json: notableFeed() }));
      await page.route("**/api/ebird/recent**", (route) => route.fulfill({ json: recentWithCodes("L1") }));
      await page.route("**/api/ebird/hotspot-recent**", (route) => {
        const locId = new URL(route.request().url()).searchParams.get("locId");
        route.fulfill({ json: recentWithCodes(locId) });
      });
      // Any non-empty life list turns on the unseen-species list.
      await page.setInputFiles("#lifeListInput", {
        name: "life-list.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("Common Name\nLate Warbler")
      });
    }
  });
  await page.locator(`.stop-card:has-text("${stop}") .stop-main`).click();
  await expect(page.locator("#detailsPanel")).toContainText(stop);
}

function listItems(page, heading) {
  return page.locator(`#detailsPanel .species-list:has(h4:text-is("${heading}")) li`);
}

test("stops in the US show ABA codes and list the rarest notable reports first", async ({ page }) => {
  await searchIn(page, "US");

  // One report of each Code 3+ species leads, rarest first. Then the unseen
  // Code 2 species, then the rest in feed order: the seen warbler, and the
  // repeat reports of the staked rarity.
  const notable = listItems(page, "Nearby Notable Reports");
  await expect(notable).toHaveCount(6);
  const names = await notable.evaluateAll((items) => items.map((item) => item.firstChild.textContent.trim()));
  expect(names).toEqual(["Mega Vagrant", "Staked Rarity", "Marsh Skulker", "Late Warbler", "Staked Rarity", "Staked Rarity"]);
  await expect(notable.nth(0).locator(".aba-code-badge")).toHaveText("ABA 5");
  await expect(notable.nth(0).locator(".aba-code-badge")).toHaveAttribute("title", /^ABA Code 5 \(accidental\)/);
  await expect(notable.nth(1).locator(".aba-code-badge")).toHaveText("ABA 4");
  await expect(notable.nth(2).locator(".aba-code-badge")).toHaveText("ABA 2");
  await expect(notable.nth(3).locator(".aba-code-badge")).toHaveCount(0);

  const unseen = listItems(page, "Unseen Species Reported Recently");
  await expect(unseen.nth(0)).toContainText("City Park Alpha Species 50");
  await expect(unseen.nth(0).locator(".aba-code-badge")).toHaveText("ABA 3");
  await expect(unseen.nth(1)).toContainText("City Park Alpha Species 40");
  await expect(unseen.nth(1).locator(".aba-code-badge")).toHaveText("ABA 2");
  await expect(unseen.nth(2)).toContainText("City Park Alpha Species 1");
  await expect(unseen.locator(".aba-code-badge")).toHaveCount(2);

  await expect(page.locator("#report")).toContainText("Mega Vagrant 2026-01-01 09:05 — ABA Code 5");
  await expect(page.locator("#report")).toContainText("City Park Alpha Species 50 — ABA Code 3");
});

test("stops outside the ABA Area show no ABA codes and keep the usual order", async ({ page }) => {
  await searchIn(page, "ES");

  const notable = listItems(page, "Nearby Notable Reports");
  await expect(notable).toHaveCount(6);
  const names = await notable.evaluateAll((items) => items.map((item) => item.firstChild.textContent.trim()));
  // Unseen species first, one report each, then the rest in feed order.
  expect(names).toEqual(["Staked Rarity", "Marsh Skulker", "Mega Vagrant", "Late Warbler", "Staked Rarity", "Staked Rarity"]);
  await expect(listItems(page, "Unseen Species Reported Recently").nth(0)).toContainText("City Park Alpha Species 1");
  await expect(page.locator("#detailsPanel .aba-code-badge")).toHaveCount(0);
  await expect(page.locator("#report")).not.toContainText("ABA Code");
});

test("route stops show ABA codes too", async ({ page }) => {
  await searchIn(page, "CA", { run: runRouteSearch, stop: "Harbor Park" });

  const notable = listItems(page, "Nearby Notable Reports");
  await expect(notable.nth(0)).toContainText("Mega Vagrant");
  await expect(notable.nth(0).locator(".aba-code-badge")).toHaveText("ABA 5");
  await expect(notable.nth(1).locator(".aba-code-badge")).toHaveText("ABA 4");
});
