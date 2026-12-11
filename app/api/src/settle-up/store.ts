// The storage the settle-up service needs (F6.R5, F6.R8, F6.R9, F6.R10, F6.R11). The service takes this
// interface, so its tests use an in-memory fake. The real adapter, added in a later task, wraps the
// functions in db/repositories/payments.ts and matches the shapes below. Types only; no runtime code.

/** A payment as the service sees it. `tripId` is kept for the service's own checks; it is never sent to the browser. */
export interface StoredPaymentBase {
  id: number;
  tripId: number;
  payerId: number;
  receiverId: number;
  /** Whole cents, above zero (F6.R5). */
  amountCents: number;
  /** UTC ISO 8601 text. */
  createdAt: string;
}

/** A payment with its payer's and receiver's names, as the list needs them (F6.R8, F6.R14). */
export interface StoredPaymentRecord extends StoredPaymentBase {
  payerName: string;
  receiverName: string;
}

/** The fields the service passes to insert a payment. The store assigns the ID. */
export interface NewStoredPayment {
  tripId: number;
  /** The trip's owner; the store only writes when the trip belongs to this user (F6.R11). */
  ownerId: number;
  payerId: number;
  receiverId: number;
  /** Whole cents, above zero. */
  amountCents: number;
  /** UTC ISO 8601 text, from the injected clock. */
  createdAt: string;
}

export interface PaymentStore {
  /**
   * Inserts a payment and returns its new ID, or undefined when the owner does not have the trip.
   * Nothing is written in that case (F6.R11, F6.AC10).
   */
  insertPayment(payment: NewStoredPayment): number | undefined;
  /** Returns the trip's payments only if the owner has the trip. Order is not guaranteed; the service sorts (F6.R8). */
  listPaymentsByTrip(tripId: number, ownerId: number): StoredPaymentRecord[];
  /**
   * Returns the payment only if it is on this trip and the owner has the trip (F6.R11). Returns
   * undefined for a missing payment, a payment on another trip, and another user's trip.
   */
  findPaymentOnTrip(paymentId: number, tripId: number, ownerId: number): StoredPaymentBase | undefined;
  /** Deletes one payment by ID, only where it is on this trip and the owner has it (F6.R9). Returns true when a row was removed. */
  deletePaymentById(paymentId: number, tripId: number, ownerId: number): boolean;
}
