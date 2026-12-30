// Shared links can be authored by anyone. Render only text, numeric geometry
// and links to fixed services. Never load the planner or its local preferences.
const byId = id => document.getElementById(id);
const svg = byId("map");

function element(parent, tag, text) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}

function draw(parent, tag, attrs) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

function point(pair) {
  const [lat, lng] = pair;
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
    throw new Error("Invalid location");
  }
  return { lat, lng };
}

function routePoints(deltas = []) {
  if (!Array.isArray(deltas) || deltas.length > 480 || deltas.length % 2 || !deltas.every(Number.isSafeInteger)) throw new Error("Invalid route");
  const points = [];
  let x = 0, y = 0;
  for (let i = 0; i < deltas.length; i += 2) {
    x += deltas[i];
    y += deltas[i + 1];
    points.push(point([y / 10000, x / 10000]));
  }
  return points;
}

function renderMap(data) {
  const start = point(data.start);
  const route = data.mode === "route";
  const ends = route ? [{ ...start, label: "S" }, { ...point(data.end), label: "E" }] : [{ ...start, label: "C" }];
  const pins = ends.concat(data.stops.slice(0, 25).map((stop, i) => ({ ...point(stop.point), label: i + 1 })));
  const base = routePoints(data.path);
  const pinned = routePoints(data.pinnedPath);
  const map = window.BirdtripReportMap.layout({
    pins, route: base.concat(pinned), center: route ? null : start,
    portrait: route && Math.abs(ends[1].lat - start.lat) > Math.abs(ends[1].lng - start.lng),
    radiusKm: Number.isFinite(data.radius) ? data.radius : 0
  });
  svg.classList.toggle("portrait", map.height > map.width);
  svg.setAttribute("viewBox", `0 0 ${map.width} ${map.height}`);
  const background = draw(svg, "g", {});
  if (map.circle) {
    const { x, y, r } = map.circle;
    draw(svg, "circle", { cx: x, cy: y, r, fill: "none", stroke: "#2563eb", "stroke-width": 3, "stroke-dasharray": "8 6" });
  }
  const road = draw(svg, "polyline", { fill: "none", stroke: "#215abd", "stroke-width": 5, "stroke-linejoin": "round" });
  const paths = [map.route.slice(0, base.length), map.route.slice(base.length)]
    .map(points => points.map(p => p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" "));
  const markers = map.markers.map(pin => {
    const group = draw(svg, "g", {});
    const { x, y } = pin.badge || pin;
    if (pin.moved) {
      draw(group, "line", { x1: pin.x, y1: pin.y, x2: x, y2: y, stroke: "#104638", "stroke-width": 3 });
      draw(group, "circle", { cx: pin.x, cy: pin.y, r: 4, fill: "#104638" });
    }
    const stop = typeof pin.label === "number";
    draw(group, "circle", { cx: x, cy: y, r: 15, fill: stop ? "#12654f" : "#10201a", stroke: "white", "stroke-width": 3 });
    draw(group, "text", { x, y: y + 7 }).textContent = pin.label;
    if (stop) draw(group, "title", {}).textContent = data.stops[pin.label - 1].name;
    return group;
  }).slice(ends.length);

  window.BirdtripReportMap.basemap(map).then(href => {
    draw(background, "image", { href, width: map.width, height: map.height });
  }).catch(() => {
    document.querySelector("figcaption").textContent = "Background unavailable. The diagram shows stop locations.";
  });

  return (selected, original, combined) => {
    markers.forEach((group, i) => group.toggleAttribute("hidden", !selected.includes(i)));
    const usePinned = original && pinned.length;
    road.setAttribute("points", usePinned ? paths[1] : paths[0]);
    byId("legend").textContent = route
      ? `S is the start and E is the destination. The line shows the ${usePinned ? "pinned" : "direct"} drive. `
        + (usePinned ? "Times exclude traffic." : combined ? "Extra driving covers the whole trip through the selected stops. Times exclude traffic."
          : "Extra driving adds individual detours and may differ from a combined route.")
      : "C marks the search center. Numbers match the stops below.";
  };
}

