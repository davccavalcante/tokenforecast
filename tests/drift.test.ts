import { describe, expect, it } from 'vitest';
import { detectDrift } from '../src/drift/index.js';
import { bucketEvents } from '../src/ingest/index.js';
import { DAY, event, SUNDAY } from './helpers.js';

/** A series that holds a level for `flat` days then steps to a new level for `shift` days. */
function stepSeries(flat: number, shift: number, low: number, high: number) {
  const events = [];
  for (let i = 0; i < flat; i += 1) {
    events.push(event({ at: SUNDAY + i * DAY, cost: low }));
  }
  for (let i = 0; i < shift; i += 1) {
    events.push(event({ at: SUNDAY + (flat + i) * DAY, cost: high }));
  }
  return bucketEvents(events, { granularity: 'day' });
}

describe('drift detection', () => {
  it('detects an upward step and reports where it began', () => {
    const series = stepSeries(15, 15, 10, 40);
    const report = detectDrift(series);
    expect(report.detected).toBe(true);
    expect(report.direction).toBe('up');
    expect(report.index).toBeGreaterThanOrEqual(15);
    expect(report.at).toBeDefined();
  });

  it('detects a downward step', () => {
    const series = stepSeries(15, 15, 40, 10);
    const report = detectDrift(series);
    expect(report.detected).toBe(true);
    expect(report.direction).toBe('down');
  });

  it('reports no drift on a flat series', () => {
    const series = stepSeries(20, 10, 10, 10);
    expect(detectDrift(series).detected).toBe(false);
  });

  it('reports no drift for a series shorter than four buckets', () => {
    const series = bucketEvents(
      [event({ at: SUNDAY, cost: 1 }), event({ at: SUNDAY + DAY, cost: 2 })],
      { granularity: 'day' },
    );
    expect(detectDrift(series).detected).toBe(false);
  });
});
