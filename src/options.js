/** Fail-fast option validation shared by every factory. */

/**
 * @param {string} name
 * @param {number} value  (any runtime value is checked; non-numbers are rejected)
 * @param {{min?: number, max?: number, minExclusive?: boolean, integer?: boolean}} [rule]
 */
export function assertNumber(name, value, { min = -Infinity, max = Infinity, minExclusive = false, integer = false } = {}) {
  const ok = Number.isFinite(value) && (!integer || Number.isInteger(value))
    && (minExclusive ? value > min : value >= min) && value <= max;
  if (!ok) {
    const kind = integer ? "an integer" : "a finite number";
    const range = Number.isFinite(min) || Number.isFinite(max) ? ` in ${minExclusive ? "(" : "["}${min}, ${max}]` : "";
    throw new RangeError(`${name} must be ${kind}${range}, got ${String(value)}`);
  }
}

/** @param {string} name @param {unknown} value @param {boolean} [optional] */
export function assertFunction(name, value, optional = false) {
  if (typeof value !== "function" && !(optional && value == null)) {
    throw new TypeError(`${name} must be a function, got ${String(value)}`);
  }
}

/** @param {unknown} p @returns {p is number} true for a number in [0, 1] (a speech probability) */
export const isProbability = (p) => typeof p === "number" && p >= 0 && p <= 1;
