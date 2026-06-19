/**
 * Token Forecast: predictive cost intelligence for Massive Intelligence (IM) agents and non-human
 * entities (NHEs).
 *
 * The weather forecast for LLM spend. Record normalized cost events, then forecast future spend with
 * a prediction interval before the bill arrives, attribute a cost change to the feature or model
 * that drove it, detect drift before it compounds, and simulate what-if model swaps. The engine is
 * classical and explainable (exponential smoothing with learned seasonality, robust anomaly scores,
 * Page-Hinkley drift, repricing scenarios), ships with zero runtime dependencies, and never embeds a
 * provider price table that would go stale.
 *
 * @packageDocumentation
 */

import { attribute, splitAt } from './attribution/index.js';
import { type DriftOptions, detectDrift } from './drift/index.js';
import { type AnomalyOptions, anomalies, seasonalProfile } from './features/index.js';
import { budgetForecast, forecast } from './forecast/index.js';
import { bucketEvents, totalCost } from './ingest/index.js';
import {
  detectPriceShifts,
  type PriceShiftOptions,
  type ScenarioOptions,
  simulate,
} from './scenario/index.js';
import type {
  AnomalyPoint,
  Attribution,
  BudgetForecast,
  CostEvent,
  CostSeries,
  Dimension,
  DriftReport,
  Forecast,
  ForecastOptions,
  Granularity,
  Metric,
  PriceShift,
  ScenarioResult,
  SeasonalProfile,
} from './types.js';

export { attribute, splitAt } from './attribution/index.js';
export type { DriftOptions } from './drift/index.js';
export { detectDrift } from './drift/index.js';
export * from './errors.js';
export type { AnomalyOptions } from './features/index.js';
export { anomalies, decompose, seasonalProfile } from './features/index.js';
export { budgetForecast, forecast } from './forecast/index.js';
export { bucketEvents, filterEvents, seriesValues, totalCost } from './ingest/index.js';
export type { PriceShiftOptions, ScenarioOptions } from './scenario/index.js';
export { detectPriceShifts, priceEvent, repriceEvents, simulate } from './scenario/index.js';
export * from './types.js';

/** Options for {@link createForecaster}. */
export interface ForecasterOptions {
  /** Bucketing granularity for every derived series; defaults to `'day'`. */
  readonly granularity?: Granularity;
}

/**
 * A stateful cost-intelligence facade that holds events and composes the engine.
 *
 * Every method derives a fresh series from the accumulated events, so adding events and re-querying
 * always reflects the latest data. Pure functions for each step are exported individually for
 * callers who manage their own storage.
 */
export interface Forecaster {
  /** Records one event or many; returns `this` for chaining. */
  add(events: CostEvent | readonly CostEvent[]): Forecaster;
  /** Number of events held. */
  size(): number;
  /** Total recorded cost in USD. */
  total(): number;
  /** A read-only view of the held events, in insertion order. */
  events(): readonly CostEvent[];
  /** Buckets the held events into a uniform series carrying cost, tokens, and count per bucket. */
  series(): CostSeries;
  /** Forecasts future spend with a prediction interval. */
  forecast(options?: ForecastOptions & { readonly metric?: Metric }): Forecast;
  /** Forecasts whether a budget will be breached over the horizon. */
  budget(budget: number, options?: ForecastOptions): BudgetForecast;
  /** Learns the multiplicative seasonal profile of spend. */
  seasonalProfile(metric?: Metric): SeasonalProfile;
  /** Scores each bucket for anomaly. */
  anomalies(options?: AnomalyOptions): AnomalyPoint[];
  /** Attributes the cost change before and after a timestamp across a dimension. */
  attribute(at: number, dimension: Dimension): Attribution;
  /** Detects drift in cost behavior. */
  drift(options?: DriftOptions): DriftReport;
  /** Simulates a what-if model-swap scenario over the held events. */
  simulate(options: ScenarioOptions): ScenarioResult;
  /** Detects models whose effective unit price shifted across a timestamp, invalidating forecasts. */
  priceShifts(at: number, options?: PriceShiftOptions): PriceShift[];
  /** Drops all held events. */
  reset(): void;
}

/** Creates a {@link Forecaster}, the high-level entry point to Token Forecast. */
export function createForecaster(options: ForecasterOptions = {}): Forecaster {
  const granularity = options.granularity ?? 'day';
  let events: CostEvent[] = [];

  const api: Forecaster = {
    add(input) {
      if (Array.isArray(input)) {
        events.push(...input);
      } else {
        events.push(input as CostEvent);
      }
      return api;
    },
    size: () => events.length,
    total: () => totalCost(events),
    events: () => events,
    series: () => bucketEvents(events, { granularity }),
    forecast: (forecastOptions) => forecast(bucketEvents(events, { granularity }), forecastOptions),
    budget: (budget, forecastOptions) =>
      budgetForecast(forecast(bucketEvents(events, { granularity }), forecastOptions), budget),
    seasonalProfile: (metric) => seasonalProfile(bucketEvents(events, { granularity }), metric),
    anomalies: (anomalyOptions) => anomalies(bucketEvents(events, { granularity }), anomalyOptions),
    attribute: (at, dimension) => {
      const { before, after } = splitAt(events, at);
      return attribute(before, after, dimension);
    },
    drift: (driftOptions) => detectDrift(bucketEvents(events, { granularity }), driftOptions),
    simulate: (scenarioOptions) => simulate(events, scenarioOptions),
    priceShifts: (at, options) => {
      const { before, after } = splitAt(events, at);
      return detectPriceShifts(before, after, options);
    },
    reset: () => {
      events = [];
    },
  };

  return api;
}
