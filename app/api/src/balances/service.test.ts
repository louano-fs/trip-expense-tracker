import { describe, expect, it } from 'vitest';
import type { PersonStore, StoredPerson } from '../people/store.ts';
import type { ExpenseStore, StoredExpenseRecord } from '../expenses/store.ts';
import type { PaymentStore, StoredPaymentRecord } from '../settle-up/store.ts';
import type { StoredTrip, TripStore } from '../trips/store.ts';
import { BalanceTotalError, getBalances, type BalanceDeps, type BalanceLogger } from './service.ts';

const OWNER_ID = 7;
const OTHER_USER_ID = 8;
const TRIP_ID = 10;
const SAM = 1;
const ALEX = 2;
const JO = 3;

const TRIP: StoredTrip = {
  id: TRIP_ID,
  owner_id: OWNER_ID,
  name: 'Lisbon',
  createdAt: '2026-11-01T08:00:00.000Z',
};

// Fixed creation times. The list is stored shuffled, so the sort is what puts the rows in order.
const PEOPLE: StoredPerson[] = [
  { id: JO, tripId: TRIP_ID, name: 'Jo', createdAt: '2026-11-01T09:02:00.000Z' },
  { id: SAM, tripId: TRIP_ID, name: 'Sam', createdAt: '2026-11-01T09:00:00.000Z' },
  { id: ALEX, tripId: TRIP_ID, name: 'Alex', createdAt: '2026-11-01T09:01:00.000Z' },
];

/** Example 1 from product.md: Sam pays 90.00 and Alex pays 30.00, both shared three ways. */
function exampleOneExpenses(): StoredExpenseRecord[] {
  return [
    {
      id: 1,
      tripId: TRIP_ID,
      description: 'Dinner',
      amountCents: 9000,
      payerId: SAM,
      payerName: 'Sam',
      createdAt: '2026-11-02T18:00:00.000Z',
      shares: [
        { personId: SAM, shareCents: 3000 },
        { personId: ALEX, shareCents: 3000 },
        { personId: JO, shareCents: 3000 },
      ],
    },
    {
      id: 2,
      tripId: TRIP_ID,
      description: 'Taxi',
      amountCents: 3000,
      payerId: ALEX,
      payerName: 'Alex',
      createdAt: '2026-11-02T20:00:00.000Z',
      shares: [
        { personId: SAM, shareCents: 1000 },
        { personId: ALEX, shareCents: 1000 },
        { personId: JO, shareCents: 1000 },
      ],
    },
  ];
}

/** Fake people store: returns the trip's people only for the owner, as the real query does (F3.R8). */
class FakePeopleStore implements Pick<PersonStore, 'listPeopleByTrip'> {
  reads = 0;

  constructor(
    private readonly trips: readonly StoredTrip[],
    private readonly people: readonly StoredPerson[],
  ) {}

  listPeopleByTrip(tripId: number, ownerId: number): StoredPerson[] {
    this.reads += 1;
    const owned = this.trips.some((trip) => trip.id === tripId && trip.owner_id === ownerId);
    if (!owned) {
      return [];
    }
    return this.people.filter((person) => person.tripId === tripId).map((person) => ({ ...person }));
  }
}

/** Fake trip store: finds a trip only for its owner, as the real query does (F1.R11). */
class FakeTripStore implements Pick<TripStore, 'findTrip'> {
  reads = 0;

  constructor(private readonly trips: readonly StoredTrip[]) {}

  findTrip(id: number, ownerId: number): StoredTrip | undefined {
    this.reads += 1;
    const trip = this.trips.find((row) => row.id === id && row.owner_id === ownerId);
    return trip === undefined ? undefined : { ...trip };
  }
}

/** Fake expense store: returns the trip's expenses only for the owner, and lets a test add one. */
class FakeExpenseStore implements Pick<ExpenseStore, 'listExpensesByTrip'> {
  reads = 0;

  constructor(private expenses: StoredExpenseRecord[]) {}

  add(expense: StoredExpenseRecord): void {
    this.expenses = [...this.expenses, expense];
  }

  listExpensesByTrip(tripId: number, ownerId: number): StoredExpenseRecord[] {
    this.reads += 1;
    if (ownerId !== OWNER_ID) {
      return [];
    }
    return this.expenses.filter((expense) => expense.tripId === tripId);
  }
}

/** Fake payment store: no payments are recorded in these tests, so it always returns an empty list. */
class FakePaymentStore implements Pick<PaymentStore, 'listPaymentsByTrip'> {
  listPaymentsByTrip(_tripId: number, _ownerId: number): StoredPaymentRecord[] {
    return [];
  }
}

