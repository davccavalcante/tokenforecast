import { describe, expect, it } from 'vitest';
import { createMeterIngestor } from '../src/alkaline/index.js';

describe('alkaline token-meter bridge', () => {
  it('captures charges as cost events and drains them', () => {
    let clock = 1_000;
    const ingestor = createMeterIngestor({
      provider: 'anthropic',
      model: (label) => label ?? 'unknown',
      pricePer1kTokens: 0.01,
      now: () => {
        clock += 1;
        return clock;
      },
    });
    ingestor.meter.record('exe_1', 1000, 'claude-opus-4');
    ingestor.meter.record('exe_1', 500, 'claude-haiku-4');
    expect(ingestor.size()).toBe(2);

    const events = ingestor.drain();
    expect(events).toHaveLength(2);
    expect(ingestor.size()).toBe(0); // drained
    expect(events[0]?.provider).toBe('anthropic');
    expect(events[0]?.model).toBe('claude-opus-4');
    expect(events[0]?.outputTokens).toBe(1000);
    expect(events[0]?.cost).toBeCloseTo(0.01, 6);
  });

  it('uses a costOf function when provided, and a feature deriver', () => {
    const ingestor = createMeterIngestor({
      costOf: (tokens) => tokens * 0.001,
      feature: (label) => label?.split(':')[0],
      now: () => 5,
    });
    ingestor.meter.record('exe', 2000, 'chat:summarize');
    const [evt] = ingestor.drain();
    expect(evt?.cost).toBeCloseTo(2, 6);
    expect(evt?.feature).toBe('chat');
  });

  it('records zero cost when no pricing is configured', () => {
    const ingestor = createMeterIngestor({ now: () => 1 });
    ingestor.meter.record('exe', 1000);
    expect(ingestor.drain()[0]?.cost).toBe(0);
  });
});
