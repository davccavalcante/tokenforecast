/**
 * Edge entry point for Token Forecast.
 *
 * The entire forecasting engine is pure and imports no Node built-in, so the edge bundle is the full
 * core surface, importable unchanged in Cloudflare Workers, Vercel Edge, Deno, Bun, and the browser.
 * Only the `tokenforecast` CLI is Node-targeted; it is not re-exported here.
 *
 * @packageDocumentation
 */

export type { MeterIngestorOptions, TokenMeterLike } from '../alkaline/index.js';
export { createMeterIngestor } from '../alkaline/index.js';
export * from '../index.js';
