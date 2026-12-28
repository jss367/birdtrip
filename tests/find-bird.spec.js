const { test, expect } = require("@playwright/test");

const species = { comName: "Snowy Plover", speciesCode: "snoplo5", sciName: "Anarhynchus nivosus" };
const river = {
  ...species, locId: "L1", locName: "San Diego River mouth", obsDt: "2026-12-19 09:04",
  subId: "S123", lat: 32.75663, lng: -117.24219, howMany: 45, obsValid: true, locationPrivate: false
};
const reports = [
  { ...river, locId: "L2", locName: "Navy Lodge (restricted access)", howMany: 97 },
  { ...river, locId: "L3", locName: "Silver Strand beach", howMany: 2, obsDt: "2026-12-19 12:04" },
  river
];

async function setup(page, observations = reports) {
  await page.clock.setFixedTime(new Date("2026-12-19T12:00Z"));
  await page.route("**/api/**", (route) => route.fulfill({ status: 404, json: { error: "Unexpected request" } }));
  await page.route("**/api/config", (route) => route.fulfill({ json: { ebirdConfigured: true } }));
  await page.route("**/api/geocode?**", (route) => route.fulfill({ json: [
    { name: "San Diego, CA", lat: 32.72, lng: -117.16 }
  ] }));
  await page.route("**/api/ebird/species?**", (route) => route.fulfill({
    json: { species, observations, timeZone: "America/Los_Angeles" }
  }));
  await page.route("**/api/route?**", (route) => route.fulfill({ json: { durationSeconds: 900 } }));
  await page.route("**/api/ebird/checklist-sample?**", (route) => route.fulfill({ json: {
    visits: [{ date: "2026-12-19", found: true, count: 45 }, { date: "2026-12-18", found: false, count: null }], partial: false
  } }));
  await page.route("**/api/tides?**", (route) => route.fulfill({ json: {
    station: { id: "TWC0413", name: "Quivira Basin", distanceKm: 1.4 },
    events: [{ at: Date.parse("2026-12-20T13:33Z"), type: "H" }, { at: Date.parse("2026-12-20T20:53Z"), type: "L" }]
  } }));
}

test.use({ timezoneId: "Asia/Tokyo" });

const url = "/?bt=1&mode=find&origin=San+Diego&species=Snowy+Plover&visitDate=2026-12-20&leaveAfter=06:00&backBy=09:00&run=1";

test("plan, share, print and restore a Snowy Plover outing without changing Species mode", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await page.click("#findModeButton");
  await page.click("#sampleButton");
  await expect(page.locator("#visitDate")).toHaveValue("2026-12-20");
  await expect(page.locator("#targetGroup")).toBeHidden();
  await expect(page.locator("#itineraryBuilder")).toBeHidden();
  await page.click("button[type=submit]");
  const best = page.locator("#resultsList .first-choice");
  await expect(best).toContainText("San Diego River mouth");
  await expect(best).toContainText("Falling tide");
  await expect(best).toContainText("1 of 2 complete checklists");
  await best.locator("summary").click();
  await expect(best.locator("details li").last()).toHaveText("2026-12-18 · Not reported");
  await expect(page.locator("#resultContext")).toContainText("PST");
  await expect(best).toContainText("7:45 AM");
  await expect(best).toContainText("9:00 AM");
  await expect(best.getByText("Latest checklist")).toHaveAttribute("href", "https://ebird.org/checklist/S123");
  await expect(page.locator(".finder-card")).toHaveCount(2);
  await expect(page.locator("#resultsList")).not.toContainText("Navy Lodge");
  await expect(page.locator("#resultsList")).toContainText("Skipped 1");
  await expect(page.locator("#shareTripButton")).toBeVisible();
  const query = new URL(page.url()).searchParams;
  expect(Object.fromEntries(query)).toMatchObject({
    mode: "find", visitDate: "2026-12-20", leaveAfter: "06:00", backBy: "09:00", species: species.comName, run: "1"
  });
  expect(query.has("targets")).toBe(false);
  await best.locator(".finder-map").click();
  await expect(best).toHaveClass(/is-selected/);
  await page.click("#saveTripButton");
  await expect(page.locator("#report")).toContainText("Quivira Basin");
  await page.click("#speciesModeButton");
  await expect(page.locator("#visitFields")).toBeHidden();
  await page.click("button[type=submit]");
  await expect(page.locator(".sighting-card").first()).toContainText("Silver Strand");
  expect(new URL(page.url()).searchParams.has("visitDate")).toBe(false);
  await page.click("#loadTripButton");
  await expect(best).toContainText("Falling tide");
  await expect(page.locator("#backBy")).toHaveValue("09:00");
  await page.reload();
  await expect(best).toContainText("San Diego River mouth");
});

