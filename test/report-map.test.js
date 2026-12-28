const test = require("node:test");
const assert = require("node:assert/strict");

test("area map uses the same scale east and north at the center latitude", async () => {
  const { layout } = await import("../lib/report-map.mjs");
  const center = { lat: 60, lng: 20 };
  const east = { lat: 60, lng: 20.2 };
  const north = { lat: 60.1, lng: 20 };
  const { circle, markers: [a, b], height } = layout({ center, pins: [east, north], radiusKm: 25, route: [] });
  assert.ok(Math.abs((a.x - circle.x) - (circle.y - b.y)) < 0.5);
  assert.ok(Math.abs((a.x - circle.x) / circle.r - 11.132 / 25) < 0.001);
  assert.ok(Math.abs(circle.r - (height - 80) / 2) < 0.001);
});

test("dense, coincident pins retain exact anchors and separate, in-frame labels", async () => {
  const { layout } = await import("../lib/report-map.mjs");
  const point = { lat: 32.7, lng: -117.2 };
  const route = [point, { lat: 32.7, lng: -117.1 }];
  const { markers, width, height } = layout({ route, pins: Array(22).fill(point) });
  for (const [i, m] of markers.entries()) {
    assert.ok(m.moved);
    assert.ok(Math.abs(m.x - 40) < 0.01);
    assert.equal(m.y, height / 2);
    assert.ok(m.badge.x >= 18 && m.badge.x <= width - 18);
    assert.ok(m.badge.y >= 18 && m.badge.y <= height - 18);
    for (const { badge } of markers.slice(0, i)) {
      assert.ok(Math.hypot(badge.x - m.badge.x, badge.y - m.badge.y) >= 35);
    }
  }
});

test("route geometry follows the short path across the date line", async () => {
  const { layout } = await import("../lib/report-map.mjs");
  const pins = [179, 180, -179].map(lng => ({ lat: 10, lng }));
  const { markers, route, width } = layout({ pins, route: pins });
  assert.ok(Math.abs(route[1].x - width / 2) < 0.001);
  assert.ok(markers[0].x < markers[2].x);
  assert.equal(markers[0].moved, false);
});
