import test from "node:test";
import assert from "node:assert/strict";
import { createEnergyGate } from "../src/index.js";

const WARMUP = 10;
// alpha=1 makes each EMA jump straight to the sample → thresholds low −60, high −14.
const calibrated = (opts = {}) => {
  const g = createEnergyGate({ alpha: 1, random: () => 1, ...opts });
  for (let i = 0; i <= WARMUP; i++) { g.feedback(-50, 0.3); g.feedback(-20, 0.95); }
  return g;
};

test("starts wide open: everything is ambiguous and asks the model", () => {
  const g = createEnergyGate();
  for (const db of [-70, -40, -10]) assert.deepEqual(g.classify(db), { zone: "ambiguous", ask: true });
  assert.deepEqual(g.thresholds, { low: -80, high: -5 });
});

test("calibrates from model feedback, then skips the model", () => {
  const g = calibrated();
  assert.deepEqual(g.thresholds, { low: -60, high: -14 });
  assert.deepEqual(g.classify(-70), { zone: "silence", ask: false });
  assert.deepEqual(g.classify(-10), { zone: "speech", ask: false });
  assert.deepEqual(g.classify(-30), { zone: "ambiguous", ask: true });
});

test("threshold edges belong to ambiguous", () => {
  const g = calibrated();
  assert.equal(g.classify(-60).zone, "ambiguous");
  assert.equal(g.classify(-60.01).zone, "silence");
  assert.equal(g.classify(-14).zone, "ambiguous");
  assert.equal(g.classify(-13.99).zone, "speech");
});

test("low never rises above the ceiling", () => {
  const g = createEnergyGate({ alpha: 1, warmupSamples: 0 });
  g.feedback(-20, 0.3);
  assert.equal(g.thresholds.low, -45);
});

test("high never falls below low", () => {
  const g = createEnergyGate({ alpha: 1, warmupSamples: 0 });
  g.feedback(-90, 0.95); // confident speech at −90 → raw high −84, low stays −50
  assert.deepEqual(g.thresholds, { low: -50, high: -50 });
});

test("certain frames are probed strictly below probeRate", () => {
  const silenceAt = (r) => calibrated({ probeRate: 0.5, random: () => r }).classify(-90);
  assert.deepEqual(silenceAt(0.49), { zone: "silence", ask: true });
  assert.deepEqual(silenceAt(0.5), { zone: "silence", ask: false });
});

test("only probabilities inside the bands count and move thresholds", () => {
  for (const p of [0.2, 0.5, 0.85, 0.1, 0.6]) {
    const g = createEnergyGate({ alpha: 1 });
    for (let i = 0; i < 50; i++) g.feedback(-30, p);
    assert.deepEqual(g.thresholds, { low: -80, high: -5 }, `p=${p}`);
  }
});

test("each band feeds its own EMA", () => {
  const onset = createEnergyGate({ alpha: 1, warmupSamples: 0 });
  const confident = createEnergyGate({ alpha: 1, warmupSamples: 0 });
  onset.feedback(-70, 0.21);
  confident.feedback(-10, 0.86);
  assert.deepEqual(onset.thresholds, { low: -80, high: -19 });
  assert.deepEqual(confident.thresholds, { low: -50, high: -4 });
});

test("thresholds adapt only after warmupSamples in-band updates", () => {
  const g = createEnergyGate({ alpha: 1, warmupSamples: 3 });
  for (let i = 0; i < 3; i++) g.feedback(-30, 0.3);
  assert.deepEqual(g.thresholds, { low: -80, high: -5 });
  g.feedback(-30, 0.3);
  assert.deepEqual(g.thresholds, { low: -45, high: -19 });
});

test("EMA blends with the default alpha", () => {
  const g = createEnergyGate({ warmupSamples: 0 });
  g.feedback(-60, 0.3); // onset: 0.005·−60 + 0.995·−40 = −40.1
  assert.ok(Math.abs(g.thresholds.low - -50.1) < 1e-9);
});

test("garbage feedback is ignored and cannot poison the gate", () => {
  const g = createEnergyGate({ alpha: 1, warmupSamples: 0 });
  for (const [db, p] of [[NaN, 0.3], [-Infinity, 0.3], [Infinity, 0.95], [-30, NaN], [-30, -1], [-30, 2], [-30, undefined]]) {
    g.feedback(db, p);
    assert.deepEqual(g.thresholds, { low: -80, high: -5 }, `${db},${p}`);
  }
});

