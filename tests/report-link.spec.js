const { test, expect } = require("@playwright/test");
const { runAreaSearch, runRouteSearch, visibleOrder } = require("./helpers");

async function link(page) {
  await page.click("#shareReportButton");
  await expect(page.locator("#reportLink")).toBeVisible();
  const url = await page.locator("#reportLink").inputValue();
  await expect(page.locator("#reportPreview")).toHaveAttribute("href", url);
  return url;
}

async function reader(browser, url) {
  const page = await browser.newPage({ viewport: { width: 375, height: 780 } });
  await page.route("https://tiles.openfreemap.org/**", route => route.abort());
  const requests = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url());
  });
  await page.goto(url);
  await expect(page.locator("#report")).toBeVisible();
  expect(requests).toEqual([]);
  return page;
}

test("portable report keeps personalized results without sharing credentials, uploads or later edits", async ({ page, browser }) => {
  await page.setViewportSize({ width: 375, height: 780 });
  await runAreaSearch(page, { beforeSubmit: async () => {
    await page.click("#manageLists");
    await page.fill("#newListName", "Secret list name");
    await page.setInputFiles("#lifeListInput", {
      name: "private.csv", mimeType: "text/csv", buffer: Buffer.from("Common Name\nPrivate entry\n")
    });
    await page.keyboard.press("Escape");
  } });
  const names = await visibleOrder(page);
  await page.fill("#origin", "Unsubmitted edit");
  const url = await link(page);
  expect(url).toContain("/report.html#v1.");
  const data = await page.evaluate(() => window.BirdtripReportLink.read(
    new URL(document.querySelector("#reportLink").value).hash.slice(1)));
  expect(JSON.stringify(data)).not.toMatch(/TEST_TOKEN|Secret list|private.csv|Private entry|Unsubmitted edit/i);
  expect(data.stops[0].unseen.length).toBeGreaterThan(0);
  expect(await page.locator("#reportDialog").evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: () => Promise.reject(new Error("Clipboard denied")) }
  }));
  await page.click("#copyReportButton");
  await expect(page.locator("#reportLinkStatus")).toContainText("selected link");
  await expect(page.locator("#reportLink")).toHaveValue(url);
  const report = await reader(browser, url);
  await expect(report.locator("article strong")).toHaveText(names);
  await expect(report.locator("article").first()).toContainText("Missing from the sender");
  await expect(report.locator("#map title")).toHaveCount(5);
  await report.locator("article input").first().uncheck();
  await expect(report.locator("output")).toContainText("4 stops");
  await expect(report.locator("#map g[hidden]")).toHaveCount(1);
  await report.reload();
  await expect(report.locator("output")).toContainText("5 stops");
  expect(await report.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await report.close();
});

test("a failed store falls back to a portable itinerary with map and time controls", async ({ page, browser }) => {
  await page.route("**/api/config", route => route.fulfill({ json: { tripSharing: { enabled: true } } }));
  let posts = 0;
  await page.route("**/api/trips", route => {
    posts++;
    return route.fulfill({ status: 503, json: {} });
  });
  await runRouteSearch(page);
  await page.locator(".stop-pin").first().click();
  const url = await link(page);
  expect(posts).toBe(1);
  const report = await reader(browser, url);
  await expect(report.locator("output")).toContainText("1 stop");
  await expect(report.locator("polyline")).toHaveAttribute("points", /,/);
  await report.click("#toggle");
  await report.selectOption("#minutes", "15");
  await expect(report.locator("output")).toContainText("1h 15m birding");
  await report.locator("#count").fill("2");
  await expect(report.locator("article input:checked")).toHaveCount(2);
  await report.locator("#budget").fill("0");
  await expect(report.locator("article input:checked")).toHaveCount(0);
  await report.click("#reset");
  await expect(report.locator("#budget")).toHaveValue("");
  await expect(report.locator("article input:checked")).toHaveCount(1);
  await report.close();
});

