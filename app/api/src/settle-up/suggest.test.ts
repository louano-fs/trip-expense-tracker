import { describe, expect, it } from 'vitest';
import { calculateBalances, type BalancePayment, type PersonBalance } from '../balances/calculate.ts';
import { suggestPayments } from './suggest.ts';

// People in the order they were added to the trip (F3.R4). Pure data, no fakes needed.
const SAM = { id: 1 };
const ALEX = { id: 2 };
const JO = { id: 3 };
const THREE_PEOPLE = [SAM, ALEX, JO];

// product.md Example 1: Sam +50.00, Alex -10.00, Jo -40.00.
const EXAMPLE_1_BALANCES: PersonBalance[] = [
  { personId: 1, balanceCents: 5000 },
  { personId: 2, balanceCents: -1000 },
  { personId: 3, balanceCents: -4000 },
];

describe('suggestPayments (F6.R1, F6.R2)', () => {
  it('F6.AC1 suggests Jo pays Sam 4000, then Alex pays Sam 1000, in that order', () => {
    expect(suggestPayments(THREE_PEOPLE, EXAMPLE_1_BALANCES)).toEqual([
      { payerId: 3, receiverId: 1, amountCents: 4000 },
      { payerId: 2, receiverId: 1, amountCents: 1000 },
    ]);
  });

  it('F6.AC2 suggests only Alex pays Sam 1000 after a payment of 4000 from Jo to Sam', () => {
    // Example 1 expenses, then Jo pays Sam 4000 (product.md Example 3).
    const payments: BalancePayment[] = [{ payerId: 3, receiverId: 1, amountCents: 4000 }];
    const example1Expenses = [
      { payerId: 1, amountCents: 9000, shares: [
        { personId: 1, shareCents: 3000 },
        { personId: 2, shareCents: 3000 },
        { personId: 3, shareCents: 3000 },
      ] },
      { payerId: 2, amountCents: 3000, shares: [
        { personId: 1, shareCents: 1000 },
        { personId: 2, shareCents: 1000 },
        { personId: 3, shareCents: 1000 },
      ] },
    ];
    const afterPayment = calculateBalances(THREE_PEOPLE, example1Expenses, payments);
    expect(afterPayment).toEqual([
      { personId: 1, balanceCents: 1000 },
      { personId: 2, balanceCents: -1000 },
      { personId: 3, balanceCents: 0 },
    ]);
    expect(suggestPayments(THREE_PEOPLE, afterPayment)).toEqual([
      { payerId: 2, receiverId: 1, amountCents: 1000 },
    ]);
  });

  it('F6.AC3 returns an empty list when all balances are zero', () => {
    const zero: PersonBalance[] = THREE_PEOPLE.map((person) => ({ personId: person.id, balanceCents: 0 }));
    expect(suggestPayments(THREE_PEOPLE, zero)).toEqual([]);
  });

  it('F6.AC3 returns an empty list when there are no people', () => {
    expect(suggestPayments([], [])).toEqual([]);
  });

  it('F6.AC4 suggests the earlier-added debtor first when two people owe the same amount', () => {
    // Alex and Jo each owe 1000; Sam is owed 2000. Alex was added before Jo, so Alex pays first.
    const balances: PersonBalance[] = [
      { personId: 1, balanceCents: 2000 },
      { personId: 2, balanceCents: -1000 },
      { personId: 3, balanceCents: -1000 },
    ];
    expect(suggestPayments(THREE_PEOPLE, balances)).toEqual([
      { payerId: 2, receiverId: 1, amountCents: 1000 },
      { payerId: 3, receiverId: 1, amountCents: 1000 },
    ]);
  });

  it('F6.AC4 suggests the earlier-added creditor first when two people are owed the same amount', () => {
    // Jo owes 2000; Sam and Alex are each owed 1000. Sam was added before Alex, so Sam is paid first.
    const balances: PersonBalance[] = [
      { personId: 1, balanceCents: 1000 },
      { personId: 2, balanceCents: 1000 },
      { personId: 3, balanceCents: -2000 },
    ];
    expect(suggestPayments(THREE_PEOPLE, balances)).toEqual([
      { payerId: 3, receiverId: 1, amountCents: 1000 },
      { payerId: 3, receiverId: 2, amountCents: 1000 },
    ]);
  });

  it('F6.R2 uses the remaining amount after a partial match until all balances are zero', () => {
    // Jo owes 3000; Sam is owed 1000 and Alex 2000. Jo pays Alex 2000 (largest credit), then Sam 1000.
    const balances: PersonBalance[] = [
      { personId: 1, balanceCents: 1000 },
      { personId: 2, balanceCents: 2000 },
      { personId: 3, balanceCents: -3000 },
    ];
    expect(suggestPayments(THREE_PEOPLE, balances)).toEqual([
      { payerId: 3, receiverId: 2, amountCents: 2000 },
      { payerId: 3, receiverId: 1, amountCents: 1000 },
    ]);
  });

  it('F6.R2 keeps the amounts in whole cents, with no rounding', () => {
    const balances: PersonBalance[] = [
      { personId: 1, balanceCents: 666 },
      { personId: 2, balanceCents: -333 },
      { personId: 3, balanceCents: -333 },
    ];
    const suggested = suggestPayments(THREE_PEOPLE, balances);
    expect(suggested).toEqual([
      { payerId: 2, receiverId: 1, amountCents: 333 },
      { payerId: 3, receiverId: 1, amountCents: 333 },
    ]);
    for (const payment of suggested) {
      expect(Number.isInteger(payment.amountCents)).toBe(true);
    }
  });

  it('F6.R2 throws for a balance that is not a whole number of cents', () => {
    const balances: PersonBalance[] = [
      { personId: 1, balanceCents: 10.5 },
      { personId: 2, balanceCents: -10.5 },
    ];
    expect(() => suggestPayments([SAM, ALEX], balances)).toThrow(RangeError);
  });
});
