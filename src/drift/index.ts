/**
 * Drift detection: flag a change in cost behavior before it becomes a bill.
 *
 * This is the fourth differential of Token Forecast. It runs a two-sided Page-Hinkley test, a
 * classical online change-point detector, over the series. The test accumulates how far the series
 * has run above (or below) its own running mean and fires the moment that excess passes a threshold,
 * which is typically several buckets before a naive month-end total would reveal the shift.
 *
 * @packageDocumentation
 */

import { seriesValues } from '../ingest/index.js';
import { mad, round, stddev } from '../math.js';
import type { CostSeries, DriftReport, Metric } from '../types.js';

/** Options for {@link detectDrift}. */
export interface DriftOptions {
  /**
   * The magnitude of change tolerated before the test starts accumulating, in metric units.
   * Defaults to half the series' median absolute deviation, so small noise is ignored.
   */
  readonly tolerance?: number;
  /**
   * The Page-Hinkley statistic above which drift is flagged, in metric units. Defaults to five
   * times the series' median absolute deviation; lower it to detect smaller shifts sooner.
   */
  readonly threshold?: number;
  /** Which metric to watch; defaults to `'cost'`. */
  readonly metric?: Metric;
}

/**
 * Detects a sustained upward or downward shift in a series via a two-sided Page-Hinkley test.
 *
 * Returns the first bucket where the test fires, the direction, and the statistic at that point.
 * Series shorter than 4 buckets are reported as no drift. Defaults scale with the data (median
 * absolute deviation) so the same call works whether spend is measured in cents or thousands.
 */
export function detectDrift(series: CostSeries, options: DriftOptions = {}): DriftReport {
  const values = seriesValues(series, options.metric ?? 'cost');
  const n = values.length;
  if (n < 4) {
    return { detected: false };
  }

  const scale = mad(values) || stddev(values) || 1;
  const tolerance = options.tolerance ?? 0.5 * scale;
  const threshold = options.threshold ?? 5 * scale;

  let runningMean = values[0] as number;
  let mUp = 0;
  let minUp = 0;
  let mDown = 0;
  let minDown = 0;

  for (let t = 1; t < n; t += 1) {
    const x = values[t] as number;
    runningMean += (x - runningMean) / (t + 1);

    mUp += x - runningMean - tolerance;
    minUp = Math.min(minUp, mUp);
    const phUp = mUp - minUp;
    if (phUp > threshold) {
      return {
        detected: true,
        index: t,
        at: series.points[t]?.at ?? 0,
        direction: 'up',
        magnitude: round(phUp),
      };
    }

    mDown += runningMean - x - tolerance;
    minDown = Math.min(minDown, mDown);
    const phDown = mDown - minDown;
    if (phDown > threshold) {
      return {
        detected: true,
        index: t,
        at: series.points[t]?.at ?? 0,
        direction: 'down',
        magnitude: round(phDown),
      };
    }
  }

  return { detected: false };
}
