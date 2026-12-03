// The storage the expense service needs (F4.R1, F4.R7, F4.R9, F4.R10, F4.R13). The service takes this
// interface, so its tests use an in-memory fake. The real adapter, added in a later task, wraps the
// functions in db/repositories/expenses.ts and matches the shapes below. Types only; no runtime code.

/** An expense as the service sees it. `tripId` is kept for the service's own checks; it is never sent to the browser. */
export interface StoredExpense {
  id: number;
  tripId: number;
  description: string;
  /** Whole cents, above zero (F4.R3). */
  amountCents: number;
  payerId: number;
  /** UTC ISO 8601 text. */
  createdAt: string;
}

/** A share of one expense: the person and their whole-cent share (F4.R7). */
export interface StoredExpenseShare {
  personId: number;
  shareCents: number;
}

/** An expense with its payer's name and its shares, as the list needs them (F4.R9, F4.R14). */
export interface StoredExpenseRecord extends StoredExpense {
  payerName: string;
  shares: StoredExpenseShare[];
}

/** The fields the service passes to insert an expense. The store assigns the ID. */
export interface NewStoredExpense {
  tripId: number;
  /** The trip's owner; the store only writes when the trip belongs to this user (F4.R13). */
  ownerId: number;
  /** Already trimmed and checked (1 to 100 characters). */
  description: string;
  amountCents: number;
  payerId: number;
  /** UTC ISO 8601 text, from the injected clock. */
  createdAt: string;
}

/** The fields the service passes to insert one share. */
export interface NewStoredShare {
  expenseId: number;
  /** The trip's owner; the store only writes when the expense's trip belongs to this user (F4.R13). */
  ownerId: number;
  personId: number;
  /** Whole cents, zero or more. */
  shareCents: number;
}

export interface ExpenseStore {
  /**
   * Inserts an expense and returns its new ID, or undefined when the owner does not have the trip.
   * Nothing is written in that case (F4.R13, F4.AC13).
   */
  insertExpense(expense: NewStoredExpense): number | undefined;
  /** Inserts one share and returns true when a row was written. False when the owner does not have the trip (F4.AC13). */
  insertShare(share: NewStoredShare): boolean;
  /** Returns the trip's expenses only if the owner has the trip. Order is not guaranteed; the service sorts (F4.R9). */
  listExpensesByTrip(tripId: number, ownerId: number): StoredExpenseRecord[];
  /**
   * Returns the expense only if it is on this trip and the owner has the trip (F4.R13). Returns
   * undefined for a missing expense, an expense on another trip, and another user's trip.
   */
  findExpenseOnTrip(expenseId: number, tripId: number, ownerId: number): StoredExpense | undefined;
  /** Deletes one expense by ID, only where it is on this trip and the owner has it. Its shares cascade (F4.R10). Returns true when a row was removed. */
  deleteExpenseById(expenseId: number, tripId: number, ownerId: number): boolean;
  /** Runs `work` in one database transaction and returns its result (project-rules.md). */
  transaction<T>(work: () => T): T;
}
