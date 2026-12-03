import { describe, expect, it } from 'vitest';
import { checkPersonName } from './personName';

describe('checkPersonName', () => {
  it('F3.AC2 rejects a name of only spaces with "Enter a name."', () => {
    expect(checkPersonName('     ')).toEqual({ ok: false, message: 'Enter a name.' });
  });

  it('F3.AC2 rejects an empty name with "Enter a name."', () => {
    expect(checkPersonName('')).toEqual({ ok: false, message: 'Enter a name.' });
  });

  it('F3.AC2 accepts "  Sam  " and returns it trimmed as Sam', () => {
    expect(checkPersonName('  Sam  ')).toEqual({ ok: true, name: 'Sam' });
  });

  it('F3.AC3 accepts a name of exactly 100 characters', () => {
    const name = 'a'.repeat(100);
    expect(checkPersonName(name)).toEqual({ ok: true, name });
  });

  it('F3.AC3 rejects a name of 101 characters with "Name must be 100 characters or fewer."', () => {
    expect(checkPersonName('a'.repeat(101))).toEqual({
      ok: false,
      message: 'Name must be 100 characters or fewer.',
    });
  });

  it('F3.AC3 counts each emoji as one character, so 100 emoji are accepted and 101 are rejected', () => {
    expect(checkPersonName('😀'.repeat(100))).toEqual({ ok: true, name: '😀'.repeat(100) });
    expect(checkPersonName('😀'.repeat(101)).ok).toBe(false);
  });

  it('F3.AC3 checks the length after trimming, so 100 characters with spaces around them are accepted', () => {
    const name = 'b'.repeat(100);
    expect(checkPersonName(`  ${name}  `)).toEqual({ ok: true, name });
  });
});
