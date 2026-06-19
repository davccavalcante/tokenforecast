import { describe, expect, it } from 'vitest';
import { type CliIO, runCli } from '../src/cli/commands.js';
import { dailyEvents } from './helpers.js';

/** An in-process CliIO with a virtual file system, so the suite never spawns a process. */
function makeIO(argv: readonly string[], files: Record<string, string> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIO = {
    argv,
    write: (text) => out.push(text),
    error: (text) => err.push(text),
    readFile: (path) => {
      const content = files[path];
      if (content === undefined) {
        throw new Error(`ENOENT: ${path}`);
      }
      return content;
    },
  };
  return { io, out: () => out.join(''), err: () => err.join('') };
}

const eventsJson = JSON.stringify(dailyEvents(40, { base: 20, trend: 0.5, amplitude: 3 }));

describe('tokenforecast CLI', () => {
  it('prints help and version', () => {
    const help = makeIO(['help']);
    expect(runCli(help.io)).toBe(0);
    expect(help.out()).toContain('tokenforecast');

    const version = makeIO(['version']);
    expect(runCli(version.io)).toBe(0);
    expect(version.out().trim()).toBe('1.0.0');

    // No command behaves like help.
    expect(runCli(makeIO([]).io)).toBe(0);
  });

  it('forecasts from a file, human and JSON', () => {
    const human = makeIO(['forecast', 'events.json', '--horizon', '5'], {
      'events.json': eventsJson,
    });
    expect(runCli(human.io)).toBe(0);
    expect(human.out()).toContain('method:');
    expect(human.out()).toContain('backtest:');

    const json = makeIO(['forecast', 'events.json', '--json', '--budget', '50'], {
      'events.json': eventsJson,
    });
    expect(runCli(json.io)).toBe(0);
    const parsed = JSON.parse(json.out());
    expect(parsed.forecast.points.length).toBeGreaterThan(0);
    expect(parsed.budget).toBeDefined();
  });

  it('runs drift and attribute commands', () => {
    const drift = makeIO(['drift', 'events.json'], { 'events.json': eventsJson });
    expect(runCli(drift.io)).toBe(0);

    const events = dailyEvents(10);
    const at = events[5]?.at ?? 0;
    const attribute = makeIO(['attribute', 'events.json', '--at', String(at), '--by', 'feature'], {
      'events.json': JSON.stringify(events),
    });
    expect(runCli(attribute.io)).toBe(0);
    expect(attribute.out()).toContain('cost change across feature');
  });

  it('returns sysexits codes for usage, bad data, and missing input', () => {
    // Missing path: usage error.
    expect(runCli(makeIO(['forecast']).io)).toBe(64);
    // Unknown command: usage error.
    expect(runCli(makeIO(['frobnicate']).io)).toBe(64);
    // attribute without --at: usage error.
    expect(runCli(makeIO(['attribute', 'events.json'], { 'events.json': eventsJson }).io)).toBe(64);
    // Unreadable file: no input.
    expect(runCli(makeIO(['forecast', 'missing.json']).io)).toBe(66);
    // Non-array payload: bad data.
    expect(runCli(makeIO(['forecast', 'bad.json'], { 'bad.json': '{"not":"an array"}' }).io)).toBe(
      65,
    );
    // Invalid granularity: bad data.
    const badGranularity = makeIO(['forecast', 'events.json', '--granularity', 'fortnight'], {
      'events.json': eventsJson,
    });
    expect(runCli(badGranularity.io)).toBe(65);
  });
});
