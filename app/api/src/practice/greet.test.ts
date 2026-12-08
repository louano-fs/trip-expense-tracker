import { describe, it, expect } from 'vitest';
import { greet } from './greet.ts';

describe('greet', () => {
  it('F0.AC1 greet("Sam") returns "Hello, Sam!"', () => {
    expect(greet('Sam')).toBe('Hello, Sam!');
  });
});
