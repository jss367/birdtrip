(function exposeBirdtripDrivePlan(root) {
  "use strict";

  // Puts stops in a sensible driving order and works out how much driving they
  // add to the direct trip. `matrix` holds minutes between every pair of points:
  // the start, each stop in report order, then the destination. Without usable
  // times it falls back to route order and the sum of single-stop detours.
  // Serialized into downloaded reports, so it can't use anything outside itself.
  function drivePlan(matrix, stops) {
    const order = stops.slice().sort((a, b) => a.progress - b.progress);
    const summed = { order, minutes: order.reduce((sum, stop) => sum + stop.minutes, 0), combined: false };
    if (!matrix || !order.length) return summed;
    const end = matrix.length - 1;
    const cost = (list) => {
      let from = 0;
      let total = 0;
      for (const to of [...list.map((stop) => stop.index), end]) {
        const leg = matrix[from]?.[to];
        if (!Number.isFinite(leg)) return Infinity;
        total += leg;
        from = to;
      }
      return total;
    };
    const direct = cost([]);
    let best = order;
    let shortest = cost(best);
    // Move one stop at a time to wherever it saves the most, until nothing helps.
    for (let improved = true; improved;) {
      improved = false;
      const current = best;
      for (let from = 0; from < current.length; from += 1) {
        const rest = current.filter((_, i) => i !== from);
        for (let to = 0; to <= rest.length; to += 1) {
          const candidate = [...rest.slice(0, to), current[from], ...rest.slice(to)];
          const minutes = cost(candidate);
          if (minutes < shortest - 0.05) {
            best = candidate;
            shortest = minutes;
            improved = true;
          }
        }
      }
    }
    if (!Number.isFinite(shortest) || !Number.isFinite(direct)) return summed;
    return { order: best, minutes: Math.max(0, shortest - direct), combined: true };
  }

  // Reports are frozen when they are made, so fetch the times once, up front.
  // Returns null when they can't be had; the report then says it adds detours.
  async function fetchMatrix(points, signal) {
    const query = new URLSearchParams(points.map((point) => ["point", `${point.lng},${point.lat}`]));
    const timeout = AbortSignal.timeout(8000);
    try {
      const response = await fetch(`/api/drive-times?${query}`, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout
      });
      const { minutes } = await response.json();
      return isMatrix(minutes, points.length) ? minutes : null;
    } catch {
      return null;
    }
  }

  function isMatrix(value, size) {
    return Array.isArray(value) && value.length === size && value.every((row) => (
      Array.isArray(row) && row.length === size
      && row.every((leg) => leg === null || (Number.isFinite(leg) && leg >= 0))
    ));
  }

  root.BirdtripDrivePlan = Object.freeze({ drivePlan, fetchMatrix, isMatrix });
}(globalThis));
