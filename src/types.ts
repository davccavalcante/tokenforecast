/**
 * The shared type surface of Token Forecast.
 *
 * A cost event is the atom: one unit of Massive Intelligence (IM) spend, attributed across
 * provider, model, feature, and user. Events are bucketed into a uniform {@link CostSeries}, the
 * series is decomposed into trend, seasonality, and residual, and the forecasting engine projects
 * it forward with an explicit prediction interval and a backtested error. No type here hardcodes a
 * provider price; cost is always supplied by the caller.
 *
 * @packageDocumentation
 */

/**
 * A normalized cost event: one unit of LLM spend.
 *
 * The caller computes `cost` (the library never embeds a price table that would go stale). The
 * dimensions (`provider`, `model`, `feature`, `user`) are free-form strings used for attribution.
 */
export interface CostEvent {
  /** When the spend occurred, epoch milliseconds. */
  readonly at: number;
  /** The provider, for example `'openai'`, `'anthropic'`, `'google'`. */
  readonly provider: string;
  /** The model, for example `'gpt-4o'`, `'claude-opus-4'`. */
  readonly model: string;
  /** The product feature or route the spend is attributed to, when known. */
  readonly feature?: string;
  /** The tenant, user, or account the spend is attributed to, when known. */
  readonly user?: string;
  /** Input (prompt) tokens. */
  readonly inputTokens: number;
  /** Output (completion) tokens. */
  readonly outputTokens: number;
  /** The cost in USD for this event, computed by the caller. */
  readonly cost: number;
}

/** The bucketing granularity of a cost series. */
export type Granularity = 'hour' | 'day' | 'week';

/** One aggregated bucket in a cost series. */
export interface SeriesPoint {
  /** Bucket start, epoch milliseconds, aligned to the granularity in UTC. */
  readonly at: number;
  /** Total cost in USD in this bucket. */
  readonly cost: number;
  /** Total tokens (input plus output) in this bucket. */
  readonly tokens: number;
  /** Number of events folded into this bucket. */
  readonly count: number;
}

/**
 * A contiguous, gap-filled, time-ordered cost series.
 *
 * Empty buckets are zero-filled so spacing is uniform, which every downstream model assumes.
 */
export interface CostSeries {
  /** The bucketing granularity. */
  readonly granularity: Granularity;
  /** Buckets in ascending time order, uniformly spaced. */
  readonly points: readonly SeriesPoint[];
}

/** A metric carried by every series bucket; forecasts and decompositions select one. */
export type Metric = 'cost' | 'tokens' | 'count';

/** Options for bucketing events into a series. */
export interface BucketOptions {
  /** Bucketing granularity; defaults to `'day'`. */
  readonly granularity?: Granularity;
}

/** An additive decomposition of a series into trend, seasonal, and residual components. */
export interface Decomposition {
  /** The smoothed level and trend at each point. */
  readonly trend: readonly number[];
  /** The repeating seasonal component at each point. */
  readonly seasonal: readonly number[];
  /** What trend and seasonality do not explain, at each point. */
  readonly residual: readonly number[];
}

/** A learned, multiplicative seasonal profile. An index of 1 means an average bucket. */
export interface SeasonalProfile {
  /** Index per hour of day (length 24, UTC), present only for hourly series. */
  readonly hourOfDay?: readonly number[];
  /** Index per day of week (length 7, 0 = Sunday, UTC). */
  readonly dayOfWeek?: readonly number[];
}

/** A single point scored for anomaly against the robust center of the series. */
export interface AnomalyPoint {
  /** Bucket time, epoch milliseconds. */
  readonly at: number;
  /** The observed value. */
  readonly value: number;
  /** Robust z-score, based on the median and the median absolute deviation. */
  readonly score: number;
  /** Whether the score exceeds the configured threshold. */
  readonly isAnomaly: boolean;
}

/** A single forecasted bucket with a symmetric prediction interval. */
export interface ForecastPoint {
  /** Bucket time, epoch milliseconds. */
  readonly at: number;
  /** The point forecast (expected cost in USD). */
  readonly mean: number;
  /** Lower bound of the prediction interval (never below zero). */
  readonly lower: number;
  /** Upper bound of the prediction interval. */
  readonly upper: number;
}

/**
 * The method a forecast used. `cold-start` is the Bayesian prior-blend path taken when history is
 * too thin to fit a smoothing model and the caller supplied a {@link ColdStartPrior}.
 */
export type ForecastMethod = 'holt-winters' | 'holt' | 'ses' | 'seasonal-naive' | 'cold-start';

/**
 * A caller-supplied prior belief about per-bucket cost, used to forecast a brand-new feature or
 * model before enough history exists for a smoothing model. The number is the caller's, never
 * fabricated by the library; Token Forecast only blends it with whatever little history exists and
 * widens the interval to be honest about the uncertainty.
 */
export interface ColdStartPrior {
  /** Expected cost per bucket before any history, in USD. */
  readonly mean: number;
  /** Relative uncertainty of the prior, as a coefficient of variation (0.5 means plus or minus 50 percent). */
  readonly uncertainty: number;
  /**
   * Prior strength in pseudo-observations: how many buckets of real data it takes to half-override
   * the prior. Defaults to 4. Higher means the prior dominates longer.
   */
  readonly strength?: number;
}

/** Backtest accuracy from rolling-origin evaluation on held-out history. */
export interface Backtest {
  /** Mean absolute percentage error, as a fraction (0.12 means 12 percent). */
  readonly mape: number;
  /** Symmetric mean absolute percentage error, as a fraction. */
  readonly smape: number;
  /** Mean absolute error in USD. */
  readonly mae: number;
  /** Number of held-out points evaluated. */
  readonly samples: number;
}

