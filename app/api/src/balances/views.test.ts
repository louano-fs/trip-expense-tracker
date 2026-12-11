import { describe, expect, it } from 'vitest';
import { balanceView } from './views.ts';

describe('balanceView', () => {
  it('F5.AC11 returns only the person ID, name and balance, with no owner_id', () => {
    const view = balanceView({ personId: 1, balanceCents: 5000 }, { id: 1, name: 'Sam' });

    expect(view).toEqual({ person: { id: 1, name: 'Sam' }, balanceCents: 5000 });
    expect(JSON.stringify(view)).not.toContain('owner_id');
    expect(Object.keys(view).sort()).toEqual(['balanceCents', 'person']);
    expect(Object.keys(view.person).sort()).toEqual(['id', 'name']);
  });

  it('F5.AC11 keeps balanceCents an integer for negative and zero balances', () => {
    const owes = balanceView({ personId: 2, balanceCents: -1000 }, { id: 2, name: 'Alex' });
    const settled = balanceView({ personId: 3, balanceCents: 0 }, { id: 3, name: 'Jo' });

    expect(Number.isInteger(owes.balanceCents)).toBe(true);
    expect(owes.balanceCents).toBe(-1000);
    expect(Number.isInteger(settled.balanceCents)).toBe(true);
    expect(settled.balanceCents).toBe(0);
  });

  it('F5.AC11 throws when the balance is not a whole number of cents', () => {
    expect(() =>
      balanceView({ personId: 1, balanceCents: 10.5 }, { id: 1, name: 'Sam' }),
    ).toThrow(RangeError);
  });
});
