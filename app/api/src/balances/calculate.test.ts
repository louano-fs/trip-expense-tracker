import { describe, expect, it } from 'vitest';
import { splitEqually } from '../expenses/money.ts';
import { calculateBalances, checkTotalIsZero, type BalanceExpense, type BalancePayment } from './calculate.ts';

// People in the order they were added to the trip (F5.R5). Pure data, no fakes needed.
const SAM = { id: 1 };
const ALEX = { id: 2 };
const JO = { id: 3 };
const THREE_PEOPLE = [SAM, ALEX, JO];

/** Builds an expense whose shares are split equally between the given people, in order. */
function equalExpense(payerId: number, amountCents: number, sharers: number[]): BalanceExpense {
  const parts = splitEqually(amountCents, sharers.length);
  return {
    payerId,
    amountCents,
    shares: sharers.map((personId, index) => ({ personId, shareCents: parts[index] ?? 0 })),
  };
}

describe('calculateBalances (F5.R1, F5.R5)', () => {
  it('F5.AC1 gives Sam +5000, Alex -1000 and Jo -4000 in that order for Example 1', () => {
    const expenses: BalanceExpense[] = [
      equalExpense(1, 9000, [1, 2, 3]),
      equalExpense(2, 3000, [1, 2, 3]),
    ];
    expect(calculateBalances(THREE_PEOPLE, expenses)).toEqual([
      { personId: 1, balanceCents: 5000 },
      { personId: 2, balanceCents: -1000 },
      { personId: 3, balanceCents: -4000 },
    ]);
  });

  it('F5.AC1 sums to 0 for Example 1', () => {
    const expenses: BalanceExpense[] = [
      equalExpense(1, 9000, [1, 2, 3]),
      equalExpense(2, 3000, [1, 2, 3]),
    ];
    const balances = calculateBalances(THREE_PEOPLE, expenses);
    expect(checkTotalIsZero(balances)).toBe(true);
  });

  it('F5.AC2 gives 0 to a person whose paid amount equals their shares', () => {
    // Expense 1: Sam pays 1000, shared 500 Sam and 500 Alex. Expense 2: Alex pays 500, shared 500 Sam.
    // Sam paid 1000 and has shares 1000; Alex paid 500 and has shares 500.
    const expenses: BalanceExpense[] = [
      { payerId: 1, amountCents: 1000, shares: [{ personId: 1, shareCents: 500 }, { personId: 2, shareCents: 500 }] },
      { payerId: 2, amountCents: 500, shares: [{ personId: 1, shareCents: 500 }] },
    ];
    expect(calculateBalances([SAM, ALEX], expenses)).toEqual([
      { personId: 1, balanceCents: 0 },
      { personId: 2, balanceCents: 0 },
    ]);
  });

  it('F5.AC3 keeps the full amount paid for a payer with no share', () => {
    // Sam pays 1000 for Alex and Jo only; Sam is not a participant (F4.R6).
    const expenses: BalanceExpense[] = [
      { payerId: 1, amountCents: 1000, shares: [{ personId: 2, shareCents: 500 }, { personId: 3, shareCents: 500 }] },
    ];
    expect(calculateBalances(THREE_PEOPLE, expenses)).toEqual([
      { personId: 1, balanceCents: 1000 },
      { personId: 2, balanceCents: -500 },
      { personId: 3, balanceCents: -500 },
    ]);
  });

  it('F5.AC5 gives +666, -333 and -333 for 1000 cents paid by Sam and shared by three', () => {
    const expenses: BalanceExpense[] = [
      { payerId: 1, amountCents: 1000, shares: [
        { personId: 1, shareCents: 334 },
        { personId: 2, shareCents: 333 },
        { personId: 3, shareCents: 333 },
      ] },
    ];
    expect(calculateBalances(THREE_PEOPLE, expenses)).toEqual([
      { personId: 1, balanceCents: 666 },
      { personId: 2, balanceCents: -333 },
      { personId: 3, balanceCents: -333 },
    ]);
  });

  it('F5.R1 ignores a share for a person who is not on the trip', () => {
    const expenses: BalanceExpense[] = [
      { payerId: 1, amountCents: 1000, shares: [{ personId: 1, shareCents: 500 }, { personId: 99, shareCents: 500 }] },
    ];
    expect(calculateBalances([SAM, ALEX], expenses)).toEqual([
      { personId: 1, balanceCents: 500 },
      { personId: 2, balanceCents: 0 },
    ]);
  });

  it('F5.R1 gives 0 to every person when there are no expenses', () => {
    expect(calculateBalances(THREE_PEOPLE, [])).toEqual([
      { personId: 1, balanceCents: 0 },
      { personId: 2, balanceCents: 0 },
      { personId: 3, balanceCents: 0 },
    ]);
  });

  it('F5.R3 throws for an amount that is not a whole number of cents', () => {
    const expenses: BalanceExpense[] = [
      { payerId: 1, amountCents: 10.5, shares: [{ personId: 1, shareCents: 10 }] },
    ];
    expect(() => calculateBalances([SAM], expenses)).toThrow(RangeError);
  });
});

