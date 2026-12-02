import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './client';
import { addPerson, listPeople, removePerson } from './people';

// fetch is mocked for every test. No real network is used.
function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAM = { id: 4, name: 'Sam' };

describe('F3 people API client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('F3.AC5 listPeople returns the people in the order the server sent them', async () => {
    const people = [
      { id: 2, name: 'Zoe' },
      { id: 1, name: 'Ana' },
      { id: 3, name: 'Max' },
    ];
    fetchMock.mockResolvedValue(jsonResponse(200, { people }));

    const result = await listPeople(7);

    expect(result).toEqual(people);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/trips/7/people');
    expect(init.credentials).toBe('same-origin');
  });

  it('F3.AC10 listPeople with a 401 throws ApiError with status 401 and no people data', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

    const error = await listPeople(7).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
  });

  it('F3.AC1 addPerson posts the name with same-origin credentials and returns the new person', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { person: SAM }));

    const result = await addPerson(7, 'Sam');

    expect(result).toEqual({ ok: true, person: SAM });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/trips/7/people');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(init.body as string)).toEqual({ name: 'Sam' });
  });

  it('F3.AC2 addPerson maps a 400 for a blank name to the name field and "Enter a name."', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { field: 'name', message: 'Enter a name.' }));

    const result = await addPerson(7, '   ');

    expect(result).toEqual({ ok: false, field: 'name', message: 'Enter a name.' });
  });

  it('F3.AC3 addPerson maps a 400 for a name over 100 characters to the name field and its message', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, { field: 'name', message: 'Name must be 100 characters or fewer.' }),
    );

    const result = await addPerson(7, 'x'.repeat(101));

    expect(result).toEqual({
      ok: false,
      field: 'name',
      message: 'Name must be 100 characters or fewer.',
    });
  });

  it('F3.AC4 addPerson maps a 409 for a duplicate name to the name field and its message', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, {
        field: 'name',
        message: 'Someone with this name is already on this trip.',
      }),
    );

    const result = await addPerson(7, 'sam');

    expect(result).toEqual({
      ok: false,
      field: 'name',
      message: 'Someone with this name is already on this trip.',
    });
  });

  it('F3.AC4 addPerson with a 409 that has no field body throws ApiError with status 409', async () => {
    fetchMock.mockResolvedValue(jsonResponse(409, { error: 'Conflict' }));

    const error = await addPerson(7, 'sam').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).message).toBe('Something went wrong. Please try again.');
  });

  it('F3.AC10 addPerson with a 401 throws ApiError with status 401', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

    const error = await addPerson(7, 'Sam').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
  });

  it('F3.AC9 removePerson returns not-found when the server answers 404', async () => {
    fetchMock.mockResolvedValue(jsonResponse(404, { error: 'Not found' }));

    const result = await removePerson(7, 4);

    expect(result).toBe('not-found');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/trips/7/people/4');
    expect(init.method).toBe('DELETE');
    expect(init.credentials).toBe('same-origin');
  });

  it('F3.AC8 removePerson returns in-use with the message when the server answers 409', async () => {
    const message = "This person is in an expense or payment, so they can't be removed.";
    fetchMock.mockResolvedValue(jsonResponse(409, { error: message }));

    const result = await removePerson(7, 4);

    expect(result).toEqual({ result: 'in-use', message });
  });

  it('F3.AC8 removePerson resolves removed on 204', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    const result = await removePerson(7, 4);

    expect(result).toBe('removed');
  });

  it('F3.AC10 removePerson with a 401 throws ApiError with status 401', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));

    const error = await removePerson(7, 4).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
  });

  // Not an AC: a 500 is an unexpected server error, so it is thrown for the screen to show its generic message.
  it('F3 States: a 500 from addPerson throws ApiError with the generic message', async () => {
    fetchMock.mockResolvedValue(new Response('<html>oops</html>', { status: 500 }));

    const error = await addPerson(7, 'Sam').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(500);
    expect((error as ApiError).message).toBe('Something went wrong. Please try again.');
  });
});
