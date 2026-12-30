// Active watches, warnings and advisories from the US National Weather Service.
const MAX_POINTS = 24;
const BATCH = 6;
const SEVERITY = ["Extreme", "Severe", "Moderate", "Minor"];

function severityRank(severity) {
  const rank = SEVERITY.indexOf(severity);
  return rank < 0 ? SEVERITY.length : rank;
}

// Returns each alert once with the indexes of the points it covers. Points
// outside the area the service covers are skipped; other failures are counted,
// so a gap is never mistaken for good weather.
async function weatherAlerts({ points, get, now = Date.now() }) {
  const byKey = new Map();
  let failed = 0;
  let covered = 0;
  const check = async (point, index) => {
    // The service rejects more than four decimals. Three is about 100 m.
    const place = `${Number(point.lat.toFixed(3))},${Number(point.lng.toFixed(3))}`;
    let data;
    try {
      data = await get(`https://api.weather.gov/alerts/active?point=${place}`);
    } catch (error) {
      if (![400, 404].includes(error.status)) failed += 1;
      return;
    }
    if (!Array.isArray(data?.features)) {
      failed += 1;
      return;
    }
    covered += 1;
    for (const { properties: alert } of data.features) {
      const ends = alert?.ends || alert?.expires;
      if (!alert?.event || alert.status !== "Actual" || alert.messageType === "Cancel" || !(Date.parse(ends) > now)) continue;
      const starts = alert.onset || alert.effective || null;
      // Neighboring zones often get separate copies of the same alert.
      const key = [alert.event, starts, ends].join("|");
      if (!byKey.has(key)) byKey.set(key, { event: alert.event, severity: alert.severity || "Unknown", starts, ends, points: [] });
      const { points: indexes } = byKey.get(key);
      if (!indexes.includes(index)) indexes.push(index);
    }
  };
  for (let i = 0; i < points.length; i += BATCH) {
    await Promise.all(points.slice(i, i + BATCH).map((point, offset) => check(point, i + offset)));
  }
  const alerts = [...byKey.values()].sort((a, b) => severityRank(a.severity) - severityRank(b.severity)
    || Date.parse(a.starts) - Date.parse(b.starts) || a.event.localeCompare(b.event));
  alerts.forEach((alert) => alert.points.sort((a, b) => a - b));
  return { alerts, covered, failed };
}

module.exports = { MAX_POINTS, weatherAlerts };
