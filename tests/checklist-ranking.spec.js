const { test, expect } = require("@playwright/test");
const { HOTSPOTS, recentFor } = require("./fixtures");
const { runAreaSearch, runRouteSearch, visibleOrder } = require("./helpers");

// Harbor Park is closer to the start, and each park has one missing species.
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
      date, species: locId === "L1" ? reported : reported.slice(1)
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
    expect(order[0]).toBe("City Park Alpha");
    // Stops with nothing missing are never sampled.
    expect(asked.sort()).toEqual(["L1", "L4"]);
    const card = page.locator(".stop-card", { hasText: "City Park Alpha" });
    await expect(card.locator(".stop-reason")).toContainText("City Park Alpha Species 1 on 3 of 3 recent checklists");
    await expect(page.locator(".stop-card", { hasText: "Harbor Park" }).locator(".stop-reason")).not.toContainText("checklists");
    await page.locator(".stop-card", { hasText: "Harbor Park" }).locator(".stop-main").click();
    await expect(page.locator("#detailsContent")).toContainText("0 of 3 recent checklists");
    // The evidence is part of a saved trip.
    await page.fill("#tripName", "Saved");
    await page.click("#saveTripButton");
    await page.click("#loadTripButton");
    await expect(card.locator(".stop-reason")).toContainText("3 of 3 recent checklists");
    expect(await visibleOrder(page)).toEqual(order);
  });
}

test("failed checklist lookups leave stops ranked on recent reports", async ({ page }) => {
  await runRouteSearch(page, { beforeSubmit: async () => {
    await chooseList(page);
    await sampled(page, (route) => route.fulfill({ status: 502, json: { error: "Checklist sample unavailable" } }));
  } });
  await expect(page.locator("body")).toContainText("Recent checklists could not be loaded for 2 of 2 stops");
  await expect(page.locator(".stop-card", { hasText: "City Park Alpha" }).locator(".stop-reason")).not.toContainText("of 3");
});
