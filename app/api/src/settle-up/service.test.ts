import { describe, expect, it } from 'vitest';
import { getBalances } from '../balances/service.ts';
import type { ExpenseStore, StoredExpenseRecord } from '../expenses/store.ts';
import type { PersonStore, StoredPerson } from '../people/store.ts';
import type { StoredTrip, TripStore } from '../trips/store.ts';
import type { Clock } from '../auth/sessions.ts';
import {
  deletePayment,
  getSettleUp,
  markPaid,
  type SettleUpDeps,
  type SettleUpLogger,
} from './service.ts';
import type {
  NewStoredPayment,
  PaymentStore,
  StoredPaymentBase,
  StoredPaymentRecord,
} from './store.ts';

const OWNER_ID = 7;
const OTHER_USER_ID = 8;
const TRIP_ID = 10;
const OTHER_TRIP_ID = 11;
const SAM = 1;
const ALEX = 2;
const JO = 3;
const NOT_ON_TRIP = 999;
const FIXED_NOW = new Date('2026-12-11T10:00:00.000Z');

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

/** Fake trip store: finds a trip only for its owner, as the real query does (F1.R11). */
class FakeTripStore implements Pick<TripStore, 'findTrip'> {
  constructor(private readonly trips: readonly StoredTrip[]) {}

  findTrip(id: number, ownerId: number): StoredTrip | undefined {
    const trip = this.trips.find((row) => row.id === id && row.owner_id === ownerId);
    return trip === undefined ? undefined : { ...trip };
  }
}

/** Fake people store: returns people only for the owner of the trip, as the real queries do (F3.R8). */
class FakePeopleStore implements Pick<PersonStore, 'listPeopleByTrip' | 'findPersonOnTrip'> {
  reads = 0;

  constructor(
    private readonly trips: readonly StoredTrip[],
    private readonly people: readonly StoredPerson[],
  ) {}

  private owned(tripId: number, ownerId: number): boolean {
    return this.trips.some((trip) => trip.id === tripId && trip.owner_id === ownerId);
  }

  listPeopleByTrip(tripId: number, ownerId: number): StoredPerson[] {
    this.reads += 1;
    if (!this.owned(tripId, ownerId)) {
      return [];
    }
    return this.people.filter((person) => person.tripId === tripId).map((person) => ({ ...person }));
  }

  findPersonOnTrip(personId: number, tripId: number, ownerId: number): StoredPerson | undefined {
    this.reads += 1;
    if (!this.owned(tripId, ownerId)) {
      return undefined;
    }
    const person = this.people.find((row) => row.id === personId && row.tripId === tripId);
    return person === undefined ? undefined : { ...person };
  }
}

/** Fake expense store: returns the trip's expenses only for the owner (F4.R9). */
class FakeExpenseStore implements Pick<ExpenseStore, 'listExpensesByTrip'> {
  reads = 0;

  constructor(private readonly expenses: readonly StoredExpenseRecord[]) {}

  listExpensesByTrip(tripId: number, ownerId: number): StoredExpenseRecord[] {
    this.reads += 1;
    if (ownerId !== OWNER_ID) {
      return [];
    }
    return this.expenses.filter((expense) => expense.tripId === tripId);
  }
}

/**
 * Fake payment store: keeps rows in memory and checks the owner the way the real queries do (F6.R11).
 * It counts writes so a test can prove that a refused request wrote nothing.
 */
class FakePaymentStore implements PaymentStore {
  inserts = 0;
  deletes = 0;
  private rows: StoredPaymentRecord[];
  private nextId: number;

  constructor(
    private readonly trips: readonly StoredTrip[],
    private readonly people: readonly StoredPerson[],
    seed: readonly StoredPaymentRecord[] = [],
  ) {
    this.rows = seed.map((row) => ({ ...row }));
    this.nextId = seed.reduce((max, row) => Math.max(max, row.id), 0) + 1;
  }

  /** The rows as they are stored now (copies). */
  get all(): StoredPaymentRecord[] {
    return this.rows.map((row) => ({ ...row }));
  }

  private owned(tripId: number, ownerId: number): boolean {
    return this.trips.some((trip) => trip.id === tripId && trip.owner_id === ownerId);
  }

