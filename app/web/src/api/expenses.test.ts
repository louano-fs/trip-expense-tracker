import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './client';
import { addExpense, deleteExpense, listExpenses, type Expense } from './expenses';

// fetch is mocked for every test. No real network is used.
function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const DINNER: Expense = {
  id: 9,
  description: 'Dinner',
  amountCents: 1000,
  payer: { id: 1, name: 'Ana' },
  participants: [
    { id: 1, name: 'Ana', shareCents: 500 },
    { id: 2, name: 'Sam', shareCents: 500 },
  ],
  createdAt: '2026-12-01T10:00:00.000Z',
};

const INPUT = {
  description: 'Dinner',
  amount: '10.00',
  payerId: 1,
  participantIds: [1, 2],
};

describe('F4 expenses API client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('F4.AC9 listExpenses returns the expenses in the order the server sent them', async () => {
    const expenses = [DINNER, { ...DINNER, id: 8, description: 'Taxi' }];
    fetchMock.mockResolvedValue(jsonResponse(200, { expenses }));

    const result = await listExpenses(7);

    expect(result).toEqual(expenses);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/trips/7/expenses');
    expect(init.credentials).toBe('same-origin');
  });

  it('F4.AC15 listExpenses with a 401 throws ApiError with status 401', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

    const error = await listExpenses(7).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
  });

  it('F4.AC11 addExpense posts the four fields with same-origin credentials and returns the saved expense', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { expense: DINNER }));

    const result = await addExpense(7, INPUT);

    expect(result).toEqual({ ok: true, expense: DINNER });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/trips/7/expenses');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(init.body as string)).toEqual(INPUT);
  });

  it('F4.AC14 addExpense maps a 400 to the field and message from the server', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, { field: 'payerId', message: 'Pick a payer who is on this trip.' }),
    );

    const result = await addExpense(7, { ...INPUT, payerId: 99 });

    expect(result).toEqual({
      ok: false,
      field: 'payerId',
      message: 'Pick a payer who is on this trip.',
    });
  });

  it('F4.AC14 addExpense with a 400 that has an unknown field throws ApiError with status 400', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { error: 'Bad request' }));

    const error = await addExpense(7, INPUT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
  });

  it('F4.AC15 addExpense with a 401 throws ApiError with status 401', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

    const error = await addExpense(7, INPUT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
  });

  it('F4.AC13 deleteExpense returns not-found when the server answers 404', async () => {
    fetchMock.mockResolvedValue(jsonResponse(404, { error: 'Not found' }));

    const result = await deleteExpense(7, 9);

    expect(result).toBe('not-found');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/trips/7/expenses/9');
    expect(init.method).toBe('DELETE');
    expect(init.credentials).toBe('same-origin');
  });

  it('F4.AC11 deleteExpense resolves deleted on 204', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    const result = await deleteExpense(7, 9);

    expect(result).toBe('deleted');
  });

  it('F4.AC15 deleteExpense with a 401 throws ApiError with status 401', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

    const error = await deleteExpense(7, 9).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
  });

  // Not an AC: a 500 is an unexpected server error, so it is thrown for the screen to show its generic message.
  it('F4 States: a 500 from listExpenses throws ApiError with the generic message', async () => {
    fetchMock.mockResolvedValue(new Response('<html>oops</html>', { status: 500 }));

    const error = await listExpenses(7).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(500);
    expect((error as ApiError).message).toBe('Something went wrong. Please try again.');
  });
});
