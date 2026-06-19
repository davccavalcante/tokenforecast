/**
 * The forecasting engine: project a cost series forward with an explicit uncertainty band.
 *
 * This is component three of Token Forecast. It fits classical exponential smoothing models (single,
 * double/Holt, and triple/Holt-Winters additive with learned seasonality), selects the best by an
 * out-of-sample holdout backtest, refits on the full series, and projects the requested horizon. It
 * is honest by construction: not a moving average, not an opaque model. Every forecast carries the
 * method used, a prediction interval from the residual spread, and the backtested error (MAPE,
 * sMAPE, MAE) so the caller can judge how much to trust it.
 *
 * @packageDocumentation
 */

import { TokenForecastError } from '../errors.js';
import { seriesValues } from '../ingest/index.js';
import { clamp, mean, round, stddev, sum, zForLevel } from '../math.js';
import { bucketMs } from '../time.js';
import type {
  Backtest,
  ColdStartPrior,
  CostSeries,
  Forecast,
  ForecastMethod,
  ForecastOptions,
  ForecastPoint,
  Granularity,
  Metric,
} from '../types.js';

/** A fitted model: in-sample one-step predictions, a forward projector, and the residual spread. */
interface Fit {
  readonly method: ForecastMethod;
  readonly project: (h: number) => number;
  readonly sigma: number;
}

const ALPHAS = [0.2, 0.5, 0.8] as const;
const BETAS = [0.1, 0.3] as const;
const GAMMAS = [0.2, 0.5] as const;

/** Single exponential smoothing (level only). */
function fitSes(values: readonly number[], alpha: number): Fit {
  const n = values.length;
  let level = values[0] as number;
  const residuals: number[] = [];
  for (let t = 0; t < n; t += 1) {
    const value = values[t] as number;
    if (t >= 1) {
      residuals.push(value - level);
    }
    level = alpha * value + (1 - alpha) * level;
  }
  return { method: 'ses', project: () => level, sigma: stddev(residuals) };
}

/** Double exponential smoothing (Holt: level plus trend). */
function fitHolt(values: readonly number[], alpha: number, beta: number): Fit {
  const n = values.length;
  let level = values[0] as number;
  let trend = n >= 2 ? (values[1] as number) - (values[0] as number) : 0;
  const residuals: number[] = [];
  for (let t = 0; t < n; t += 1) {
    const value = values[t] as number;
    if (t >= 1) {
      residuals.push(value - (level + trend));
    }
    const prevLevel = level;
    level = alpha * value + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
  }
  return { method: 'holt', project: (h) => level + h * trend, sigma: stddev(residuals) };
}

/** Triple exponential smoothing (Holt-Winters additive, with learned seasonality). */
function fitHoltWinters(
  values: readonly number[],
  m: number,
  alpha: number,
  beta: number,
  gamma: number,
): Fit {
  const n = values.length;
  let level = mean(values.slice(0, m));
  let trend = (mean(values.slice(m, 2 * m)) - level) / m;
  const seasonal: number[] = [];
  for (let i = 0; i < m; i += 1) {
    seasonal.push((values[i] as number) - level);
  }
  const residuals: number[] = [];
  for (let t = 0; t < n; t += 1) {
    const sIdx = t % m;
    const seasonalVal = seasonal[sIdx] as number;
    if (t >= m) {
      residuals.push((values[t] as number) - (level + trend + seasonalVal));
    }
    const value = values[t] as number;
    const prevLevel = level;
    level = alpha * (value - seasonalVal) + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
    seasonal[sIdx] = gamma * (value - level) + (1 - gamma) * seasonalVal;
  }
  const project = (h: number): number => level + h * trend + (seasonal[(n + h - 1) % m] as number);
  return { method: 'holt-winters', project, sigma: stddev(residuals) };
}

/** Seasonal naive: each future bucket repeats the bucket one season earlier. */
function fitSeasonalNaive(values: readonly number[], m: number): Fit {
  const n = values.length;
  const residuals: number[] = [];
  for (let t = m; t < n; t += 1) {
    residuals.push((values[t] as number) - (values[t - m] as number));
  }
  return {
    method: 'seasonal-naive',
    project: (h) => values[n - m + ((h - 1) % m)] as number,
    sigma: stddev(residuals),
  };
}

