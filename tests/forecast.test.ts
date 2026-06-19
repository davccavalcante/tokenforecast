import { describe, expect, it } from 'vitest';
import { isTokenForecastError } from '../src/errors.js';
import { budgetForecast, forecast } from '../src/forecast/index.js';
import { bucketEvents } from '../src/ingest/index.js';
import { DAY, dailyEvents, event, SUNDAY } from './helpers.js';

describe('forecasting engine', () => {
  it('projects a horizon with a widening, non-negative interval and a backtest', () => {
    const series = bucketEvents(dailyEvents(42, { base: 20, trend: 0.4, amplitude: 4 }), {
      granularity: 'day',
    });
    const result = forecast(series, { horizon: 7, level: 0.9 });
    expect(result.points).toHaveLength(7);
    expect(result.level).toBe(0.9);
    expect(result.backtest.samples).toBeGreaterThan(0);
    for (const point of result.points) {
      expect(point.lower).toBeGreaterThanOrEqual(0);
      expect(point.lower).toBeLessThanOrEqual(point.mean);
      expect(point.mean).toBeLessThanOrEqual(point.upper);
    }
    // Interval widens with horizon.
    const first = result.points[0] as { upper: number; lower: number };
    const last = result.points[6] as { upper: number; lower: number };
    expect(last.upper - last.lower).toBeGreaterThan(first.upper - first.lower);
  });

  it('tracks a clean upward trend with low backtest error', () => {
    const series = bucketEvents(dailyEvents(40, { base: 50, trend: 1, amplitude: 0 }), {
      granularity: 'day',
    });
    const result = forecast(series, { horizon: 5 });
    // A pure linear trend should be forecast with small symmetric error.
    expect(result.backtest.smape).toBeLessThan(0.15);
    // Forecast continues upward.
    expect(result.points[4]?.mean ?? 0).toBeGreaterThan(result.points[0]?.mean ?? 0);
  });

  it('honors a forced method', () => {
    const series = bucketEvents(dailyEvents(30), { granularity: 'day' });
    expect(forecast(series, { method: 'ses' }).method).toBe('ses');
    expect(forecast(series, { method: 'holt' }).method).toBe('holt');
  });

  it('refuses to forecast on too little history', () => {
    const series = bucketEvents(
      [event({ at: SUNDAY, cost: 1 }), event({ at: SUNDAY + DAY, cost: 2 })],
      { granularity: 'day' },
    );
    try {
      forecast(series);
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(isTokenForecastError(error)).toBe(true);
    }
  });

  it('forecasts a budget breach and the bucket where it crosses', () => {
    const series = bucketEvents(dailyEvents(30, { base: 100, trend: 0, amplitude: 0 }), {
      granularity: 'day',
    });
    const result = forecast(series, { horizon: 7 });
    const tight = budgetForecast(result, 100); // far below the ~700 forecast total
    expect(tight.willExceed).toBe(true);
    expect(tight.exceedAt).toBeDefined();
    expect(tight.utilization).toBeGreaterThan(1);

    const loose = budgetForecast(result, 1_000_000);
    expect(loose.willExceed).toBe(false);
    expect(loose.exceedAt).toBeUndefined();
  });
});
