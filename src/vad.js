import { createDebounce } from "./debounce.js";
import { createEnergyGate } from "./gate.js";
import { assertFunction, assertNumber, isProbability } from "./options.js";
import { rmsDbfs } from "./rms.js";

/**
 * @typedef {object} VadOptions
 * @property {(pcm: Float32Array) => number | Promise<number>} [model]  speech probability in [0, 1] for one frame;
 *   omit for energy-only detection (everything not silent counts as speech)
 * @property {() => void} [onSpeechStart]
 * @property {() => void} [onSpeechEnd]
 * @property {(error: unknown) => void} [onError=console.error]  model or callback failures (never thrown)
 * @property {number} [speechThreshold=0.5]  model probability at or above which a frame is speech
 * @property {number} [maxPending=64]        frames queued behind a slow model before new ones are dropped
 * @property {import("./gate.js").GateOptions} [gate]
 * @property {{startFrames?: number, endFrames?: number}} [debounce]
 */

/**
 * Drop-in two-stage VAD: energy gate → (only when needed) model → debounce → callbacks.
 * Frames are processed strictly in order; model failures fail open (ambiguous = speech).
 * @param {VadOptions} [options]
 */
export function createVad({
  model, onSpeechStart, onSpeechEnd, onError = console.error,
  speechThreshold = 0.5, maxPending = 64, gate: gateOptions, debounce: debounceOptions,
} = {}) {
  assertFunction("model", model, true);
  assertFunction("onSpeechStart", onSpeechStart, true);
  assertFunction("onSpeechEnd", onSpeechEnd, true);
  assertFunction("onError", onError);
  assertNumber("speechThreshold", speechThreshold, { min: 0, max: 1 });
  assertNumber("maxPending", maxPending, { min: 1, integer: true });

  const gate = createEnergyGate(gateOptions);
  const debounce = createDebounce(debounceOptions);
  const handlers = { start: onSpeechStart, end: onSpeechEnd };
  let chain = Promise.resolve();
  let pending = 0;
  let session = {}; // identity changes on reset so stale in-flight results can be recognised

  /** @param {(...a: any[]) => void} fn @param {...any} args */
  const safely = (fn, ...args) => { try { fn(...args); } catch (error) { report(error); } };
  /** @param {unknown} error */
  const report = (error) => { try { onError(error); } catch { /* a broken error handler must not break the stream */ } };

  /** @param {Float32Array} pcm */
  async function askModel(pcm) {
    const p = await /** @type {NonNullable<typeof model>} */ (model)(pcm);
    if (!isProbability(p)) throw new TypeError(`model must return a probability in [0, 1], got ${String(p)}`);
    return p;
  }

  /** Never rejects. @param {Float32Array} pcm @param {object} mySession */
  async function process(pcm, mySession) {
    const dbfs = rmsDbfs(pcm);
    const { zone, ask } = gate.classify(dbfs);
    let isSpeech = zone !== "silence"; // fail-open default: ambiguous counts as speech
    if (model && ask) {
      try {
        const p = await askModel(pcm);
        if (mySession !== session) return;
        gate.feedback(dbfs, p);
        isSpeech = p >= speechThreshold;
      } catch (error) {
        if (mySession !== session) return;
        report(error);
      }
    }
    const transition = debounce.push(isSpeech);
    if (transition && handlers[transition]) safely(handlers[transition]);
  }

  return {
    /**
     * Feed one PCM frame (floats in [-1, 1]). The buffer is copied; the promise settles once the frame is handled.
     * @param {ArrayLike<number>} frame
     * @returns {Promise<void>}
     */
    push(frame) {
      if (pending >= maxPending) return Promise.resolve();
      const pcm = Float32Array.from(frame);
      const mySession = session;
      pending++;
      const task = chain.then(() => process(pcm, mySession)).finally(() => { pending--; });
      chain = task;
      return task;
    },
    /** Back to silence with an uncalibrated gate; results of in-flight frames are discarded. */
    reset() { session = {}; gate.reset(); debounce.reset(); },
    get speaking() { return debounce.speaking; },
    gate,
  };
}