/** Log spy: records every error line so a test can check what it holds (F5.R4). */
class SpyLogger implements BalanceLogger {
  calls: Array<{ obj: object; msg: string }> = [];

  error(obj: object, msg: string): void {
    this.calls.push({ obj, msg });
  }
}

function makeDeps(
  expenseStore: FakeExpenseStore,
  options: { people?: readonly StoredPerson[]; logger?: BalanceLogger } = {},
): BalanceDeps & { tripStore: FakeTripStore; peopleStore: FakePeopleStore } {
  const tripStore = new FakeTripStore([TRIP]);
  const peopleStore = new FakePeopleStore([TRIP], options.people ?? PEOPLE);
  return {
    tripStore,
    peopleStore,
    expenseStore,
    paymentStore: new FakePaymentStore(),
    logger: options.logger,
  };
}

describe('getBalances', () => {
  it('F5.AC6 lists the rows in the order people were added, not the stored order', () => {
    const deps = makeDeps(new FakeExpenseStore([]));

    const result = getBalances({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.balances.map((entry) => entry.person.name)).toEqual(['Sam', 'Alex', 'Jo']);
    expect(result.balances.map((entry) => entry.row.personId)).toEqual([SAM, ALEX, JO]);
  });

  it('F5.AC7 reflects an added expense on the next read, and the total stays 0', () => {
    const expenseStore = new FakeExpenseStore([]);
    const deps = makeDeps(expenseStore);

    const first = getBalances({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);
    expenseStore.add(exampleOneExpenses()[0]);
    const second = getBalances({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);

    expect(first.ok && first.balances.map((entry) => entry.row.balanceCents)).toEqual([0, 0, 0]);
    expect(second.ok && second.balances.map((entry) => entry.row.balanceCents)).toEqual([
      6000, -3000, -3000,
    ]);
    expect(second.ok && second.totalCents).toBe(0);
  });

  it('F5.AC4 throws BalanceTotalError and returns no balances when the total is not zero', () => {
    // Sam pays 10.00 and the 5.00 share for an unknown person is ignored (F5.R1), so the sum is +5.00.
    const badExpense: StoredExpenseRecord = {
      id: 9,
      tripId: TRIP_ID,
      description: 'Broken',
      amountCents: 1000,
      payerId: SAM,
      payerName: 'Sam',
      createdAt: '2026-11-02T18:00:00.000Z',
      shares: [
        { personId: SAM, shareCents: 500 },
        { personId: 999, shareCents: 500 },
      ],
    };
    const logger = new SpyLogger();
    const deps = makeDeps(new FakeExpenseStore([badExpense]), { logger });

    let returned: unknown;
    let thrown: unknown;
    try {
      returned = getBalances({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);
    } catch (err) {
      thrown = err;
    }

    expect(thrown).toBeInstanceOf(BalanceTotalError);
    expect(returned).toBeUndefined();
    expect(logger.calls).toHaveLength(1);
    expect(logger.calls[0].obj).toEqual({ tripId: TRIP_ID, totalCents: 500 });
    expect(JSON.stringify(logger.calls[0])).not.toMatch(/Sam|Alex|Jo/);
  });

  it('F5.AC8 returns 0 for every person and expenseCount 0 when the trip has no expenses', () => {
    const deps = makeDeps(new FakeExpenseStore([]));

    const result = getBalances({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.balances.map((entry) => entry.row.balanceCents)).toEqual([0, 0, 0]);
    expect(result.totalCents).toBe(0);
    expect(result.expenseCount).toBe(0);
  });

  it('F5.AC8 returns expenseCount equal to the number of the trip expenses', () => {
    const expenses = exampleOneExpenses();
    const third: StoredExpenseRecord = { ...expenses[0], id: 3, description: 'Museum' };
    const deps = makeDeps(new FakeExpenseStore([...expenses, third]));

    const result = getBalances({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);

    expect(result.ok && result.expenseCount).toBe(3);
  });

  it("F5.AC10 returns not-found for another user's trip and reads no people or expenses", () => {
    const expenseStore = new FakeExpenseStore(exampleOneExpenses());
    const deps = makeDeps(expenseStore);

    const result = getBalances({ ownerId: OTHER_USER_ID, tripId: TRIP_ID }, deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(deps.tripStore.reads).toBe(1);
    expect(deps.peopleStore.reads).toBe(0);
    expect(expenseStore.reads).toBe(0);
  });

  it('F5.AC10 returns not-found for a trip that does not exist', () => {
    const expenseStore = new FakeExpenseStore([]);
    const deps = makeDeps(expenseStore);

    const result = getBalances({ ownerId: OWNER_ID, tripId: 404 }, deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(deps.peopleStore.reads).toBe(0);
    expect(expenseStore.reads).toBe(0);
  });
});
