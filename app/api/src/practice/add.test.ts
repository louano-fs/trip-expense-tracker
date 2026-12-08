import { describe, it, expect } from 'vitest';
import { add } from './add.ts';

describe('add', () => {
  it('F0.AC2 add(2, 3) returns 5', () => {
    expect(add(2, 3)).toBe(5);
  });

  it('F0.AC2 add(-1, 1) returns 0', () => {
    expect(add(-1, 1)).toBe(0);
  });
});
