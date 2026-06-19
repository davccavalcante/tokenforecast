/**
 * The `tokenforecast` command logic, decoupled from the process for in-process testing.
 *
 * Every side effect (argv, stdout, stderr, file reads) arrives through {@link CliIO}, so the suite
 * drives the CLI without spawning a process. The bin wires the real streams. Exit codes follow the
 * sysexits convention: 0 success, 64 usage error, 65 bad input data, 66 input not readable.
 *
 * @packageDocumentation
 */

import { attribute, splitAt } from '../attribution/index.js';
import { detectDrift } from '../drift/index.js';
import { TokenForecastError } from '../errors.js';
import { budgetForecast, forecast } from '../forecast/index.js';
import { bucketEvents } from '../ingest/index.js';
import type { CostEvent, Dimension, Forecast, Granularity } from '../types.js';
import { flagNumber, flagString, parseArgs } from './args.js';

/** The package version, kept in sync with package.json at release time. */
const VERSION = '1.0.0';

/** Injected process surface so commands are pure and testable. */
export interface CliIO {
  /** The argv tail after the binary name. */
  readonly argv: readonly string[];
  /** Writes to standard output. */
  write(text: string): void;
  /** Writes to standard error. */
  error(text: string): void;
  /** Reads a file as UTF-8 text; may throw if the path is unreadable. */
  readFile(path: string): string;
}

const HELP = `tokenforecast, the weather forecast for LLM spend

Usage:
  tokenforecast forecast <events.json> [--granularity day|hour|week] [--horizon N] [--level 0.9] [--budget USD] [--json]
  tokenforecast drift <events.json> [--granularity day|hour|week] [--json]
  tokenforecast attribute <events.json> --at <epoch-ms> --by provider|model|feature|user [--json]
  tokenforecast version
  tokenforecast help

<events.json> is a JSON array of cost events:
  [{ "at": 1750000000000, "provider": "openai", "model": "gpt-4o",
     "feature": "chat", "user": "acme", "inputTokens": 1200, "outputTokens": 800, "cost": 0.018 }]

Cost is supplied by you; Token Forecast never embeds a provider price table.
`;

/** Validates a granularity flag, throwing a usage-shaped error otherwise. */
function asGranularity(value: string): Granularity {
  if (value === 'hour' || value === 'day' || value === 'week') {
    return value;
  }
  throw TokenForecastError.invalidInput(`granularity must be hour, day, or week, got '${value}'`);
}

/** Validates a dimension flag. */
function asDimension(value: string): Dimension {
  if (value === 'provider' || value === 'model' || value === 'feature' || value === 'user') {
    return value;
  }
  throw TokenForecastError.invalidInput(
    `--by must be provider, model, feature, or user, got '${value}'`,
  );
}

/** Reads and parses an events file into an array, throwing on a non-array payload. */
function loadEvents(io: CliIO, path: string): CostEvent[] {
  const parsed: unknown = JSON.parse(io.readFile(path));
  if (!Array.isArray(parsed)) {
    throw TokenForecastError.invalidInput('events file must contain a JSON array of cost events');
  }
  return parsed as CostEvent[];
}

