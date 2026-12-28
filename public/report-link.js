// A report is display data, never an uploaded HTML document or a saved trip.
// Keep the portable form in the fragment, out of HTTP requests and referrers.
(function (root) {
  "use strict";

  const MAX_TEXT = 256 * 1024;
  const MAX_LINK = 32000;
  const slug = /^[a-zA-Z0-9]{22}$/;

  async function bytes(stream, limit) {
    const reader = stream.getReader();
    const parts = [];
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new Error("Report too large");
      }
      parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }

  async function pack(report) {
    const source = new Blob([JSON.stringify(report)]);
    if (source.size > MAX_TEXT) throw new Error("Report too large");
    const compressed = await bytes(source.stream().pipeThrough(new CompressionStream("gzip")), 72000);
    let binary = "";
    for (const byte of compressed) binary += String.fromCharCode(byte);
    return "v1." + btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  }

  async function unpack(value) {
    if (typeof value !== "string" || value.length > 96004 || !/^v1\.[\w-]+$/.test(value)) {
      throw new Error("Invalid report");
    }
    const encoded = atob(value.slice(3).replaceAll("-", "+").replaceAll("_", "/"));
    const data = Uint8Array.from(encoded, c => c.charCodeAt(0));
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
    const text = await bytes(stream, MAX_TEXT);
    return JSON.parse(new TextDecoder().decode(text));
  }

  async function create(report, store, signal) {
    const packed = await pack(report);
    const url = new URL("/report.html", location.href);
    if (store) {
      try {
        const response = await fetch("/api/trips", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ report: packed }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(8000)])
        });
        if (response.ok) {
          const data = await response.json();
          if (typeof data.slug === "string" && slug.test(data.slug)) {
            url.hash = data.slug;
            return { url: url.href, stored: true };
          }
        }
      } catch {
        // The same frozen report can still travel in the URL.
      }
    }
    if (packed.length > MAX_LINK) throw new Error("Report too large");
    url.hash = packed;
    return { url: url.href, stored: false };
  }

  async function read(hash) {
    if (!slug.test(hash)) return unpack(hash);
    const response = await fetch("/api/trips/" + hash, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Report unavailable");
    return unpack((await response.json()).data?.report);
  }

  // A screen-scale overview of the saved drive. Quantize offsets from the
  // previous point so a long route does not dominate the portable URL.
  function path(coordinates) {
    if (coordinates.length < 2) return [];
    // Split at the biggest bend until each segment is within about a pixel
    // of the overview line. Even a winding route has a hard point budget.
    let west = Infinity, east = -Infinity, north = -Infinity, south = Infinity;
    for (const [lng, lat] of coordinates) {
      west = Math.min(west, lng);
      east = Math.max(east, lng);
      north = Math.max(north, lat);
      south = Math.min(south, lat);
    }
    const tolerance = Math.max(east - west, north - south) / 460;
    const last = coordinates.length - 1;
    const keep = [0, last];
    const pending = [[0, last]];
    while (pending.length && keep.length < 240) {
      const [a, b] = pending.pop();
      const [x, y] = coordinates[a];
      const dx = coordinates[b][0] - x, dy = coordinates[b][1] - y;
      const length2 = dx * dx + dy * dy;
      let max = tolerance, split = -1;
      for (let i = a + 1; i < b; i++) {
        const px = coordinates[i][0] - x, py = coordinates[i][1] - y;
        const t = length2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / length2)) : 0;
        const distance = Math.hypot(px - t * dx, py - t * dy);
        if (distance > max) {
          max = distance;
          split = i;
        }
      }
      if (split !== -1) {
        keep.push(split);
        pending.push([a, split], [split, b]);
      }
    }
    const deltas = [];
    let x = 0, y = 0;
    for (const i of keep.sort((a, b) => a - b)) {
      const [lng, lat] = coordinates[i];
      const nextX = Math.round(lng * 10000), nextY = Math.round(lat * 10000);
      if (!i || nextX !== x || nextY !== y) deltas.push(nextX - x, nextY - y);
      x = nextX;
      y = nextY;
    }
    return deltas;
  }

  root.BirdtripReportLink = { create, read, path };
})(window);
