import { defineConfig } from 'tsup';

/**
 * Build configuration for @takk/tokenforecast.
 *
 * Nine library entry points (dual ESM + CJS, each with its own .d.ts) plus the Node-only CLI
 * (ESM with shebang). Every library bundle is platform-neutral and pulls no Node built-in, so the
 * whole forecasting surface (ingest, features, forecast, attribution, drift, scenario, the alkaline
 * adapter, and edge) is importable in browsers, edge runtimes, and embedded targets. The CLI is the
 * only Node-targeted artifact; it reads files and stdin through `node:fs` and `node:process`.
 */
export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      'ingest/index': 'src/ingest/index.ts',
      'features/index': 'src/features/index.ts',
      'forecast/index': 'src/forecast/index.ts',
      'attribution/index': 'src/attribution/index.ts',
      'drift/index': 'src/drift/index.ts',
      'scenario/index': 'src/scenario/index.ts',
      'alkaline/index': 'src/alkaline/index.ts',
      'edge/index': 'src/edge/index.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    treeshake: true,
    splitting: false,
    minify: false,
    target: 'es2022',
    platform: 'neutral',
    removeNodeProtocol: false,
    external: [/^node:/],
  },
  {
    entry: {
      'cli/index': 'src/cli/index.ts',
    },
    format: ['esm'],
    dts: false,
    sourcemap: true,
    clean: false,
    treeshake: true,
    splitting: false,
    minify: false,
    target: 'es2022',
    platform: 'node',
    banner: {
      js: '#!/usr/bin/env node',
    },
  },
]);
