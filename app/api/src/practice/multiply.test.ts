import { describe, it, expect } from 'vitest';
import { multiply } from './multiply.ts';

describe('multiply', () => {
  it('F0.AC3 multiply(3, 4) returns 12', () => {
    expect(multiply(3, 4)).toBe(12);
  });

  it('F0.AC3 multiply(5, 0) returns 0', () => {
    expect(multiply(5, 0)).toBe(0);
  });
});
