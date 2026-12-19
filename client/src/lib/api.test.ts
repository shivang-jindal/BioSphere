import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError, apiGet, apiText } from './api';

function stubFetch(response: Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response)
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api client error handling', () => {
  it('turns a non-JSON error body into an ApiError with the HTTP status', async () => {
    stubFetch(new Response('<html><body>Bad gateway</body></html>', { status: 502, headers: { 'content-type': 'text/html' } }));

    await expect(apiGet('/catalog')).rejects.toMatchObject({ name: 'ApiError', status: 502, message: 'Request failed with 502' });
  });

  it('keeps the server message for JSON errors', async () => {
    stubFetch(
      new Response(JSON.stringify({ error: { code: 'ENTITY_NOT_FOUND', message: 'No species matches "nope"' } }), {
        status: 404,
        headers: { 'content-type': 'application/json' }
      })
    );

    await expect(apiGet('/catalog/nope')).rejects.toMatchObject({ status: 404, message: 'No species matches "nope"' });
  });

  it('returns an empty body as null instead of throwing', async () => {
    stubFetch(new Response(null, { status: 204 }));
    await expect(apiGet('/version')).resolves.toBeNull();
  });

  it('still surfaces text endpoint failures as ApiError', async () => {
    stubFetch(new Response('upstream exploded', { status: 500 }));
    await expect(apiText('/catalog/bengal-tiger/report')).rejects.toBeInstanceOf(ApiError);
  });
});
