import { describe, expect, it } from 'vitest';
import { copy } from '../copy';
import { checkAmount, checkDescription, checkSharers, formatCents } from './expenseInput';

describe('checkDescription', () => {
  it('F4.AC2 rejects a description of only spaces with "Enter a description."', () => {
    expect(checkDescription('     ')).toEqual({ ok: false, message: 'Enter a description.' });
  });

  it('F4.AC2 rejects an empty description with "Enter a description."', () => {
    expect(checkDescription('')).toEqual({ ok: false, message: 'Enter a description.' });
  });

  it('F4.AC2 accepts "  Dinner  " and returns it trimmed as Dinner', () => {
    expect(checkDescription('  Dinner  ')).toEqual({ ok: true, value: 'Dinner' });
  });

  it('F4.AC3 accepts a description of exactly 100 characters', () => {
    const description = 'a'.repeat(100);
    expect(checkDescription(description)).toEqual({ ok: true, value: description });
  });

  it('F4.AC3 rejects a description of 101 characters with "Description must be 100 characters or fewer."', () => {
    expect(checkDescription('a'.repeat(101))).toEqual({
      ok: false,
      message: 'Description must be 100 characters or fewer.',
    });
  });

  it('F4.AC3 counts each emoji as one character, so 100 emoji are accepted and 101 are rejected', () => {
    expect(checkDescription('😀'.repeat(100))).toEqual({ ok: true, value: '😀'.repeat(100) });
    expect(checkDescription('😀'.repeat(101))).toEqual({
      ok: false,
      message: 'Description must be 100 characters or fewer.',
    });
  });

  it('F4.AC2 uses the same messages as the copy file', () => {
    expect(copy.expenseDescriptionEmpty).toBe('Enter a description.');
    expect(copy.expenseDescriptionTooLong).toBe('Description must be 100 characters or fewer.');
  });
});

describe('checkAmount', () => {
  it('F4.AC4 returns 1200, 1250 and 1250 cents for 12, 12.5 and 12.50', () => {
    expect(checkAmount('12')).toEqual({ ok: true, value: 1200 });
    expect(checkAmount('12.5')).toEqual({ ok: true, value: 1250 });
    expect(checkAmount('12.50')).toEqual({ ok: true, value: 1250 });
  });

  it('F4.AC4 accepts 0.01 as 1 cent', () => {
    expect(checkAmount('0.01')).toEqual({ ok: true, value: 1 });
  });

  it('F4.AC4 rejects 0 and -5 with "Amount must be more than zero."', () => {
    expect(checkAmount('0')).toEqual({ ok: false, message: 'Amount must be more than zero.' });
    expect(checkAmount('-5')).toEqual({ ok: false, message: 'Amount must be more than zero.' });
  });

  it('F4.AC4 rejects 12.345 and 1,250.00 with the format message', () => {
    const message = 'Enter an amount like 12 or 12.50, without commas.';
    expect(checkAmount('12.345')).toEqual({ ok: false, message });
    expect(checkAmount('1,250.00')).toEqual({ ok: false, message });
  });

  it('F4.AC4 rejects text that is not a number with the format message', () => {
    expect(checkAmount('twelve')).toEqual({
      ok: false,
      message: 'Enter an amount like 12 or 12.50, without commas.',
    });
  });

  it('F4.AC4 rejects an empty amount with "Enter an amount."', () => {
    expect(checkAmount('  ')).toEqual({ ok: false, message: 'Enter an amount.' });
  });

  it('F4.AC4 rejects a very large amount with "Amount is too large."', () => {
    expect(checkAmount('9999999999999999')).toEqual({ ok: false, message: 'Amount is too large.' });
  });

  it('F4.AC4 uses the same messages as the copy file', () => {
    expect(copy.expenseAmountNotPositive).toBe('Amount must be more than zero.');
    expect(copy.expenseAmountFormat).toBe('Enter an amount like 12 or 12.50, without commas.');
    expect(copy.expenseAmountTooLarge).toBe('Amount is too large.');
  });
});

describe('checkSharers', () => {
  it('F4.AC7 returns the checked person IDs when at least one is checked', () => {
    expect(checkSharers([1, 3])).toEqual({ ok: true, value: [1, 3] });
  });

  it('F4.AC7 rejects no one checked with "Choose at least one person to share this."', () => {
    expect(checkSharers([])).toEqual({
      ok: false,
      message: 'Choose at least one person to share this.',
    });
  });
});

describe('formatCents', () => {
  it('F4.AC10 shows whole cents with two decimals', () => {
    expect(formatCents(9000)).toBe('90.00');
    expect(formatCents(1250)).toBe('12.50');
    expect(formatCents(1)).toBe('0.01');
  });
});
