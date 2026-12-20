(function exposeFinderView(root) {
  "use strict";

  // Print, offline HTML and live cards use the same evidence and schedule.
  root.BirdtripFinderView = function finderView({ params, stops, species, directions, escape, selected, report }) {
    const { timeZone, visitDate, leaveAfter, backBy, origin, radiusKm, recentDays } = params;
    const { total = 0, excluded = 0 } = params.findSummary || {};
    const clock = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
    const time = (at) => clock.format(at);
    const date = new Date(visitDate + "T12:00:00Z").toLocaleDateString("en-US", {
      timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric"
    });
    const available = stops.filter((loc) => loc.visit?.arrive);
    const zone = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
      .formatToParts(new Date(visitDate + "T12:00:00Z")).find((part) => part.type === "timeZoneName")?.value;
    const summary = `${species} · ${date} · ${leaveAfter}–${backBy} ${zone || timeZone}`;
    const link = (url, label) => `<a href="${escape(url)}" target="_blank" rel="noreferrer">${escape(label)}</a>`;

    function checklistText(loc) {
      if (!loc.sample) return "Checklist frequency not sampled";
      const { visits, partial } = loc.sample;
      if (!visits.length) return partial ? "Checklist data unavailable" : "No complete checklists in the sample";
      const hits = visits.filter((v) => v.found);
      const peak = Math.max(0, ...hits.map((v) => v.count || 0));
      return `Reported on ${hits.length} of ${visits.length} complete ${visits.length === 1 ? "checklist" : "checklists"}`
        + (peak ? ` · Sample high ${peak}` : "") + (partial ? " · Partial sample" : "");
    }

    function checklistEvidence(loc) {
      const summary = escape(checklistText(loc));
      if (!loc.sample?.visits?.length) return `<p>${summary}</p>`;
      const rows = loc.sample.visits.map((visit) => {
        const result = !visit.found ? "Not reported" : visit.count
          ? `${visit.count} ${visit.count === 1 ? "bird" : "birds"}` : "Reported without a count";
        return `<li>${escape(visit.date)} · ${escape(result)}</li>`;
      }).join("");
      if (report) return `<p>${summary}</p><ul>${rows}</ul>`;
      return `<details><summary>${summary}</summary><ul>${rows}</ul></details>`;
    }

    function tideText(loc) {
      if (!["flats", "beach"].includes(loc.rule) || loc.visit.reason) return "";
      const tide = loc.visit.tide;
      const station = loc.tides?.station;
      if (!tide || !station) {
        return loc.tides?.station === null ? "No NOAA tide station within 20 km" : "Tide predictions unavailable";
      }
      const event = (e) => `${e.type === "H" ? "high" : "low"} ${time(e.at)}`;
      const stamp = visitDate.replaceAll("-", "");
      const url = "https://tidesandcurrents.noaa.gov/noaatidepredictions.html?" + new URLSearchParams({
        id: station.id, bdate: stamp, edate: stamp
      });
      return `${tide.falling ? "Falling" : "Rising"} tide at mid-visit · ${event(tide.before)} → ${event(tide.after)}
        · ${link(url, "NOAA " + station.name)} (${station.distanceKm.toFixed(1)} km away)`;
    }

    function card(loc, index) {
      const v = loc.visit;
      const latest = loc.observations.find((obs) => obs.obsDt === loc.latest);
      const count = latest?.howMany;
      const label = v.reason ? "Outside plan" : index === 0 ? "First choice" : "Alternative";
      const tide = tideText(loc);
      const heading = `${index + 1}. ${escape(loc.name)}`;
      const ebird = /^S\d+$/.test(latest?.subId)
        ? link(`https://ebird.org/checklist/${latest.subId}`, "Latest checklist") : "";
      const drive = Number.isFinite(loc.out) && Number.isFinite(loc.home)
        ? `${loc.out} min out · ${loc.home} min back` : "";
      return `<article class="finder-card report-stop${index === 0 && !v.reason ? " first-choice" : ""}${selected === loc.id ? " is-selected" : ""}" data-id="${escape(loc.id)}">
        <div class="finder-label">${label} · ${loc.distanceKm.toFixed(1)} km away</div>
        <h3>${report ? heading : `<button class="finder-map" type="button" title="Show on map">${heading}</button>`}</h3>
        ${v.reason ? `<strong class="finder-reason">${escape(v.reason)}</strong>` : `
          <div class="finder-times">
            <span>Leave <b>${time(v.depart)}</b></span>
            <span>Watch <b>${time(v.arrive)} – ${time(v.leave)}</b></span>
            <span>Back <b>${time(v.back)}</b></span>
          </div>
          <p>${escape(v.cue)}</p>`}
        <p>${drive}</p>
        ${tide ? `<p class="finder-tide">${tide}</p>` : ""}
        <div class="finder-evidence">
          <p><b>${count > 0 ? escape(count) + (count === 1 ? " bird" : " birds") : "Reported"}</b> · ${escape(loc.latest)}</p>
          ${v.reason ? "" : checklistEvidence(loc)}
        </div>
        <div class="finder-links">
          ${link(directions(loc), "Directions")} ${ebird}
          ${/^L\d+$/.test(loc.locId) ? link(`https://ebird.org/hotspot/${loc.locId}`, "Hotspot") : ""}
        </div>
      </article>`;
    }

    const empty = !total ? "No recent reports matched. Try a wider radius or a longer recent window."
      : !stops.length ? "All reports were at personal locations or sites with access restrictions. Try a wider radius."
        : "No verified round trip fits these choices. Check the drive details or expand your time window.";
    const from = `From ${origin} · ${radiusKm} km radius · Last ${recentDays} ${Number(recentDays) === 1 ? "day" : "days"}`;
    const comparison = `Compared ${stops.length} of ${total} ${total === 1 ? "location" : "locations"}.`
      + (excluded ? ` Skipped ${excluded} due to personal pins or access restrictions.` : "");
    const notes = `Birdtrip compares up to five places using recent counts, repeat sightings, driving time and viewing conditions.
      Up to three sites get a sample of recent complete checklists, one per day for up to four days.
      The sample shows past reports and cannot predict your odds. Times are estimates.
      Access warnings come from site names. Check hours, parking and public entry before leaving.`;
    const html = `
      ${report ? `<h1>${escape(species)} outing</h1><p>${escape(summary)}</p>` : ""}
      <div class="finder-context">
        <span>${escape(from)}</span>
        <span>${escape(comparison)}</span>
      </div>
      ${params.findSummary?.distant ? '<p class="finder-empty">These sightings are recent. Search again closer to your visit, especially if the season changes.</p>' : ""}
      ${available.length ? "" : `<p class="finder-empty">${empty}</p>`}
      ${stops.map(card).join("")}
      ${stops.length ? `<div class="finder-notes">${notes}</div>` : ""}`;
    return { html, summary };
  };
}(globalThis));
