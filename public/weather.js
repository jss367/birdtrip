(function exposeBirdtripWeather(root) {
  "use strict";

  const MAX_STOPS = 10;

  // Places to check: along the drive about every 30 km, plus the listed stops.
  function routePoints(route, stops) {
    const { samples } = root.BirdtripRanking.sampleRouteForCoverage(route.geometry.coordinates, {
      corridorRadiusKm: 1, queryRadiusKm: 16, maxSamples: 12
    });
    const miles = route.distanceMeters / 1609.344;
    return [
      ...samples.map(({ lat, lng, progress }, i) => ({
        lat, lng, kind: i === 0 ? "start" : i === samples.length - 1 ? "end" : "road", mile: Math.round(progress * miles)
      })),
      ...stopPoints(stops)
    ];
  }

  function areaPoints(center, stops) {
    return [{ lat: center.lat, lng: center.lng, kind: "center" }, ...stopPoints(stops)];
  }

  function stopPoints(stops) {
    return stops.slice(0, MAX_STOPS).map(({ lat, lng, name }) => ({ lat, lng, name, kind: "stop" }));
  }

  // "2026-12-31T16:00:00-08:00" carries the clock time where the alert applies.
  // Show that rather than converting to the reader's own time zone.
  function localTime(stamp) {
    const wall = new Date(`${stamp.slice(0, 19)}Z`);
    const [day, time] = [
      { weekday: "short", month: "short", day: "numeric" },
      { hour: "numeric", minute: "2-digit" }
    ].map((options) => wall.toLocaleString("en-US", { ...options, timeZone: "UTC" }));
    return `${day}, ${time.replace(":00", "")}`;
  }

  function when(alert, now = Date.now()) {
    const ends = localTime(alert.ends);
    return alert.starts && Date.parse(alert.starts) > now ? `${localTime(alert.starts)} to ${ends}` : `now until ${ends}`;
  }

  function where(alert, points) {
    const hit = alert.points.map((index) => points[index]).filter(Boolean);
    const has = (kind) => hit.some((point) => point.kind === kind);
    const parts = [];
    if (has("center")) parts.push("the search center");
    if (has("start")) parts.push("the start");
    const miles = hit.filter((point) => point.kind === "road").map((point) => point.mile);
    if (miles.length) {
      const [first, last] = [Math.min(...miles), Math.max(...miles)];
      parts.push(first === last ? `the road near mile ${first}` : `the road between miles ${first} and ${last}`);
    }
    if (has("end")) parts.push("the destination");
    const stops = hit.filter((point) => point.kind === "stop").map((point) => point.name);
    parts.push(...stops.slice(0, 2));
    if (stops.length > 2) parts.push(`${stops.length - 2} more ${stops.length === 3 ? "stop" : "stops"}`);
    return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] || "";
  }

  // The service's own page for the first place the alert covers.
  function forecastUrl(alert, points) {
    const point = points[alert.points[0]];
    return point
      ? `https://forecast.weather.gov/MapClick.php?lat=${point.lat.toFixed(3)}&lon=${point.lng.toFixed(3)}`
      : "https://www.weather.gov/";
  }

  root.BirdtripWeather = Object.freeze({ routePoints, areaPoints, when, where, forecastUrl });
}(globalThis));
