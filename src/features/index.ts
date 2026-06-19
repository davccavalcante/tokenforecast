/**
 * Feature engineering: turn a raw series into the signals a forecast needs.
 *
 * This is component two of Token Forecast. It extracts an additive trend/seasonal/residual
 * decomposition, a learned multiplicative seasonal profile (hour of day, day of week), and a robust
 * anomaly score per bucket. All three are explainable: no opaque model, just classical, auditable
 * statistics over the series the caller supplied.
 *
 * @packageDocumentation
 */

import { seriesValues } from '../ingest/index.js';
import { clamp, mad, mean, median, round, stddev } from '../math.js';
import { dayOfWeekUtc, hourOfDayUtc } from '../time.js';
import type { AnomalyPoint, CostSeries, Decomposition, Metric, SeasonalProfile } from '../types.js';

/** Centered moving average of `window`; endpoints shrink the window to what is available. */
function centeredMovingAverage(values: readonly number[], window: number): number[] {
  const n = values.length;
  const half = Math.floor(window / 2);
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const lo = Math.max(0, i - half);
    const hi = Math.min(n - 1, i + half);
    out.push(mean(values.slice(lo, hi + 1)));
  }
  return out;
}

/**
 * Additively decomposes a series into trend, seasonal, and residual components.
 *
 * `season` is the seasonal period in buckets (7 for daily, 24 for hourly); pass 0 or 1 to skip
 * seasonality, which yields a zero seasonal component. The seasonal component is centered to sum to
 * zero across one period so it adds no bias to the trend.
 */
export function decompose(series: CostSeries, season = 0, metric: Metric = 'cost'): Decomposition {
  const values = seriesValues(series, metric);
  const n = values.length;
  const useSeason = season >= 2 && n >= season;

  const trend = centeredMovingAverage(values, useSeason ? season : Math.max(1, Math.min(n, 3)));

  const seasonal = new Array<number>(n).fill(0);
  if (useSeason) {
    const detrended = values.map((value, i) => value - (trend[i] as number));
    const slotMeans = new Array<number>(season).fill(0);
    const slotCounts = new Array<number>(season).fill(0);
    for (let i = 0; i < n; i += 1) {
      const slot = i % season;
      slotMeans[slot] = (slotMeans[slot] as number) + (detrended[i] as number);
      slotCounts[slot] = (slotCounts[slot] as number) + 1;
    }
    for (let s = 0; s < season; s += 1) {
      const count = slotCounts[s] as number;
      slotMeans[s] = count > 0 ? (slotMeans[s] as number) / count : 0;
    }
    const slotAverage = mean(slotMeans);
    for (let s = 0; s < season; s += 1) {
      slotMeans[s] = (slotMeans[s] as number) - slotAverage;
    }
    for (let i = 0; i < n; i += 1) {
      seasonal[i] = slotMeans[i % season] as number;
    }
  }

  const residual = values.map((value, i) => value - (trend[i] as number) - (seasonal[i] as number));

  return {
    trend: trend.map((value) => round(value)),
    seasonal: seasonal.map((value) => round(value)),
    residual: residual.map((value) => round(value)),
  };
}

/** Multiplicative seasonal indices for a slot grouping, centered so the average index is 1. */
function profileFor(
  values: readonly number[],
  ats: readonly number[],
  slots: number,
  slotOf: (at: number) => number,
): number[] {
  const overall = mean(values);
  if (overall <= 0) {
    return new Array<number>(slots).fill(1);
  }
  const sums = new Array<number>(slots).fill(0);
  const counts = new Array<number>(slots).fill(0);
  for (let i = 0; i < values.length; i += 1) {
    const slot = slotOf(ats[i] as number);
    sums[slot] = (sums[slot] as number) + (values[i] as number);
    counts[slot] = (counts[slot] as number) + 1;
  }
  const index: number[] = [];
  for (let s = 0; s < slots; s += 1) {
    const count = counts[s] as number;
    const avg = count > 0 ? (sums[s] as number) / count : overall;
    index.push(round(clamp(avg / overall, 0, 1e6)));
  }
  return index;
}

/**
 * Learns a multiplicative seasonal profile from a series.
 *
 * For hourly series it returns a 24-length hour-of-day profile and a 7-length day-of-week profile;
 * for daily and weekly series, only the day-of-week profile. An index of 1 means an average bucket,
 * 1.5 means 50 percent above average for that slot.
 */
export function seasonalProfile(series: CostSeries, metric: Metric = 'cost'): SeasonalProfile {
  const values = seriesValues(series, metric);
  const ats = series.points.map((point) => point.at);
  const dayOfWeek = profileFor(values, ats, 7, dayOfWeekUtc);
  if (series.granularity === 'hour') {
    return { hourOfDay: profileFor(values, ats, 24, hourOfDayUtc), dayOfWeek };
  }
  return { dayOfWeek };
}

/** Options for {@link anomalies}. */
export interface AnomalyOptions {
  /** Robust z-score above which a bucket is flagged; defaults to 3.5. */
  readonly threshold?: number;
  /** Which metric to score; defaults to `'cost'`. */
  readonly metric?: Metric;
}

/**
 * Scores each bucket for anomaly using a robust z-score (median and median absolute deviation),
 * which is resistant to the very spikes it is meant to catch. Buckets above `threshold` are flagged.
 */
export function anomalies(series: CostSeries, options: AnomalyOptions = {}): AnomalyPoint[] {
  const threshold = options.threshold ?? 3.5;
  const values = seriesValues(series, options.metric ?? 'cost');
  const center = median(values);
  // Prefer the robust MAD, but fall back to standard deviation when more than half the buckets are
  // identical and the MAD degenerates to zero, so a lone spike against a flat baseline is still caught.
  const spread = mad(values) || stddev(values);
  return series.points.map((point, i) => {
    const value = values[i] as number;
    const score = spread > 0 ? round((value - center) / spread) : 0;
    return { at: point.at, value, score, isAnomaly: Math.abs(score) > threshold };
  });
}
