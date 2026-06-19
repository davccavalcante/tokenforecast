/**
 * The `tokenforecast` binary.
 *
 * Wires the real process streams and file system into {@link runCli} and exits with its return code.
 * All logic lives in `commands.ts` so it can be unit-tested in process; this file is the thin Node
 * shell. tsup prepends the `#!/usr/bin/env node` shebang at build time.
 *
 * @packageDocumentation
 */

import { readFileSync } from 'node:fs';
import process from 'node:process';
import { type CliIO, runCli } from './commands.js';

const io: CliIO = {
  argv: process.argv.slice(2),
  write: (text) => {
    process.stdout.write(text);
  },
  error: (text) => {
    process.stderr.write(text);
  },
  readFile: (path) => readFileSync(path, 'utf8'),
};

process.exit(runCli(io));
