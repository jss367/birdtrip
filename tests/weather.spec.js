const { test, expect } = require("@playwright/test");
const { readFile } = require("node:fs/promises");
const { runAreaSearch, runRouteSearch } = require("./helpers");

const later = (hours) => new Date(Date.now() + hours * 3600000).toISOString().slice(0, 19) + "+00:00";

function stub(page, pick) {
  return page.route("**/api/weather-alerts**", (route) => {
    const points = new URL(route.request().url()).searchParams.getAll("point");
    return route.fulfill(pick(points));
  });
}

test("a route search shows alerts along the way, in the page and the report", async ({ page }) => {
  await runRouteSearch(page, { beforeSubmit: () => stub(page, (points) => ({ json: {
    alerts: [{ event: "Winter Storm <b>Watch</b>", severity: "Severe", starts: later(24), ends: later(48), points: [1, 2, 3, 4] }],
    covered: points.length, failed: 0
  } })) });
  const panel = page.locator("#weatherPanel");
  await expect(panel).toContainText("Winter Storm <b>Watch</b>");
  await expect(panel).toContainText(/Covers the destination, .+ and 1 more stop/);
  await expect(panel.locator("a")).toHaveAttribute("href", /^https:\/\/forecast\.weather\.gov\//);
  const downloaded = page.waitForEvent("download");
  await page.click("#downloadReportButton");
  const html = await readFile(await (await downloaded).path(), "utf8");
  expect(html).toContain("Alerts as of when this report was made");
  await page.setViewportSize({ width: 375, height: 740 });
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.click("#clearButton");
  await expect(panel).toBeHidden();
});

test("no alerts shows nothing, and an outage says so", async ({ page }) => {
  await runAreaSearch(page);
  await expect(page.locator("#weatherPanel")).toBeHidden();
  await stub(page, () => ({ status: 502, json: { error: "Down" } }));
  await page.click('button[type="submit"]');
  await expect(page.locator("#weatherPanel")).toContainText("Alerts could not be checked at 6 of 6 places");
  await expect(page.locator(".stop-card")).toHaveCount(5);
});
