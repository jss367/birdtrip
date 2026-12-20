const { test, expect } = require("@playwright/test");
const { stubApis, CENTER } = require("./fixtures");

const pier = { lat: CENTER.lat + 0.04, lng: CENTER.lng, locId: "L123", locName: "Imperial Beach Pier" };
const checklist = "https://ebird.org/checklist/S123456";

async function searchSpecies(page) {
  await stubApis(page);
  await page.route("**/api/config", (route) => route.fulfill({ json: { ebirdConfigured: true } }));
  await page.route("**/api/ebird/species?**", (route) => route.fulfill({
    json: {
      species: { comName: "Cocos Booby", speciesCode: "cocboo1" },
      observations: [
        { ...pier, obsDt: "2026-12-18 08:00", howMany: 9, subId: "S111" },
        { ...pier, obsDt: "2026-12-19 06:25", howMany: 3, subId: "S123456" },
        { ...CENTER, lng: CENTER.lng + 0.1, locId: "L456", locName: "Cuvier Park", obsDt: "2026-12-17", subId: "invalid" }
      ]
    }
  }));
  await page.goto("/?bt=1&mode=species&origin=Test+Center&species=Cocos+Booby&radiusKm=25&run=1");
  await expect(page.locator(".sighting-card")).toHaveCount(2);
}

test("clicking a sighting pin keeps the map in view and shows the latest checklist", async ({ page }) => {
  await searchSpecies(page);
  const start = await page.evaluate(() => window.scrollY);
  await page.locator(".marker-sighting", { hasText: "2" }).click();
  const popup = page.locator(".leaflet-popup-content");
  // Leaflet fades the original popup out while the selected pin is redrawn.
  await expect(popup).toHaveCount(1);
  await expect(popup).toContainText(pier.locName);
  await expect(popup).toContainText("3 birds");
  await expect(popup).toContainText("2026-12-19 06:25");
  const link = popup.getByRole("link", { name: /eBird checklist/ });
  await expect(link).toHaveAttribute("href", checklist);
  await expect(link).toBeInViewport();
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(page.locator(".sighting-card.is-selected")).toContainText(pier.locName);
  expect(await page.evaluate(() => window.scrollY)).toBe(start);
});

test("sighting cards offer independent checklist and map actions on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await searchSpecies(page);
  await expect(page.locator("#mapGlass > span")).toHaveCount(2);
  const card = page.locator(".sighting-card").filter({ hasText: pier.locName });
  await expect(card).toContainText("3 birds");
  const link = card.getByRole("link", { name: /eBird checklist/ });
  await expect(link).toHaveAttribute("href", checklist);
  await page.context().route(checklist, (route) => route.fulfill({ body: "Checklist" }));
  const opened = page.waitForEvent("popup");
  await link.click();
  const tab = await opened;
  await expect(tab).toHaveURL(checklist);
  await tab.close();
  await expect(page.locator(".sighting-card.is-selected")).toHaveCount(0);
  await card.getByRole("button", { name: /Show on map/ }).press("Enter");
  const popupLink = page.locator(".leaflet-popup-content a");
  await expect(popupLink).toHaveAttribute("href", checklist);
  await expect(popupLink).toBeInViewport();
  const other = page.locator(".sighting-card").filter({ hasText: "Cuvier Park" });
  await expect(other.getByRole("link")).toHaveCount(0);
  await other.getByRole("button", { name: /Show on map/ }).click();
  await expect(popupLink).toHaveCount(0);
  await expect(page.locator(".leaflet-popup-content")).toContainText("Cuvier Park");
});

test("the species report preserves the checklist behind each count", async ({ page }) => {
  await searchSpecies(page);
  await page.evaluate(() => window.renderReport());
  const report = page.locator("#report .report-stop").filter({ hasText: pier.locName });
  await expect(report).toContainText("3 birds counted");
  await expect(report.locator('a[href*="/checklist/"]')).toHaveAttribute("href", checklist);
});