test("mobile shared search keeps the outing when checklists and tides fail", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route("**/api/ebird/checklist-sample?**", (route) => route.abort());
  await page.route("**/api/tides?**", (route) => route.abort());
  await page.goto(url);
  await expect(page.locator("#resultsList .first-choice")).toContainText("Checklist data unavailable");
  await expect(page.locator("#resultsList .first-choice")).toContainText("Tide predictions unavailable");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.fill("#backBy", "06:35");
  await page.click("button[type=submit]");
  await expect(page.locator(".finder-empty")).toContainText("No verified round trip");
  await expect(page.locator("#resultsList .first-choice")).toHaveCount(0);
  await page.fill("#backBy", "05:00");
  await page.click("button[type=submit]");
  await expect(page.locator("#resultsList")).toContainText("after departure");
  await expect(page.locator("#shareTripButton")).toBeHidden();
});

test("a personal pin never becomes a destination and a failed drive never gets an ETA", async ({ page }) => {
  await setup(page, [{ ...river, locationPrivate: true }]);
  await page.goto(url);
  await expect(page.locator(".finder-empty")).toContainText("personal");
  await expect(page.locator(".finder-card")).toHaveCount(0);
  await page.route("**/api/ebird/species?**", (route) => route.fulfill({
    json: { species, observations: [river], timeZone: "America/Los_Angeles" }
  }));
  await page.route("**/api/route?**", (route) => route.abort());
  await page.click("button[type=submit]");
  await expect(page.locator(".finder-card")).toContainText("Drive time unavailable");
  await expect(page.locator(".finder-times")).toHaveCount(0);
});

test("an incomplete shared search never submits a remembered species", async ({ page }) => {
  await setup(page);
  await page.addInitScript(() => localStorage.setItem("routeBirdingPrefs", JSON.stringify({ speciesQuery: "American Robin" })));
  const requests = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/ebird/species?")) requests.push(req.url());
  });
  await page.goto(url.replace("species=Snowy+Plover&", ""));
  await expect(page.locator("#speciesQuery")).toHaveValue("");
  await expect(page.locator("#findModeButton")).toHaveAttribute("aria-pressed", "true");
  expect(requests).toEqual([]);
});

test("a shared finder keeps unrelated private route settings out of links and intact locally", async ({ page }) => {
  await setup(page, []);
  await page.addInitScript(() => localStorage.setItem("routeBirdingPrefs", JSON.stringify({
    targets: "American Robin", departTime: "11:45"
  })));
  await page.goto(url);
  await expect(page.locator(".finder-empty")).toContainText("No recent reports");
  await page.click("button[type=submit]");
  await expect(page.locator("#progressTitle")).toHaveText("Outing checked");
  const query = new URL(page.url()).searchParams;
  expect(query.has("targets")).toBe(false);
  expect(query.has("departTime")).toBe(false);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("routeBirdingPrefs")));
  expect(saved.targets).toBe("American Robin");
  expect(saved.departTime).toBe("11:45");
});

test("returning to the starting point before blur settles keeps suggestions open", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await page.click("#findModeButton");
  const origin = page.locator("#origin");
  await origin.fill("San Diego");
  const suggestion = page.locator("#originSuggestions [role=option]");
  await expect(suggestion).toBeVisible();
  await page.clock.install();
  await origin.evaluate((input) => { input.blur(); input.focus(); });
  await page.clock.fastForward(250);
  await expect(suggestion).toBeVisible();
  await suggestion.click();
  await expect(origin).toHaveValue("San Diego, CA");
});

test("a report keeps the watch window in local trip time and omits restricted stops", async ({ page }) => {
  await setup(page);
  await page.goto(url);
  await expect(page.locator("#resultsList .first-choice")).toContainText("7:45 AM");
  await page.click("#shareReportButton");
  await expect(page.locator("#reportLink")).toBeVisible();
  const link = await page.locator("#reportLink").inputValue();
  await page.route("https://tiles.openfreemap.org/**", route => route.abort());
  await page.goto(link);
  await expect(page.locator("#meta")).toContainText("2026-12-20");
  await expect(page.locator("article").first()).toContainText("7:45 AM");
  await expect(page.locator("#report")).not.toContainText("Navy Lodge");
  await expect(page.locator("#controls")).toBeHidden();
});