test("a shared route report totals the whole drive", async ({ page, browser }) => {
  await runRouteSearch(page);
  await page.route("**/api/drive-times**", (route) => {
    const n = new URL(route.request().url()).searchParams.getAll("point").length;
    return route.fulfill({ json: { minutes: Array.from({ length: n }, (_, from) => Array.from({ length: n }, (_, to) => {
      const ends = [from, to].filter((i) => i === 0 || i === n - 1).length;
      return from === to ? 0 : ends === 2 ? 10 : ends === 1 ? 7.5 : 1;
    })) } });
  });
  const report = await reader(browser, await link(page));
  await expect(report.locator("output")).toContainText("+9 min driving");
  await expect(report.locator("#legend")).toContainText("whole trip");
  await report.locator("#budget").fill("6");
  await expect(report.locator("article input:checked")).toHaveCount(2);
  await expect(report.locator("output")).toContainText("+6 min driving");
  await report.close();
});

test("short link opens the frozen data and native sharing uses the same URL", async ({ page }) => {
  await page.route("**/api/config", route => route.fulfill({ json: { tripSharing: { enabled: true } } }));
  const slug = "a".repeat(22);
  let data;
  await page.route("**/api/trips", route => {
    data = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: { slug } });
  });
  await runAreaSearch(page);
  await page.evaluate(() => { navigator.share = async payload => { window.shared = payload; }; });
  const url = await link(page);
  expect(url.endsWith("/report.html#" + slug)).toBe(true);
  expect(Object.keys(data)).toEqual(["report"]);
  await page.click("#sendReportButton");
  expect(await page.evaluate(() => window.shared.url)).toEqual(url);
  await page.route("**/api/trips/" + slug, route => route.fulfill({ json: { data } }));
  await page.route("https://tiles.openfreemap.org/**", route => route.abort());
  await page.goto(url);
  await expect(page.locator("article")).toHaveCount(5);
});

test("expired and damaged reports show a useful error", async ({ page }) => {
  await page.route("**/api/trips/*", route => route.fulfill({ status: 404, json: {} }));
  const { gzipSync } = require("node:zlib");
  const invalid = { mode: "area", title: "Invalid", start: [0, 0], radius: 1e100, stops: [] };
  const malformed = "v1." + gzipSync(JSON.stringify(invalid)).toString("base64url");
  for (const hash of ["a".repeat(22), "v1.invalid", malformed]) {
    await page.goto("/report.html#" + hash);
    await expect(page.locator("#status")).toContainText("Report unavailable");
    await expect(page.locator("#report")).toBeHidden();
  }
});

test("shared text is inert, and personal sighting locations stay private", async ({ page, browser }) => {
  const { stubApis, CENTER } = require("./fixtures");
  await stubApis(page);
  await page.route("**/api/config", route => route.fulfill({ json: { ebirdConfigured: true } }));
  const name = "Pond <b>south</b>";
  await page.route("**/api/ebird/species?**", route => route.fulfill({ json: {
    species: { comName: "Snowy Plover", speciesCode: "snoplo5" },
    observations: [
      { ...CENTER, locId: "L1", locName: name, obsDt: "2026-12-18", subId: "S12345" },
      { ...CENTER, locId: "L2", locName: "Private pin", locationPrivate: true, obsDt: "2026-12-17" }
    ]
  } }));
  await page.goto("/?bt=1&mode=species&origin=Test+Center&species=Snowy+Plover&radiusKm=25&run=1");
  await expect(page.locator(".sighting-card")).toHaveCount(2);
  const report = await reader(browser, await link(page));
  await expect(report.locator("article strong")).toHaveText(name);
  await expect(report.locator("article strong b")).toHaveCount(0);
  await expect(report.getByText("Private pin")).toHaveCount(0);
  await expect(report.getByText("Checklist")).toHaveAttribute("href", "https://ebird.org/checklist/S12345");
  await report.close();
});
