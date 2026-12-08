import { describe, expect, it } from 'vitest';
import { EXPENSE_DESCRIPTION_MESSAGES, validateExpenseDescription } from './validation.ts';

describe('validateExpenseDescription (F4.R2, F4.AC2, F4.AC3)', () => {
  it('F4.AC2 trims the description to Dinner', () => {
    expect(validateExpenseDescription('  Dinner  ')).toEqual({ ok: true, description: 'Dinner' });
  });

  it('F4.AC2 keeps spaces inside the description', () => {
    expect(validateExpenseDescription(' Pizza  night ')).toEqual({
      ok: true,
      description: 'Pizza  night',
    });
  });

  it('F4.AC2 rejects a description of only spaces with "Enter a description."', () => {
    expect(validateExpenseDescription('   ')).toEqual({
      ok: false,
      field: 'description',
      message: 'Enter a description.',
    });
  });

  it('F4.AC2 rejects an empty description with "Enter a description."', () => {
    expect(validateExpenseDescription('')).toEqual({
      ok: false,
      field: 'description',
      message: EXPENSE_DESCRIPTION_MESSAGES.empty,
    });
  });

  it('F4.AC3 accepts a description of 100 characters', () => {
    const raw = 'a'.repeat(100);
    expect(validateExpenseDescription(raw)).toEqual({ ok: true, description: raw });
  });

  it('F4.AC3 rejects a description of 101 characters', () => {
    expect(validateExpenseDescription('a'.repeat(101))).toEqual({
      ok: false,
      field: 'description',
      message: 'Description must be 100 characters or fewer.',
    });
  });

  it('F4.AC3 accepts 100 emoji, counting each code point as one character', () => {
    const raw = '😀'.repeat(100);
    expect(validateExpenseDescription(raw)).toEqual({ ok: true, description: raw });
  });

  it('F4.AC3 rejects 101 emoji', () => {
    expect(validateExpenseDescription('😀'.repeat(101))).toEqual({
      ok: false,
      field: 'description',
      message: 'Description must be 100 characters or fewer.',
    });
  });
});
