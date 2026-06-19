/**
 * Bridge: feed @takk/alkaline token-meter charges straight into Token Forecast ingestion.
 *
 * Alkaline's runtime emits a token charge per durable step through a `TokenMeter`. This adapter is a
 * meter the runtime accepts, turning every charge into a normalized {@link CostEvent} you can later
 * bucket and forecast. It imports nothing from @takk/alkaline: the meter shape is reproduced
 * structurally, so the optional-peer, zero-dependency promise holds and the bridge works whether or
 * not Alkaline is installed.
 *
 * @packageDocumentation
 */

import type { CostEvent } from '../types.js';

/**
 * The structural shape of an `@takk/alkaline` `TokenMeter`. Reproduced here so this adapter needs no
 * import. An object of this shape is assignable to `createRuntime({ meter })`.
 */
export interface TokenMeterLike {
  /** Records that `tokens` were charged by `execution`, with an optional label. */
  record(execution: string, tokens: number, label?: string): void;
}

/** Options for {@link createMeterIngestor}. */
export interface MeterIngestorOptions {
  /** The provider to stamp on each event, a constant or derived from the charge label. */
  readonly provider?: string | ((label: string | undefined) => string);
  /** The model to stamp on each event, a constant or derived from the charge label. */
  readonly model?: string | ((label: string | undefined) => string);
  /** The feature to stamp on each event, derived from the charge label. */
  readonly feature?: (label: string | undefined) => string | undefined;
  /**
   * Converts a token charge into a USD cost. Supply this or `pricePer1kTokens`; if neither is given,
   * cost is recorded as 0 and only token volumes are forecastable.
   */
  readonly costOf?: (tokens: number, label: string | undefined) => number;
  /** A flat price per 1,000 tokens, in USD, used when `costOf` is absent. */
  readonly pricePer1kTokens?: number;
  /** The timestamp source for each event, epoch milliseconds; defaults to `Date.now`. */
  readonly now?: () => number;
}

/** Resolves a constant-or-function option against the charge label. */
function resolve(
  value: string | ((label: string | undefined) => string) | undefined,
  label: string | undefined,
  fallback: string,
): string {
  if (typeof value === 'function') {
    return value(label);
  }
  return value ?? fallback;
}

/**
 * Creates a meter you can hand to `@takk/alkaline`'s `createRuntime({ meter })`, plus a drain to
 * collect what it captured.
 *
 * Every token charge becomes a {@link CostEvent}; the charge's split between input and output tokens
 * is unknown to the meter, so all tokens are recorded as output (the more expensive side, a
 * conservative default for cost). Call `drain()` to take and clear the buffered events for bucketing.
 */
export function createMeterIngestor(options: MeterIngestorOptions = {}): {
  readonly meter: TokenMeterLike;
  readonly drain: () => CostEvent[];
  readonly size: () => number;
} {
  const buffer: CostEvent[] = [];
  const now = options.now ?? Date.now;

  const meter: TokenMeterLike = {
    record(_execution, tokens, label) {
      const cost =
        options.costOf?.(tokens, label) ??
        (options.pricePer1kTokens !== undefined ? (tokens / 1000) * options.pricePer1kTokens : 0);
      const feature = options.feature?.(label);
      buffer.push({
        at: now(),
        provider: resolve(options.provider, label, 'unknown'),
        model: resolve(options.model, label, 'unknown'),
        inputTokens: 0,
        outputTokens: tokens,
        cost,
        ...(feature !== undefined ? { feature } : {}),
      });
    },
  };

  return {
    meter,
    drain: () => buffer.splice(0, buffer.length),
    size: () => buffer.length,
  };
}