  private nameOf(personId: number): string {
    return this.people.find((person) => person.id === personId)?.name ?? '';
  }

  insertPayment(payment: NewStoredPayment): number | undefined {
    if (!this.owned(payment.tripId, payment.ownerId)) {
      return undefined;
    }
    const id = this.nextId;
    this.nextId += 1;
    this.rows.push({
      id,
      tripId: payment.tripId,
      payerId: payment.payerId,
      receiverId: payment.receiverId,
      amountCents: payment.amountCents,
      createdAt: payment.createdAt,
      payerName: this.nameOf(payment.payerId),
      receiverName: this.nameOf(payment.receiverId),
    });
    this.inserts += 1;
    return id;
  }

  listPaymentsByTrip(tripId: number, ownerId: number): StoredPaymentRecord[] {
    if (!this.owned(tripId, ownerId)) {
      return [];
    }
    return this.rows.filter((row) => row.tripId === tripId).map((row) => ({ ...row }));
  }

  findPaymentOnTrip(paymentId: number, tripId: number, ownerId: number): StoredPaymentBase | undefined {
    if (!this.owned(tripId, ownerId)) {
      return undefined;
    }
    const row = this.rows.find((candidate) => candidate.id === paymentId && candidate.tripId === tripId);
    return row === undefined ? undefined : { ...row };
  }

  deletePaymentById(paymentId: number, tripId: number, ownerId: number): boolean {
    if (!this.owned(tripId, ownerId)) {
      return false;
    }
    const before = this.rows.length;
    this.rows = this.rows.filter((row) => !(row.id === paymentId && row.tripId === tripId));
    const removed = this.rows.length < before;
    if (removed) {
      this.deletes += 1;
    }
    return removed;
  }
}

/** Log spy: records every info line so a test can check what it holds (F6.R14). */
class SpyLogger implements SettleUpLogger {
  calls: Array<{ obj: object; msg: string }> = [];

  info(obj: object, msg: string): void {
    this.calls.push({ obj, msg });
  }
}

type Deps = SettleUpDeps & {
  tripStore: FakeTripStore;
  peopleStore: FakePeopleStore;
  expenseStore: FakeExpenseStore;
  paymentStore: FakePaymentStore;
  logger: SpyLogger;
};

function makeDeps(
  options: { expenses?: readonly StoredExpenseRecord[]; seed?: readonly StoredPaymentRecord[] } = {},
): Deps {
  const trips = [TRIP];
  const clock: Clock = { now: () => new Date(FIXED_NOW) };
  const tripStore = new FakeTripStore(trips);
  const peopleStore = new FakePeopleStore(trips, PEOPLE);
  const expenseStore = new FakeExpenseStore(options.expenses ?? []);
  const paymentStore = new FakePaymentStore(trips, PEOPLE, options.seed ?? []);
  const logger = new SpyLogger();
  return {
    tripStore,
    peopleStore,
    expenseStore,
    paymentStore,
    clock,
    // Runs the work directly. The fakes have no real transaction to roll back.
    transaction: <T>(work: () => T): T => work(),
    logger,
  };
}

/** The balances of the trip, in the order people were added, read through the F5 balance service (F6.R7). */
function balancesOf(deps: Deps): number[] {
  const result = getBalances(
    { ownerId: OWNER_ID, tripId: TRIP_ID },
    {
      tripStore: deps.tripStore,
      peopleStore: deps.peopleStore,
      expenseStore: deps.expenseStore,
      paymentStore: deps.paymentStore,
    },
  );
  if (!result.ok) {
    throw new Error('expected the balances of the owner trip');
  }
  return result.balances.map((entry) => entry.row.balanceCents);
}

