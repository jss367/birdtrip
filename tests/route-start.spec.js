const { test, expect } = require("@playwright/test");
const { stubApis } = require("./fixtures");
const { setSlider, visibleOrder } = require("./helpers");

const route = "/?bt=1&mode=route&origin=Test+Center&destination=Test+East";

async function setup(page) {
  await stubApis(page);
  await page.route("**/api/config", request => request.fulfill({ json: { ebirdConfigured: true } }));
}

test("skip first filters before hotspot and detour lookups, including imported-list searches", async ({ page }) => {
  await setup(page);
  const checked = [], detours = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/ebird/hotspot-recent") checked.push(url.searchParams.get("locId"));
    if (url.pathname === "/api/route-via") detours.push(url.searchParams.get("via"));
  });
  await page.goto(route);
  await expect(page.locator("#skipMiles")).toHaveValue("0");
  await page.fill("#skipMiles", "1");
  await page.setInputFiles("#lifeListInput", {
    name: "Big Year.csv", mimeType: "text/csv", buffer: Buffer.from("Common Name\nMallard\n")
  });
  await page.check("#missingOnly");
  await page.click('button[type="submit"]');
  // On the 5 km eastbound fixture only Alpha (2 km) and North (past
  // the destination) project at least one mile into the drive.
  await expect(page.locator(".stop-card")).toHaveCount(2);
  expect(checked.sort()).toEqual(["L1", "L6"]);
  expect(detours).toHaveLength(2);
  expect(await visibleOrder(page)).toEqual(["City Park Alpha", "Wetland Reserve North"]);
  await expect(page.locator("#tripPlanSummary")).toContainText("Skipping the first 1 mi");
  await expect(page.locator(".stop-card").first()).toContainText("Mile 1.2");
  await expect(page.locator('#report dt:text-is("Skip first") + dd')).toHaveText("1 mi");
  expect(new URL(page.url()).searchParams.get("skipMiles")).toBe("1");
  expect(await page.evaluate(() => window.buildShareTripData())).toMatchObject({ skipMiles: 1 });
  await setSlider(page, "#balanceSliderResults", 0);
  await page.click("#orderByArrival");
  expect(await visibleOrder(page)).toEqual(["City Park Alpha", "Wetland Reserve North"]);

  // An unsubmitted edit must not retroactively change the saved results.
  await page.fill("#skipMiles", "2");
  await page.click("#saveTripButton");
  await page.click("#loadTripButton");
  await expect(page.locator("#skipMiles")).toHaveValue("1");
  await expect(page.locator(".stop-card")).toHaveCount(2);
  await page.reload();
  await expect(page.locator("#skipMiles")).toHaveValue("1");
  await expect(page.locator(".stop-card")).toHaveCount(2);
});

test("a cutoff past the destination explains how to recover without requesting bird data", async ({ page }) => {
  await setup(page);
  const birdRequests = [];
  page.on("request", request => {
    if (request.url().includes("/api/ebird/")) birdRequests.push(request.url());
  });
  await page.goto(route + "&skipMiles=4&run=1");
  await expect(page.locator("#resultsList")).toContainText("Reduce “Skip first”");
  expect(birdRequests).toEqual([]);
  await page.fill("#skipMiles", "0");
  await page.click('button[type="submit"]');
  await expect(page.locator(".stop-card").first()).toBeVisible();
  expect(new URL(page.url()).searchParams.has("skipMiles")).toBe(false);
  expect(await page.evaluate(() => window.buildShareTripData())).not.toHaveProperty("skipMiles");
});

test("old shared routes use the whole drive and other modes ignore the route cutoff", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => localStorage.setItem("routeBirdingPrefs", JSON.stringify({ skipMiles: "17" })));
  await page.goto(route);
  await expect(page.locator("#skipMiles")).toHaveValue("0");
  await page.goto("/?bt=1&mode=area&origin=Test+Center&skipMiles=88&run=1");
  await expect(page.locator(".stop-card").first()).toBeVisible();
  await expect(page.locator("#skipMiles")).toBeHidden();
  await expect(page.locator("#skipMiles")).toBeDisabled();
  expect(await page.evaluate(() => window.buildShareTripData())).not.toHaveProperty("skipMiles");
  await page.click("#routeModeButton");
  await expect(page.locator("#skipMiles")).toHaveValue("17");
  await page.click("#sampleButton");
  await expect(page.locator("#skipMiles")).toHaveValue("0");
});

test("a stored trip link applies its own cutoff and ignores pins in the skipped stretch", async ({ page }) => {
  await setup(page);
  await page.goto(route + "&skipMiles=2");
  const data = await page.evaluate(() => window.buildShareTripData());
  data.pins = ["L1"];
  const slug = "aBcDeFgHiJkLmNoPqRsTuV";
  await page.route(`**/api/trips/${slug}`, request => request.fulfill({ json: { data } }));
  await page.goto(`/t/${slug}`);
  await expect(page.locator("#skipMiles")).toHaveValue("2");
  await expect(page.locator(".stop-name")).toHaveText("Wetland Reserve North");
  expect(await page.evaluate(() => window.buildShareTripData())).not.toHaveProperty("pins");
});
