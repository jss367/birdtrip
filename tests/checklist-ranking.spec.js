const { test, expect } = require("@playwright/test");
const { HOTSPOTS, recentFor } = require("./fixtures");
const { runAreaSearch, runRouteSearch, visibleOrder } = require("./helpers");

// Each park has one missing species. City Park Alpha ranks first without checklists.
const MISSING = ["City Park Alpha Species 1", "Harbor Park Species 1"];

async function chooseList(page) {
  const names = HOTSPOTS.flatMap((h) => recentFor(h.locId).map((obs) => obs.comName)).filter((name) => !MISSING.includes(name));
  await page.click("#manageLists");
  await page.fill("#newListName", "Big Year");
  await page.setInputFiles("#lifeListInput", {
    name: "birds.csv", mimeType: "text/csv", buffer: Buffer.from(["Common Name", ...names].join("\n"))
  });
  await expect(page.locator("#lifeListStatus")).toContainText("imported");
  await page.keyboard.press("Escape");
}

function sampled(page, reply) {
  return page.route("**/api/ebird/checklist-sample**", (route) => {
    const locId = new URL(route.request().url()).searchParams.get("locId");
    const reported = recentFor(locId).map((obs) => obs.speciesCode);
    return reply(route, locId, ["2026-12-01", "2026-12-02", "2026-12-03"].map((date) => ({
      date, species: locId === "L4" ? reported : reported.slice(1)
    })));
  });
}

for (const [mode, search] of [["Route", runRouteSearch], ["Area", runAreaSearch]]) {
  test(`${mode} ranks a stop by how often its missing species turn up on checklists`, async ({ page }) => {
    const asked = [];
    await search(page, { beforeSubmit: async () => {
      await chooseList(page);
      await sampled(page, (route, locId, visits) => { asked.push(locId); return route.fulfill({ json: { visits, partial: false } }); });
    } });
    const order = await visibleOrder(page);
    expect(order[0]).toBe("Harbor Park");
    // Stops with nothing missing are never sampled.
    expect(asked.sort()).toEqual(["L1", "L4"]);
    const card = page.locator(".stop-card", { hasText: "Harbor Park" });
    const other = page.locator(".stop-card", { hasText: "City Park Alpha" });
    await expect(card.locator(".stop-reason")).toContainText("Harbor Park Species 1 on 3 of 3 recent checklists");
    await expect(other.locator(".stop-reason")).not.toContainText("checklists");
    await other.locator(".stop-main").click();
    await expect(page.locator("#detailsContent")).toContainText("0 of 3 recent checklists");
    // The evidence is part of a saved trip.
    await page.fill("#tripName", "Saved");
    await page.click("#saveTripButton");
    await page.click("#loadTripButton");
    await expect(card.locator(".stop-reason")).toContainText("3 of 3 recent checklists");
    expect(await visibleOrder(page)).toEqual(order);
  });
}

async function personalValue(page, name) {
  const title = await page.locator(".stop-card", { hasText: name }).locator(".score-pill").getAttribute("title");
  return Number(title.match(/Personal value ([\d.]+)\/40/)[1]);
}

test("failed checklist lookups leave stops ranked on recent reports", async ({ page }) => {
  let reply = (route) => route.fulfill({ json: { visits: [], partial: false } });
  await runRouteSearch(page, { beforeSubmit: async () => {
    await chooseList(page);
    await sampled(page, (route, ...rest) => reply(route, ...rest));
  } });
  expect((await visibleOrder(page))[0]).toBe("City Park Alpha");
  const unsampled = await personalValue(page, "City Park Alpha");
  expect(unsampled).toBeGreaterThan(0);
  reply = (route) => route.fulfill({ status: 502, json: { error: "Checklist sample unavailable" } });
  await page.click('button[type="submit"]');
  await expect(page.locator("#warningMessage")).toContainText("Recent checklists could not be loaded for 2 of 2 stops");
  await expect(page.locator(".stop-card")).toHaveCount(5);
  expect(await personalValue(page, "City Park Alpha")).toBe(unsampled);
});

test("sampling stops when eBird refuses more requests", async ({ page }) => {
  const asked = [];
  await runRouteSearch(page, { maxStops: 8, beforeSubmit: async () => {
    await page.click("#manageLists");
    await page.fill("#newListName", "Nearly empty");
    await page.setInputFiles("#lifeListInput", { name: "birds.csv", mimeType: "text/csv", buffer: Buffer.from("Common Name\nRock Pigeon") });
    await expect(page.locator("#lifeListStatus")).toContainText("imported");
    await page.keyboard.press("Escape");
    await sampled(page, (route, locId) => { asked.push(locId); return route.fulfill({ json: { visits: [], partial: true, blocked: true } }); });
  } });
  expect(asked).toHaveLength(4);
  await expect(page.locator("#warningMessage")).toContainText("could not be loaded for 4 of 4 stops");
});
