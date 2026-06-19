import { describe, expect, it } from 'vitest';
import { isTokenForecastError } from '../src/errors.js';
import { forecast } from '../src/forecast/index.js';
import { createForecaster } from '../src/index.js';
import { bucketEvents } from '../src/ingest/index.js';
import { detectPriceShifts } from '../src/scenario/index.js';
import { DAY, dailyEvents, event, SUNDAY } from './helpers.js';

describe('council revision: Bayesian cold-start', () => {
  it('forecasts a brand-new feature from a prior plus thin history, instead of refusing', () => {
    // Three days of flat $12 spend, below the four-bucket floor where smoothing can fit.
    const series = bucketEvents(dailyEvents(3, { base: 12, trend: 0, amplitude: 0 }), {
      granularity: 'day',
    });
    const result = forecast(series, { prior: { mean: 10, uncertainty: 0.5 }, horizon: 7 });
    expect(result.method).toBe('cold-start');
    expect(result.points).toHaveLength(7);
    // Posterior mean blends prior (10) with observed (~12): (36 + 4*10) / (3 + 4) ~= 10.86.
    const mean = result.points[0]?.mean ?? 0;
    expect(mean).toBeGreaterThan(10);
    expect(mean).toBeLessThan(12);
    // The band is honest and non-trivial.
    const lower = result.points[0]?.lower ?? 0;
    const upper = result.points[0]?.upper ?? 0;
    expect(lower).toBeGreaterThanOrEqual(0);
    expect(upper).toBeGreaterThan(lower);
    expect(result.backtest.samples).toBe(3);
  });

  it('still refuses thin history when no prior is given (no fabrication)', () => {
    const series = bucketEvents(dailyEvents(3), { granularity: 'day' });
    try {
      forecast(series);
      expect.unreachable('should have thrown without a prior');
    } catch (error) {
      expect(isTokenForecastError(error)).toBe(true);
      if (isTokenForecastError(error)) {
        expect(error.code).toBe('ERR_INSUFFICIENT_DATA');
      }
    }
  });

  it('widens the cold-start interval with the horizon', () => {
    const series = bucketEvents(dailyEvents(2, { base: 5, trend: 0, amplitude: 0 }), {
      granularity: 'day',
    });
    const result = forecast(series, { prior: { mean: 5, uncertainty: 0.4 }, horizon: 5 });
    const first = (result.points[0]?.upper ?? 0) - (result.points[0]?.lower ?? 0);
    const last = (result.points[4]?.upper ?? 0) - (result.points[4]?.lower ?? 0);
    expect(last).toBeGreaterThan(first);
  });
});

describe('council revision: price-change guard', () => {
  it('detects a model whose effective unit price rose', () => {
    const before = [
      event({ at: SUNDAY, model: 'gpt-4o', inputTokens: 1000, outputTokens: 0, cost: 0.0025 }),
    ];
    const after = [
      event({ at: SUNDAY + DAY, model: 'gpt-4o', inputTokens: 1000, outputTokens: 0, cost: 0.005 }),
    ];
    const shifts = detectPriceShifts(before, after);
    expect(shifts).toHaveLength(1);
    expect(shifts[0]?.model).toBe('gpt-4o');
    expect(shifts[0]?.changePct).toBeCloseTo(1, 2); // price doubled, +100 percent
  });

  it('ignores changes below the threshold', () => {
    const before = [event({ at: SUNDAY, inputTokens: 1000, outputTokens: 0, cost: 0.01 })];
    const after = [event({ at: SUNDAY + DAY, inputTokens: 1000, outputTokens: 0, cost: 0.0101 })];
    expect(detectPriceShifts(before, after)).toHaveLength(0);
  });

  it('is reachable through the facade across a split timestamp', () => {
    const tf = createForecaster();
    tf.add([
      event({ at: SUNDAY, model: 'm', inputTokens: 1000, outputTokens: 0, cost: 0.01 }),
      event({ at: SUNDAY + DAY, model: 'm', inputTokens: 1000, outputTokens: 0, cost: 0.02 }),
    ]);
    const shifts = tf.priceShifts(SUNDAY + DAY);
    expect(shifts[0]?.changePct).toBeCloseTo(1, 2);
  });
});
