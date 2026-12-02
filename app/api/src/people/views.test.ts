import { describe, expect, it } from 'vitest';
import type { StoredPerson } from './store.ts';
import { personView, sortPeopleInOrder } from './views.ts';

const SAM: StoredPerson = {
  id: 5,
  tripId: 2,
  name: 'Sam',
  createdAt: '2026-12-01T10:00:00.000Z',
};

describe('F3.AC12 person response shape', () => {
  it('F3.AC12 personView returns only id and name, with no owner_id and no trip data', () => {
    const view = personView(SAM);

    expect(view).toEqual({ id: 5, name: 'Sam' });
    expect(Object.keys(view).sort()).toEqual(['id', 'name']);
    expect(view).not.toHaveProperty('owner_id');
    expect(view).not.toHaveProperty('tripId');
    expect(view).not.toHaveProperty('createdAt');
  });
});

describe('F3.AC5 people order', () => {
  it('F3.AC5 sortPeopleInOrder sorts by created time ascending, then by ID ascending', () => {
    const people: StoredPerson[] = [
      { id: 9, tripId: 1, name: 'Late', createdAt: '2026-12-01T12:00:00.000Z' },
      { id: 8, tripId: 1, name: 'TieHigh', createdAt: '2026-12-01T10:00:00.000Z' },
      { id: 2, tripId: 1, name: 'TieLow', createdAt: '2026-12-01T10:00:00.000Z' },
      { id: 4, tripId: 1, name: 'Early', createdAt: '2026-12-01T09:00:00.000Z' },
    ];

    expect(sortPeopleInOrder(people).map((p) => p.name)).toEqual([
      'Early',
      'TieLow',
      'TieHigh',
      'Late',
    ]);
  });

  it('F3.AC5 sortPeopleInOrder returns a new array and leaves the input order alone', () => {
    const people: StoredPerson[] = [
      { id: 2, tripId: 1, name: 'B', createdAt: '2026-12-01T11:00:00.000Z' },
      { id: 1, tripId: 1, name: 'A', createdAt: '2026-12-01T10:00:00.000Z' },
    ];
    const sorted = sortPeopleInOrder(people);

    expect(sorted).not.toBe(people);
    expect(people.map((p) => p.id)).toEqual([2, 1]);
    expect(sorted.map((p) => p.id)).toEqual([1, 2]);
  });
});
