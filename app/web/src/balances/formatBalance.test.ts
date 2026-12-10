import { describe, expect, it } from 'vitest';
import { formatBalance } from './formatBalance';

describe('formatBalance', () => {
  it('F5.AC1 a positive balance of 5000 cents is owed 50.00', () => {
    expect(formatBalance(5000)).toEqual({ kind: 'owed', amount: '50.00' });
  });

  it('F5.AC1 a negative balance of -1000 cents owes 10.00, shown as a positive amount', () => {
    expect(formatBalance(-1000)).toEqual({ kind: 'owes', amount: '10.00' });
  });

  it('F5.AC2 a zero balance is settled with 0.00', () => {
    expect(formatBalance(0)).toEqual({ kind: 'settled', amount: '0.00' });
  });
});
