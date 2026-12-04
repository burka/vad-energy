import { assertFunction, assertNumber, isProbability } from "./options.js";

/**
 * @typedef {object} GateOptions
 * @property {number} [alpha=0.005]          EMA weight in (0, 1]; time constant ≈ 1/alpha in-band model verdicts
 * @property {number} [probeRate=0.05]       share of certain frames still sent to the model, [0, 1]
 * @property {number} [lowMarginDb=10]       low = emaOnset − this
 * @property {number} [highMarginDb=6]       high = emaConfident + this
 * @property {number} [lowCeilingDbfs=-45]   low never rises above this
 * @property {number} [warmupSamples=10]     informative verdicts needed before thresholds adapt
 * @property {number} [onsetAbove=0.2]       speech probabilities in (onsetAbove, onsetBelow) calibrate `low`
 * @property {number} [onsetBelow=0.5]
 * @property {number} [confidentAbove=0.85]  probabilities above this calibrate `high`
 * @property {number} [initialOnsetDbfs=-40]     starting emaOnset
 * @property {number} [initialConfidentDbfs=-25] starting emaConfident
 * @property {number} [initialLowDbfs=-80]   starting low threshold (wide open)
 * @property {number} [initialHighDbfs=-5]   starting high threshold (wide open)
 * @property {() => number} [random=Math.random]  source of [0, 1) for probe sampling
 */

/**
 * Energy gate: zones frames by dBFS and self-calibrates from model verdicts.
 * @param {GateOptions} [options]
 */
export function createEnergyGate({
  alpha = 0.005, probeRate = 0.05, lowMarginDb = 10, highMarginDb = 6, lowCeilingDbfs = -45, warmupSamples = 10,
  onsetAbove = 0.2, onsetBelow = 0.5, confidentAbove = 0.85,
  initialOnsetDbfs = -40, initialConfidentDbfs = -25, initialLowDbfs = -80, initialHighDbfs = -5,
  random = Math.random,
} = {}) {
  assertNumber("alpha", alpha, { min: 0, max: 1, minExclusive: true });
  assertNumber("probeRate", probeRate, { min: 0, max: 1 });
  assertNumber("warmupSamples", warmupSamples, { min: 0, integer: true });
  assertNumber("onsetAbove", onsetAbove, { min: 0, max: 1 });
  assertNumber("onsetBelow", onsetBelow, { min: 0, max: 1 });
  assertNumber("confidentAbove", confidentAbove, { min: 0, max: 1 });
  for (const [name, v] of Object.entries({ lowMarginDb, highMarginDb, lowCeilingDbfs,
    initialOnsetDbfs, initialConfidentDbfs, initialLowDbfs, initialHighDbfs })) assertNumber(name, v);
  assertFunction("random", random);

  const initialState = () => ({
    emaOnset: initialOnsetDbfs, emaConfident: initialConfidentDbfs,
    low: initialLowDbfs, high: initialHighDbfs, informative: 0,
  });
  let state = initialState();

  /** @param {number} prev @param {number} x */
  const ema = (prev, x) => alpha * x + (1 - alpha) * prev;

  /** @param {number} dbfs @param {number} speechProb @returns {boolean} whether the verdict carried calibration signal */
  function track(dbfs, speechProb) {
    if (speechProb > onsetAbove && speechProb < onsetBelow) state.emaOnset = ema(state.emaOnset, dbfs);
    else if (speechProb > confidentAbove) state.emaConfident = ema(state.emaConfident, dbfs);
    else return false;
    return true;
  }

  function adaptThresholds() {
    state.low = Math.min(state.emaOnset - lowMarginDb, lowCeilingDbfs);
    state.high = Math.max(state.emaConfident + highMarginDb, state.low);
  }

  return {
    /**
     * @param {number} dbfs
     * @returns {{zone: "silence"|"ambiguous"|"speech", ask: boolean}} ask = run the model on this frame
     */
    classify(dbfs) {
      if (!Number.isFinite(dbfs)) return { zone: "ambiguous", ask: true };
      const zone = dbfs < state.low ? "silence" : dbfs > state.high ? "speech" : "ambiguous";
      return { zone, ask: zone === "ambiguous" || random() < probeRate };
    },
    /**
     * Report the model's speech probability (0..1) for a frame's energy. Invalid input is ignored.
     * @param {number} dbfs @param {number} speechProb
     */
    feedback(dbfs, speechProb) {
      if (!Number.isFinite(dbfs) || !isProbability(speechProb)) return;
      if (track(dbfs, speechProb) && ++state.informative > warmupSamples) adaptThresholds();
    },
    /** Snapshot of the current thresholds in dBFS. */
    get thresholds() { return { low: state.low, high: state.high }; },
    reset() { state = initialState(); },
  };
}
