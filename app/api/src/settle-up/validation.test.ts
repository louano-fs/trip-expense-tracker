import { describe, expect, it } from 'vitest';
import { PAYMENT_MESSAGES, validatePaymentInput } from './validation.ts';

describe('validatePaymentInput (F6.R5, F6.AC6)', () => {
  it('F6.AC6 accepts a payment between two different people with a positive amount', () => {
    expect(validatePaymentInput({ payerId: 3, receiverId: 1, amountCents: 4000 })).toEqual({
      ok: true,
      value: { payerId: 3, receiverId: 1, amountCents: 4000 },
    });
  });

  it('F6.AC6 refuses the same payer and receiver with 400 copy and no value', () => {
    const result = validatePaymentInput({ payerId: 3, receiverId: 3, amountCents: 4000 });
    expect(result).toEqual({
      ok: false,
      field: 'receiverId',
      message: PAYMENT_MESSAGES.samePerson,
    });
    expect(result.ok).toBe(false);
  });

  it('F6.AC6 refuses an amount of zero', () => {
    expect(validatePaymentInput({ payerId: 3, receiverId: 1, amountCents: 0 })).toEqual({
      ok: false,
      field: 'amountCents',
      message: PAYMENT_MESSAGES.amountNotPositive,
    });
  });

  it('F6.AC6 refuses a negative amount', () => {
    expect(validatePaymentInput({ payerId: 3, receiverId: 1, amountCents: -500 })).toEqual({
      ok: false,
      field: 'amountCents',
      message: PAYMENT_MESSAGES.amountNotPositive,
    });
  });

  it('F6.AC6 refuses a non-integer amount', () => {
    expect(validatePaymentInput({ payerId: 3, receiverId: 1, amountCents: 40.5 })).toEqual({
      ok: false,
      field: 'amountCents',
      message: PAYMENT_MESSAGES.amountNotWholeCents,
    });
  });

  it('F6.AC6 refuses a missing or non-numeric amount', () => {
    expect(validatePaymentInput({ payerId: 3, receiverId: 1 })).toMatchObject({ ok: false, field: 'amountCents' });
    expect(validatePaymentInput({ payerId: 3, receiverId: 1, amountCents: '4000' })).toMatchObject({
      ok: false,
      field: 'amountCents',
    });
  });

  it('F6.AC6 refuses an amount above Number.MAX_SAFE_INTEGER', () => {
    expect(
      validatePaymentInput({ payerId: 3, receiverId: 1, amountCents: Number.MAX_SAFE_INTEGER + 2 }),
    ).toMatchObject({ ok: false, field: 'amountCents', message: PAYMENT_MESSAGES.amountNotPositive });
  });

  it('F6.AC6 refuses a missing payer or receiver', () => {
    expect(validatePaymentInput({ receiverId: 1, amountCents: 4000 })).toMatchObject({
      ok: false,
      field: 'payerId',
    });
    expect(validatePaymentInput({ payerId: 3, amountCents: 4000 })).toMatchObject({
      ok: false,
      field: 'receiverId',
    });
  });

  it('F6.AC6 refuses a payer or receiver that is not a positive whole ID', () => {
    expect(validatePaymentInput({ payerId: 0, receiverId: 1, amountCents: 4000 })).toMatchObject({
      ok: false,
      field: 'payerId',
    });
    expect(validatePaymentInput({ payerId: 3, receiverId: 1.5, amountCents: 4000 })).toMatchObject({
      ok: false,
      field: 'receiverId',
    });
  });

  it('F6.AC6 refuses a body that is not an object', () => {
    expect(validatePaymentInput(null)).toMatchObject({ ok: false, field: 'payerId' });
    expect(validatePaymentInput('payment')).toMatchObject({ ok: false, field: 'payerId' });
  });
});
