import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, toQueryString } from './api';

afterEach(() => vi.unstubAllGlobals());

function stubFetch(status: number, body: unknown) {
  const fn = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('api client', () => {
  it('builds query strings without empty values and joins arrays', () => {
    expect(
      toQueryString({ a: 'x', b: '', c: undefined, d: null, e: ['P', 'Q'], f: [], g: 2 }),
    ).toBe('?a=x&e=P%2CQ&g=2');
    expect(toQueryString({})).toBe('');
  });

  it('sends the CSRF header and credentials on writes only', async () => {
    const fn = stubFetch(200, { data: { ok: true } });
    await api.get('/api/x');
    await api.send('POST', '/api/y', { a: 1 }, { 'Idempotency-Key': 'abcdefgh12' });
    const [, getInit] = fn.mock.calls[0] as unknown as [string, RequestInit];
    const [, postInit] = fn.mock.calls[1] as unknown as [string, RequestInit];
    expect((getInit.headers as Record<string, string>)['X-IntelliReserve-CSRF']).toBeUndefined();
    expect(postInit.credentials).toBe('include');
    expect(postInit.headers).toMatchObject({
      'X-IntelliReserve-CSRF': '1',
      'Content-Type': 'application/json',
      'Idempotency-Key': 'abcdefgh12',
    });
    expect(postInit.body).toBe('{"a":1}');
  });

  it('turns error envelopes into ApiError with field errors', async () => {
    stubFetch(400, {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Bad input',
        details: { fieldErrors: { title: ['Too short'] } },
        requestId: 'req-1',
      },
    });
    const err = await api.send('POST', '/api/bookings', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      message: 'Bad input',
      requestId: 'req-1',
    });
    expect((err as ApiError).fieldErrors).toEqual({ title: ['Too short'] });
  });

  it('reports network failures distinctly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    );
    await expect(api.get('/api/x')).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
  });
});
