import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

// World coordinates in Web Mercator, with the seam opposite the trip.
const radians = Math.PI / 180;
function world({ lat, lng }, reference) {
  const delta = lng - reference;
  const phi = Math.max(-85.051129, Math.min(85.051129, lat)) * radians;
  return {
    x: (lng + 180) / 360 - Math.round(delta / 360),
    y: (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2
  };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Keep each real location visible. Search outward from crowded locations,
// preferring the side away from neighboring points.
function placeLabels(pins, width, height) {
  const placed = [];
  for (const pin of pins) {
    const neighbors = pins.filter(other => other !== pin && distance(pin, other) < 36);
    const angle = Math.atan2(
      neighbors.reduce((sum, p) => sum + pin.y - p.y, 0),
      neighbors.reduce((sum, p) => sum + pin.x - p.x, 0)
    );
    for (let radius = neighbors.length ? 28 : 0; radius < width; radius += 12) {
      const steps = radius ? 24 : 1;
      for (let i = 0; i < steps; i++) {
        const theta = angle + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 2 * Math.PI / steps;
        const label = { x: pin.x + radius * Math.cos(theta), y: pin.y + radius * Math.sin(theta) };
        if (label.x < 18 || label.x > width - 18 || label.y < 18 || label.y > height - 18) continue;
        if (placed.some(p => distance(p, label) < 35)) continue;
        if (radius && pins.some(p => distance(p, label) < 22)) continue;
        pin.badge = label;
        pin.moved = radius > 0;
        placed.push(label);
        break;
      }
      if (pin.badge) break;
    }
  }
}

export function layout({ pins, route, center, radiusKm, portrait = false }) {
  const width = portrait ? 500 : 760;
  const height = portrait ? 660 : center ? 560 : 440;
  const pad = 40;
  const reference = center || pins[0] || route[0];
  if (!reference) return null;
  const toWorld = point => world(point, reference.lng);
  const points = [...pins, ...route].map(toWorld);
  const origin = toWorld(reference);
  const kmPerWorld = 40075.017 * Math.cos(Math.min(85.051129, Math.abs(reference.lat)) * radians);
  const radius = center && radiusKm > 0 ? radiusKm / kmPerWorld : 0;
  let left = origin.x - radius, right = origin.x + radius;
  let top = origin.y - radius, bottom = origin.y + radius;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  // One zoom for both axes, including horizontal, vertical and single-point trips.
  const scale = Math.min((width - 2 * pad) / (right - left),
    (height - 2 * pad) / (bottom - top), 2 ** 23);
  const x0 = (left + right) * scale / 2 - width / 2;
  const y0 = (top + bottom) * scale / 2 - height / 2;
  const project = point => {
    const { x, y } = toWorld(point);
    return { x: x * scale - x0, y: y * scale - y0 };
  };
  const markers = pins.map(pin => ({ ...pin, ...project(pin) }));
  placeLabels(markers, width, height);
  return {
    width, height, scale, x0, y0, markers, route: route.map(project),
    circle: radius ? { ...project(center), r: radius * scale } : null
  };
}

function tilesFor({ width, height, scale, x0, y0 }) {
  const z = Math.max(0, Math.min(14, Math.floor(Math.log2(scale / 256))));
  const count = 2 ** z;
  const size = scale / count;
  const tiles = [];
  for (let x = Math.floor(x0 / size); x * size < x0 + width; x++) {
    for (let y = Math.max(0, Math.floor(y0 / size)); y < count && y * size < y0 + height; y++) {
      tiles.push({ z, x: ((x % count) + count) % count, y, size,
        left: x * size - x0, top: y * size - y0 });
    }
  }
  return tiles;
}

const roads = {
  motorway: ["#d99642", 2.4], trunk: ["#e3ab63", 2], primary: ["#d5b080", 1.6],
  secondary: ["#c7bcae", 1.2], tertiary: ["#d3cbc1", 1], minor: ["#dad6ce", 0.8]
};

function drawTile(ctx, { size, left, top }, layers, labels) {
  ctx.save();
  ctx.beginPath();
  // Align adjacent clips to device pixels so the water has no hairline seams.
  const snap = n => Math.round(n * 2) / 2;
  ctx.rect(snap(left), snap(top), snap(left + size) - snap(left), snap(top + size) - snap(top));
  ctx.clip();
  for (const id of ["landcover", "park", "water", "waterway", "boundary", "transportation", "place"]) {
    const layer = layers[id];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      const props = feature.properties;
      const unit = size / feature.extent;
      if (id === "place") {
        const name = props["name:en"] || props.name;
        if (!name || feature.type !== 1) continue;
        const [point] = feature.loadGeometry()[0];
        labels.push({ name, city: props.class === "city", rank: Number(props.rank || 20), x: left + point.x * unit, y: top + point.y * unit });
        continue;
      }
      let color = "#d6e7ce", weight = 0;
      if (id === "transportation") {
        if (!Object.hasOwn(roads, props.class) || feature.type !== 2) continue;
        [color, weight] = roads[props.class];
      } else if (id === "boundary") {
        if (props.admin_level > 4 || props.maritime) continue;
        color = "#94819a";
        weight = 1.5;
      } else if (id === "waterway") {
        color = "#86bfdc";
        weight = 1.3;
      } else if (id === "water") {
        color = "#add9ed";
      } else if (id === "landcover" && !["wood", "grass", "wetland"].includes(props.class)) continue;

      ctx.beginPath();
      for (const line of feature.loadGeometry()) {
        line.forEach(({ x, y }, j) => {
          if (j === 0) ctx.moveTo(left + x * unit, top + y * unit);
          else ctx.lineTo(left + x * unit, top + y * unit);
        });
      }
      if (weight) {
        ctx.strokeStyle = color;
        ctx.lineWidth = weight;
        ctx.stroke();
      } else if (feature.type === 3) {
        ctx.fillStyle = color;
        ctx.fill("evenodd");
      }
    }
  }
  ctx.restore();
}

function drawNames(ctx, { width, height, markers }, labels) {
  const boxes = markers.flatMap(pin => [pin, pin.badge]).map(p => ({ ...p, half: 18 }));
  const seen = new Set();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#fff";
  ctx.fillStyle = "#384e5b";
  for (const { name, city, rank, x, y } of labels.sort((a, b) => a.rank - b.rank)) {
    if (seen.has(name)) continue;
    ctx.font = rank <= 5 ? "bold 16px sans-serif" : "13px sans-serif";
    const half = ctx.measureText(name).width / 2 + 6;
    // City labels often coincide exactly with the search center.
    const offsets = city && rank <= 5 ? [0, 32, -32, 52, -52] : [0];
    for (const offset of offsets) {
      const baseline = y + offset;
      if (x < half || x > width - half || baseline < 12 || baseline > height - 12) continue;
      if (boxes.some(b => Math.abs(b.x - x) < b.half + half && Math.abs(b.y - baseline) < 26)) continue;
      boxes.push({ x, y: baseline, half });
      seen.add(name);
      ctx.strokeText(name, x, baseline);
      ctx.fillText(name, x, baseline);
      break;
    }
  }
}

// One user-initiated snapshot, no pan/zoom cache. OpenFreeMap allows four
// concurrent requests per offline download (https://openfreemap.org/).
export async function basemap(map) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const get = async url => {
    const response = await fetch(url, { signal: controller.signal, referrerPolicy: "origin" });
    if (!response.ok) throw new Error("Map request failed");
    return response;
  };
  try {
    const source = await (await get("https://tiles.openfreemap.org/planet")).json();
    const template = source.tiles[0];
    if (!template.startsWith("https://tiles.openfreemap.org/")) throw new Error("Unknown tile source");
    const canvas = document.createElement("canvas");
    canvas.width = map.width * 2;
    canvas.height = map.height * 2;
    const ctx = canvas.getContext("2d");
    ctx.scale(2, 2);
    ctx.fillStyle = "#f7f5ef";
    ctx.fillRect(0, 0, map.width, map.height);
    const labels = [];
    const tiles = tilesFor(map);
    let bytes = 0;
    async function drawNext() {
      while (tiles.length) {
        const tile = tiles.shift();
        const url = template.replace("{z}", tile.z).replace("{x}", tile.x).replace("{y}", tile.y);
        const data = await (await get(url)).arrayBuffer();
        bytes += data.byteLength;
        if (bytes > 45000000) throw new Error("Map too large");
        const { layers } = new VectorTile(new PbfReader(data));
        if (!Object.keys(layers).length) throw new Error("Empty map tile");
        drawTile(ctx, tile, layers, labels);
      }
    }
    await Promise.all(Array.from({ length: 4 }, drawNext));
    drawNames(ctx, map, labels);
    return canvas.toDataURL("image/png");
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
