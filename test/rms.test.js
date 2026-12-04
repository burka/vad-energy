import test from "node:test";
import assert from "node:assert/strict";
import { rmsDbfs } from "../src/index.js";

test("full-scale square is 0 dBFS", () => {
  assert.equal(rmsDbfs(new Float32Array([1, -1, 1, -1])), 0);
});

test("mixed samples use the true RMS", () => {
  assert.ok(Math.abs(rmsDbfs([0.3, 0.4]) - 20 * Math.log10(Math.sqrt(0.125))) < 1e-9);
  assert.ok(Math.abs(rmsDbfs([0.1, -0.1]) + 20) < 1e-9);
});

test("silence and empty input read as the -100 floor", () => {
  assert.equal(rmsDbfs(new Float32Array(8)), -100);
  assert.equal(rmsDbfs([]), -100);
});

test("non-finite samples read as the floor instead of poisoning callers", () => {
  assert.equal(rmsDbfs([NaN, 0.5]), -100);
  assert.equal(rmsDbfs([Infinity]), -100);
});
