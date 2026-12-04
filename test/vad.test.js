import test from "node:test";
import assert from "node:assert/strict";
import { createVad } from "../src/index.js";

const frame = (amp) => new Float32Array(4).fill(amp); // amp 0.1 → −20 dBFS
const LOUD = frame(0.9);
const events = () => { const log = []; return { log, onSpeechStart: () => log.push("start"), onSpeechEnd: () => log.push("end") }; };
const fast = { debounce: { startFrames: 1, endFrames: 1 } };

test("energy-only (no model): ambiguous frames count as speech", async () => {
  const e = events();
  const vad = createVad({ ...e, ...fast });
  await vad.push(frame(0.1));
  assert.deepEqual(e.log, ["start"]);
  assert.equal(vad.speaking, true);
});

test("model verdict decides ambiguous frames, at speechThreshold", async () => {
  const e = events();
  let p = 0.5;
  const vad = createVad({ ...e, ...fast, model: async () => p });
  await vad.push(frame(0.1));            // p = 0.5 → speech (inclusive)
  p = 0.49; await vad.push(frame(0.1));  // below → silence
  assert.deepEqual(e.log, ["start", "end"]);
  const strict = createVad({ ...events(), ...fast, model: () => 0.5, speechThreshold: 0.6 });
  await strict.push(frame(0.1));
  assert.equal(strict.speaking, false);
});

test("model verdicts calibrate the gate so later frames skip the model", async () => {
  let calls = 0;
  const vad = createVad({ ...fast, model: () => { calls++; return 0.3; },
    gate: { alpha: 1, warmupSamples: 0, probeRate: 0, random: () => 1 } });
  await vad.push(frame(0.01)); // −40 dBFS, onset → low −50 capped −45
  const before = calls;
  await vad.push(frame(0.001)); // −60 dBFS → silence, no model
  assert.equal(calls, before);
});

test("model errors fail open, are reported, and do not break the stream", async () => {
  const e = events(), errors = [];
  const vad = createVad({ ...e, ...fast, model: () => { throw new Error("boom"); }, onError: (x) => errors.push(x.message) });
  await vad.push(frame(0.1));
  assert.deepEqual(errors, ["boom"]);
  assert.deepEqual(e.log, ["start"]);
});

test("a model returning garbage is treated like a failure", async () => {
  const vad = createVad({ ...fast, model: () => NaN, onError: () => {} });
  await vad.push(frame(0.1));
  assert.equal(vad.speaking, true);
});

test("frames are processed strictly in arrival order", async () => {
  const order = [], gates = [];
  const model = (pcm) => new Promise((res) => gates.push(() => { order.push(pcm[0]); res(0.9); }));
  const vad = createVad({ ...fast, model });
  const a = vad.push(frame(0.1)), b = vad.push(frame(0.2));
  await Promise.resolve();
  assert.equal(gates.length, 1); // second frame waits for the first
  gates[0](); await a;
  await Promise.resolve(); await Promise.resolve();
  gates[1](); await b;
  assert.deepEqual(order.map((x) => +x.toFixed(1)), [0.1, 0.2]);
});

test("frames are copied, so the caller may reuse its buffer", async () => {
  let seen;
  const vad = createVad({ ...fast, model: (pcm) => { seen = pcm[0]; return 0.9; } });
  const buf = frame(0.1);
  const done = vad.push(buf);
  buf.fill(0.7);
  await done;
  assert.ok(Math.abs(seen - 0.1) < 1e-6);
});

test("maxPending drops frames instead of building an unbounded backlog", async () => {
  const resolvers = [];
  const vad = createVad({ ...fast, model: () => new Promise((r) => resolvers.push(r)), maxPending: 2 });
  const all = [vad.push(frame(0.1)), vad.push(frame(0.1)), vad.push(frame(0.1))];
  await Promise.resolve();
  resolvers[0](0.9);
  await all[0];
  resolvers[1](0.9);
  await Promise.all(all);
  assert.equal(resolvers.length, 2);
});

test("reset discards in-flight results and returns to silence", async () => {
  const e = events();
  let release;
  const vad = createVad({ ...e, ...fast, model: () => new Promise((r) => { release = () => r(0.9); }) });
  const p = vad.push(frame(0.1));
  await Promise.resolve();
  vad.reset();
  release(); await p;
  assert.deepEqual(e.log, []);
  assert.equal(vad.speaking, false);
});

