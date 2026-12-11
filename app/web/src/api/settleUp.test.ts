import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './client';
import {
  deletePayment,
  getSettleUp,
  markPaid,
  type RecordedPayment,
  type SettleUpResponse,
} from './settleUp';

// fetch is mocked for every test. No real network is used.
function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const PAYMENT: RecordedPayment = {
  id: 9,
  payer: { id: 1, name: 'Ana' },
  receiver: { id: 2, name: 'Sam' },
  amountCents: 1250,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const SETTLE_UP: SettleUpResponse = {
  suggested: [{ payer: { id: 1, name: 'Ana' }, receiver: { id: 2, name: 'Sam' }, amountCents: 1250 }],
  payments: [PAYMENT],
};

const MARK_INPUT = { payerId: 1, receiverId: 2, amountCents: 1250 };

describe('F6 settle-up API client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('getSettleUp', () => {
    it('F6 States: getSettleUp passes the suggestions and payments through unchanged', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, SETTLE_UP));

      const result = await getSettleUp(7);

      expect(result).toEqual(SETTLE_UP);
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/trips/7/settle-up');
      expect(init.credentials).toBe('same-origin');
    });

    it('F6.AC10 getSettleUp returns not-found when the server answers 404', async () => {
      fetchMock.mockResolvedValue(jsonResponse(404, { error: 'Not found' }));

      const result = await getSettleUp(7);

      expect(result).toBe('not-found');
    });

    it('F6.AC11 getSettleUp with a 401 throws ApiError with status 401', async () => {
      fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

      const error = await getSettleUp(7).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(401);
    });

    // Not an AC: any other failure is thrown for the screen to show its generic message.
    it('F6 States: getSettleUp with a 500 throws ApiError with the generic message', async () => {
      fetchMock.mockResolvedValue(new Response('<html>oops</html>', { status: 500 }));

      const error = await getSettleUp(7).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(500);
      expect((error as ApiError).message).toBe('Something went wrong. Please try again.');
    });
  });

  describe('markPaid', () => {
    it('F6 States: markPaid posts the suggestion as JSON and returns the saved payment', async () => {
      fetchMock.mockResolvedValue(jsonResponse(201, { payment: PAYMENT }));

      const result = await markPaid(7, MARK_INPUT);

      expect(result).toEqual({ kind: 'saved', payment: PAYMENT });
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/trips/7/payments');
      expect(init.method).toBe('POST');
      expect(init.credentials).toBe('same-origin');
      expect(JSON.parse(init.body as string)).toEqual(MARK_INPUT);
    });

    it('F6.AC5 markPaid gives suggestion-changed when the server answers 409', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(409, { error: 'The suggestions changed. Check the list and try again.' }),
      );

      const result = await markPaid(7, MARK_INPUT);

      expect(result).toEqual({ kind: 'suggestion-changed' });
    });

    it('F6.AC10 markPaid gives not-found when the server answers 404', async () => {
      fetchMock.mockResolvedValue(jsonResponse(404, { error: 'Not found' }));

      const result = await markPaid(7, MARK_INPUT);

      expect(result).toEqual({ kind: 'not-found' });
    });

    it('F6.AC11 markPaid with a 401 throws ApiError with status 401', async () => {
      fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

      const error = await markPaid(7, MARK_INPUT).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(401);
    });

    it('F6 States: markPaid maps a 400 with a named field to an invalid result for that field', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(400, { field: 'amountCents', message: 'Enter an amount above zero.' }),
      );

      const result = await markPaid(7, { ...MARK_INPUT, amountCents: 0 });

      expect(result).toEqual({
        kind: 'invalid',
        field: 'amountCents',
        message: 'Enter an amount above zero.',
      });
    });

    it('F6 States: markPaid maps a 400 for a person not on the trip to an invalid result with no field', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(400, { error: 'One of these people is no longer on this trip. Check the list and try again.' }),
      );

      const result = await markPaid(7, MARK_INPUT);

      expect(result).toEqual({
        kind: 'invalid',
        field: null,
        message: 'One of these people is no longer on this trip. Check the list and try again.',
      });
    });
  });

  describe('deletePayment', () => {
    it('F6 States: deletePayment sends DELETE to the payment and returns deleted on 204', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

      const result = await deletePayment(7, 9);

      expect(result).toBe('deleted');
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe('/api/trips/7/payments/9');
      expect(init.method).toBe('DELETE');
      expect(init.credentials).toBe('same-origin');
    });

    it('F6.AC10 deletePayment returns not-found when the server answers 404', async () => {
      fetchMock.mockResolvedValue(jsonResponse(404, { error: 'Not found' }));

      const result = await deletePayment(7, 9);

      expect(result).toBe('not-found');
    });

    it('F6.AC11 deletePayment with a 401 throws ApiError with status 401', async () => {
      fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

      const error = await deletePayment(7, 9).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(401);
    });
  });
});
