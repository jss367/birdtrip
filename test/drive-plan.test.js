const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../public/drive-plan");
const { drivePlan, isMatrix } = globalThis.BirdtripDrivePlan;

// Places on a line, one minute per unit: start 0, end 10, and stops off to the side.
const at = [[0, 0], [2, 3], [3, 3], [8, 1], [10, 0]];
const matrix = at.map((a) => at.map((b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])));
const stop = (index, progress = at[index][0] / 10) => ({ index, progress, minutes: matrix[0][index] + matrix[index][4] - 10 });
const names = (plan) => plan.order.map(({ index }) => index);

test("nearby stops share a detour", () => {
  const plan = drivePlan(matrix, [stop(2), stop(1)]);
  assert.deepEqual(names(plan), [1, 2]);
  assert.equal(plan.minutes, 6);
  assert.equal(plan.combined, true);
  assert.equal(drivePlan(matrix, [stop(3), stop(2), stop(1)]).minutes, 6);
  assert.equal(drivePlan(matrix, [stop(1)]).minutes, stop(1).minutes);
});

test("a stop order that wastes driving is corrected", () => {
  assert.deepEqual(names(drivePlan(matrix, [stop(1, 0.9), stop(2, 0.5), stop(3, 0.1)])), [1, 2, 3]);
});

test("missing times fall back to adding single-stop detours", () => {
  const stops = [stop(2), stop(1)];
  const broken = matrix.map((row, from) => row.map((leg, to) => (from && to === 1 ? null : leg)));
  broken[0][1] = null;
  for (const plan of [drivePlan(null, stops), drivePlan(broken, stops)]) {
    assert.deepEqual(names(plan), [1, 2]);
    assert.equal(plan.minutes, 12);
    assert.equal(plan.combined, false);
  }
  assert.deepEqual(drivePlan(matrix, []), { order: [], minutes: 0, combined: false });
});

test("only complete square tables of drive times are accepted", () => {
  assert.equal(isMatrix(matrix, 5), true);
  assert.equal(isMatrix([[0, null], [1, 0]], 2), true);
  for (const bad of [null, matrix.slice(1), [[0, -1], [1, 0]], [[0, "1"], [1, 0]], [[0], [1, 0]]]) assert.equal(isMatrix(bad, bad?.length === 4 ? 5 : 2), false);
});
