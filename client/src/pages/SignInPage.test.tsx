// @vitest-environment jsdom

/**
 * UI smoke test for the sign-in page.
 *
 * Google's popup needs a real browser + Firebase project, so the test stops at
 * the rendered affordances: the page explains the single sign-in method, the
 * Google button is present, and a way back to the public simulator exists.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

import { AuthProvider } from '../lib/auth';
import { SignInPage } from './SignInPage';

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/sign-in']}>
        <AuthProvider>
          <SignInPage />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SignInPage', () => {
  it('offers Google as the only way in and links back to the simulator', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'No active session.' } }), {
          status: 401,
          headers: { 'content-type': 'application/json' }
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    renderPage();

    expect(screen.getByRole('heading', { name: /sign in to biosphere/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeTruthy();
    expect(screen.getByText(/no password/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /continue without signing in/i })).toBeTruthy();

    // The page asks the server who the caller is instead of trusting local state.
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  });
});