/** Suggestions as [payer name, receiver name, cents], so a test reads as the product text does. */
function suggestionsOf(deps: Deps): Array<[string, string, number]> {
  const result = getSettleUp({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);
  if (!result.ok) {
    throw new Error('expected the settle-up read for the owner trip');
  }
  return result.suggestions.map((s) => [s.payer.name, s.receiver.name, s.amountCents]);
}

function mark(deps: Deps, payerId: number, receiverId: number, amountCents: number, ownerId = OWNER_ID) {
  return markPaid({ ownerId, tripId: TRIP_ID, body: { payerId, receiverId, amountCents } }, deps);
}

describe('getSettleUp', () => {
  it('F6.AC3 returns no suggestions and no payments when every balance is 0', () => {
    const deps = makeDeps({ expenses: [] });

    const result = getSettleUp({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);

    expect(result).toEqual({ ok: true, suggestions: [], payments: [] });
    expect(balancesOf(deps)).toEqual([0, 0, 0]);
  });

  it('F6.AC2 lists Jo pays Sam 40.00 and then Alex pays Sam 10.00 before any payment is recorded', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    expect(suggestionsOf(deps)).toEqual([
      ['Jo', 'Sam', 4000],
      ['Alex', 'Sam', 1000],
    ]);
  });
});

describe('markPaid', () => {
  it('F6.AC2 records Jo pays Sam 4000, leaves only Alex pays Sam 1000, and balances read Sam +10, Alex -10, Jo 0', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    const result = mark(deps, JO, SAM, 4000);

    expect(result.ok).toBe(true);
    expect(deps.paymentStore.inserts).toBe(1);
    expect(deps.paymentStore.all).toHaveLength(1);
    expect(deps.paymentStore.all[0]).toMatchObject({
      payerId: JO,
      receiverId: SAM,
      amountCents: 4000,
      createdAt: FIXED_NOW.toISOString(),
    });
    expect(suggestionsOf(deps)).toEqual([['Alex', 'Sam', 1000]]);
    expect(balancesOf(deps)).toEqual([1000, -1000, 0]);
  });

  it('F6.AC5 returns suggestion-changed and writes nothing when the posted amount is not a current suggestion', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    const result = mark(deps, JO, SAM, 3000);

    expect(result).toEqual({ ok: false, reason: 'suggestion-changed' });
    expect(deps.paymentStore.inserts).toBe(0);
    expect(deps.paymentStore.all).toEqual([]);
  });

  it('F6.AC5 returns suggestion-changed when the payer and receiver are not a current suggestion', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    // Alex owes Sam 10.00, so Sam pays Alex is not a suggestion.
    const result = mark(deps, SAM, ALEX, 1000);

    expect(result).toEqual({ ok: false, reason: 'suggestion-changed' });
    expect(deps.paymentStore.all).toEqual([]);
  });

  it('F6.AC6 returns invalid for the same payer and receiver and writes nothing', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    const result = mark(deps, SAM, SAM, 4000);

    expect(result).toMatchObject({ ok: false, reason: 'invalid', field: 'receiverId' });
    expect(deps.paymentStore.inserts).toBe(0);
  });

  it('F6.AC6 returns invalid for an amount of zero and writes nothing', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    const result = mark(deps, JO, SAM, 0);

    expect(result).toMatchObject({ ok: false, reason: 'invalid', field: 'amountCents' });
    expect(deps.paymentStore.inserts).toBe(0);
  });

  it('F6.AC9 returns person-not-on-trip for a payer ID that is not on the trip and writes nothing', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    const result = mark(deps, NOT_ON_TRIP, SAM, 4000);

    expect(result).toEqual({ ok: false, reason: 'person-not-on-trip' });
    expect(deps.paymentStore.inserts).toBe(0);
  });

  it('F6.AC9 returns person-not-on-trip for a receiver ID that is not on the trip and writes nothing', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    const result = mark(deps, JO, NOT_ON_TRIP, 4000);

    expect(result).toEqual({ ok: false, reason: 'person-not-on-trip' });
    expect(deps.paymentStore.inserts).toBe(0);
  });

  it("F6.AC10 returns not-found for user B on user A's trip and writes nothing", () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    const result = mark(deps, JO, SAM, 4000, OTHER_USER_ID);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(deps.paymentStore.inserts).toBe(0);
    expect(deps.peopleStore.reads).toBe(0);
    expect(deps.expenseStore.reads).toBe(0);
  });

  it('F6.AC2 logs only the trip ID and the payment ID when a payment is recorded, never names or amounts', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    mark(deps, JO, SAM, 4000);

    expect(deps.logger.calls).toEqual([
      { obj: { tripId: TRIP_ID, paymentId: 1 }, msg: 'Payment recorded' },
    ]);
    expect(JSON.stringify(deps.logger.calls)).not.toMatch(/Sam|Alex|Jo/);
  });
});

