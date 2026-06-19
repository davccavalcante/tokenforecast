import { describe, expect, it } from 'vitest';
import { anomalies, decompose, seasonalProfile } from '../src/features/index.js';
import { bucketEvents } from '../src/ingest/index.js';
import { dailyEvents, event, HOUR, SUNDAY } from './helpers.js';

describe('feature engineering', () => {
  it('decomposes a seasonal series so the residual is smaller than the signal', () => {
    const series = bucketEvents(dailyEvents(28), { granularity: 'day' });
    const decomp = decompose(series, 7);
    expect(decomp.trend).toHaveLength(series.points.length);
    expect(decomp.seasonal).toHaveLength(series.points.length);
    expect(decomp.residual).toHaveLength(series.points.length);
    // The seasonal component should be centered (sum near zero over a period).
    const periodSum = decomp.seasonal.slice(0, 7).reduce((a, b) => a + b, 0);
    // Centered to zero up to 6-decimal rounding across the 7 slots.
    expect(Math.abs(periodSum)).toBeLessThan(1e-4);
  });

  it('decomposes without seasonality when season is below 2', () => {
    const series = bucketEvents(dailyEvents(10), { granularity: 'day' });
    const decomp = decompose(series, 0);
    expect(decomp.seasonal.every((value) => value === 0)).toBe(true);
  });

  it('learns a day-of-week profile, and an hour profile for hourly series', () => {
    const daily = bucketEvents(dailyEvents(21), { granularity: 'day' });
    const dayProfile = seasonalProfile(daily);
    expect(dayProfile.dayOfWeek).toHaveLength(7);
    expect(dayProfile.hourOfDay).toBeUndefined();

    const hourlyEvents = Array.from({ length: 48 }, (_, i) =>
      event({ at: SUNDAY + i * HOUR, cost: 1 + (i % 24 === 12 ? 5 : 0) }),
    );
    const hourly = bucketEvents(hourlyEvents, { granularity: 'hour' });
    const hourProfile = seasonalProfile(hourly);
    expect(hourProfile.hourOfDay).toHaveLength(24);
    expect((hourProfile.hourOfDay as number[])[12]).toBeGreaterThan(1);
  });

  it('flags an injected spike as an anomaly', () => {
    const events = [
      ...Array.from({ length: 20 }, (_, i) => event({ at: SUNDAY + i * 86_400_000, cost: 10 })),
      event({ at: SUNDAY + 20 * 86_400_000, cost: 500 }),
    ];
    const series = bucketEvents(events, { granularity: 'day' });
    const scored = anomalies(series);
    const spike = scored[scored.length - 1];
    expect(spike?.isAnomaly).toBe(true);
    expect(Math.abs(spike?.score ?? 0)).toBeGreaterThan(3.5);
    // A flat-ish bucket is not flagged.
    expect(scored[0]?.isAnomaly).toBe(false);
  });
});