describe('calculateBalances with payments (F6.R7, F6.AC2)', () => {
  const EXAMPLE_1_EXPENSES: BalanceExpense[] = [
    equalExpense(1, 9000, [1, 2, 3]),
    equalExpense(2, 3000, [1, 2, 3]),
  ];

  it('F6.AC2 gives Sam +1000, Alex -1000 and Jo 0 after Jo pays Sam 4000', () => {
    const payments: BalancePayment[] = [{ payerId: 3, receiverId: 1, amountCents: 4000 }];
    expect(calculateBalances(THREE_PEOPLE, EXAMPLE_1_EXPENSES, payments)).toEqual([
      { personId: 1, balanceCents: 1000 },
      { personId: 2, balanceCents: -1000 },
      { personId: 3, balanceCents: 0 },
    ]);
  });

  it('F6.AC2 keeps the total at exactly 0 after a payment', () => {
    const payments: BalancePayment[] = [{ payerId: 3, receiverId: 1, amountCents: 4000 }];
    expect(checkTotalIsZero(calculateBalances(THREE_PEOPLE, EXAMPLE_1_EXPENSES, payments))).toBe(true);
  });

  it('F6.R7 gives the same result as no payments when the payments argument is omitted', () => {
    expect(calculateBalances(THREE_PEOPLE, EXAMPLE_1_EXPENSES)).toEqual(
      calculateBalances(THREE_PEOPLE, EXAMPLE_1_EXPENSES, []),
    );
  });

  it('F6.R7 ignores a payment whose payer or receiver is not on the trip', () => {
    const payments: BalancePayment[] = [{ payerId: 99, receiverId: 1, amountCents: 500 }];
    expect(calculateBalances([SAM, ALEX], [], payments)).toEqual([
      { personId: 1, balanceCents: -500 },
      { personId: 2, balanceCents: 0 },
    ]);
  });

  it('F6.R7 throws for a payment amount that is not a whole number of cents', () => {
    const payments: BalancePayment[] = [{ payerId: 3, receiverId: 1, amountCents: 40.5 }];
    expect(() => calculateBalances(THREE_PEOPLE, EXAMPLE_1_EXPENSES, payments)).toThrow(RangeError);
  });
});

describe('checkTotalIsZero (F5.R4, F5.AC4)', () => {
  it('F5.AC4 returns true when the balances add up to exactly 0', () => {
    expect(checkTotalIsZero([
      { personId: 1, balanceCents: 5000 },
      { personId: 2, balanceCents: -1000 },
      { personId: 3, balanceCents: -4000 },
    ])).toBe(true);
  });

  it('F5.AC4 returns false when the balances add up to 1 cent', () => {
    expect(checkTotalIsZero([
      { personId: 1, balanceCents: 5000 },
      { personId: 2, balanceCents: -4999 },
    ])).toBe(false);
  });
});

describe('calculateBalances sums to exactly 0 (F5.AC4)', () => {
  // Fixed, irregular amounts and people counts from 1 to 5. Shares come from splitEqually (F4.R7).
  const AMOUNTS = [1, 2, 3, 99, 1000, 1250, 33333, 1234567];

  const cases: { people: number; amountCents: number[] }[] = [];
  for (let people = 1; people <= 5; people += 1) {
    cases.push({ people, amountCents: AMOUNTS });
  }

  it.each(cases)('F5.AC4 sums to 0 for $people people', ({ people, amountCents }) => {
    const ids = Array.from({ length: people }, (_, index) => index + 1);
    const expenses: BalanceExpense[] = amountCents.map((cents, index) => {
      const payerId = ids[index % people] ?? 1;
      return equalExpense(payerId, cents, ids);
    });
    const balances = calculateBalances(
      ids.map((id) => ({ id })),
      expenses,
    );
    expect(balances).toHaveLength(people);
    expect(checkTotalIsZero(balances)).toBe(true);
  });
});
