import { describe, expect, it } from 'vitest';
import { attribute, splitAt } from '../src/attribution/index.js';
import type { CostEvent } from '../src/types.js';
import { DAY, event, SUNDAY } from './helpers.js';

/** A cost event with no `feature` dimension, for the missing-value placeholder test. */
function featureless(cost: number): CostEvent {
  return { at: SUNDAY, provider: 'openai', model: 'gpt-4o', inputTokens: 0, outputTokens: 0, cost };
}

describe('attribution', () => {
  const before = [
    event({ at: SUNDAY, feature: 'chat', cost: 10 }),
    event({ at: SUNDAY, feature: 'search', cost: 5 }),
  ];
  const after = [
    event({ at: SUNDAY + DAY, feature: 'chat', cost: 40 }),
    event({ at: SUNDAY + DAY, feature: 'search', cost: 6 }),
  ];

  it('ranks drivers of cost change by absolute delta', () => {
    const result = attribute(before, after, 'feature');
    expect(result.totalBefore).toBeCloseTo(15, 6);
    expect(result.totalAfter).toBeCloseTo(46, 6);
    expect(result.totalDelta).toBeCloseTo(31, 6);
    expect(result.rows[0]?.key).toBe('chat'); // biggest mover first
    expect(result.rows[0]?.delta).toBeCloseTo(30, 6);
    expect(result.rows[0]?.share).toBeCloseTo(30 / 31, 4);
  });

  it('uses a placeholder for a missing dimension value', () => {
    const result = attribute([featureless(1)], [featureless(2)], 'feature');
    expect(result.rows[0]?.key).toBe('(none)');
  });

  it('reports zero shares when the total delta is zero', () => {
    const flat = attribute(
      [event({ at: SUNDAY, model: 'a', cost: 5 })],
      [event({ at: SUNDAY, model: 'a', cost: 5 })],
      'model',
    );
    expect(flat.totalDelta).toBe(0);
    expect(flat.rows[0]?.share).toBe(0);
  });

  it('splits an event stream at a timestamp', () => {
    const events = [
      event({ at: SUNDAY, cost: 1 }),
      event({ at: SUNDAY + DAY, cost: 2 }),
      event({ at: SUNDAY + 2 * DAY, cost: 3 }),
    ];
    const { before: lhs, after: rhs } = splitAt(events, SUNDAY + DAY);
    expect(lhs).toHaveLength(1);
    expect(rhs).toHaveLength(2);
  });
});
