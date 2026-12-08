import { describe, expect, it } from 'vitest';
import type { StoredExpense } from './store.ts';
import { expenseView } from './views.ts';

describe('expenseView (F4.R14, F4.AC17)', () => {
  it('F4.AC17 builds only the response fields, with no owner_id and no trip data', () => {
    // The input carries an owner and a trip on purpose; neither may reach the response.
    const expense = {
      id: 5,
      tripId: 9,
      ownerId: 7,
      description: 'Dinner',
      amountCents: 9000,
      payerId: 1,
      createdAt: '2026-12-03T10:00:00.000Z',
    };
    const view = expenseView(expense, { id: 1, name: 'Sam' }, [
      { person: { id: 1, name: 'Sam' }, shareCents: 3000 },
      { person: { id: 2, name: 'Alex' }, shareCents: 3000 },
      { person: { id: 3, name: 'Jo' }, shareCents: 3000 },
    ]);

    expect(Object.keys(view).sort()).toEqual(
      ['amountCents', 'createdAt', 'description', 'id', 'participants', 'payer'].sort(),
    );
    const json = JSON.stringify(view);
    expect(json).not.toContain('owner');
    expect(json).not.toContain('tripId');
    expect(json).not.toContain('trip_id');
    expect(view).toEqual({
      id: 5,
      description: 'Dinner',
      amountCents: 9000,
      payer: { id: 1, name: 'Sam' },
      participants: [
        { id: 1, name: 'Sam', shareCents: 3000 },
        { id: 2, name: 'Alex', shareCents: 3000 },
        { id: 3, name: 'Jo', shareCents: 3000 },
      ],
      createdAt: '2026-12-03T10:00:00.000Z',
    });
  });

  it('F4.AC17 sends amounts and shares as whole cents', () => {
    const expense: StoredExpense = {
      id: 1,
      tripId: 1,
      description: 'Coffee',
      amountCents: 1000,
      payerId: 1,
      createdAt: '2026-12-03T10:00:00.000Z',
    };
    const view = expenseView(expense, { id: 1, name: 'Sam' }, [
      { person: { id: 1, name: 'Sam' }, shareCents: 334 },
      { person: { id: 2, name: 'Alex' }, shareCents: 333 },
      { person: { id: 3, name: 'Jo' }, shareCents: 333 },
    ]);

    expect(Number.isInteger(view.amountCents)).toBe(true);
    for (const participant of view.participants) {
      expect(Number.isInteger(participant.shareCents)).toBe(true);
    }
  });

  it('F4.AC8 shows a payer who has no share as the payer only, not as a participant', () => {
    const expense: StoredExpense = {
      id: 2,
      tripId: 1,
      description: 'Taxi',
      amountCents: 1200,
      payerId: 1,
      createdAt: '2026-12-03T10:00:00.000Z',
    };
    const view = expenseView(expense, { id: 1, name: 'Sam' }, [
      { person: { id: 2, name: 'Alex' }, shareCents: 1200 },
    ]);

    expect(view.payer).toEqual({ id: 1, name: 'Sam' });
    expect(view.participants.map((p) => p.id)).toEqual([2]);
  });
});
