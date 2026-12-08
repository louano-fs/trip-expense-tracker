import { describe, it, expect } from 'vitest';
import { max } from './max.ts';

describe('max', () => {
  it('F0.AC5 max(3, 7) returns 7', () => {
    expect(max(3, 7)).toBe(7);
  });

  it('F0.AC5 max(7, 3) returns 7', () => {
    expect(max(7, 3)).toBe(7);
  });

  it('F0.AC5 max(-2, -9) returns -2', () => {
    expect(max(-2, -9)).toBe(-2);
  });
});