/** Extracts a human-readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Formats a forecast for the terminal. */
function formatForecast(result: Forecast): string {
  const lines: string[] = [];
  lines.push(`method:   ${result.method}`);
  lines.push(`interval: ${Math.round(result.level * 100)}%`);
  lines.push(
    `backtest: sMAPE ${(result.backtest.smape * 100).toFixed(1)}%, MAPE ${(result.backtest.mape * 100).toFixed(1)}%, MAE ${result.backtest.mae.toFixed(4)} (${result.backtest.samples} held out)`,
  );
  lines.push('');
  lines.push('date                      mean      lower      upper');
  for (const point of result.points) {
    const date = new Date(point.at).toISOString();
    lines.push(
      `${date}  ${point.mean.toFixed(4).padStart(9)}  ${point.lower.toFixed(4).padStart(9)}  ${point.upper.toFixed(4).padStart(9)}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** `forecast` command. */
function cmdForecast(
  io: CliIO,
  positionals: readonly string[],
  flags: Readonly<Record<string, string | boolean>>,
): number {
  const path = positionals[1];
  if (path === undefined) {
    io.error('usage: tokenforecast forecast <events.json> [--horizon N] [--level 0.9] [--json]\n');
    return 64;
  }
  let events: CostEvent[];
  try {
    events = loadEvents(io, path);
  } catch (error) {
    io.error(`tokenforecast: ${messageOf(error)}\n`);
    return error instanceof TokenForecastError ? 65 : 66;
  }
  try {
    const granularity = asGranularity(flagString(flags, 'granularity', 'day'));
    const series = bucketEvents(events, { granularity });
    const result = forecast(series, {
      horizon: flagNumber(flags, 'horizon', granularity === 'hour' ? 24 : 7),
      level: flagNumber(flags, 'level', 0.9),
    });
    if (flags.json === true) {
      const budget = flagNumber(flags, 'budget', Number.NaN);
      const payload = Number.isFinite(budget)
        ? { forecast: result, budget: budgetForecast(result, budget) }
        : result;
      io.write(`${JSON.stringify(payload, null, 2)}\n`);
    } else {
      io.write(formatForecast(result));
      const budget = flagNumber(flags, 'budget', Number.NaN);
      if (Number.isFinite(budget)) {
        const b = budgetForecast(result, budget);
        io.write(
          `\nbudget:   ${b.willExceed ? 'WILL EXCEED' : 'within budget'} (${(b.utilization * 100).toFixed(0)}% of ${budget})\n`,
        );
      }
    }
    return 0;
  } catch (error) {
    io.error(`tokenforecast: ${messageOf(error)}\n`);
    return 65;
  }
}

/** `drift` command. */
function cmdDrift(
  io: CliIO,
  positionals: readonly string[],
  flags: Readonly<Record<string, string | boolean>>,
): number {
  const path = positionals[1];
  if (path === undefined) {
    io.error('usage: tokenforecast drift <events.json> [--granularity day] [--json]\n');
    return 64;
  }
  let events: CostEvent[];
  try {
    events = loadEvents(io, path);
  } catch (error) {
    io.error(`tokenforecast: ${messageOf(error)}\n`);
    return error instanceof TokenForecastError ? 65 : 66;
  }
  try {
    const granularity = asGranularity(flagString(flags, 'granularity', 'day'));
    const report = detectDrift(bucketEvents(events, { granularity }));
    if (flags.json === true) {
      io.write(`${JSON.stringify(report, null, 2)}\n`);
    } else if (report.detected) {
      io.write(
        `drift ${report.direction} detected at ${new Date(report.at ?? 0).toISOString()} (statistic ${report.magnitude})\n`,
      );
    } else {
      io.write('no drift detected\n');
    }
    return 0;
  } catch (error) {
    io.error(`tokenforecast: ${messageOf(error)}\n`);
    return 65;
  }
}

/** `attribute` command. */
function cmdAttribute(
  io: CliIO,
  positionals: readonly string[],
  flags: Readonly<Record<string, string | boolean>>,
): number {
  const path = positionals[1];
  if (path === undefined) {
    io.error(
      'usage: tokenforecast attribute <events.json> --at <epoch-ms> --by <dimension> [--json]\n',
    );
    return 64;
  }
  let events: CostEvent[];
  try {
    events = loadEvents(io, path);
  } catch (error) {
    io.error(`tokenforecast: ${messageOf(error)}\n`);
    return error instanceof TokenForecastError ? 65 : 66;
  }
  try {
    const at = flagNumber(flags, 'at', Number.NaN);
    if (!Number.isFinite(at)) {
      io.error('tokenforecast: attribute requires --at <epoch-ms>\n');
      return 64;
    }
    const dimension = asDimension(flagString(flags, 'by', 'model'));
    const { before, after } = splitAt(events, at);
    const result = attribute(before, after, dimension);
    if (flags.json === true) {
      io.write(`${JSON.stringify(result, null, 2)}\n`);
    } else {
      io.write(
        `cost change across ${dimension}: ${result.totalDelta >= 0 ? '+' : ''}${result.totalDelta}\n`,
      );
      for (const row of result.rows.slice(0, 10)) {
        io.write(
          `  ${row.key.padEnd(24)} ${row.delta >= 0 ? '+' : ''}${row.delta.toFixed(4).padStart(10)}  (${(row.share * 100).toFixed(0)}%)\n`,
        );
      }
    }
    return 0;
  } catch (error) {
    io.error(`tokenforecast: ${messageOf(error)}\n`);
    return 65;
  }
}

/** Runs the CLI against an injected IO surface and returns the process exit code. */
export function runCli(io: CliIO): number {
  const { positionals, flags } = parseArgs(io.argv);
  const command = positionals[0];

  switch (command) {
    case undefined:
    case 'help':
    case '--help':
      io.write(HELP);
      return 0;
    case 'version':
    case '--version':
      io.write(`${VERSION}\n`);
      return 0;
    case 'forecast':
      return cmdForecast(io, positionals, flags);
    case 'drift':
      return cmdDrift(io, positionals, flags);
    case 'attribute':
      return cmdAttribute(io, positionals, flags);
    default:
      io.error(`tokenforecast: unknown command '${command}'\n`);
      io.error("run 'tokenforecast help' for usage\n");
      return 64;
  }
}
