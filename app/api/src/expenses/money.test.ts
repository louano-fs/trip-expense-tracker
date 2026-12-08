import { describe, expect, it } from 'vitest';
import { AMOUNT_MESSAGES, parseAmountToCents, splitEqually } from './money.ts';

describe('parseAmountToCents (F4.R3, F4.AC4)', () => {
  it('F4.AC4 converts 12 to 1200 cents', () => {
    expect(parseAmountToCents('12')).toEqual({ ok: true, cents: 1200 });
  });

  it('F4.AC4 converts 12.5 to 1250 cents', () => {
    expect(parseAmountToCents('12.5')).toEqual({ ok: true, cents: 1250 });
  });

  it('F4.AC4 converts 12.50 to 1250 cents', () => {
    expect(parseAmountToCents('12.50')).toEqual({ ok: true, cents: 1250 });
  });

  it('F4.AC4 converts 0.01 to 1 cent', () => {
    expect(parseAmountToCents('0.01')).toEqual({ ok: true, cents: 1 });
  });

  it('F4.AC4 trims spaces around the amount', () => {
    expect(parseAmountToCents('  12.50  ')).toEqual({ ok: true, cents: 1250 });
  });

  it('F4.AC4 rejects 0 with the zero message', () => {
    expect(parseAmountToCents('0')).toEqual({
      ok: false,
      field: 'amount',
      message: AMOUNT_MESSAGES.notPositive,
    });
  });

  it('F4.AC4 rejects -5 with the zero message', () => {
    expect(parseAmountToCents('-5')).toEqual({
      ok: false,
      field: 'amount',
      message: AMOUNT_MESSAGES.notPositive,
    });
  });

  it('F4.AC4 rejects 12.345 with the format message and does not round', () => {
    expect(parseAmountToCents('12.345')).toEqual({
      ok: false,
      field: 'amount',
      message: AMOUNT_MESSAGES.format,
    });
  });

  it('F4.AC4 rejects 1,250.00 with the format message', () => {
    expect(parseAmountToCents('1,250.00')).toEqual({
      ok: false,
      field: 'amount',
      message: AMOUNT_MESSAGES.format,
    });
  });

  it('F4.AC4 rejects a 16-digit amount with the too-large message', () => {
    expect(parseAmountToCents('1234567890123456')).toEqual({
      ok: false,
      field: 'amount',
      message: AMOUNT_MESSAGES.tooLarge,
    });
  });

  it('F4.AC4 rejects an empty amount with the empty message', () => {
    expect(parseAmountToCents('   ')).toEqual({
      ok: false,
      field: 'amount',
      message: AMOUNT_MESSAGES.empty,
    });
  });

  it('F4.AC4 rejects text with the format message', () => {
    expect(parseAmountToCents('twelve')).toEqual({
      ok: false,
      field: 'amount',
      message: AMOUNT_MESSAGES.format,
    });
  });
});

describe('splitEqually (F4.R7, F4.AC5, F4.AC6)', () => {
  it('F4.AC5 splits 1000 cents over three participants as 334, 333, 333', () => {
    expect(splitEqually(1000, 3)).toEqual([334, 333, 333]);
  });

  it('F4.AC5 splits 2 cents over three participants as 1, 1, 0', () => {
    expect(splitEqually(2, 3)).toEqual([1, 1, 0]);
  });

  it('F4.AC5 gives one participant the full amount', () => {
    expect(splitEqually(1250, 1)).toEqual([1250]);
  });

  it('F4.AC6 shares add up to the amount and differ by at most one cent', () => {
    const amounts = [0, 1, 2, 3, 7, 99, 100, 999, 1000, 1001, 12345, 1234567];
    for (const cents of amounts) {
      for (let count = 1; count <= 10; count += 1) {
        const shares = splitEqually(cents, count);
        const sum = shares.reduce((total, share) => total + share, 0);
        const spread = Math.max(...shares) - Math.min(...shares);
        expect(shares).toHaveLength(count);
        expect(sum).toBe(cents);
        expect(spread).toBeLessThanOrEqual(1);
      }
    }
  });
});
