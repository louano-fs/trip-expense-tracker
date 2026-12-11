import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './client';
import { getBalances, type BalancesResponse } from './balances';

// fetch is mocked for every test. No real network is used.
function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const BODY: BalancesResponse = {
  balances: [
    { person: { id: 1, name: 'Ana' }, balanceCents: 500 },
    { person: { id: 2, name: 'Sam' }, balanceCents: -500 },
  ],
  totalCents: 0,
  expenseCount: 3,
};

describe('F5 balances API client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('F5.AC8 getBalances passes expenseCount through to the caller unchanged', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, BODY));

    const result = await getBalances(7);

    expect(result).toEqual(BODY);
    expect(result).not.toBe('not-found');
    expect((result as BalancesResponse).expenseCount).toBe(3);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/trips/7/balances');
    expect(init.credentials).toBe('same-origin');
  });

  it('F5.AC8 getBalances passes expenseCount of 0 through when the trip has no expenses', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { balances: [], totalCents: 0, expenseCount: 0 }),
    );

    const result = await getBalances(7);

    expect((result as BalancesResponse).expenseCount).toBe(0);
  });

  it('F5.AC10 getBalances returns not-found when the server answers 404', async () => {
    fetchMock.mockResolvedValue(jsonResponse(404, { error: 'Not found' }));

    const result = await getBalances(7);

    expect(result).toBe('not-found');
  });

  it('F5.AC10 getBalances with a 401 throws ApiError with status 401', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

    const error = await getBalances(7).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
  });

  // Not an AC: a 500 is an unexpected server error, so it is thrown for the screen to show its generic message.
  it('F5 States: a 500 from getBalances throws ApiError with the generic message', async () => {
    fetchMock.mockResolvedValue(new Response('<html>oops</html>', { status: 500 }));

    const error = await getBalances(7).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(500);
    expect((error as ApiError).message).toBe('Something went wrong. Please try again.');
  });
});
