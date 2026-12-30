// eBird's species feed carries just the latest observation per location.
// Sample independently of that positive report so misses count, too.
const DAY = 86400000;
const CHECKLIST_LIMIT = 4;
const NOAA = "https://api.tidesandcurrents.noaa.gov";

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
}

// eBird is refusing this token or asking for a pause, so more requests won't help.
function isBlocked(error) {
  return [401, 403, 429].includes(error?.status);
}

// Checklists name subspecies and other forms with codes of their own, so
// reportAs maps those codes to their species. With a speciesCode, each visit
// says whether that species was found. Without one, it lists every species.
async function checklistSample({ locId, speciesCode, back, today, get, reportAs = new Map() }) {
  const feed = await get(`https://api.ebird.org/v2/product/lists/${locId}?maxResults=30`);
  if (!Array.isArray(feed)) throw new Error("Checklist feed unavailable");
  // One visit per date also avoids treating copies of a shared checklist
  // as independent visits. The feed is ordered by submission, not visit.
  const dates = new Map();
  const firstDay = Date.parse(today) - (back - 1) * DAY;
  for (const row of feed) {
    const date = (row?.isoObsDate || row?.obsDt || "").slice(0, 10);
    if (row?.locId !== locId || !/^S\d+$/.test(row.subId) || !validDate(date)
        || date > today || Date.parse(date) < firstDay || dates.has(date)) continue;
    dates.set(date, row.subId);
  }
  const visits = [];
  let partial = false;
  let blocked = false;
  const groups = new Set();
  for (const date of [...dates.keys()].sort().reverse().slice(0, CHECKLIST_LIMIT)) {
    const id = dates.get(date);
    let list;
    try {
      list = await get(`https://api.ebird.org/v2/product/checklist/view/${id}`);
    } catch (error) {
      blocked = isBlocked(error);
      // Stop on upstream failure (including rate limiting). Missing evidence
      // must never become a negative observation.
      partial = true;
      break;
    }
    if (list?.locId !== locId || list.subId !== id || !Array.isArray(list.obs)
        || list.obs.some((obs) => !obs?.speciesCode)) {
      partial = true;
      continue;
    }
    if (list.allObsReported !== true || (list.groupId && groups.has(list.groupId))) continue;
    if (list.groupId) groups.add(list.groupId);
    const codeOf = (obs) => reportAs.get(obs.speciesCode) || obs.speciesCode;
    if (!speciesCode) {
      visits.push({ date, species: [...new Set(list.obs.map(codeOf))] });
      continue;
    }
    const matches = list.obs.filter((obs) => codeOf(obs) === speciesCode);
    // The species' own row, when present, already includes its subspecies.
    const match = matches.find((obs) => obs.speciesCode === speciesCode) || matches[0];
    const count = Number(match?.howManyStr ?? match?.howMany);
    // Return only the evidence needed for this species, never observer details.
    visits.push({ date, found: Boolean(match), count: count > 0 && Number.isFinite(count) ? count : null });
  }
  return { visits, partial, ...(blocked ? { blocked } : {}) };
}

async function tidePredictions({ point, date, get, distanceKm }) {
  const directory = await get(`${NOAA}/mdapi/prod/webapi/stations.json?type=tidepredictions`);
  if (!directory?.stations?.length) throw new Error("Station directory unavailable");
  let nearest = null;
  for (const station of directory.stations) {
    if (!Number.isFinite(station?.lng) || !Number.isFinite(station.lat) || !/^[A-Z0-9]+$/.test(station.id)) continue;
    const distance = distanceKm(point, station);
    if (distance <= 20 && (!nearest || distance < nearest.distanceKm)) {
      nearest = { id: station.id, name: station.name, distanceKm: distance };
    }
  }
  if (!nearest) return { station: null, events: [] };
  // Include adjacent days so that a visit around midnight still has a
  // bracketing high and low. UTC also avoids ambiguous fall-back hours.
  const stamp = (offset) => new Date(Date.parse(date) + offset * DAY).toISOString().slice(0, 10).replaceAll("-", "");
  const params = new URLSearchParams({
    station: nearest.id, begin_date: stamp(-1), end_date: stamp(1),
    product: "predictions", datum: "MLLW", units: "english", interval: "hilo",
    time_zone: "gmt", format: "json", application: "Birdtrip"
  });
  const data = await get(`${NOAA}/api/prod/datagetter?${params}`);
  if (!Array.isArray(data?.predictions)) throw new Error("Predictions unavailable");
  const events = data.predictions.map(({ t, type }) => ({
    at: Date.parse(t.replace(" ", "T") + "Z"), type
  })).filter(({ at, type }) => Number.isFinite(at) && ["H", "L"].includes(type));
  return { station: nearest, events };
}

module.exports = { validDate, isBlocked, checklistSample, tidePredictions };