function stopCard(stop, index, selectable) {
  const card = element(byId("stops"), "article");
  const label = element(card, "label");
  element(label, "b", index + 1);
  element(label, "strong", stop.name);
  const check = element(label, "input");
  check.type = "checkbox";
  check.hidden = !selectable;
  const stats = [];
  if (Number.isFinite(stop.score)) stats.push("Score " + stop.score);
  if (Number.isFinite(stop.count)) stats.push(stop.count + " species");
  if (Number.isFinite(stop.extra)) stats.push("+" + Math.round(stop.extra) + " min driving");
  if (stats.length) element(card, "small", stats.join(" · "));
  if (Number.isFinite(stop.visit)) element(card, "small", " · Suggested visit " + stop.visit + " min");
  if (stop.note) element(card, "p", stop.note);
  if (stop.targets?.length) element(card, "p", "Targets · " + stop.targets.join(", "));
  if (stop.unseen?.length) element(card, "p", "Missing from the sender’s list · " + stop.unseen.join(", "));
  for (const [heading, names] of [["Recent birds at this stop", stop.recent], ["Nearby notable birds", stop.nearby]]) {
    if (!names?.length) continue;
    const details = element(card, "details");
    element(details, "summary", heading);
    element(details, "p", names.join(", "));
  }
  const links = element(card, "div");
  links.className = "links";
  const { lat, lng } = point(stop.point);
  const directions = new URL("https://www.google.com/maps/dir/?api=1");
  directions.searchParams.set("destination", [lat, lng]);
  if (stop.approach) {
    const via = point(stop.approach);
    directions.searchParams.set("waypoints", [via.lat, via.lng]);
  }
  element(links, "a", "Directions").href = directions.href;
  if (/^L\d+$/.test(stop.hotspot)) element(links, "a", "Hotspot").href = "https://ebird.org/hotspot/" + stop.hotspot;
  if (/^S\d+$/.test(stop.checklist)) element(links, "a", "Checklist").href = "https://ebird.org/checklist/" + stop.checklist;
  return check;
}

function planDrive(data, selected) {
  const drive = window.BirdtripDrivePlan.drivePlan(data.matrix, selected.map(i => (
    { index: i + 1, progress: data.stops[i].order, minutes: data.stops[i].extra }
  )));
  return { ...drive, order: drive.order.map(stop => stop.index - 1) };
}

function updateDirections(data, selected, original, driveOrder) {
  // Preserve a hand-ordered itinerary, including out-of-rank pinned stops.
  const order = original && data.pins?.length ? data.pins : driveOrder;
  const points = [point(data.start)];
  for (const i of order) {
    const stop = data.stops[i];
    if (stop.approach) points.push(point(stop.approach));
    points.push(point(stop.point));
    if (stop.approach) points.push(point(stop.approach));
  }
  points.push(point(data.end));
  const url = new URL("https://map.project-osrm.org/");
  for (const p of points) url.searchParams.append("loc", [p.lat, p.lng]);
  const link = byId("directions");
  link.hidden = !selected.length;
  link.href = window.BirdtripNavigationExport.buildGoogleMapsUrl(points) || url.href;
  link.textContent = "Directions in drive order · " + order.map(i => i + 1).join(" → ");
}

function duration(value) {
  const n = Math.round(value);
  return n < 60 ? n + " min" : Math.floor(n / 60) + "h " + String(n % 60).padStart(2, "0") + "m";
}

