/** Loudness reported for silence, empty or non-finite input. */
export const FLOOR_DBFS = -100;

/**
 * RMS of PCM samples (floats in [-1, 1]) in dBFS, floored at {@link FLOOR_DBFS}.
 * Empty or non-finite input (0/0 → NaN) reads as the floor, so callers never see NaN/±Infinity.
 * @param {ArrayLike<number>} samples
 * @returns {number}
 */
export function rmsDbfs(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const db = 20 * Math.log10(Math.sqrt(sum / samples.length));
  return Number.isFinite(db) ? Math.max(FLOOR_DBFS, db) : FLOOR_DBFS;
}
