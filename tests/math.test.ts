import { describe, expect, it } from 'vitest';
import {
  clamp,
  inverseNormalCdf,
  mad,
  mean,
  median,
  quantile,
  round,
  stddev,
  sum,
  zForLevel,
} from '../src/math.js';

describe('math primitives', () => {
  it('sums and means, with a defined neutral for empty input', () => {
    expect(sum([])).toBe(0);
    expect(sum([1, 2, 3])).toBe(6);
    expect(mean([])).toBe(0);
    expect(mean([2, 4, 6])).toBe(4);
  });

  it('computes population standard deviation, 0 for short input', () => {
    expect(stddev([])).toBe(0);
    expect(stddev([5])).toBe(0);
    expect(stddev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2, 5);
  });

  it('computes quantiles and the median by interpolation', () => {
    expect(quantile([], 0.5)).toBe(0);
    expect(quantile([42], 0.9)).toBe(42);
    expect(median([1, 2, 3, 4])).toBeCloseTo(2.5, 6);
    expect(quantile([0, 10], 0.25)).toBeCloseTo(2.5, 6);
  });

  it('computes a scaled median absolute deviation', () => {
    expect(mad([5])).toBe(0);
    expect(mad([1, 1, 1, 1])).toBe(0);
    expect(mad([1, 2, 3, 4, 5])).toBeGreaterThan(0);
  });

  it('clamps and rounds', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(round(1.23456789, 2)).toBe(1.23);
  });

  it('inverts the normal CDF accurately', () => {
    expect(inverseNormalCdf(0.5)).toBeCloseTo(0, 6);
    expect(inverseNormalCdf(0.975)).toBeCloseTo(1.959964, 4);
    expect(inverseNormalCdf(0.025)).toBeCloseTo(-1.959964, 4);
    expect(inverseNormalCdf(0)).toBe(Number.NEGATIVE_INFINITY);
    expect(inverseNormalCdf(1)).toBe(Number.POSITIVE_INFINITY);
    // Far tail, exercises the low/high branches.
    expect(inverseNormalCdf(0.001)).toBeLessThan(-3);
    expect(inverseNormalCdf(0.999)).toBeGreaterThan(3);
  });

  it('maps a confidence level to a two-sided z multiplier', () => {
    expect(zForLevel(0.9)).toBeCloseTo(1.644854, 4);
    expect(zForLevel(0.95)).toBeCloseTo(1.959964, 4);
  });
});
