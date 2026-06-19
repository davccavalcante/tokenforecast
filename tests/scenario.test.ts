import { describe, expect, it } from 'vitest';
import { isTokenForecastError } from '../src/errors.js';
import { priceEvent, repriceEvents, simulate } from '../src/scenario/index.js';
import type { PriceBook } from '../src/types.js';
import { event, SUNDAY } from './helpers.js';

const book: PriceBook = {
  'gpt-4-turbo': { inputPer1k: 0.01, outputPer1k: 0.03 },
  'gpt-4o': { inputPer1k: 0.0025, outputPer1k: 0.01 },
};

describe('scenario engine', () => {
  it('prices a single event by its token volume', () => {
    const cost = priceEvent(
      event({ at: SUNDAY, inputTokens: 1000, outputTokens: 1000 }),
      book['gpt-4-turbo'] as { inputPer1k: number; outputPer1k: number },
    );
    expect(cost).toBeCloseTo(0.04, 6);
  });

  it('reprices a set of events under a price book', () => {
    const events = [
      event({ at: SUNDAY, model: 'gpt-4-turbo', inputTokens: 1000, outputTokens: 1000 }),
    ];
    expect(repriceEvents(events, book)).toBeCloseTo(0.04, 6);
  });

  it('simulates a model swap and reports the savings', () => {
    const events = [
      event({ at: SUNDAY, model: 'gpt-4-turbo', inputTokens: 1000, outputTokens: 1000 }),
      event({ at: SUNDAY, model: 'gpt-4-turbo', inputTokens: 2000, outputTokens: 500 }),
    ];
    const result = simulate(events, {
      swaps: [{ from: 'gpt-4-turbo', to: 'gpt-4o' }],
      priceBook: book,
    });
    expect(result.baselineCost).toBeGreaterThan(result.scenarioCost);
    expect(result.delta).toBeLessThan(0);
    expect(result.savings).toBeGreaterThan(0);
  });

  it('throws ERR_UNKNOWN_MODEL when a model is missing from the book', () => {
    try {
      simulate([event({ at: SUNDAY, model: 'mystery' })], { swaps: [], priceBook: book });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(isTokenForecastError(error)).toBe(true);
      if (isTokenForecastError(error)) {
        expect(error.code).toBe('ERR_UNKNOWN_MODEL');
      }
    }
  });
});
