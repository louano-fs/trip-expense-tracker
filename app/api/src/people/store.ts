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
  /** Already trimmed and checked (1 to 100 characters). */
  name: string;
  /** Already trimmed and lowercased (NFC). Unique per trip (F3.R3). */
  nameKey: string;
  /** UTC ISO 8601 text, from the injected clock. */
  createdAt: string;
}

export interface PersonStore {
  /**
   * Inserts a person and returns its new ID. Throws DuplicatePersonError when the trip already has
   * a person with the same name key (F3.R3, F3.AC4).
   */
  insertPerson(person: NewStoredPerson): number;
  /** Returns the trip's people. Order is not guaranteed; the service sorts (F3.R4). */
  listPeopleByTrip(tripId: number): StoredPerson[];
  /**
   * Returns the person only if they are on this trip (F3.R8). Returns undefined for a missing
   * person and for a person on another trip.
   */
  findPersonOnTrip(personId: number, tripId: number): StoredPerson | undefined;
  /** Deletes one person by ID, only where the person is on this trip (F3.R8). Returns true when a row was removed. */
  deletePerson(personId: number, tripId: number): boolean;
  /** Returns true when any usage check reports the person is in an expense or payment (F3.R7). */
  isPersonInUse(personId: number): boolean;
  /** Runs `work` in one database transaction and returns its result (project-rules.md). */
  transaction<T>(work: () => T): T;
}
