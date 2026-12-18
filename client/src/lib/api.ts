const BASE = '/api/v1';

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function parse<T>(response: Response): Promise<T> {
  const text = await response.text();
  const payload = text ? JSON.parse(text) : null;
  if (!response.ok) {
    const message =
      payload?.error?.message ??
      (Array.isArray(payload?.error?.issues) && payload.error.issues[0]?.message) ??
      `Request failed with ${response.status}`;
    throw new ApiError(message, response.status);
  }
  return payload as T;
}

/*
 * `credentials: 'include'` keeps the HTTP-only session cookie flowing on every
 * call, including the cross-origin setup where the client and API are served
 * from different ports.
 */
export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    headers: { accept: 'application/json' }
  });
  return parse<T>(response);
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      accept: 'application/json',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  return parse<T>(response);
}

/** Fetch a text payload (Markdown report, CSV export) with the same error shape as JSON calls. */
export async function apiText(path: string, accept = 'text/markdown, text/plain;q=0.9, */*;q=0.5'): Promise<string> {
  const response = await fetch(`${BASE}${path}`, {
    credentials: 'include',
    headers: { accept }
  });
  const text = await response.text();
  if (!response.ok) {
    let message = `Request failed with ${response.status}`;
    try {
      const payload = JSON.parse(text) as { error?: { message?: string } };
      if (payload.error?.message) message = payload.error.message;
    } catch {
      // The error body was not JSON; keep the status message.
    }
    throw new ApiError(message, response.status);
  }
  return text;
}

export async function apiPatch<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body)
  });
  return parse<T>(response);
}

export async function apiDelete<T = void>(path: string): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: { accept: 'application/json' }
  });
  if (response.status === 204) return undefined as T;
  return parse<T>(response);
}

export function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}
