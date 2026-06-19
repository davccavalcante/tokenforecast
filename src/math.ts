/**
 * Small, dependency-free numeric helpers shared across the forecasting surface.
 *
 * Nothing here is exported from the public package; these are internal primitives for the engine.
 * All functions are pure and total: empty inputs return a defined neutral value rather than NaN.
 *
 * @packageDocumentation
 */

/** Sum of an array, 0 for an empty array. */
export function sum(values: readonly number[]): number {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
}

/** Arithmetic mean, 0 for an empty array. */
export function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : sum(values) / values.length;
}

/** Population standard deviation, 0 for arrays shorter than 2. */
export function stddev(values: readonly number[]): number {
  if (values.length < 2) {
    return 0;
  }
  const m = mean(values);
  let acc = 0;
  for (const value of values) {
    const d = value - m;
    acc += d * d;
  }
  return Math.sqrt(acc / values.length);
}

/** Sorted copy, ascending. */
function sorted(values: readonly number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

/** The p-quantile (0..1) by linear interpolation, 0 for an empty array. */
export function quantile(values: readonly number[], p: number): number {
  if (values.length === 0) {
    return 0;
  }
  if (values.length === 1) {
    return values[0] as number;
  }
  const s = sorted(values);
  const idx = clamp(p, 0, 1) * (s.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const frac = idx - lo;
  return (s[lo] as number) * (1 - frac) + (s[hi] as number) * frac;
}

/** The median, 0 for an empty array. */
export function median(values: readonly number[]): number {
  return quantile(values, 0.5);
}

/**
 * The median absolute deviation, scaled to be a consistent estimator of the standard deviation
 * for normal data (factor 1.4826). Returns 0 for arrays shorter than 2.
 */
export function mad(values: readonly number[]): number {
  if (values.length < 2) {
    return 0;
  }
  const m = median(values);
  const deviations = values.map((value) => Math.abs(value - m));
  return 1.4826 * median(deviations);
}

/** Clamp a number into [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Round to a fixed number of decimal places (default 6), avoiding floating-point noise. */
export function round(value: number, places = 6): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/**
 * The inverse of the standard normal cumulative distribution (the z-score for a probability),
 * via the Acklam rational approximation. Accurate to roughly 1.15e-9 across (0, 1).
 */
export function inverseNormalCdf(p: number): number {
  if (p <= 0) {
    return Number.NEGATIVE_INFINITY;
  }
  if (p >= 1) {
    return Number.POSITIVE_INFINITY;
  }

  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2,
    -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1,
    -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      ((((((c[0] as number) * q + (c[1] as number)) * q + (c[2] as number)) * q +
        (c[3] as number)) *
        q +
        (c[4] as number)) *
        q +
        (c[5] as number)) /
      (((((d[0] as number) * q + (d[1] as number)) * q + (d[2] as number)) * q + (d[3] as number)) *
        q +
        1)
    );
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      (((((((a[0] as number) * r + (a[1] as number)) * r + (a[2] as number)) * r +
        (a[3] as number)) *
        r +
        (a[4] as number)) *
        r +
        (a[5] as number)) *
        q) /
      ((((((b[0] as number) * r + (b[1] as number)) * r + (b[2] as number)) * r +
        (b[3] as number)) *
        r +
        (b[4] as number)) *
        r +
        1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return (
    -(
      (((((c[0] as number) * q + (c[1] as number)) * q + (c[2] as number)) * q + (c[3] as number)) *
        q +
        (c[4] as number)) *
        q +
      (c[5] as number)
    ) /
    (((((d[0] as number) * q + (d[1] as number)) * q + (d[2] as number)) * q + (d[3] as number)) *
      q +
      1)
  );
}

/** The two-sided z multiplier for a confidence level, for example 1.6449 for level 0.9. */
export function zForLevel(level: number): number {
  const p = clamp(level, 0.5, 0.999999);
  return inverseNormalCdf(1 - (1 - p) / 2);
}
