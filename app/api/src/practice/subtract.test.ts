import { describe, it, expect } from 'vitest';
import { subtract } from './subtract.ts';

describe('subtract', () => {
  it('F0.AC4 subtract(10, 4) returns 6', () => {
    expect(subtract(10, 4)).toBe(6);
  });

  it('F0.AC4 subtract(2, 5) returns -3', () => {
    expect(subtract(2, 5)).toBe(-3);
  });
});
