import type { Db } from '../open.ts';

export interface NewPayment {
  tripId: number;
  /** The trip's owner. The insert only happens when the trip belongs to this user (F6.R11). */
  ownerId: number;
  payerId: number;
  receiverId: number;
  /** Whole cents, above zero (F6.R5). */
  amountCents: number;
  /** UTC ISO 8601 text, supplied by the caller's clock. */
  createdAt: string;
}

export interface PaymentBase {
  id: number;
  tripId: number;
  payerId: number;
  receiverId: number;
  amountCents: number;
  createdAt: string;
}

export interface PaymentRecord extends PaymentBase {
  payerName: string;
  receiverName: string;
}

interface PaymentBaseRow {
  id: number;
  trip_id: number;
  payer_id: number;
  receiver_id: number;
  amount_cents: number;
  created_at: string;
}

interface PaymentListRow extends PaymentBaseRow {
  payer_name: string;
  receiver_name: string;
}

/**
 * Inserts a payment on a trip the owner has, and returns the new ID. The row is written only by
 * INSERT ... SELECT from trips where the owner matches, so nothing is inserted for another user's
 * trip; in that case this returns undefined (F6.R11, F6.AC10).
 */
export function insertPayment(db: Db, payment: NewPayment): number | undefined {
  const result = db.run(
    'INSERT INTO payments (trip_id, payer_id, receiver_id, amount_cents, created_at) SELECT t.id, ?, ?, ?, ? FROM trips t WHERE t.id = ? AND t.owner_id = ?',
    [
      payment.payerId,
      payment.receiverId,
      payment.amountCents,
      payment.createdAt,
      payment.tripId,
      payment.ownerId,
    ],
  );
  return result.changes > 0 ? result.lastInsertRowid : undefined;
}

/**
 * Lists the trip's payments, newest first; payments recorded at the same instant are ordered by ID
 * (F6.R8, F6.AC14). Returns nothing when the trip belongs to another user (F6.AC10). Payer and
 * receiver names come from a join to people; the trip join filters by owner_id.
 */
export function listPaymentsByTrip(db: Db, tripId: number, ownerId: number): PaymentRecord[] {
  const rows = db.all<PaymentListRow>(
    'SELECT p.id, p.trip_id, p.payer_id, p.receiver_id, p.amount_cents, p.created_at, pa.name AS payer_name, pr.name AS receiver_name FROM payments p JOIN trips t ON t.id = p.trip_id JOIN people pa ON pa.id = p.payer_id JOIN people pr ON pr.id = p.receiver_id WHERE p.trip_id = ? AND t.owner_id = ? ORDER BY p.created_at DESC, p.id DESC',
    [tripId, ownerId],
  );
  return rows.map((row) => ({
    ...mapPaymentBase(row),
    payerName: row.payer_name,
    receiverName: row.receiver_name,
  }));
}

/**
 * Finds one payment only if it is on the given trip and the trip belongs to the owner (F6.R11,
 * F6.AC10). Returns undefined for a missing payment, a payment on another trip, and another user's trip.
 */
export function findPaymentOnTrip(
  db: Db,
  paymentId: number,
  tripId: number,
  ownerId: number,
): PaymentBase | undefined {
  const row = db.get<PaymentBaseRow>(
    'SELECT p.id, p.trip_id, p.payer_id, p.receiver_id, p.amount_cents, p.created_at FROM payments p JOIN trips t ON t.id = p.trip_id WHERE p.id = ? AND p.trip_id = ? AND t.owner_id = ?',
    [paymentId, tripId, ownerId],
  );
  if (row === undefined) {
    return undefined;
  }
  return mapPaymentBase(row);
}

/**
 * Deletes one payment by ID, only if it is on the given trip and the trip belongs to the owner
 * (F6.R9, F6.AC10). The trip is checked through a subquery on trips with the owner ID as a parameter.
 * Returns true when a row was removed.
 */
export function deletePaymentById(
  db: Db,
  paymentId: number,
  tripId: number,
  ownerId: number,
): boolean {
  const result = db.run(
    'DELETE FROM payments WHERE id = ? AND trip_id = ? AND trip_id IN (SELECT t.id FROM trips t WHERE t.owner_id = ?)',
    [paymentId, tripId, ownerId],
  );
  return result.changes > 0;
}

function mapPaymentBase(row: PaymentBaseRow): PaymentBase {
  return {
    id: row.id,
    tripId: row.trip_id,
    payerId: row.payer_id,
    receiverId: row.receiver_id,
    amountCents: row.amount_cents,
    createdAt: row.created_at,
  };
}
