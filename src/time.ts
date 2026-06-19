/**
 * UTC calendar helpers for bucketing and seasonality.
 *
 * Everything keys on UTC so seasonal indices (hour of day, day of week) are stable regardless of
 * the host time zone. Internal to the package.
 *
 * @packageDocumentation
 */

import type { Granularity } from './types.js';

/** Milliseconds in one hour. */
export const HOUR_MS = 3_600_000;
/** Milliseconds in one day. */
export const DAY_MS = 86_400_000;
/** Milliseconds in one week. */
export const WEEK_MS = 604_800_000;

/** The bucket width in milliseconds for a granularity. */
export function bucketMs(granularity: Granularity): number {
  switch (granularity) {
    case 'hour':
      return HOUR_MS;
    case 'day':
      return DAY_MS;
    case 'week':
      return WEEK_MS;
  }
}

/** The start of the bucket containing `at`, aligned to UTC. Weeks start on Sunday. */
export function bucketStart(at: number, granularity: Granularity): number {
  switch (granularity) {
    case 'hour':
      return Math.floor(at / HOUR_MS) * HOUR_MS;
    case 'day':
      return Math.floor(at / DAY_MS) * DAY_MS;
    case 'week': {
      const dayStart = Math.floor(at / DAY_MS) * DAY_MS;
      const dow = new Date(dayStart).getUTCDay();
      return dayStart - dow * DAY_MS;
    }
  }
}

/** Hour of day in UTC, 0..23. */
export function hourOfDayUtc(at: number): number {
  return new Date(at).getUTCHours();
}

/** Day of week in UTC, 0 (Sunday) .. 6 (Saturday). */
export function dayOfWeekUtc(at: number): number {
  return new Date(at).getUTCDay();
}