test("a throwing callback is reported and the stream keeps going", async () => {
  const errors = []; let n = 0;
  const vad = createVad({ ...fast, onSpeechStart: () => { if (n++ === 0) throw new Error("cb"); },
    onError: (x) => errors.push(x.message) });
  await vad.push(frame(0.1));
  assert.deepEqual(errors, ["cb"]);
  await vad.push(frame(0.1)); // still alive
});

test("invalid options fail fast and name the option", () => {
  const bad = [[{ model: 1 }, TypeError, "model"], [{ onSpeechStart: "x" }, TypeError, "onSpeechStart"],
    [{ onSpeechEnd: 1 }, TypeError, "onSpeechEnd"], [{ onError: 1 }, TypeError, "onError"],
    [{ onError: null }, TypeError, "onError"], [{ speechThreshold: 2 }, RangeError, "speechThreshold"],
    [{ maxPending: 0 }, RangeError, "maxPending"], [{ maxPending: 1.5 }, RangeError, "maxPending"],
    [{ gate: { alpha: 0 } }, RangeError, "alpha"], [{ debounce: { startFrames: 0 } }, RangeError, "startFrames"]];
  for (const [o, err, name] of bad) assert.throws(() => createVad(o), { name: err.name, message: new RegExp(`^${name} must be`) });
});

test("model probabilities must lie in [0, 1]; the bounds themselves are valid", async () => {
  for (const [p, valid] of [[0, true], [1, true], [-0.01, false], [1.01, false], ["0.9", false], [undefined, false]]) {
    const errors = [];
    const vad = createVad({ ...fast, model: () => p, onError: (e) => errors.push(e) });
    await vad.push(frame(0.1));
    assert.equal(errors.length, valid ? 0 : 1, String(p));
    if (!valid) assert.match(errors[0].message, /^model must return a probability in \[0, 1\], got /);
  }
});

test("failed model on a probed silent frame stays silent; on an ambiguous frame fails open", async () => {
  const e = events();
  let fail = false;
  const vad = createVad({ ...e, ...fast, model: () => { if (fail) throw new Error("x"); return 0.3; }, onError: () => {},
    gate: { alpha: 1, warmupSamples: 0, probeRate: 1 } });
  await vad.push(frame(0.01)); // calibrates: low −45
  fail = true;
  await vad.push(frame(0.0001)); // −80 dBFS: silence, probed, model fails → stays silence
  assert.deepEqual(e.log, []);
  assert.equal(vad.speaking, false);
  await vad.push(frame(0.01)); // ambiguous, model fails → speech
  assert.deepEqual(e.log, ["start"]);
});

test("a missing callback is not an error", async () => {
  const errors = [];
  const vad = createVad({ ...fast, onSpeechEnd: undefined, onError: (x) => errors.push(x) });
  await vad.push(frame(0.1)); // start without onSpeechStart
  assert.deepEqual(errors, []);
});

test("a rejecting model after reset is discarded silently", async () => {
  const errors = [];
  let fail;
  const vad = createVad({ ...fast, model: () => new Promise((_, rej) => { fail = rej; }), onError: (x) => errors.push(x) });
  const p = vad.push(frame(0.1));
  await Promise.resolve();
  vad.reset();
  fail(new Error("late"));
  await p;
  assert.deepEqual(errors, []);
});

test("reset clears the gate and the debounce run", async () => {
  const vad = createVad({ model: () => 0.3, gate: { alpha: 1, warmupSamples: 0 }, debounce: { startFrames: 2 } });
  await vad.push(frame(0.1)); // 0.3 → not speech, calibrates the gate
  assert.notDeepEqual(vad.gate.thresholds, { low: -80, high: -5 });
  const loud = createVad({ debounce: { startFrames: 2 } });
  await loud.push(frame(0.1));
  loud.reset();
  await loud.push(frame(0.1));
  assert.equal(loud.speaking, false); // the run before reset no longer counts
  vad.reset();
  assert.deepEqual(vad.gate.thresholds, { low: -80, high: -5 });
});

test("finished frames free their queue slot", async () => {
  let calls = 0;
  const vad = createVad({ ...fast, model: () => { calls++; return 0.9; }, maxPending: 1 });
  await vad.push(frame(0.1));
  await vad.push(frame(0.1));
  assert.equal(calls, 2);
});

test("exposes the gate for introspection", () => {
  const vad = createVad();
  assert.deepEqual(vad.gate.thresholds, { low: -80, high: -5 });
  assert.ok(LOUD);
});
