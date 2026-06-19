/**
 * Scenario engine: re-cost recorded spend under a what-if.
 *
 * This is component five of Token Forecast. It answers questions like, what if I had served this
 * traffic on gpt-4o instead of gpt-4-turbo. It reprices the exact recorded token volumes under a
 * caller-supplied price book, both for the original models and for the swapped ones, so the delta
 * isolates the model choice rather than a stale internal price table. Prices are never hardcoded;
 * the caller owns them, which is the mitigation for provider price changes.
 *
 * @packageDocumentation
 */

import { TokenForecastError } from '../errors.js';
import { round } from '../math.js';
import type {
  CostEvent,
  ModelPrice,
  ModelSwap,
  PriceBook,
  PriceShift,
  ScenarioResult,
} from '../types.js';

/** The cost of one event's token volume at a given unit price, in USD. */
export function priceEvent(event: CostEvent, price: ModelPrice): number {
  return (
    (event.inputTokens / 1000) * price.inputPer1k + (event.outputTokens / 1000) * price.outputPer1k
  );
}

/** Looks up a model in the price book, throwing `ERR_UNKNOWN_MODEL` if it is absent. */
function priceFor(book: PriceBook, model: string): ModelPrice {
  const price = book[model];
  if (price === undefined) {
    throw TokenForecastError.unknownModel(`model '${model}' is not in the price book`, { model });
  }
  return price;
}

/** Reprices a set of events under a price book, returning the total cost in USD. */
export function repriceEvents(events: readonly CostEvent[], book: PriceBook): number {
  let total = 0;
  for (const event of events) {
    total += priceEvent(event, priceFor(book, event.model));
  }
  return round(total);
}

/** Options for {@link simulate}. */
export interface ScenarioOptions {
  /** Model swaps to apply; spend on `from` is repriced as if it ran on `to`. */
  readonly swaps: readonly ModelSwap[];
  /** The price book covering every original and swapped-to model. */
  readonly priceBook: PriceBook;
}

/**
 * Simulates a model-swap scenario over recorded events.
 *
 * Baseline and scenario are both repriced from the same `priceBook` (baseline on the original
 * models, scenario on the swapped models), so `delta` and `savings` reflect only the swap. Throws
 * `ERR_UNKNOWN_MODEL` if any original or target model is missing from the book.
 */
export function simulate(events: readonly CostEvent[], options: ScenarioOptions): ScenarioResult {
  const swapMap = new Map<string, string>();
  for (const swap of options.swaps) {
    swapMap.set(swap.from, swap.to);
  }

  let baselineCost = 0;
  let scenarioCost = 0;
  for (const event of events) {
    baselineCost += priceEvent(event, priceFor(options.priceBook, event.model));
    const target = swapMap.get(event.model) ?? event.model;
    scenarioCost += priceEvent(event, priceFor(options.priceBook, target));
  }

  const delta = scenarioCost - baselineCost;
  return {
    baselineCost: round(baselineCost),
    scenarioCost: round(scenarioCost),
    delta: round(delta),
    savings: round(baselineCost > 0 ? -delta / baselineCost : 0),
  };
}

/** The effective cost per 1,000 tokens per model, derived from recorded events. */
function effectivePricePer1k(events: readonly CostEvent[]): Map<string, number> {
  const totals = new Map<string, { cost: number; tokens: number }>();
  for (const event of events) {
    const agg = totals.get(event.model) ?? { cost: 0, tokens: 0 };
    agg.cost += event.cost;
    agg.tokens += event.inputTokens + event.outputTokens;
    totals.set(event.model, agg);
  }
  const prices = new Map<string, number>();
  for (const [model, agg] of totals) {
    if (agg.tokens > 0) {
      prices.set(model, (agg.cost / agg.tokens) * 1000);
    }
  }
  return prices;
}

/** Options for {@link detectPriceShifts}. */
export interface PriceShiftOptions {
  /** Minimum relative change to flag, as a fraction; defaults to 0.05 (5 percent). */
  readonly threshold?: number;
}

/**
 * Detects models whose effective unit price moved between a baseline and a comparison window.
 *
 * This is the mitigation for the provider-price-change risk: a price change silently invalidates
 * forecasts trained on the old price, and this flags exactly which models drifted so their forecasts
 * can be retrained. The effective price is `total cost over total tokens` per model, so it needs no
 * external price feed and catches real billing changes. Results are ranked by absolute change.
 */
export function detectPriceShifts(
  before: readonly CostEvent[],
  after: readonly CostEvent[],
  options: PriceShiftOptions = {},
): PriceShift[] {
  const threshold = options.threshold ?? 0.05;
  const beforePrices = effectivePricePer1k(before);
  const afterPrices = effectivePricePer1k(after);

  const shifts: PriceShift[] = [];
  for (const [model, afterPrice] of afterPrices) {
    const beforePrice = beforePrices.get(model);
    if (beforePrice === undefined || beforePrice === 0) {
      continue;
    }
    const changePct = (afterPrice - beforePrice) / beforePrice;
    if (Math.abs(changePct) >= threshold) {
      shifts.push({
        model,
        before: round(beforePrice),
        after: round(afterPrice),
        changePct: round(changePct),
      });
    }
  }
  shifts.sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));
  return shifts;
}