/** A forecast: point estimates, an uncertainty band, the method, and its backtested error. */
export interface Forecast {
  /** The granularity of the forecasted buckets, inherited from the input series. */
  readonly granularity: Granularity;
  /** The smoothing method selected for this series. */
  readonly method: ForecastMethod;
  /** The confidence level of the interval, for example 0.9 for a 90 percent band. */
  readonly level: number;
  /** Forecasted buckets in ascending time order. */
  readonly points: readonly ForecastPoint[];
  /** How well the method predicted held-out history. */
  readonly backtest: Backtest;
}

/** Options for {@link forecast}. */
export interface ForecastOptions {
  /** Number of future buckets to project; defaults to one season, else 7. */
  readonly horizon?: number;
  /** Seasonal period in buckets (for example 7 for daily data, 24 for hourly); 0 disables seasonality. */
  readonly season?: number;
  /** Confidence level of the prediction interval, in (0, 1); defaults to 0.9. */
  readonly level?: number;
  /** Force a method instead of auto-selecting by backtest. */
  readonly method?: ForecastMethod;
  /**
   * A cold-start prior. When history is too thin for a smoothing model (fewer than 4 buckets), a
   * prior turns the otherwise unavoidable `ERR_INSUFFICIENT_DATA` into an honest, wide-interval
   * `cold-start` forecast instead, the answer the just-launched-a-feature case actually needs.
   */
  readonly prior?: ColdStartPrior;
}

/** A dimension events can be attributed across. */
export type Dimension = 'provider' | 'model' | 'feature' | 'user';

/** One driver of cost change, for a single key within a dimension. */
export interface AttributionRow {
  /** The dimension value, for example a model name or a feature id. */
  readonly key: string;
  /** Cost attributed to this key in the baseline window. */
  readonly before: number;
  /** Cost attributed to this key in the comparison window. */
  readonly after: number;
  /** `after` minus `before`. */
  readonly delta: number;
  /** Share of the total cost delta this driver accounts for, as a fraction. */
  readonly share: number;
}

/** The decomposition of a cost change across one dimension, ranked by absolute delta. */
export interface Attribution {
  /** The dimension the change was decomposed across. */
  readonly dimension: Dimension;
  /** Total cost in the baseline window. */
  readonly totalBefore: number;
  /** Total cost in the comparison window. */
  readonly totalAfter: number;
  /** `totalAfter` minus `totalBefore`. */
  readonly totalDelta: number;
  /** Drivers, ranked by absolute delta, descending. */
  readonly rows: readonly AttributionRow[];
}

/** The verdict of a drift test over a series. */
export interface DriftReport {
  /** Whether a change in cost behavior was detected. */
  readonly detected: boolean;
  /** Index in the input series where the change was first flagged, when detected. */
  readonly index?: number;
  /** Bucket time of the change point, when detected. */
  readonly at?: number;
  /** `'up'` for a cost increase, `'down'` for a decrease. */
  readonly direction?: 'up' | 'down';
  /** The Page-Hinkley statistic at the moment of detection. */
  readonly magnitude?: number;
}

/** A per-model unit price, in USD per 1,000 tokens. Caller-supplied; never hardcoded. */
export interface ModelPrice {
  /** Price per 1,000 input (prompt) tokens, in USD. */
  readonly inputPer1k: number;
  /** Price per 1,000 output (completion) tokens, in USD. */
  readonly outputPer1k: number;
}

/** A price book: model name to its unit prices. */
export type PriceBook = Readonly<Record<string, ModelPrice>>;

/** A model swap: re-route spend recorded against one model onto another. */
export interface ModelSwap {
  /** The model to route away from. */
  readonly from: string;
  /** The model to route onto. */
  readonly to: string;
}

/** The result of re-costing events or a forecast under a what-if scenario. */
export interface ScenarioResult {
  /** Total cost under the original models and prices. */
  readonly baselineCost: number;
  /** Total cost under the scenario swaps and prices. */
  readonly scenarioCost: number;
  /** `scenarioCost` minus `baselineCost` (negative means cheaper). */
  readonly delta: number;
  /** Savings as a fraction of baseline (0.2 means 20 percent cheaper). */
  readonly savings: number;
}

/**
 * A detected change in a model's effective unit price between two windows.
 *
 * A provider price change silently invalidates a forecast trained on the old price; this is the
 * signal that the model needs retraining. The effective price is derived from the recorded data
 * (total cost over total tokens), so it catches real billing changes without any external feed.
 */
export interface PriceShift {
  /** The model whose effective price moved. */
  readonly model: string;
  /** Effective cost per 1,000 tokens in the baseline window, in USD. */
  readonly before: number;
  /** Effective cost per 1,000 tokens in the comparison window, in USD. */
  readonly after: number;
  /** Relative change, as a fraction (0.2 means 20 percent more expensive, negative means cheaper). */
  readonly changePct: number;
}

/** A budget-breach forecast over a horizon. */
export interface BudgetForecast {
  /** The budget ceiling in USD for the horizon. */
  readonly budget: number;
  /** Total expected (mean) spend over the horizon. */
  readonly forecastedSpend: number;
  /** Total upper-bound spend over the horizon (sum of interval upper bounds). */
  readonly worstCaseSpend: number;
  /** Whether the expected spend exceeds the budget. */
  readonly willExceed: boolean;
  /** Bucket time at which cumulative expected spend first crosses the budget, when it does. */
  readonly exceedAt?: number;
  /** Fraction of budget the expected spend consumes (1.2 means 120 percent). */
  readonly utilization: number;
}
