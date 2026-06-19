/**
 * Deterministic synthetic data for the test suite. No randomness, so assertions are stable.
 */

import type { CostEvent } from '../src/types.js';

/** Milliseconds in a day. */
export const DAY = 86_400_000;
/** Milliseconds in an hour. */
export const HOUR = 3_600_000;
/** 2026-01-04 00:00 UTC is a Sunday (day of week 0), a stable anchor for seasonal tests. */
export const SUNDAY = Date.UTC(2026, 0, 4);

/** Builds one cost event with sensible defaults. */
export function event(overrides: Partial<CostEvent> & Pick<CostEvent, 'at'>): CostEvent {
  return {
    provider: 'openai',
    model: 'gpt-4o',
    feature: 'chat',
    user: 'acme',
    inputTokens: 1000,
    outputTokens: 500,
    cost: 0.01,
    ...overrides,
  };
}

/**
 * One event per day for `days` days, with a linear trend and a fixed weekly seasonal shape, so a
 * forecaster has something real to learn. Fully deterministic.
 */
export function dailyEvents(
  days: number,
  options: { base?: number; trend?: number; amplitude?: number; start?: number } = {},
): CostEvent[] {
  const base = options.base ?? 10;
  const trend = options.trend ?? 0.5;
  const amplitude = options.amplitude ?? 3;
  const start = options.start ?? SUNDAY;
  const events: CostEvent[] = [];
  for (let i = 0; i < days; i += 1) {
    const seasonal = amplitude * Math.sin((2 * Math.PI * i) / 7);
    const cost = Math.max(0, base + trend * i + seasonal);
    events.push(event({ at: start + i * DAY, cost, outputTokens: Math.round(cost * 100) }));
  }
  return events;
}
