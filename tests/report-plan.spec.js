const { test, expect } = require("@playwright/test");
const { pathToFileURL } = require("node:url");
const { runAreaSearch, runRouteSearch, visibleOrder, setSlider } = require("./helpers");

async function exportReport(page, testInfo) {
  const downloaded = page.waitForEvent("download");
  await page.locator("#downloadReportButton").click();
  const file = testInfo.outputPath("report.html");
  await (await downloaded).saveAs(file);
  const report = await page.context().newPage();
  await report.context().setOffline(true);
  await report.goto(pathToFileURL(file).href);
  return report;
}

test("offline area slider keeps the map, order, birding time and details together", async ({ page }, testInfo) => {
  await runAreaSearch(page, { maxStops: 8 });
  const names = await visibleOrder(page);
  const report = await exportReport(page, testInfo);
  await report.setViewportSize({ width: 375, height: 720 });
  const slider = report.getByRole("slider");
  await expect(report.locator("#planTotal")).toHaveText("8 stops · 8h birding");
  await expect(report.locator("#planBudget")).toHaveCount(0);
  await slider.press("Home");
  await expect(report.locator("#planTotal")).toHaveText("1 stop · 1h birding");
  await expect(report.locator(".report-map-stop:visible text")).toHaveText("1");
  await expect(report.locator(".report-stop-order li:visible b")).toHaveText(names[0]);
  await expect(report.locator(".report-stop:visible h3")).toHaveText("1. " + names[0]);
  await report.getByLabel("Birding per stop").selectOption("30");
  await setSlider(report, "#planCount", 3);
  await expect(report.locator("#planTotal")).toHaveText("3 stops · 1h 30m birding");
  await expect(report.locator(".report-map-stop:visible")).toHaveCount(3);
  expect(await report.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await report.emulateMedia({ media: "print" });
  await expect(slider).toBeHidden();
  await expect(report.locator(".report-stop:visible")).toHaveCount(3);
  await expect(report.locator("#planTotal")).toBeVisible();
  await report.emulateMedia({ media: "screen" });
  await slider.press("End");
  await expect(report.locator(".report-stop:visible")).toHaveCount(8);
});

test("route budget skips expensive stops and updates directions independently of saved pins", async ({ page }, testInfo) => {
  await runRouteSearch(page);
  await page.locator('.stop-card:has-text("City Park Alpha") .stop-pin').click();
  const report = await exportReport(page, testInfo);
  const budget = report.getByLabel("Extra driving (min)");
  const directions = report.locator("#planDirections");
  await expect(report.locator("#reportPlan .report-map-stop:visible")).toHaveCount(5);
  await budget.fill("4");
  await expect(report.locator("#reportPlan .report-map-stop:visible text")).toHaveText("3");
  await expect(report.locator(".report-stop:visible h3")).toHaveText("3. Harbor Park");
  await expect(report.locator("#planTotal")).toHaveText("1 stop · 1h birding · ~4m extra driving");
  await expect(directions).toHaveAttribute("href", /\?(loc=[^&]+&){2}loc=[^&]+$/);
  await budget.fill("0");
  await expect(report.locator("#planEmpty")).toBeVisible();
  await expect(report.locator(".report-stop:visible")).toHaveCount(0);
  await expect(directions).toBeHidden();
  await budget.fill("5");
  await expect(report.locator("#planOrder li:visible b")).toHaveText("City Park Alpha");
  await budget.fill("");
  await setSlider(report, "#planCount", 1);
  await expect(report.locator("#planOrder li:visible b")).toHaveText("City Park Alpha");
  await report.locator("summary").click();
  await expect(report.locator("details .report-map-stop")).toHaveCount(1);
  await expect(report.locator("details")).toContainText("City Park Alpha");
  await expect(report.locator("body")).not.toContainText("TEST_TOKEN");
});

test("route budget uses the whole drive when drive times are available", async ({ page }, testInfo) => {
  await runRouteSearch(page);
  // Every stop is 5 minutes off a 10-minute drive, and the stops are 1 minute apart.
  let asked = 0;
  await page.route("**/api/drive-times**", (route) => {
    const n = asked = new URL(route.request().url()).searchParams.getAll("point").length;
    return route.fulfill({ json: { minutes: Array.from({ length: n }, (_, from) => Array.from({ length: n }, (_, to) => {
      const ends = [from, to].filter((i) => i === 0 || i === n - 1).length;
      return from === to ? 0 : ends === 2 ? 10 : ends === 1 ? 7.5 : 1;
    })) } });
  });
  const report = await exportReport(page, testInfo);
  expect(asked).toBe(7);
  await expect(report.locator("#planTotal")).toHaveText("5 stops · 5h birding · ~9m extra driving");
  await expect(report.locator("#planDriving")).toContainText("whole trip");
  await report.getByLabel("Extra driving (min)").fill("7");
  await expect(report.locator("#planTotal")).toHaveText("3 stops · 3h birding · ~7m extra driving");
  await expect(report.locator("#planDirections")).toHaveAttribute("href", /\?(loc=[^&]+&){4}loc=[^&]+$/);
});

test("route budget says when a stop without drive times falls back to summed detours", async ({ page }, testInfo) => {
  await runRouteSearch(page);
  // Same drive as above, but the fifth stop can't be reached.
  await page.route("**/api/drive-times**", (route) => {
    const n = new URL(route.request().url()).searchParams.getAll("point").length;
    return route.fulfill({ json: { minutes: Array.from({ length: n }, (_, from) => Array.from({ length: n }, (_, to) => {
      if (from === to) return 0;
      if (from === 5 || to === 5) return null;
      const ends = [from, to].filter((i) => i === 0 || i === n - 1).length;
      return ends === 2 ? 10 : ends === 1 ? 7.5 : 1;
    })) } });
  });
  const report = await exportReport(page, testInfo);
  const driving = report.locator("#planDriving");
  await expect(report.locator("#reportPlan .report-map-stop:visible")).toHaveCount(5);
  await expect(driving).not.toContainText("whole trip");
  await expect(driving).toContainText("single-stop detours");
  await setSlider(report, "#planCount", 4);
  await expect(driving).toContainText("whole trip");
  await expect(report.locator("#planTotal")).toHaveText("4 stops · 4h birding · ~8m extra driving");
});

test("Google directions in the offline report respect the 3-waypoint limit", async ({ page }, testInfo) => {
  await runRouteSearch(page);
  // The stubbed search runs on OSM; export as if the search had used Google.
  // eslint-disable-next-line no-undef
  await page.evaluate(() => { state.params.mapProvider = "google"; });
  const report = await exportReport(page, testInfo);
  const directions = report.locator("#planDirections");
  const note = report.locator("#planDirectionsLimit");
  await expect(report.locator("#reportPlan .report-map-stop:visible")).toHaveCount(5);
  await expect(directions).toBeHidden();
  expect(await directions.getAttribute("href")).toBeNull();
  await expect(note).toBeVisible();
  await setSlider(report, "#planCount", 3);
  await expect(note).toBeHidden();
  await expect(directions).toBeVisible();
  const href = await directions.getAttribute("href");
  expect(href).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\//);
  expect(new URL(href).searchParams.get("waypoints").split("|")).toHaveLength(3);
});

test("offline selection only credits target sightings at visible stops", async ({ page }, testInfo) => {
  await runAreaSearch(page);
  const names = await visibleOrder(page);
  // Simulate a saved search with just one match at the second stop.
  await page.evaluate(() => {
    // eslint-disable-next-line no-undef
    state.params.targets = ["rare gull"];
    // eslint-disable-next-line no-undef
    state.results[1].targetMatches = [{ comName: "Rare Gull" }];
  });
  const report = await exportReport(page, testInfo);
  const targets = report.locator(".report-target-list");
  await expect(targets).toContainText(names[1]);
  await setSlider(report, "#planCount", 1);
  await expect(targets.locator(".no-target-match")).toBeVisible();
  await expect(targets.locator("[data-rank]")).toBeHidden();
  await setSlider(report, "#planCount", 2);
  await expect(targets.locator(".no-target-match")).toBeHidden();
  await expect(targets.locator("[data-rank]")).toBeVisible();
});

test("a viewer without JavaScript can still read the full downloaded report", async ({ page, browser }, testInfo) => {
  await runAreaSearch(page);
  const report = await exportReport(page, testInfo);
  const reader = await browser.newPage({ javaScriptEnabled: false, offline: true });
  await reader.goto(report.url());
  await expect(reader.locator(".plan-controls")).toBeHidden();
  await expect(reader.locator(".report-map-stop:visible")).toHaveCount(5);
  await expect(reader.locator(".report-stop:visible")).toHaveCount(5);
  await reader.close();
});
