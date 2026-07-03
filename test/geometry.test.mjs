import { test } from "node:test";
import assert from "node:assert/strict";
import { buildShapeVertices, rotatedBoxExtents, norm360 } from "../scripts/geometry.mjs";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("norm360 wraps into [0, 360)", () => {
  assert.equal(norm360(0), 0);
  assert.equal(norm360(360), 0);
  assert.equal(norm360(-90), 270);
  assert.equal(norm360(725), 5);
});

test("rotatedBoxExtents at rotation 0 matches plain box", () => {
  const e = rotatedBoxExtents({ x: 0, y: 0 }, { x: 100, y: 40 }, 0);
  assert.deepEqual(e, { cx: 50, cy: 20, hw: 50, hh: 20 });
});

test("rotatedBoxExtents at 90 degrees swaps axes", () => {
  const e = rotatedBoxExtents({ x: 0, y: 0 }, { x: 100, y: 40 }, Math.PI / 2);
  near(e.hw, 20);
  near(e.hh, 50);
});

test("rotated box corner lands on the drag cursor", () => {
  const o = { x: 10, y: 20 }, d = { x: 140, y: 90 };
  const rotation = Math.PI / 7;
  const p = { ...rotatedBoxExtents(o, d, rotation), rotation, mirror: false };
  const { verts, closed } = buildShapeVertices("rectangle", p);
  assert.equal(closed, true);
  const hits = (t) => verts.some((v) => Math.abs(v.x - t.x) < 1e-9 && Math.abs(v.y - t.y) < 1e-9);
  assert.ok(hits(d), "cursor corner");
  assert.ok(hits(o), "origin corner");
});

test("circle without gap is a closed ring of `segments` vertices", () => {
  const { verts, closed } = buildShapeVertices("circle", {
    cx: 0, cy: 0, r: 10, rotation: 0, mirror: false, segments: 24, gapStart: 0, gapSize: 0
  });
  assert.equal(closed, true);
  assert.equal(verts.length, 24);
});

test("circle with gap is an open arc including both endpoints", () => {
  const gapSize = Math.PI / 2;
  const { verts, closed } = buildShapeVertices("circle", {
    cx: 0, cy: 0, r: 10, rotation: 0, mirror: false, segments: 24, gapStart: 0, gapSize
  });
  assert.equal(closed, false);
  assert.equal(verts.length, 19); // 24 * (3/4) звеньев + 1
  for (const v of verts) near(Math.hypot(v.x, v.y), 10, 1e-9);
});