function render(data) {
  if (!["route", "area", "species", "find"].includes(data?.mode)
    || typeof data.title !== "string" || !Array.isArray(data.stops) || data.stops.length > 1000
    || (data.radius != null && (!Number.isFinite(data.radius) || data.radius < 0 || data.radius > 50))
    || (data.pins != null && (!Array.isArray(data.pins) || new Set(data.pins).size !== data.pins.length
      || data.pins.some(i => !Number.isInteger(i) || i < 0 || i >= data.stops.length)))) {
    throw new Error("Invalid report");
  }
  const route = data.mode === "route";
  if (!window.BirdtripDrivePlan.isMatrix(data.matrix, data.stops.length + 2)) data.matrix = null;
  const selectable = (route || data.mode === "area") && data.stops.length > 0;
  document.title = data.title + " · Birdtrip";
  document.querySelector("h1").textContent = data.title;
  byId("meta").textContent = [data.date, data.days + " days of reports", data.pins?.length ? "Includes pinned stops" : ""].filter(Boolean).join(" · ");
  const updateMap = renderMap(data);
  const checks = data.stops.map((stop, i) => stopCard(stop, i, selectable));
  const minutes = byId("minutes");
  if (data.stops.some(stop => Number.isFinite(stop.visit))) {
    minutes.prepend(new Option("Suggested times", "plan"));
  }
  const initial = data.pins?.length ? data.pins : checks.map((_, i) => i);
  const count = byId("count");
  const budget = byId("budget");
  count.max = checks.length;
  byId("countLabel").hidden = checks.length < 2;
  byId("budgetLabel").hidden = !route;
  byId("hint").hidden = !selectable || checks.length < 2;
  const ranks = checks.map((_, i) => i).sort((a, b) => (data.stops[a].rank ?? a) - (data.stops[b].rank ?? b));
  function selectByRank() {
    const limit = Number.isFinite(budget.valueAsNumber) ? Math.max(0, budget.valueAsNumber) : Infinity;
    const chosen = [];
    for (const i of ranks) {
      checks[i].checked = chosen.length < count.valueAsNumber
        && (!route || limit === Infinity || Math.round(planDrive(data, [...chosen, i]).minutes) <= limit);
      if (checks[i].checked) chosen.push(i);
    }
  }
  function update(event) {
    if (event?.target === count || event?.target === budget) selectByRank();
    const selected = checks.flatMap((box, i) => box.checked ? [i] : []);
    if (!event || event.target.type === "checkbox") {
      count.value = selected.length;
      budget.value = "";
    }
    byId("limit").textContent = "Up to " + count.value + (count.value === "1" ? " stop" : " stops");
    const original = initial.length === selected.length && selected.every(i => initial.includes(i));
    const stats = [selected.length + (selected.length === 1 ? " stop" : " stops")];
    const birding = minutes.value === "plan"
      ? selected.reduce((sum, i) => sum + (data.stops[i].visit ?? 60), 0)
      : selected.length * Number(minutes.value);
    if (selectable) stats.push(duration(birding) + " birding");
    const drive = route ? planDrive(data, selected) : null;
    if (route) {
      updateDirections(data, selected, original, drive.order);
      const extra = original && Number.isFinite(data.pinnedDrive)
        ? data.pinnedDrive - data.drive
        : drive.minutes;
      stats.push("+" + Math.round(extra) + " min driving", "~" + duration(data.drive + extra + birding) + " total");
    }
    const totals = document.querySelector("output");
    totals.replaceChildren();
    for (const stat of stats) element(totals, "span", stat);
    checks.forEach(box => box.closest("article").classList.toggle("off", !box.checked));
    byId("toggle").textContent = selected.length === checks.length ? "Clear stops" : "Select all";
    updateMap(selected, original, drive?.combined);
    if (data.stops.length > 25) byId("legend").textContent += " The map shows the first 25 locations.";
  }
  function reset() {
    checks.forEach((box, i) => { box.checked = initial.includes(i); });
    minutes.value = minutes.firstElementChild.value === "plan" ? "plan" : "60";
    update();
  }
  byId("toggle").onclick = () => {
    const all = checks.every(box => box.checked);
    checks.forEach(box => { box.checked = !all; });
    update();
  };
  byId("reset").onclick = reset;
  byId("report").addEventListener("input", update);
  byId("controls").hidden = !selectable;
  reset();
  byId("status").hidden = true;
  byId("report").hidden = false;
}

window.addEventListener("hashchange", () => location.reload());
window.BirdtripReportLink.read(location.hash.slice(1)).then(render).catch(() => {
  byId("status").textContent = "Report unavailable. Check that you have the full link or ask the sender for a new one.";
});
