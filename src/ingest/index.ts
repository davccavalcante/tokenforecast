/**
 * Ingestion: normalize raw cost events into a uniform, gap-filled time series.
 *
 * This is component one of Token Forecast. Events arrive unordered and sparse; bucketing sorts
 * them, folds them into fixed UTC buckets, and zero-fills empty buckets so every downstream model
 * (decomposition, forecasting, drift) sees a contiguous series with uniform spacing.
 *
 * @packageDocumentation
 */

import { TokenForecastError } from '../errors.js';
import { bucketMs, bucketStart } from '../time.js';
import type { BucketOptions, CostEvent, CostSeries, Metric, SeriesPoint } from '../types.js';

/** Validates a single event, throwing `ERR_INVALID_INPUT` on the first problem. */
function validateEvent(event: CostEvent, index: number): void {
  if (!Number.isFinite(event.at)) {
    throw TokenForecastError.invalidInput(`event[${index}].at must be a finite epoch (ms)`, {
      index,
    });
  }
  if (typeof event.provider !== 'string' || event.provider.length === 0) {
    throw TokenForecastError.invalidInput(`event[${index}].provider must be a non-empty string`, {
      index,
    });
  }
  if (typeof event.model !== 'string' || event.model.length === 0) {
    throw TokenForecastError.invalidInput(`event[${index}].model must be a non-empty string`, {
      index,
    });
  }
  for (const field of ['inputTokens', 'outputTokens', 'cost'] as const) {
    const value = event[field];
    if (!Number.isFinite(value) || value < 0) {
      throw TokenForecastError.invalidInput(
        `event[${index}].${field} must be a finite, non-negative number`,
        { index, field, value },
      );
    }
  }
}

/**
 * Folds cost events into a uniform {@link CostSeries}.
 *
 * Empty buckets between the first and last event are zero-filled so spacing is uniform. The series
 * carries cost, total tokens, and event count per bucket; downstream code selects the metric it
 * needs. Throws `ERR_INVALID_INPUT` if `events` is empty or any event is malformed.
 */
export function bucketEvents(
  events: readonly CostEvent[],
  options: BucketOptions = {},
): CostSeries {
  if (events.length === 0) {
    throw TokenForecastError.invalidInput('bucketEvents requires at least one event');
  }
  const granularity = options.granularity ?? 'day';
  const width = bucketMs(granularity);

  const buckets = new Map<number, { cost: number; tokens: number; count: number }>();
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  events.forEach((event, index) => {
    validateEvent(event, index);
    const start = bucketStart(event.at, granularity);
    min = Math.min(min, start);
    max = Math.max(max, start);
    const existing = buckets.get(start) ?? { cost: 0, tokens: 0, count: 0 };
    existing.cost += event.cost;
    existing.tokens += event.inputTokens + event.outputTokens;
    existing.count += 1;
    buckets.set(start, existing);
  });

  const points: SeriesPoint[] = [];
  for (let at = min; at <= max; at += width) {
    const bucket = buckets.get(at);
    points.push({
      at,
      cost: bucket?.cost ?? 0,
      tokens: bucket?.tokens ?? 0,
      count: bucket?.count ?? 0,
    });
  }

  return { granularity, points };
}

/** Extracts a single metric from a series as a plain numeric array. */
export function seriesValues(series: CostSeries, metric: Metric = 'cost'): number[] {
  return series.points.map((point) => point[metric]);
}

/** Total cost across a set of events, in USD. */
export function totalCost(events: readonly CostEvent[]): number {
  let total = 0;
  for (const event of events) {
    total += event.cost;
  }
  return total;
}

/** Keeps only the events whose dimension value matches, for slicing before attribution. */
export function filterEvents(
  events: readonly CostEvent[],
  dimension: 'provider' | 'model' | 'feature' | 'user',
  value: string,
): CostEvent[] {
  return events.filter((event) => (event[dimension] ?? '') === value);
}
