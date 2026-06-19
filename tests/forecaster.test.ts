import { describe, expect, it } from 'vitest';
import { createForecaster } from '../src/index.js';
import type { PriceBook } from '../src/types.js';
import { DAY, dailyEvents, event, SUNDAY } from './helpers.js';

describe('createForecaster facade', () => {
  it('accumulates events and composes the engine', () => {
    const tf = createForecaster({ granularity: 'day' });
    tf.add(dailyEvents(30)).add(event({ at: SUNDAY + 30 * DAY, cost: 99 }));
    expect(tf.size()).toBe(31);
    expect(tf.total()).toBeGreaterThan(0);
    expect(tf.events()).toHaveLength(31);

    const series = tf.series();
    expect(series.points.length).toBeGreaterThan(0);

    const f = tf.forecast({ horizon: 7 });
    expect(f.points).toHaveLength(7);

    const budget = tf.budget(1, { horizon: 7 });
    expect(budget.willExceed).toBe(true);

    const profile = tf.seasonalProfile();
    expect(profile.dayOfWeek).toHaveLength(7);

    expect(tf.anomalies().length).toBe(series.points.length);
    expect(typeof tf.drift().detected).toBe('boolean');
  });

  it('attributes a change across a split timestamp', () => {
    const tf = createForecaster();
    tf.add([
      event({ at: SUNDAY, feature: 'chat', cost: 5 }),
      event({ at: SUNDAY + DAY, feature: 'chat', cost: 50 }),
    ]);
    const attribution = tf.attribute(SUNDAY + DAY, 'feature');
    expect(attribution.totalDelta).toBeCloseTo(45, 6);
  });

  it('simulates a scenario and resets', () => {
    const book: PriceBook = {
      'gpt-4-turbo': { inputPer1k: 0.01, outputPer1k: 0.03 },
      'gpt-4o': { inputPer1k: 0.0025, outputPer1k: 0.01 },
    };
    const tf = createForecaster();
    tf.add(event({ at: SUNDAY, model: 'gpt-4-turbo', inputTokens: 1000, outputTokens: 1000 }));
    const result = tf.simulate({ swaps: [{ from: 'gpt-4-turbo', to: 'gpt-4o' }], priceBook: book });
    expect(result.savings).toBeGreaterThan(0);

    tf.reset();
    expect(tf.size()).toBe(0);
  });
});
