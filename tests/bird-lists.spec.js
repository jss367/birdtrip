const { test, expect } = require("@playwright/test");
const { stubApis, HOTSPOTS, recentFor } = require("./fixtures");
const { runAreaSearch, runRouteSearch, visibleOrder, setSlider } = require("./helpers");

function file(rows) {
  return { name: "birds.csv", mimeType: "text/csv", buffer: Buffer.from(["Common Name", ...rows].join("\n")) };
}

async function addList(page, name, rows) {
  await page.click("#manageLists");
  await page.fill("#newListName", name);
  await page.setInputFiles("#lifeListInput", file(rows));
  await expect(page.locator("#lifeListStatus")).toContainText("imported");
  await page.keyboard.press("Escape");
  await expect(page.locator("#comparisonList option:checked")).toHaveText(name);
}

function allExcept(excludedId) {
  return HOTSPOTS.filter(h => h.locId !== excludedId).flatMap(h => recentFor(h.locId).map(o => o.comName));
}

test("migrate, add, rename, replace and remove independent lists on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await stubApis(page);
  await page.goto("/");
  await page.evaluate(() => {
    localStorage.setItem("routeBirdingPrefs", JSON.stringify({ lifeList: { species: ["Pigeon"] } }));
  });
  await page.reload();
  const choice = page.locator("#comparisonList");
  await expect(choice.locator("option:checked")).toHaveText("Life List");
  await addList(page, "Big Year", ["Gull", "Sparrow"]);
  const id = await choice.inputValue();
  await page.check("#missingOnly");
  await page.reload();
  await expect(choice).toHaveValue(id);
  await expect(page.locator("#missingOnly")).toBeChecked();
  await page.click("#manageLists");
  const rows = page.locator(".bird-list-row");
  await expect(rows).toHaveCount(2);
  expect(await page.locator("#settingsModal").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  page.once("dialog", d => d.accept("Photos <2026>"));
  await rows.last().getByText("Rename").click();
  await expect(rows.last()).toContainText("Photos <2026>");
  await rows.last().locator("input").setInputFiles(file([]));
  await expect(page.locator("#lifeListStatus")).toContainText("No bird");
  await expect(rows.last()).toContainText("2 species");
  await rows.last().locator("input").setInputFiles(file(["Warbler"]));
  await expect(rows.last()).toContainText("1 species");
  await rows.first().locator("input").setInputFiles(file(["Duck", "Finch"]));
  await expect(rows.first()).toContainText("2 species");
  await expect(choice).toHaveValue(id);
  page.once("dialog", d => d.accept());
  await rows.last().getByText("Delete").click();
  await page.keyboard.press("Escape");
  await expect(choice).toHaveValue("");
  await expect(page.locator("#missingOnlyField")).toBeHidden();
  await page.reload();
  await expect(choice.locator("option")).toHaveText(["None", "Life List"]);
  await expect(choice).toHaveValue("");
});

for (const [mode, search] of [["Route", runRouteSearch], ["Area", runAreaSearch]]) {
  test(mode + " filters on reports at the stop before limiting results and recovers from zero", async ({ page }) => {
    await search(page, { maxStops: 3 });
    await addList(page, "Big Year", allExcept("L5"));
    await expect(page.locator(".stop-card")).toHaveCount(3);
    await page.check("#missingOnly");
    await expect(page.locator(".stop-card")).toHaveCount(1);
    await expect(page.locator(".stop-name")).toHaveText("Near Pond");
    await expect(page.locator(".chip-lifer")).toHaveText("20 new for Big Year");
    await setSlider(page, "#balanceSlider", 0);
    expect(await visibleOrder(page)).toEqual(["Near Pond"]);
    await page.click('button[type="submit"]');
    await expect(page.locator(".stop-name")).toHaveText("Near Pond");
    await page.locator(".stop-main").click();
    await addList(page, "All birds", allExcept());
    await expect(page.locator("#resultsList")).toContainText("No stops with recent reports");
    await expect(page.locator("#detailsPanel")).toBeHidden();
    await expect(page.locator("#candidateCount")).toHaveText("0");
    await page.selectOption("#comparisonList", { label: "Big Year" });
    await expect(page.locator(".stop-name")).toHaveText("Near Pond");
    await page.selectOption("#comparisonList", "");
    await expect(page.locator(".stop-card")).toHaveCount(3);
    await expect(page.locator(".chip-lifer")).toHaveCount(0);
    expect(decodeURIComponent(page.url())).not.toMatch(/Big Year|All birds|missingOnly|activeId/);
  });
}

test("a saved trip can be filtered and restored without changing its order", async ({ page }) => {
  await runAreaSearch(page);
  const order = await visibleOrder(page);
  await page.fill("#tripName", "Saved area");
  await page.click("#saveTripButton");
  await addList(page, "Year", allExcept());
  await page.check("#missingOnly");
  await page.click("#loadTripButton");
  await expect(page.locator(".stop-card")).toHaveCount(0);
  await page.uncheck("#missingOnly");
  expect(await visibleOrder(page)).toEqual(order);
  await expect(page.locator("#balanceSlider")).toBeDisabled();
});

test("a name eBird has split counts as seen, and My lists explains it", async ({ page }) => {
  const reported = ["Prairie Willet", "Canada Jay", "Clark's Grebe"];
  await runAreaSearch(page, { beforeSubmit: () => page.route("**/api/ebird/hotspot-recent**", (route) => {
    const locId = new URL(route.request().url()).searchParams.get("locId");
    return route.fulfill({ json: recentFor(locId).slice(0, 3).map((obs, i) => ({ ...obs, comName: reported[i] })) });
  }) });
  await addList(page, "Year", ["Willet", "Gray Jay"]);
  await expect(page.locator(".chip-lifer").first()).toHaveText("1 new for Year");
  await page.locator(".stop-main").first().click();
  await expect(page.locator("#detailsContent .species-list").first()).toContainText("Clark's Grebe");
  await page.setViewportSize({ width: 375, height: 740 });
  await page.click("#manageLists");
  const note = page.locator(".split-names");
  await note.locator("summary").click();
  await expect(note.locator("summary")).toHaveText("1 name covers several species");
  await expect(note.locator("li")).toHaveText("Willet: Prairie Willet, Saltmarsh Willet");
  await expect(page.locator(".bird-list-row small")).toContainText("2 species");
  expect(await page.locator("#settingsModal").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.locator(".bird-list-row").screenshot({ path: test.info().outputPath("list.png") });
  await page.locator(".bird-list-row input").setInputFiles(file(["Prairie Willet", "Gray Jay"]));
  await expect(note).toHaveCount(0);
});
