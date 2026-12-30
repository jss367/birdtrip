(function exposeFinder(root) {
  "use strict";

  const MINUTE = 60000;
  const DAY = 1440 * MINUTE;
  const { sunTimes } = root.BirdtripTiming;
  const { haversineKm } = root.BirdtripRanking;

  // Translate local wall times at the starting point, regardless of where
  // the viewer opens a shared link. Reject nonexistent spring-forward times.
  function tripWindow({ visitDate, leaveAfter, backBy, timeZone }, now = Date.now()) {
    const clock = new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    });
    const stamp = (at) => {
      const parts = Object.fromEntries(clock.formatToParts(at).map(({ type, value }) => [type, value]));
      return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
    };
    function instant(time) {
      const local = visitDate + "T" + time;
      const target = Date.parse(local + "Z");
      if (!Number.isFinite(target)) return NaN;
      let at = target;
      for (let i = 0; i < 3; i++) {
        const actual = stamp(at);
        if (actual === local) return at;
        at += target - Date.parse(actual + "Z");
      }
      return NaN;
    }
    const from = instant(leaveAfter);
    const end = instant(backBy);
    if (!Number.isFinite(from) || !Number.isFinite(end)) throw new Error("Choose a valid date and local times.");
    if (from >= end) throw new Error("Choose a return time after departure on the same day.");
    if (end <= now) throw new Error("This outing has passed. Choose a new date or later return time.");
    return { start: Math.max(from, Math.ceil(now / MINUTE) * MINUTE), end, today: stamp(now).slice(0, 10) };
  }

  // Hotspot names are the only sign eBird gives that a place can't be entered.
  function restrictedAccess(name) {
    return /\b(private|restricted|closed|no (public )?(access|entry|trespassing)|limited access|permit required|permission required|by appointment|members only|military base)\b/i.test(name || "");
  }

  function excluded(loc) {
    // Personal eBird pins aren't necessarily private land, but they aren't
    // public hotspots either. An unmarked hotspot still needs an access check.
    return loc.observations.some((obs) => obs.locationPrivate)
      || restrictedAccess(loc.name);
  }

  function timingRule(species, name) {
    if (/\b(plover|sandpiper|dunlin|sanderling|godwit|oystercatcher|curlew|willet|whimbrel|red knot|yellowlegs|turnstone|dowitcher|avocet)\b/i.test(species)) {
      if (/mud ?flat|estuar|tidal|river mouth|slough|lagoon|salt ?marsh/i.test(name)) return "flats";
      if (/beach|ocean|coast|shore|strand|jetty|\bSB\b/i.test(name)) return "beach";
      return "daylight";
    }
    if (/\b(owl|nightjar|poorwill|whip-poor-will|nighthawk)\b/i.test(species)
        && !/burrowing|snowy owl|hawk.owl/i.test(species)) return "night";
    if (/\b(hawk|eagle|vulture|falcon|kite|condor)\b/i.test(species)) return "midday";
    return "morning";
  }

  function tideAt(events, at) {
    const before = events?.filter((event) => event.at <= at).at(-1);
    const after = events?.find((event) => event.at > at);
    if (!before || !after || before.type === after.type) return null;
    const fraction = (at - before.at) / (after.at - before.at);
    return {
      before, after, falling: before.type === "H",
      low: before.type === "H" ? fraction : 1 - fraction
    };
  }

  // Pick a single viewing window for each alternative. All arithmetic is
  // elapsed time, including both legs and any daylight-saving transition.
  function schedule(loc, window) {
    const { out, home, rule, tides } = loc;
    if (![out, home].every((minutes) => Number.isFinite(minutes) && minutes >= 0)) {
      return { reason: "Drive time unavailable" };
    }
    const sun = sunTimes((window.start + window.end) / 2, loc.lat, loc.lng);
    const night = rule === "night";
    const sunrise = Math.ceil(sun.sunriseMs / MINUTE) * MINUTE;
    const sunset = Math.floor(sun.sunsetMs / MINUTE) * MINUTE;
    const earliest = window.start + out * MINUTE;
    const latest = window.end - home * MINUTE;
    if (latest - earliest < 20 * MINUTE) return { reason: "Too little time after driving" };
    if (sun.polar === (night ? "day" : "night")) return { reason: "No suitable light" };
    let spans = [[earliest, latest]];
    if (!sun.polar) {
      spans = night
        ? [[earliest, Math.min(latest, sunrise)], [Math.max(earliest, sunset), latest]]
        : [[Math.max(earliest, sunrise), Math.min(latest, sunset)]];
    }
    let best = null;
    for (const [start, end] of spans) {
      const duration = Math.min(end - start, 60 * MINUTE);
      if (duration < 20 * MINUTE) continue;
      for (let at = start; ; at = Math.min(at + 10 * MINUTE, end - duration)) {
        const mid = at + duration / 2;
        const tide = tideAt(tides?.events, mid);
        let fit = 0.5;
        let cue = "Daylight viewing";
        if (rule === "flats" && tide) {
          fit = tide.low;
          cue = "Lower tides can expose feeding flats";
        } else if (night) {
          fit = sun.polar ? 1 : Math.max(0, 1 - Math.min(Math.abs(mid - sunrise), Math.abs(mid - sunset)) / (240 * MINUTE));
          cue = "Darkness, favoring dawn or dusk";
        } else if (rule === "midday") {
          fit = Math.max(0, 1 - Math.abs(mid - sun.solarNoonMs) / (480 * MINUTE));
          cue = "Daylight, favoring midday";
        } else if (rule === "morning" && !sun.polar) {
          fit = 1 - (mid - sunrise) / (sunset - sunrise);
          cue = "Early daylight preferred";
        }
        const quality = fit + duration / (120 * MINUTE);
        if (!best || quality > best.quality) {
          best = { quality, cue, tide, arrive: at, leave: at + duration,
            depart: at - out * MINUTE, back: at + duration + home * MINUTE };
        }
        if (at + duration >= end) break;
      }
    }
    return best || { reason: night ? "No 20-minute night window" : "No 20-minute daylight window" };
  }

  // Rank evidence, never a probability. Keep the marginal value of a large
  // count small and shrink sparse checklist samples toward a neutral prior.
  function evidence(loc, today) {
    const age = Math.max(0, (Date.parse(today) - Date.parse(loc.latest.slice(0, 10))) / DAY);
    const freshness = Number.isFinite(age) ? 2 ** (-age / 5) : 0;
    const flock = Math.min(6, Math.log2(Math.max(1, loc.maxCount)));
    const visits = loc.sample?.visits || [];
    const hits = visits.filter((visit) => visit.found).length;
    const repeat = (hits + 1) / (visits.length + 2);
    return 40 * freshness + 3 * flock + 30 * repeat;
  }

  async function plan({ locations, center, species, params, drive, sample, tides, now }) {
    const window = tripWindow(params, now);
    const eligible = locations.filter((loc) => !excluded(loc));
    const pool = eligible.map((loc) => ({
      ...loc, distanceKm: haversineKm(center, loc), rule: timingRule(species, loc.name)
    }));
    const priority = (loc) => evidence(loc, window.today) - 12 * loc.distanceKm / params.radiusKm;
    pool.sort((a, b) => priority(b) - priority(a));
    // Keep a nearby option for tight time budgets, even for a common bird
    // with hundreds of reports. Bound routing and checklist traffic.
    const shortlist = pool.slice(0, 5);
    if (pool.length > 5) {
      const nearest = pool.reduce((a, b) => a.distanceKm < b.distanceKm ? a : b);
      if (!shortlist.includes(nearest)) shortlist[4] = nearest;
    }
    async function route(loc) {
      try {
        [loc.out, loc.home] = await Promise.all([drive(center, loc), drive(loc, center)]);
      } catch {
        loc.out = loc.home = null;
      }
      loc.visit = schedule(loc, window);
    }
    for (let i = 0; i < shortlist.length; i += 2) await Promise.all(shortlist.slice(i, i + 2).map(route));
    const score = (loc) => loc.visit.reason ? -Infinity
      : evidence(loc, window.today) + 12 * loc.visit.quality - (loc.out + loc.home) / 4;
    const byScore = (a, b) => score(b) - score(a) || priority(b) - priority(a);
    const possible = shortlist.sort(byScore).filter((loc) => !loc.visit.reason);
    await Promise.all(possible.map(async (loc, index) => {
      const tidal = ["flats", "beach"].includes(loc.rule);
      const [prediction, checks] = await Promise.all([
        tidal ? tides(loc).catch(() => null) : null,
        index < 3 && /^L\d+$/.test(loc.locId) ? sample(loc, window.today).catch(() => ({ partial: true, visits: [] })) : null
      ]);
      loc.sample = checks;
      loc.tides = prediction;
      loc.visit = schedule(loc, window);
    }));
    return {
      stops: shortlist.sort(byScore), excluded: locations.length - eligible.length,
      total: locations.length, distant: Date.parse(params.visitDate) - Date.parse(window.today) > 14 * DAY
    };
  }

  root.BirdtripFinder = Object.freeze({ tripWindow, excluded, restrictedAccess, timingRule, tideAt, schedule, evidence, plan });
}(globalThis));
