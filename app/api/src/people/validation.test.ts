import { describe, expect, it } from 'vitest';
import { personNameKey, validatePersonName } from './validation.ts';

describe('validatePersonName', () => {
  it('F3.AC2 trims spaces at both ends and keeps the trimmed name', () => {
    expect(validatePersonName('  Sam  ')).toEqual({ ok: true, name: 'Sam' });
  });

  it('F3.AC2 keeps spaces inside the name as typed', () => {
    expect(validatePersonName(' Mary  Ann ')).toEqual({ ok: true, name: 'Mary  Ann' });
  });

  it('F3.AC2 rejects a name of only spaces with "Enter a name."', () => {
    expect(validatePersonName('   ')).toEqual({
      ok: false,
      field: 'name',
      message: 'Enter a name.',
    });
  });

  it('F3.AC2 rejects an empty name with "Enter a name."', () => {
    expect(validatePersonName('')).toEqual({
      ok: false,
      field: 'name',
      message: 'Enter a name.',
    });
  });

  it('F3.AC3 accepts a name of exactly 100 characters', () => {
    const name = 'a'.repeat(100);
    expect(validatePersonName(name)).toEqual({ ok: true, name });
  });

  it('F3.AC3 rejects a name of 101 characters with the length message', () => {
    expect(validatePersonName('a'.repeat(101))).toEqual({
      ok: false,
      field: 'name',
      message: 'Name must be 100 characters or fewer.',
    });
  });

  it('F3.AC3 counts trimmed spaces out before the length check', () => {
    const name = 'a'.repeat(100);
    expect(validatePersonName(`   ${name}   `)).toEqual({ ok: true, name });
  });

  it('F3.AC3 accepts 100 emoji, one character per code point', () => {
    const name = '😀'.repeat(100);
    expect(validatePersonName(name)).toEqual({ ok: true, name });
  });

  it('F3.AC3 rejects 101 emoji with the length message, one character per code point', () => {
    expect(validatePersonName('😀'.repeat(101))).toEqual({
      ok: false,
      field: 'name',
      message: 'Name must be 100 characters or fewer.',
    });
  });
});

describe('personNameKey', () => {
  it('F3.AC4 gives the same key for names that differ only in letter case', () => {
    expect(personNameKey('Sam')).toBe(personNameKey('sam'));
  });

  it('F3.AC4 gives the same key for accented names that differ only in letter case', () => {
    expect(personNameKey('Ångström')).toBe(personNameKey('ångström'));
  });

  it('F3.AC4 gives the same key for the composed and decomposed forms of the same name', () => {
    // "Å" as one code point (U+00C5) and as "A" plus a combining ring (U+0041 U+030A).
    expect(personNameKey('Ångström')).toBe(personNameKey('Ångström'));
  });

  it('F3.AC4 gives different keys for different names', () => {
    expect(personNameKey('Sam')).not.toBe(personNameKey('Samantha'));
  });
});