/** Error metrics between aligned actual and predicted arrays. */
function errorMetrics(actual: readonly number[], predicted: readonly number[]): Backtest {
  const n = actual.length;
  let mapeSum = 0;
  let mapeCount = 0;
  let smapeSum = 0;
  let maeSum = 0;
  for (let i = 0; i < n; i += 1) {
    const a = actual[i] as number;
    const p = predicted[i] as number;
    maeSum += Math.abs(a - p);
    if (a !== 0) {
      mapeSum += Math.abs((a - p) / a);
      mapeCount += 1;
    }
    const denom = (Math.abs(a) + Math.abs(p)) / 2;
    if (denom > 0) {
      smapeSum += Math.abs(a - p) / denom;
    }
  }
  return {
    mape: round(mapeCount > 0 ? mapeSum / mapeCount : 0),
    smape: round(n > 0 ? smapeSum / n : 0),
    mae: round(n > 0 ? maeSum / n : 0),
    samples: n,
  };
}

/** Enumerates the candidate fits for a series and season, on a given training prefix. */
function candidates(values: readonly number[], season: number): Fit[] {
  const fits: Fit[] = [];
  for (const alpha of ALPHAS) {
    fits.push(fitSes(values, alpha));
    for (const beta of BETAS) {
      fits.push(fitHolt(values, alpha, beta));
    }
  }
  if (season >= 2 && values.length >= 2 * season) {
    for (const alpha of ALPHAS) {
      for (const beta of BETAS) {
        for (const gamma of GAMMAS) {
          fits.push(fitHoltWinters(values, season, alpha, beta, gamma));
        }
      }
    }
    fits.push(fitSeasonalNaive(values, season));
  }
  return fits;
}

/** Default seasonal period for a granularity, used when the caller does not pin one. */
function defaultSeason(series: CostSeries): number {
  switch (series.granularity) {
    case 'hour':
      return 24;
    case 'day':
      return 7;
    case 'week':
      return 0;
  }
}

/**
 * The Bayesian cold-start path: blend a caller-supplied prior with whatever little history exists.
 *
 * Used when there are too few buckets to fit a smoothing model. The posterior mean shrinks the
 * prior toward the observed mean as data accumulates (a conjugate normal-mean update with the prior
 * acting as `strength` pseudo-observations), and the interval stays deliberately wide, dominated by
 * the prior uncertainty early and tightening only as real data arrives. It never fabricates a
 * number: the central estimate is the caller's prior blended with their own data, and the band is
 * honest about how little is known. The forecast is flat (no trend), because trend is not estimable
 * from a handful of points.
 */
function coldStartForecast(
  values: readonly number[],
  prior: ColdStartPrior,
  granularity: Granularity,
  horizon: number,
  level: number,
  lastAt: number,
  width: number,
): Forecast {
  const n = values.length;
  const strength = Math.max(0.0001, prior.strength ?? 4);
  const posteriorMean = (sum(values) + strength * prior.mean) / (n + strength);

  const sigmaPrior = Math.abs(prior.mean) * Math.max(0, prior.uncertainty);
  const sigmaObs = stddev(values);
  const priorWeight = strength / (n + strength);
  // Floor the observed spread at half the prior's so a flat point or two cannot fake a tight band.
  const sigma = priorWeight * sigmaPrior + (1 - priorWeight) * Math.max(sigmaObs, 0.5 * sigmaPrior);
  const z = zForLevel(level);

  const points: ForecastPoint[] = [];
  for (let h = 1; h <= horizon; h += 1) {
    const halfWidth = z * sigma * Math.sqrt(h);
    points.push({
      at: lastAt + h * width,
      mean: round(Math.max(0, posteriorMean)),
      lower: round(Math.max(0, posteriorMean - halfWidth)),
      upper: round(posteriorMean + halfWidth),
    });
  }

  // Report how well the blended estimate explains the little data we have, honestly labeled.
  const backtest = errorMetrics(
    values,
    values.map(() => posteriorMean),
  );

  return { granularity, method: 'cold-start', level, points, backtest };
}

