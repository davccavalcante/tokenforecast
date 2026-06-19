/**
 * Attribution analysis: explain a cost change by decomposing it across a dimension.
 *
 * This is component four of Token Forecast. Given a baseline window and a comparison window, it
 * answers the question an engineer actually asks during a cost spike, which feature, model, user, or
 * provider drove it. Each driver reports its before, after, delta, and share of the total change,
 * ranked by absolute impact, so the largest mover is first.
 *
 * @packageDocumentation
 */

import { round } from '../math.js';
import type { Attribution, AttributionRow, CostEvent, Dimension } from '../types.js';

/** The dimension value for an event, with a stable placeholder for missing values. */
function keyOf(event: CostEvent, dimension: Dimension): string {
  const value = event[dimension];
  return value === undefined || value === '' ? '(none)' : value;
}

/** Sums cost per dimension key across a set of events. */
function costByKey(events: readonly CostEvent[], dimension: Dimension): Map<string, number> {
  const map = new Map<string, number>();
  for (const event of events) {
    const key = keyOf(event, dimension);
    map.set(key, (map.get(key) ?? 0) + event.cost);
  }
  return map;
}

/**
 * Attributes the cost change from `before` to `after` across one dimension.
 *
 * Drivers are ranked by absolute delta, descending. `share` is each driver's signed fraction of the
 * total cost delta; when the total delta is zero, shares are reported as zero.
 */
export function attribute(
  before: readonly CostEvent[],
  after: readonly CostEvent[],
  dimension: Dimension,
): Attribution {
  const beforeMap = costByKey(before, dimension);
  const afterMap = costByKey(after, dimension);
  const keys = new Set<string>([...beforeMap.keys(), ...afterMap.keys()]);

  let totalBefore = 0;
  let totalAfter = 0;
  for (const value of beforeMap.values()) {
    totalBefore += value;
  }
  for (const value of afterMap.values()) {
    totalAfter += value;
  }
  const totalDelta = totalAfter - totalBefore;

  const rows: AttributionRow[] = [];
  for (const key of keys) {
    const beforeCost = beforeMap.get(key) ?? 0;
    const afterCost = afterMap.get(key) ?? 0;
    const delta = afterCost - beforeCost;
    rows.push({
      key,
      before: round(beforeCost),
      after: round(afterCost),
      delta: round(delta),
      share: round(totalDelta !== 0 ? delta / totalDelta : 0),
    });
  }
  rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  return {
    dimension,
    totalBefore: round(totalBefore),
    totalAfter: round(totalAfter),
    totalDelta: round(totalDelta),
    rows,
  };
}

/** Splits an event stream into a before window and an after window at a timestamp (epoch ms). */
export function splitAt(
  events: readonly CostEvent[],
  at: number,
): { before: CostEvent[]; after: CostEvent[] } {
  const before: CostEvent[] = [];
  const after: CostEvent[] = [];
  for (const event of events) {
    (event.at < at ? before : after).push(event);
  }
  return { before, after };
}
