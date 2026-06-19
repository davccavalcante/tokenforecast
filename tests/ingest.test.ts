import { describe, expect, it } from 'vitest';
import { isTokenForecastError } from '../src/errors.js';
import { bucketEvents, filterEvents, seriesValues, totalCost } from '../src/ingest/index.js';
import { DAY, event, SUNDAY } from './helpers.js';

describe('ingestion', () => {
  it('buckets events by day and zero-fills gaps', () => {
    const events = [
      event({ at: SUNDAY, cost: 1 }),
      event({ at: SUNDAY + 100, cost: 2 }),
      // Skip a day, then another event two days later.
      event({ at: SUNDAY + 2 * DAY, cost: 5 }),
    ];
    const series = bucketEvents(events, { granularity: 'day' });
    expect(series.granularity).toBe('day');
    expect(series.points).toHaveLength(3);
    expect(series.points[0]?.cost).toBeCloseTo(3, 6);
    expect(series.points[0]?.count).toBe(2);
    expect(series.points[1]?.cost).toBe(0); // zero-filled gap
    expect(series.points[1]?.count).toBe(0);
    expect(series.points[2]?.cost).toBeCloseTo(5, 6);
  });

  it('buckets by hour and by week', () => {
    const hourly = bucketEvents([event({ at: SUNDAY }), event({ at: SUNDAY + 3_600_000 })], {
      granularity: 'hour',
    });
    expect(hourly.points).toHaveLength(2);
    const weekly = bucketEvents([event({ at: SUNDAY }), event({ at: SUNDAY + 7 * DAY })], {
      granularity: 'week',
    });
    expect(weekly.points).toHaveLength(2);
  });

  it('totals tokens and selects a metric', () => {
    const series = bucketEvents([event({ at: SUNDAY, inputTokens: 10, outputTokens: 5, cost: 2 })]);
    expect(series.points[0]?.tokens).toBe(15);
    expect(seriesValues(series, 'tokens')).toEqual([15]);
    expect(seriesValues(series, 'count')).toEqual([1]);
    expect(seriesValues(series)).toEqual([2]);
  });

  it('totals and filters events', () => {
    const events = [
      event({ at: SUNDAY, model: 'gpt-4o', cost: 1 }),
      event({ at: SUNDAY, model: 'claude-opus-4', cost: 3 }),
    ];
    expect(totalCost(events)).toBeCloseTo(4, 6);
    expect(filterEvents(events, 'model', 'gpt-4o')).toHaveLength(1);
  });

  it('rejects an empty event list and malformed events', () => {
    expect(() => bucketEvents([])).toThrowError(/at least one event/);
    try {
      bucketEvents([event({ at: Number.NaN })]);
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(isTokenForecastError(error)).toBe(true);
    }
    expect(() => bucketEvents([event({ at: SUNDAY, cost: -1 })])).toThrowError(/non-negative/);
    expect(() => bucketEvents([event({ at: SUNDAY, provider: '' })])).toThrowError(/provider/);
  });
});
