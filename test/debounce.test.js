import test from "node:test";
import assert from "node:assert/strict";
import { createDebounce } from "../src/index.js";

const feed = (d, frames) => frames.map((f) => d.push(f));

test("2 speech frames start, 8 silence frames end; blips are ignored", () => {
  const d = createDebounce();
  assert.deepEqual(feed(d, [true, false, true, true]), [null, null, null, "start"]);
  assert.equal(d.speaking, true);
  assert.deepEqual(feed(d, Array(7).fill(false)), Array(7).fill(null));
  assert.equal(d.push(true), null); // interruption resets the silence run
  assert.deepEqual(feed(d, Array(7).fill(false)), Array(7).fill(null));
  assert.equal(d.push(false), "end");
  assert.equal(d.speaking, false);
});

test("custom frame counts and a full start→end→start cycle", () => {
  const d = createDebounce({ startFrames: 1, endFrames: 2 });
  assert.deepEqual(feed(d, [true, false, false, true, true]), ["start", null, "end", "start", null]);
});

test("truthy and falsy inputs are coerced", () => {
  const d = createDebounce({ startFrames: 1, endFrames: 1 });
  assert.equal(d.push(1), "start");
  assert.equal(d.push(0), "end");
  assert.equal(d.push(undefined), null);
});

test("reset returns to silence; instances are independent", () => {
  const a = createDebounce({ startFrames: 1 }), b = createDebounce({ startFrames: 1 });
  a.push(true);
  a.reset();
  assert.equal(a.speaking, false);
  assert.equal(b.push(true), "start");
});

test("invalid frame counts fail fast", () => {
  for (const [o, name] of [[{ startFrames: 0 }, "startFrames"], [{ endFrames: -1 }, "endFrames"], [{ startFrames: 1.5 }, "startFrames"],
    [{ endFrames: 1.5 }, "endFrames"], [{ endFrames: NaN }, "endFrames"], [{ startFrames: "2" }, "startFrames"]]) {
    assert.throws(() => createDebounce(o), { name: "RangeError", message: new RegExp(`^${name} must be an integer`) });
  }
});

test("reset also forgets a partial run", () => {
  const d = createDebounce({ startFrames: 2 });
  d.push(true);
  d.reset();
  assert.equal(d.push(true), null);
});
