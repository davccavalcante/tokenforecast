/**
 * Distribution smoke test for @takk/tokenforecast.
 *
 * Exercises the BUILT artifacts in dist/ exactly as a consumer would: the ESM and CJS core, every
 * secondary entry, and the compiled CLI run as a single Node process (never through a tsx wrapper,
 * so the exit codes are the CLI's own). Any failure throws and exits non-zero, so it gates
 * publishing. Run after `pnpm build`.
 */

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

/** Asserts a condition, throwing a labeled error on failure. */
function assert(condition, label) {
  if (!condition) {
    throw new Error(`smoke assertion failed: ${label}`);
  }
}

const checks = [];
function check(label, fn) {
  checks.push({ label, fn });
}

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 4);

/** A deterministic daily series with trend and weekly seasonality. */
function events(days) {
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const cost = 20 + 0.5 * i + 3 * Math.sin((2 * Math.PI * i) / 7);
    out.push({
      at: START + i * DAY,
      provider: 'openai',
      model: 'gpt-4o',
      feature: 'chat',
      user: 'acme',
      inputTokens: 1000,
      outputTokens: 500,
      cost: Math.max(0, cost),
    });
  }
  return out;
}

check('ESM core forecasts a series with a prediction interval', async () => {
  const { createForecaster } = await import('../dist/index.js');
  const tf = createForecaster({ granularity: 'day' }).add(events(40));
  const result = tf.forecast({ horizon: 7 });
  assert(result.points.length === 7, 'seven forecast points');
  assert(result.points[0].lower <= result.points[0].mean, 'lower below mean');
  assert(result.points[0].mean <= result.points[0].upper, 'mean below upper');
  assert(result.backtest.samples > 0, 'backtest ran');
});

check('cold-start forecasts thin history from a prior instead of throwing', async () => {
  const { forecast, bucketEvents } = await import('../dist/index.js');
  const thin = [0, 1, 2].map((i) => ({
    at: START + i * DAY,
    provider: 'openai',
    model: 'gpt-4o',
    inputTokens: 100,
    outputTokens: 100,
    cost: 12,
  }));
  const result = forecast(bucketEvents(thin, { granularity: 'day' }), {
    prior: { mean: 10, uncertainty: 0.5 },
    horizon: 7,
  });
  assert(result.method === 'cold-start', 'cold-start method');
  assert(result.points.length === 7, 'seven cold-start points');
  assert(result.points[0].upper > result.points[0].lower, 'honest band');
});

check('CJS core loads', () => {
  const cjs = require('../dist/index.cjs');
  assert(typeof cjs.createForecaster === 'function', 'cjs createForecaster');
  assert(typeof cjs.forecast === 'function', 'cjs forecast');
  assert(typeof cjs.detectPriceShifts === 'function', 'cjs detectPriceShifts');
});

check('scenario entry reprices a model swap', async () => {
  const { simulate } = await import('../dist/scenario/index.js');
  const book = {
    'gpt-4-turbo': { inputPer1k: 0.01, outputPer1k: 0.03 },
    'gpt-4o': { inputPer1k: 0.0025, outputPer1k: 0.01 },
  };
  const result = simulate(
    [
      {
        at: START,
        provider: 'openai',
        model: 'gpt-4-turbo',
        inputTokens: 1000,
        outputTokens: 1000,
        cost: 0.04,
      },
    ],
    { swaps: [{ from: 'gpt-4-turbo', to: 'gpt-4o' }], priceBook: book },
  );
  assert(result.savings > 0, 'swap saves money');
});

check('alkaline meter bridge captures a charge', async () => {
  const { createMeterIngestor } = await import('../dist/alkaline/index.js');
  const ingestor = createMeterIngestor({ pricePer1kTokens: 0.01, now: () => START });
  ingestor.meter.record('exe', 1000, 'chat');
  assert(ingestor.drain().length === 1, 'one event captured');
});

check('every secondary entry loads', async () => {
  const entries = ['ingest', 'features', 'forecast', 'attribution', 'drift', 'scenario', 'alkaline', 'edge'];
  for (const entry of entries) {
    const module = await import(`../dist/${entry}/index.js`);
    assert(Object.keys(module).length > 0, `${entry} has exports`);
  }
});

check('compiled CLI runs as a single node process with correct exit codes', () => {
  const cliPath = fileURLToPath(new URL('../dist/cli/index.js', import.meta.url));
  const version = spawnSync('node', [cliPath, 'version'], { encoding: 'utf8' });
  assert(version.status === 0, 'cli version exit 0');
  assert(version.stdout.trim() === '1.0.0', 'cli version prints 1.0.0');

  const help = spawnSync('node', [cliPath, 'help'], { encoding: 'utf8' });
  assert(help.status === 0, 'cli help exit 0');
  assert(help.stdout.includes('tokenforecast'), 'cli help mentions tokenforecast');

  const unknown = spawnSync('node', [cliPath, 'frobnicate'], { encoding: 'utf8' });
  assert(unknown.status === 64, 'cli unknown command exit 64');
});

let failures = 0;
for (const { label, fn } of checks) {
  try {
    await fn();
    process.stdout.write(`ok   ${label}\n`);
  } catch (error) {
    failures += 1;
    process.stdout.write(`FAIL ${label}: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

if (failures > 0) {
  process.stdout.write(`\n${failures} smoke check(s) failed.\n`);
  process.exit(1);
}
process.stdout.write(`\nall ${checks.length} smoke checks passed.\n`);
