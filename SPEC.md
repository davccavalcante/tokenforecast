# @takk/tokenforecast - Technical Specification

**Version:** 1.0.0
**Status:** Stable
**License:** Apache-2.0

This document is the binding contract between `@takk/tokenforecast` and its consumers. Behavior described here is covered by SemVer: breaking changes require a major version bump and a deprecation cycle (see [SEMVER POLICY](#52-semver-policy)).

---

## 1. Purpose

`tokenforecast` is a universal, zero-runtime-dependency library and CLI that turns a stream of recorded Massive Intelligence (IM) cost events into forward-looking cost intelligence, transparently:

- **Bucketing** raw cost events into a uniform, gap-filled time series.
- **Decomposing** that series into trend, seasonality, and residual, and scoring anomalies.
- **Forecasting** future spend with an explicit prediction interval and a backtested error.
- **Attributing** a cost change to the provider, model, feature, or user that drove it.
- **Detecting** cost-behavior drift and effective unit-price shifts before they compound.
- **Simulating** what-if model swaps over a caller-supplied price book.

It is library-shaped, not service-shaped. There is no central server, no SaaS dependency, no SDK lock-in. The engine is classical and explainable (exponential smoothing with learned seasonality, robust anomaly scoring, Page-Hinkley drift, repricing scenarios). It is statistics, not opaque "machine learning": every forecast ships the backtested error that earned it. No code path embeds a provider price table; cost is always supplied by the caller.

---

## 2. Public surface

### 2.1 Entry points

The package ships nine subpath exports, each with separate `import` (ESM) and `require` (CJS) conditions and matching `.d.ts` / `.d.cts` files:

| Subpath | Default | Use |
|---|---|---|
| `.` | `./dist/index.{js,cjs}` | Core: `createForecaster`, every pure function, errors, types |
| `./ingest` | `./dist/ingest/index.{js,cjs}` | `bucketEvents`, `filterEvents`, `seriesValues`, `totalCost` |
| `./features` | `./dist/features/index.{js,cjs}` | `decompose`, `seasonalProfile`, `anomalies` |
| `./forecast` | `./dist/forecast/index.{js,cjs}` | `forecast`, `budgetForecast` |
| `./attribution` | `./dist/attribution/index.{js,cjs}` | `attribute`, `splitAt` |
| `./drift` | `./dist/drift/index.{js,cjs}` | `detectDrift` |
| `./scenario` | `./dist/scenario/index.{js,cjs}` | `simulate`, `repriceEvents`, `priceEvent`, `detectPriceShifts` |
| `./alkaline` | `./dist/alkaline/index.{js,cjs}` | `createMeterIngestor`, the optional `@takk/alkaline` bridge |
| `./edge` | `./dist/edge/index.{js,cjs}` | The full core under a `worker` condition for edge runtimes |
| `./package.json` | `./package.json` | Manifest access for tooling |

A `tokenforecast` binary is exposed via `package.json#bin -> ./dist/cli/index.js`.

The whole engine is Node-free, so `./edge` re-exports the entire core surface verbatim; there is no reduced subset.

### 2.2 Core API

#### `createForecaster(options?: ForecasterOptions): Forecaster`

A stateful facade that accumulates events and derives a fresh series on every query, so adding events and re-querying always reflects the latest data.

```ts
interface ForecasterOptions {
  granularity?: Granularity; // defaults to 'day'
}

interface Forecaster {
  add(events: CostEvent | readonly CostEvent[]): Forecaster;
  size(): number;
  total(): number;
  events(): readonly CostEvent[];
  series(): CostSeries;
  forecast(options?: ForecastOptions & { metric?: Metric }): Forecast;
  budget(budget: number, options?: ForecastOptions): BudgetForecast;
  seasonalProfile(metric?: Metric): SeasonalProfile;
  anomalies(options?: AnomalyOptions): AnomalyPoint[];
  attribute(at: number, dimension: Dimension): Attribution;
  drift(options?: DriftOptions): DriftReport;
  simulate(options: ScenarioOptions): ScenarioResult;
  priceShifts(at: number, options?: PriceShiftOptions): PriceShift[];
  reset(): void;
}
```

The facade is sugar. Every step is also exported as a pure function for callers who manage their own storage:

| Module | Functions |
|---|---|
| `ingest` | `bucketEvents`, `filterEvents`, `seriesValues`, `totalCost` |
| `features` | `decompose`, `seasonalProfile`, `anomalies` |
| `forecast` | `forecast`, `budgetForecast` |
| `attribution` | `attribute`, `splitAt` |
| `drift` | `detectDrift` |
| `scenario` | `simulate`, `repriceEvents`, `priceEvent`, `detectPriceShifts` |
| `alkaline` | `createMeterIngestor` |

#### `forecast(series: CostSeries, options?: ForecastOptions): Forecast`

Projects a series forward. The method is auto-selected by an out-of-sample rolling-origin backtest unless `options.method` forces one. When history is too thin to fit a smoothing model (fewer than four buckets) and `options.prior` is supplied, the call returns an honest, wide-interval `cold-start` forecast instead of throwing `ERR_INSUFFICIENT_DATA`. Prediction intervals are symmetric on the residual scale and clamped so the lower bound never falls below zero.

### 2.3 Error model

Token Forecast throws a single error type on purpose. There is no class hierarchy; branch on the stable `code`, never on the message.

```
Error
 └─ TokenForecastError   (carries a machine-readable `code` and optional `details`)
```

```ts
type TokenForecastErrorCode =
  | 'ERR_INVALID_INPUT'        // malformed event, series, or option
  | 'ERR_INSUFFICIENT_DATA'   // series too short to forecast or decompose
  | 'ERR_UNKNOWN_MODEL'       // scenario references a model absent from the price book
  | 'ERR_NOT_FOUND';          // missing series, dimension key, or record
```

`isTokenForecastError(value): value is TokenForecastError` is the exported type guard. `details` is safe to log and never contains secrets.

### 2.4 Data model

The atom is `CostEvent`; the rest of the surface is derived from arrays of it.

```ts
interface CostEvent {
  at: number;            // epoch milliseconds
  provider: string;      // 'openai', 'anthropic', 'google', ...
  model: string;         // 'gpt-4o', 'claude-opus-4', ...
  feature?: string;      // product feature or route, when known
  user?: string;         // tenant, user, or account, when known
  inputTokens: number;
  outputTokens: number;
  cost: number;          // USD, computed by the caller
}
```

The stable, SemVer-protected shapes are: `CostEvent`, `SeriesPoint`, `CostSeries`, `Granularity`, `Metric`, `BucketOptions`, `Decomposition`, `SeasonalProfile`, `AnomalyPoint`, `ForecastPoint`, `ForecastMethod`, `ColdStartPrior`, `Backtest`, `Forecast`, `ForecastOptions`, `Dimension`, `AttributionRow`, `Attribution`, `DriftReport`, `ModelPrice`, `PriceBook`, `ModelSwap`, `ScenarioResult`, `PriceShift`, `BudgetForecast`, plus the option bags `ForecasterOptions`, `AnomalyOptions`, `DriftOptions`, `ScenarioOptions`, `PriceShiftOptions`, `MeterIngestorOptions`, and `TokenMeterLike`.

---

## 3. Architecture

```
+-----------------------------------------+
| Caller code                             |
| const f = createForecaster()            |
| f.add(events).forecast({ horizon: 14 }) |
+-------------------+---------------------+
                    | array of CostEvent
                    v
+-----------------------------------------+
| ingest: bucketEvents                    |
| uniform, UTC-aligned, zero-filled       |
| CostSeries (cost, tokens, count)        |
+-------------------+---------------------+
                    | CostSeries
        +-----------+-----------+-----------------+-----------------+
        v           v           v                 v                 v
+-------------+ +---------+ +-----------+   +-------------+   +-------------+
| features    | | forecast| | drift     |   | attribution |   | scenario    |
| decompose   | | + cold  | | Page-     |   | per-dim     |   | reprice +   |
| seasonal    | | start + | | Hinkley   |   | cost-change |   | price-shift |
| anomalies   | | backtest| |           |   | drivers     |   | detection   |
+-------------+ +---------+ +-----------+   +-------------+   +-------------+
```

### 3.1 Ingestion

`bucketEvents` folds raw events into buckets aligned to the granularity in UTC, zero-filling empty buckets so spacing is uniform (every downstream model assumes this). Each `SeriesPoint` carries total `cost`, total `tokens` (input plus output), and `count`.

### 3.2 Feature engineering

- `decompose` additively splits a series into trend, seasonal, and residual components.
- `seasonalProfile` learns a multiplicative profile: a per-day-of-week index (UTC), and a per-hour-of-day index for hourly series. An index of `1` is an average bucket.
- `anomalies` scores each bucket with a robust z-score based on the median and the median absolute deviation, falling back to the standard deviation when the MAD is zero (more than half the buckets identical).

### 3.3 Forecasting engine

- Methods: `holt-winters` (level + trend + seasonality), `holt` (level + trend), `ses` (level only), `seasonal-naive` (last season repeated), and `cold-start` (Bayesian prior blend).
- Selection: the method with the lowest out-of-sample error on a rolling-origin backtest wins, unless `options.method` forces one.
- Intervals: symmetric on the residual scale via an inverse-normal quantile, clamped so `lower >= 0`.
- Backtest: `mape`, `smape` (both as fractions), `mae` (USD), and the `samples` held out, shipped on every forecast.
- Cold start: with fewer than four buckets and a `ColdStartPrior`, the prior mean is blended with the thin history through a conjugate normal-mean update; the prior number is the caller's, never fabricated, and the interval is widened to be honest about the uncertainty.

### 3.4 Attribution

`attribute(before, after, dimension)` decomposes a cost change across one of `provider | model | feature | user`, returning each driver's `before`, `after`, `delta`, and `share` of the total delta, ranked by absolute delta. `splitAt(events, at)` partitions events into the baseline and comparison windows around a timestamp.

### 3.5 Drift detection

`detectDrift` runs a two-sided Page-Hinkley test over the series and reports whether a change in cost behavior was detected, the index and bucket time of the change point, the `direction` (`up` or `down`), and the Page-Hinkley statistic at detection.

### 3.6 Scenario engine and price-shift detection

- `simulate` re-costs events under a what-if set of `ModelSwap`s and a caller-supplied `PriceBook`, returning the baseline cost, the scenario cost, the delta, and the savings fraction. A swap onto a model absent from the price book raises `ERR_UNKNOWN_MODEL`.
- `detectPriceShifts(before, after, options)` derives each model's effective unit price (total cost over total tokens) in two windows and flags models whose effective price moved. Because the effective price is derived from recorded data, it catches real billing changes with no external feed. Its limitation is documented honestly: a shift in the mix of input versus output tokens within a model can move the blended effective price without a true list-price change.

### 3.7 The `@takk/alkaline` bridge

`createMeterIngestor` adapts in-memory `@takk/alkaline` token-meter readings (shape described by `TokenMeterLike`) into `CostEvent`s. The bridge is structural: it imports no `@takk/alkaline` code and only reads the duck-typed reading shape, so `@takk/alkaline` stays an optional peer.

---

## 4. Operational SLOs

The library is small; targets here are runtime characteristics, not service SLOs.

| Target | Budget |
|---|---|
| Runtime dependencies (required) | 0 |
| ESM core bundle (`dist/index.js`, brotli) | <= 14 kB |
| CJS core bundle (`dist/index.cjs`, brotli) | <= 14 kB |
| `forecast` subpath (brotli) | <= 7 kB |
| `edge` ESM bundle (brotli) | <= 12 kB |
| Tarball size (full package) | <= 200 KB |
| Engines | Node >= 20.0.0 |
| Runtime (Node, Deno, Bun, edge/worker, browser bundlers) | full core in every target |

The bundle budgets are enforced in CI via `size-limit` (`.size-limit.json`); the rest are design intent and the basis for evaluating regressions.

---

## 5. Stability promise

### 5.1 What counts as the public API

For 1.0.0 onward:

- Every name exported from `./dist/index.{js,cjs,d.ts}` and from each subpath export.
- Every type, interface, function signature, and string-literal union variant reachable from those exports.
- The shape of every type listed in [§2.4](#24-data-model).
- The set of `TokenForecastErrorCode` values.
- The CLI flags and subcommands of `tokenforecast`.

Not part of the public API:

- Anything inside `src/` that is not re-exported from a documented entry point.
- The internal numerical implementation of a method, as long as its documented contract holds.
- The exact wording of error messages and CLI help text.
- The format of any debug output.

### 5.2 SemVer policy

| Change | Bump |
|---|---|
| Bug fix, internal refactor, doc-only | patch (`1.0.0 -> 1.0.1`) |
| New export, new optional field, new forecasting method | minor (`1.0.0 -> 1.1.0`) |
| Renaming/removing an export, signature change, result-shape change, CLI flag removal | major (`1.0.0 -> 2.0.0`) |

A change to which method `forecast` auto-selects for a given series is **not** breaking: selection is an implementation detail bounded by the documented backtest contract. Pin a method with `options.method` if you need byte-stable output.

### 5.3 Deprecation policy

Breaking a public API requires:

1. **Announce** the deprecation in a minor release of the current major: add `@deprecated` JSDoc on the export and a runtime `console.warn` (debounced once per process).
2. **Ship** the deprecated API for at least one further minor of the same major. Consumers must always have a non-deprecated path.
3. **Remove** only in the next major release, accompanied by a `MIGRATING.md` with a migration recipe.

Security-driven exceptions ship in the next patch across all supported majors with a `### Security` CHANGELOG entry.

### 5.4 License and provenance invariants

- License stays Apache-2.0 within a major.
- `NOTICE` is preserved verbatim in the tarball.
- Every release is published with `--provenance` (SLSA attestation by GitHub Actions). Consumers can verify via `npm view @takk/tokenforecast@<version> --json | jq .dist.attestations`.

---

## 6. Runtime expectations

- `tokenforecast` is a library; it makes no network calls and reads no environment at import time.
- Every function is pure: given the same events and options, it returns the same result. The `createForecaster` facade is the only stateful surface, and its state is the in-memory event array you fed it.
- Time handling is UTC throughout; bucket alignment and seasonal indices never depend on the host time zone.
- No function persists to disk. The CLI reads only the input file you point it at and writes to standard output.

---

## 7. Test surface

- Unit tests for ingestion, feature engineering, the forecasting engine (including cold-start), attribution, drift, the scenario engine, price-shift detection, the math and time primitives, the error model, and the `createForecaster` facade.
- CLI tests that run the command in-process and assert exit codes (sysexits convention: 0 success, 64 usage, 65 bad data, 66 unreadable input) and output.
- A dist smoke script (`scripts/smoke-dist.mjs`) that exercises the built artefact end-to-end, including the CLI exit codes and the cold-start path.

Coverage thresholds are enforced via `vitest.config.ts`. Current run (1.0.0): **53 tests passing across 12 suites**, `statements 95.92%, branches 82.59%, functions 99.05%, lines 95.87%`.

---

## 8. Non-goals (in 1.0)

- A hosted dashboard or SaaS. Token Forecast is an embeddable library; visualization is the caller's concern.
- A bundled provider price table. Prices go stale and vary by contract; the caller supplies cost and, for scenarios, a price book.
- Opaque "machine learning" or deep models. The engine is deliberately classical and explainable so every forecast ships an auditable backtested error.
- Causal attribution. Attribution and price-shift detection are descriptive decompositions of recorded data, not causal inference.
- Streaming or online updates. Each call recomputes from the supplied events; incremental fitting is deferred.

See [TASK.md](./TASK.md) for the live deferred-work list.
