import { assertNumber } from "./options.js";

/**
 * Debounces per-frame speech booleans into start/end transitions.
 * Frames = duration / frame length, e.g. 120 ms at 60 ms frames = 2.
 * @param {{startFrames?: number, endFrames?: number}} [options]
 *   startFrames: consecutive speech frames to start (default 2); endFrames: silence frames to end (default 8)
 */
export function createDebounce({ startFrames = 2, endFrames = 8 } = {}) {
  assertNumber("startFrames", startFrames, { min: 1, integer: true });
  assertNumber("endFrames", endFrames, { min: 1, integer: true });
  let speaking = false;
  let run = 0;
  return {
    /** @param {unknown} isSpeech @returns {"start"|"end"|null} */
    push(isSpeech) {
      run = Boolean(isSpeech) === speaking ? 0 : run + 1;
      if (run < (speaking ? endFrames : startFrames)) return null;
      speaking = !speaking;
      run = 0;
      return speaking ? "start" : "end";
    },
    get speaking() { return speaking; },
    reset() { speaking = false; run = 0; },
  };
}