test("non-finite energy is ambiguous and asks the model", () => {
  const g = calibrated();
  for (const db of [NaN, Infinity, -Infinity]) assert.deepEqual(g.classify(db), { zone: "ambiguous", ask: true });
});

test("thresholds is a snapshot; gates are independent", () => {
  const a = calibrated(), b = createEnergyGate();
  a.thresholds.low = 123;
  assert.equal(a.thresholds.low, -60);
  assert.deepEqual(b.thresholds, { low: -80, high: -5 });
});

test("reset restores thresholds and warmup", () => {
  const g = calibrated();
  g.reset();
  assert.deepEqual(g.thresholds, { low: -80, high: -5 });
  g.feedback(-50, 0.3);
  assert.deepEqual(g.thresholds, { low: -80, high: -5 }); // warmup restarted
});

test("invalid options fail fast and name the option", () => {
  const bad = [
    [{ alpha: 0 }, "alpha"], [{ alpha: 1.5 }, "alpha"], [{ alpha: NaN }, "alpha"],
    [{ probeRate: -0.1 }, "probeRate"], [{ probeRate: 2 }, "probeRate"],
    [{ warmupSamples: -1 }, "warmupSamples"], [{ warmupSamples: 1.5 }, "warmupSamples"],
    [{ onsetAbove: -0.1 }, "onsetAbove"], [{ onsetBelow: 1.1 }, "onsetBelow"], [{ confidentAbove: 2 }, "confidentAbove"],
    [{ lowMarginDb: NaN }, "lowMarginDb"], [{ highMarginDb: "6" }, "highMarginDb"], [{ lowCeilingDbfs: Infinity }, "lowCeilingDbfs"],
    [{ initialLowDbfs: NaN }, "initialLowDbfs"], [{ initialHighDbfs: NaN }, "initialHighDbfs"],
    [{ initialOnsetDbfs: NaN }, "initialOnsetDbfs"], [{ initialConfidentDbfs: NaN }, "initialConfidentDbfs"],
  ];
  for (const [opts, name] of bad) assert.throws(() => createEnergyGate(opts), { name: "RangeError", message: new RegExp(`^${name} must be`) });
  for (const random of [null, 0.5]) assert.throws(() => createEnergyGate({ random }), { name: "TypeError", message: /^random must be a function/ });
});

test("error messages state the expected range", () => {
  assert.throws(() => createEnergyGate({ alpha: 0 }), { message: "alpha must be a finite number in (0, 1], got 0" });
  assert.throws(() => createEnergyGate({ warmupSamples: -1 }), { message: "warmupSamples must be an integer in [0, Infinity], got -1" });
  assert.throws(() => createEnergyGate({ lowMarginDb: NaN }), { message: "lowMarginDb must be a finite number, got NaN" });
});

test("feedback counts probabilities of exactly 1 and rejects out-of-range ones", () => {
  const g = createEnergyGate({ alpha: 1, warmupSamples: 0 });
  g.feedback(-30, 1.01);
  assert.deepEqual(g.thresholds, { low: -80, high: -5 });
  g.feedback(-30, 1);
  assert.deepEqual(g.thresholds, { low: -50, high: -24 });
});

test("starting values and bands are configurable", () => {
  const g = createEnergyGate({ initialLowDbfs: -70, initialHighDbfs: -10 });
  assert.deepEqual(g.thresholds, { low: -70, high: -10 });
  const o = createEnergyGate({ alpha: 1, warmupSamples: 0, onsetAbove: 0.6, onsetBelow: 0.7, confidentAbove: 0.9,
    initialOnsetDbfs: -90, initialConfidentDbfs: -50 });
  o.feedback(-30, 0.3); // outside the custom onset band → ignored
  assert.deepEqual(o.thresholds, { low: -80, high: -5 });
  o.feedback(-30, 0.65); // inside → emaOnset −30, emaConfident stays −50
  assert.deepEqual(o.thresholds, { low: -45, high: -44 });
  o.feedback(-20, 0.95);
  assert.deepEqual(o.thresholds, { low: -45, high: -14 });
});

test("margins and ceiling are configurable", () => {
  const g = createEnergyGate({ alpha: 1, warmupSamples: 0, lowMarginDb: 20, highMarginDb: 0, lowCeilingDbfs: -10 });
  g.feedback(-50, 0.3);
  g.feedback(-20, 0.95);
  assert.deepEqual(g.thresholds, { low: -70, high: -20 });
});
