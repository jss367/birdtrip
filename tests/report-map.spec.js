const { test, expect } = require("@playwright/test");
const fs = require("node:fs/promises");
const { runAreaSearch, runRouteSearch } = require("./helpers");

// A water polygon covering the whole tile. Use real vector decoding and
// canvas rendering without contacting a live tile service in CI.
async function waterTile() {
  const { PbfWriter } = await import("pbf");
  const tile = new PbfWriter();
  tile.writeMessage(3, (_, layer) => {
    layer.writeVarintField(15, 2);
    layer.writeStringField(1, "water");
    layer.writeMessage(2, (_, feature) => {
      feature.writeVarintField(3, 3);
      feature.writePackedVarint(4, [9, 0, 0, 26, 8192, 0, 0, 8192, 8191, 0, 15]);
    });
  });
  return Buffer.from(tile.finish());
}

async function download(page) {
  const pending = page.waitForEvent("download");
  await page.click("#downloadReportButton");
  return fs.readFile(await (await pending).path(), "utf8");
}

async function stubMap(page) {
  const tile = await waterTile();
  const host = "https://tiles.openfreemap.org";
  let calls = 0;
  await page.route(host + "/**", route => {
    calls++;
    return route.request().url() === host + "/planet"
      ? route.fulfill({ json: { tiles: [host + "/test/{z}/{x}/{y}.pbf"] } })
      : route.fulfill({ body: tile });
  });
  return () => calls;
}

test("area download embeds the basemap and works without any network", async ({ page }) => {
  const requestCount = await stubMap(page);
  await runAreaSearch(page);
  expect(requestCount()).toBe(0);
  const html = await download(page);
  expect(requestCount()).toBeGreaterThan(1);
  expect(requestCount()).toBeLessThanOrEqual(17);
  await page.context().setOffline(true);
  const saved = await page.context().newPage();
  const requests = [];
  saved.on("request", request => requests.push(request.url()));
  await saved.setContent(html);
  await expect(saved.locator("circle.report-map-radius")).toBeVisible();
  await expect(saved.locator(".report-map-stop")).toHaveCount(5);
  await expect(saved.locator(".map-credit")).toContainText("OpenStreetMap contributors");
  const pixel = await saved.locator(".report-map image").evaluate(async el => {
    const img = new Image();
    img.src = el.getAttribute("href");
    await img.decode();
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(5, 5, 1, 1).data];
  });
  expect(pixel).toEqual([173, 217, 237, 255]);
  expect(requests).toEqual([]);
});

test("a tile failure preserves the route, endpoints, and stop diagram", async ({ page }) => {
  await runRouteSearch(page);
  await page.route("https://tiles.openfreemap.org/**", route => route.abort());
  const html = await download(page);
  await page.setContent(html);
  await expect(page.locator(".report-map image")).toHaveCount(0);
  await expect(page.locator(".report-map-route")).toHaveCount(1);
  await expect(page.locator(".report-map-endpoint")).toHaveCount(2);
  await expect(page.locator(".report-map-stop")).toHaveCount(5);
  await expect(page.locator(".map-credit")).toContainText("background map is unavailable");
});

test("Birdtrip print keeps the embedded map through beforeprint", async ({ page }) => {
  await stubMap(page);
  await runRouteSearch(page);
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event("beforeprint"));
      const image = document.querySelector("#report .report-map image");
      document.body.dataset.printedMap = String(image?.getAttribute("href").startsWith("data:image/png"));
    };
  });
  await page.click("#printButton");
  await expect(page.locator("body")).toHaveAttribute("data-printed-map", "true");
});
