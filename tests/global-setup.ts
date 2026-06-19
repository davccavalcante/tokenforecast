/**
 * Vitest global setup for the Token Forecast test suite.
 *
 * Runs once before the whole suite. It pins the process time zone to UTC so seasonal bucketing,
 * which keys on hour-of-day and day-of-week, is deterministic across machines. The library itself
 * takes its clock by injection and derives calendar fields from an explicit time zone option, so
 * this only guards test-side incidentals.
 *
 * @packageDocumentation
 */

export default function setup(): void {
  process.env.TZ = 'UTC';
}
