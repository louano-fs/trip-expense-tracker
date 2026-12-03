// The storage the people service needs (F3.R1, F3.R4, F3.R7, F3.R8). The service takes this
// interface, so its tests use an in-memory fake. The real adapter, added in a later task, wraps the
// functions in db/repositories/people.ts. Types only; no runtime code here.

/** A person as the service sees it. `tripId` is kept so the service can check the trip (F3.R8). */
export interface StoredPerson {
  id: number;
  tripId: number;
  name: string;
  /** UTC ISO 8601 text. */
  createdAt: string;
}

/** The fields the service passes to insert. The store assigns the ID. */
export interface NewStoredPerson {
  tripId: number;
  /** The trip's owner; the store only writes when the trip belongs to this user (F3.R8). */
  ownerId: number;
  /** Already trimmed and checked (1 to 100 characters). */
  name: string;
  /** Already trimmed and lowercased (NFC). Unique per trip (F3.R3). */
  nameKey: string;
  /** UTC ISO 8601 text, from the injected clock. */
  createdAt: string;
}

export interface PersonStore {
  /**
   * Inserts a person and returns its new ID, or undefined when the owner does not have the trip.
   * Throws DuplicatePersonError when the trip already has a person with the same name key (F3.R3, F3.AC4).
   */
  insertPerson(person: NewStoredPerson): number | undefined;
  /** Returns the trip's people, only if the owner has the trip. Order is not guaranteed; the service sorts (F3.R4). */
  listPeopleByTrip(tripId: number, ownerId: number): StoredPerson[];
  /**
   * Returns the person only if they are on this trip and the owner has the trip (F3.R8). Returns
   * undefined for a missing person, a person on another trip, and another user's trip.
   */
  findPersonOnTrip(personId: number, tripId: number, ownerId: number): StoredPerson | undefined;
  /** Deletes one person by ID, only where the person is on this trip and the owner has it (F3.R8). Returns true when a row was removed. */
  deletePerson(personId: number, tripId: number, ownerId: number): boolean;
  /** Returns true when any usage check reports the person is in an expense or payment on a trip the owner has (F3.R7, F4.AC12). */
  isPersonInUse(personId: number, ownerId: number): boolean;
  /** Runs `work` in one database transaction and returns its result (project-rules.md). */
  transaction<T>(work: () => T): T;
}
