import { describe, it, expect } from 'vitest';
import { isEven } from './isEven.ts';

describe('isEven', () => {
  it('F0.AC6 isEven(4) returns true', () => {
    expect(isEven(4)).toBe(true);
  });

  it('F0.AC6 isEven(7) returns false', () => {
    expect(isEven(7)).toBe(false);
  });

  it('F0.AC6 isEven(0) returns true', () => {
    expect(isEven(0)).toBe(true);
  });
});
