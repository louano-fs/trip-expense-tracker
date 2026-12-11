import { describe, expect, it } from 'vitest';
import type { StoredPaymentRecord } from './store.ts';
import { paymentView, suggestionView } from './views.ts';

const PAYMENT: StoredPaymentRecord = {
  id: 4,
  tripId: 10,
  payerId: 3,
  receiverId: 1,
  amountCents: 4000,
  createdAt: '2026-12-11T10:00:00.000Z',
  payerName: 'Jo',
  receiverName: 'Sam',
};

describe('paymentView', () => {
  it('F6.AC13 returns only the ID, payer, receiver, whole-cent amount and time, with no owner_id or trip ID', () => {
    const view = paymentView(PAYMENT);

    expect(view).toEqual({
      id: 4,
      payer: { id: 3, name: 'Jo' },
      receiver: { id: 1, name: 'Sam' },
      amountCents: 4000,
      createdAt: '2026-12-11T10:00:00.000Z',
    });
    expect(Object.keys(view)).not.toContain('owner_id');
    expect(Object.keys(view)).not.toContain('tripId');
    expect(Number.isInteger(view.amountCents)).toBe(true);
  });

  it('F6.AC13 refuses an amount that is not a whole number of cents', () => {
    expect(() => paymentView({ ...PAYMENT, amountCents: 40.5 })).toThrow(RangeError);
  });
});

describe('suggestionView', () => {
  it('F6.AC13 returns the payer, receiver and whole-cent amount only', () => {
    const view = suggestionView(
      { payerId: 3, receiverId: 1, amountCents: 4000 },
      { id: 3, name: 'Jo' },
      { id: 1, name: 'Sam' },
    );

    expect(view).toEqual({
      payer: { id: 3, name: 'Jo' },
      receiver: { id: 1, name: 'Sam' },
      amountCents: 4000,
    });
    expect(Number.isInteger(view.amountCents)).toBe(true);
  });

  it('F6.AC13 refuses a suggested amount that is not a whole number of cents', () => {
    expect(() =>
      suggestionView(
        { payerId: 3, receiverId: 1, amountCents: 10.25 },
        { id: 3, name: 'Jo' },
        { id: 1, name: 'Sam' },
      ),
    ).toThrow(RangeError);
  });
});
