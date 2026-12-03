import type { Db } from '../open.ts';

export interface NewExpense {
  tripId: number;
  /** The trip's owner. The insert only happens when the trip belongs to this user (F4.R13). */
  ownerId: number;
  /** Already trimmed and checked by the caller. */
  description: string;
  /** Whole cents, above zero (F4.R3). */
  amountCents: number;
  /** Must be a person on the same trip; checked by the caller (F4.R13). */
  payerId: number;
  /** UTC ISO 8601 text, supplied by the caller's clock. */
  createdAt: string;
}

export interface NewShare {
  expenseId: number;
  /** The trip's owner. The insert only happens when the expense's trip belongs to this user (F4.R13). */
  ownerId: number;
  personId: number;
  /** Whole cents, zero or more. */
  shareCents: number;
}

export interface ExpenseBase {
  id: number;
  tripId: number;
  description: string;
  amountCents: number;
  payerId: number;
  createdAt: string;
}

export interface ExpenseShare {
  personId: number;
  shareCents: number;
}

export interface ExpenseRecord extends ExpenseBase {
  payerName: string;
  /** The people sharing the expense, in ID order. The number of sharers is the length of this list. */
  shares: ExpenseShare[];
}

interface ExpenseBaseRow {
  id: number;
  trip_id: number;
  description: string;
  amount_cents: number;
  payer_id: number;
  created_at: string;
}

interface ExpenseListRow extends ExpenseBaseRow {
  payer_name: string;
}

interface ShareRow {
  expense_id: number;
  person_id: number;
  share_cents: number;
}

/**
 * Inserts an expense on a trip the owner has, and returns the new ID. The row is written only by
 * INSERT ... SELECT from trips where the owner matches, so nothing is inserted for another user's
 * trip; in that case this returns undefined (F4.R13, F4.AC13).
 */
export function insertExpense(db: Db, expense: NewExpense): number | undefined {
  const result = db.run(
    'INSERT INTO expenses (trip_id, description, amount_cents, payer_id, created_at) SELECT id, ?, ?, ?, ? FROM trips WHERE id = ? AND owner_id = ?',
    [
      expense.description,
      expense.amountCents,
      expense.payerId,
      expense.createdAt,
      expense.tripId,
      expense.ownerId,
    ],
  );
  return result.changes > 0 ? result.lastInsertRowid : undefined;
}

/**
 * Inserts one share of an expense. The row is written only when the expense's trip belongs to the
 * owner (F4.R13, F4.AC13). Returns true when a row was written.
 */
export function insertShare(db: Db, share: NewShare): boolean {
  const result = db.run(
    'INSERT INTO expense_participants (expense_id, person_id, share_cents) SELECT e.id, ?, ? FROM expenses e JOIN trips t ON t.id = e.trip_id WHERE e.id = ? AND t.owner_id = ?',
    [share.personId, share.shareCents, share.expenseId, share.ownerId],
  );
  return result.changes > 0;
}

/**
 * Lists the trip's expenses, newest first; expenses recorded at the same instant are ordered by ID
 * (F4.R9, F4.AC10). Returns nothing when the trip belongs to another user (F4.AC13). Shares are
 * loaded with a second query that also joins trips and filters by owner.
 */
export function listExpensesByTrip(db: Db, tripId: number, ownerId: number): ExpenseRecord[] {
  const rows = db.all<ExpenseListRow>(
    'SELECT e.id, e.trip_id, e.description, e.amount_cents, e.payer_id, e.created_at, p.name AS payer_name FROM expenses e JOIN trips t ON t.id = e.trip_id JOIN people p ON p.id = e.payer_id WHERE e.trip_id = ? AND t.owner_id = ? ORDER BY e.created_at DESC, e.id DESC',
    [tripId, ownerId],
  );
  if (rows.length === 0) {
    return [];
  }

  const shareRows = db.all<ShareRow>(
    'SELECT ep.expense_id, ep.person_id, ep.share_cents FROM expense_participants ep JOIN expenses e ON e.id = ep.expense_id JOIN trips t ON t.id = e.trip_id WHERE e.trip_id = ? AND t.owner_id = ? ORDER BY ep.expense_id, ep.person_id',
    [tripId, ownerId],
  );
  const sharesByExpense = new Map<number, ExpenseShare[]>();
  for (const share of shareRows) {
    const list = sharesByExpense.get(share.expense_id) ?? [];
    list.push({ personId: share.person_id, shareCents: share.share_cents });
    sharesByExpense.set(share.expense_id, list);
  }

  return rows.map((row) => ({
    ...mapExpenseBase(row),
    payerName: row.payer_name,
    shares: sharesByExpense.get(row.id) ?? [],
  }));
}

/**
 * Finds one expense only if it is on the given trip and the trip belongs to the owner (F4.R13,
 * F4.AC13). Returns undefined for a missing expense, an expense on another trip, and another user's trip.
 */
export function findExpenseOnTrip(
  db: Db,
  expenseId: number,
  tripId: number,
  ownerId: number,
): ExpenseBase | undefined {
  const row = db.get<ExpenseBaseRow>(
    'SELECT e.id, e.trip_id, e.description, e.amount_cents, e.payer_id, e.created_at FROM expenses e JOIN trips t ON t.id = e.trip_id WHERE e.id = ? AND e.trip_id = ? AND t.owner_id = ?',
    [expenseId, tripId, ownerId],
  );
  if (row === undefined) {
    return undefined;
  }
  return mapExpenseBase(row);
}

/**
 * Deletes one expense by ID, only if it is on the given trip and the trip belongs to the owner
 * (F4.R10, F4.AC13). The shares are removed by ON DELETE CASCADE on expenses.id, in the caller's
 * transaction. Returns true when a row was removed.
 */
export function deleteExpenseById(
  db: Db,
  expenseId: number,
  tripId: number,
  ownerId: number,
): boolean {
  const result = db.run(
    'DELETE FROM expenses WHERE id = ? AND trip_id = ? AND trip_id IN (SELECT id FROM trips WHERE owner_id = ?)',
    [expenseId, tripId, ownerId],
  );
  return result.changes > 0;
}

function mapExpenseBase(row: ExpenseBaseRow): ExpenseBase {
  return {
    id: row.id,
    tripId: row.trip_id,
    description: row.description,
    amountCents: row.amount_cents,
    payerId: row.payer_id,
    createdAt: row.created_at,
  };
}