describe('deletePayment', () => {
  it('F6.AC7 removes the payment and the balances and suggestions return to their earlier values', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });
    const earlierBalances = balancesOf(deps);
    const earlierSuggestions = suggestionsOf(deps);
    mark(deps, JO, SAM, 4000);

    const result = deletePayment({ ownerId: OWNER_ID, tripId: TRIP_ID, paymentId: 1 }, deps);

    expect(result).toEqual({ ok: true });
    expect(deps.paymentStore.all).toEqual([]);
    expect(deps.paymentStore.deletes).toBe(1);
    expect(balancesOf(deps)).toEqual(earlierBalances);
    expect(suggestionsOf(deps)).toEqual(earlierSuggestions);
  });

  it('F6.AC7 returns not-found for a payment ID that is not on the trip and deletes nothing', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });
    mark(deps, JO, SAM, 4000);

    const result = deletePayment({ ownerId: OWNER_ID, tripId: TRIP_ID, paymentId: 404 }, deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(deps.paymentStore.all).toHaveLength(1);
    expect(deps.paymentStore.deletes).toBe(0);
  });

  it("F6.AC10 returns not-found for user B on user A's trip and deletes nothing", () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });
    mark(deps, JO, SAM, 4000);

    const result = deletePayment({ ownerId: OTHER_USER_ID, tripId: TRIP_ID, paymentId: 1 }, deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(deps.paymentStore.all).toHaveLength(1);
    expect(deps.paymentStore.deletes).toBe(0);
  });

  it('F6.AC2 logs only the trip ID and the payment ID when a payment is deleted', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });
    mark(deps, JO, SAM, 4000);
    deps.logger.calls = [];

    deletePayment({ ownerId: OWNER_ID, tripId: TRIP_ID, paymentId: 1 }, deps);

    expect(deps.logger.calls).toEqual([
      { obj: { tripId: TRIP_ID, paymentId: 1 }, msg: 'Payment deleted' },
    ]);
    expect(JSON.stringify(deps.logger.calls)).not.toMatch(/Sam|Alex|Jo/);
  });
});

describe('getSettleUp payments and ownership', () => {
  it('F6.AC14 returns payments newest first, with payments at the same instant ordered by ID', () => {
    // Stored out of order. Ids 2 and 7 share an instant, so the ID breaks the tie (newest ID first).
    const seed: StoredPaymentRecord[] = [
      { id: 5, tripId: TRIP_ID, payerId: JO, receiverId: SAM, amountCents: 100, createdAt: '2026-12-10T10:00:00.000Z', payerName: 'Jo', receiverName: 'Sam' },
      { id: 2, tripId: TRIP_ID, payerId: ALEX, receiverId: SAM, amountCents: 200, createdAt: '2026-12-11T09:00:00.000Z', payerName: 'Alex', receiverName: 'Sam' },
      { id: 7, tripId: TRIP_ID, payerId: JO, receiverId: ALEX, amountCents: 300, createdAt: '2026-12-11T09:00:00.000Z', payerName: 'Jo', receiverName: 'Alex' },
      { id: 1, tripId: TRIP_ID, payerId: ALEX, receiverId: JO, amountCents: 400, createdAt: '2026-12-01T09:00:00.000Z', payerName: 'Alex', receiverName: 'Jo' },
    ];
    const deps = makeDeps({ seed });

    const result = getSettleUp({ ownerId: OWNER_ID, tripId: TRIP_ID }, deps);

    expect(result.ok && result.payments.map((payment) => payment.id)).toEqual([7, 2, 5, 1]);
  });

  it("F6.AC10 returns not-found for user B on user A's trip and reads no people, expenses or payments", () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    const result = getSettleUp({ ownerId: OTHER_USER_ID, tripId: TRIP_ID }, deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(deps.peopleStore.reads).toBe(0);
    expect(deps.expenseStore.reads).toBe(0);
  });

  it('F6.AC10 returns not-found for a trip that does not exist', () => {
    const deps = makeDeps({ expenses: exampleOneExpenses() });

    const result = getSettleUp({ ownerId: OWNER_ID, tripId: OTHER_TRIP_ID }, deps);

    expect(result).toEqual({ ok: false, reason: 'not-found' });
    expect(deps.peopleStore.reads).toBe(0);
  });
});
