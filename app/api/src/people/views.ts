// Response shapes and order for people (F3.R4, F3.AC5, F3.AC12). Only the fields the API sends;
// never owner_id or trip data.

import type { StoredPerson } from './store.ts';

/** The person as sent to the browser: `{ id, name }` and nothing else (F3.AC12). */
export interface PersonView {
  id: number;
  name: string;
}

export function personView(person: StoredPerson): PersonView {
  return { id: person.id, name: person.name };
}

/**
 * Pure sort: createdAt ascending, then id ascending, so people appear in the order they were added
 * (F3.R4, F3.AC5). Returns a new array.
 */
export function sortPeopleInOrder(people: readonly StoredPerson[]): StoredPerson[] {
  return [...people].sort((a, b) => {
    const byTime = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    if (byTime !== 0) {
      return byTime;
    }
    return a.id - b.id;
  });
}