/**
 * Forecasts a cost series forward.
 *
 * Selects the smoothing method by an out-of-sample holdout backtest (the tail of the series is held
 * out, each candidate forecasts it, the lowest sMAPE wins), refits the winner on the full series,
 * and projects `horizon` buckets with a prediction interval at `level`. Requires at least 4 buckets;
 * throws `ERR_INSUFFICIENT_DATA` otherwise.
 */
export function forecast(
  series: CostSeries,
  options: ForecastOptions & { readonly metric?: Metric } = {},
): Forecast {
  const values = seriesValues(series, options.metric ?? 'cost');
  const n = values.length;
  const season = options.season ?? defaultSeason(series);
  const horizon = options.horizon ?? (season >= 2 ? season : 7);
  const level = clamp(options.level ?? 0.9, 0.5, 0.999);
  const width = bucketMs(series.granularity);
  const lastAt = n > 0 ? (series.points[n - 1]?.at ?? 0) : 0;

  // Cold start: too little history to fit a smoothing model, but the caller gave a prior. Blend it
  // with the little data we have and return wide, honest bounds instead of refusing.
  if (options.prior && (n < 4 || options.method === 'cold-start')) {
    return coldStartForecast(
      values,
      options.prior,
      series.granularity,
      horizon,
      level,
      lastAt,
      width,
    );
  }
  if (n < 4) {
    throw TokenForecastError.insufficientData(
      'forecasting needs at least 4 buckets of history; supply more events, a coarser granularity, or a cold-start prior',
      { buckets: n },
    );
  }

  const holdout = clamp(Math.round(n * 0.25), 1, Math.max(1, n - 3));
  const trainLen = n - holdout;
  const train = values.slice(0, trainLen);
  const test = values.slice(trainLen);

  const pool = candidates(train, season);
  let best = pool[0] as Fit;
  let bestBacktest = errorMetrics(
    test,
    test.map((_, i) => best.project(i + 1)),
  );
  for (const fit of pool) {
    if (options.method && fit.method !== options.method) {
      continue;
    }
    const predicted = test.map((_, i) => fit.project(i + 1));
    const candidateBacktest = errorMetrics(test, predicted);
    if (candidateBacktest.smape < bestBacktest.smape) {
      best = fit;
      bestBacktest = candidateBacktest;
    }
  }

  const refit = candidates(values, season).find((fit) => fit.method === best.method) as
    | Fit
    | undefined;
  const finalFit = refit ?? best;
  const z = zForLevel(level);

  const points: ForecastPoint[] = [];
  for (let h = 1; h <= horizon; h += 1) {
    const meanValue = Math.max(0, finalFit.project(h));
    const halfWidth = z * finalFit.sigma * Math.sqrt(h);
    points.push({
      at: lastAt + h * width,
      mean: round(meanValue),
      lower: round(Math.max(0, meanValue - halfWidth)),
      upper: round(meanValue + halfWidth),
    });
  }

  return {
    granularity: series.granularity,
    method: finalFit.method,
    level,
    points,
    backtest: bestBacktest,
  };
}

/**
 * Forecasts whether cumulative expected spend will breach a budget over the horizon.
 *
 * Sums the forecast point estimates against the budget and reports the first bucket where the
 * running total crosses it, plus a worst-case total from the interval upper bounds.
 */
export function budgetForecast(
  forecastResult: Forecast,
  budget: number,
): import('../types.js').BudgetForecast {
  let cumulative = 0;
  let worstCase = 0;
  let exceedAt: number | undefined;
  for (const point of forecastResult.points) {
    cumulative += point.mean;
    worstCase += point.upper;
    if (exceedAt === undefined && cumulative > budget) {
      exceedAt = point.at;
    }
  }
  const willExceed = cumulative > budget;
  return {
    budget,
    forecastedSpend: round(cumulative),
    worstCaseSpend: round(worstCase),
    willExceed,
    utilization: round(budget > 0 ? cumulative / budget : Number.POSITIVE_INFINITY),
    ...(exceedAt !== undefined ? { exceedAt } : {}),
  };
}
