import { test } from "node:test";
import assert from "node:assert/strict";
import {
  unionIntervals, joinIntervals, subtractIntervals,
  clusterCollinear, planGroup, DEFAULT_PRIORITIES
} from "../scripts/merge.mjs";

const wall = (id, c, data = {}) => ({ id, c, move: 20, sight: 20, sound: 20, light: 20, ...data });
const invisible = { sight: 0, sound: 0, light: 0 };
const ethereal = { move: 0 };

test("unionIntervals merges overlapping, keeps touching apart", () => {
  assert.deepEqual(unionIntervals([[0, 10], [5, 20]]), [[0, 20]]);
  assert.deepEqual(unionIntervals([[0, 10], [10, 20]]), [[0, 10], [10, 20]]);
});

test("joinIntervals merges touching intervals", () => {
  assert.deepEqual(joinIntervals([[0, 10], [10, 20]]), [[0, 20]]);
  assert.deepEqual(joinIntervals([[0, 10], [15, 20]]), [[0, 10], [15, 20]]);
});

test("subtractIntervals cuts a hole into two segments", () => {
  assert.deepEqual(subtractIntervals([0, 100], [[40, 60]]), [[0, 40], [60, 100]]);
});

test("clusterCollinear groups by line", () => {
  const docs = [
    wall("a", [0, 0, 100, 0]),
    wall("b", [100, 0, 200, 0]),
    wall("c", [0, 50, 100, 80])
  ];
  const clusters = clusterCollinear(docs);
  assert.equal(clusters.length, 2);
  assert.deepEqual(clusters[0].map((d) => d.id).sort(), ["a", "b"]);
  assert.deepEqual(clusters[1].map((d) => d.id), ["c"]);
});

test("planGroup removes exact duplicate of the same kind", () => {
  const docs = [wall("keep", [0, 0, 100, 0]), wall("dup", [0, 0, 100, 0])];
  const p = planGroup(docs, {}, DEFAULT_PRIORITIES);
  assert.deepEqual(p.deleteIds, ["dup"]);
  assert.deepEqual(p.create, []);
  assert.deepEqual(p.conflicts, []);
});

test("planGroup cuts a door opening out of a lower-priority wall", () => {
  const docs = [wall("w", [0, 0, 100, 0]), wall("d", [40, 0, 60, 0], { door: 1 })];
  const p = planGroup(docs, {}, DEFAULT_PRIORITIES);
  assert.deepEqual(p.deleteIds, ["w"]);
  assert.equal(p.create.length, 2);
  const segs = p.create.map((c) => c.c).sort((a, b) => a[0] - b[0]);
  assert.deepEqual(segs, [[0, 0, 40, 0], [60, 0, 100, 0]]);
  assert.ok(p.create.every((c) => c.door === 0));
});

test("planGroup reports equal-priority overlap as a conflict and applies the choice", () => {
  const docs = [
    wall("i", [0, 0, 100, 0], invisible),
    wall("e", [0, 0, 100, 0], ethereal)
  ];
  const first = planGroup(docs, {}, DEFAULT_PRIORITIES);
  assert.deepEqual(first.deleteIds, []);
  assert.equal(first.conflicts.length, 1);

  const cf = first.conflicts[0];
  assert.equal(cf.key.split("~").length, 2);
  const ids = cf.options.map((o) => o.presetId).sort();
  assert.deepEqual(ids, ["ethereal", "invisible", "normal"]);

  const normal = cf.options.find((o) => o.presetId === "normal");
  const second = planGroup(docs, { [cf.key]: normal.key }, DEFAULT_PRIORITIES);
  assert.deepEqual(second.conflicts, []);
  assert.deepEqual(second.deleteIds.sort(), ["e", "i"]);
  assert.equal(second.create.length, 1);
  assert.deepEqual(second.create[0].c, [0, 0, 100, 0]);
  assert.equal(second.create[0].move, 20);
  assert.equal(second.create[0].sight, 20);
});
