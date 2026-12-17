/**
 * Google sign-in: token verification and account creation.
 *
 * The sign-in token is the security boundary, so these tests cover the ways a
 * token can be wrong (expired, audience, issuer, provider, unverified email)
 * as well as the happy path. The key set is local, and the remote JWKS
 * endpoint is stubbed, so nothing here depends on Google being reachable.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { GoogleTokenError, verifyFirebaseIdToken } from '../src/lib/firebase.js';
import { AuthService } from '../src/services/auth.service.js';
import { AuthStore } from '../src/store/authStore.js';
import { createGoogleTokenFixture, type GoogleTokenFixture } from './googleTokenFixture.js';

const PROJECT_ID = 'nexhub-github-test';

let fixture: GoogleTokenFixture;
let service: AuthService;

beforeAll(async () => {
  fixture = await createGoogleTokenFixture(PROJECT_ID);
  vi.stubGlobal('fetch', fixture.jwksFetch());
  service = new AuthService(new AuthStore('auth-memory.json', true), 24, PROJECT_ID);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('verifyFirebaseIdToken', () => {
  it('accepts a Google token issued for this project', async () => {
    const identity = await verifyFirebaseIdToken(await fixture.signToken(), PROJECT_ID, fixture.jwks);

    expect(identity).toEqual({
      subject: 'firebase-user-1',
      email: 'owner@example.com',
      displayName: 'Demo Owner'
    });
  });

  it('rejects an expired token', async () => {
    await expect(
      verifyFirebaseIdToken(await fixture.signToken({ expired: true }), PROJECT_ID, fixture.jwks)
    ).rejects.toBeInstanceOf(GoogleTokenError);
  });

  it('rejects a token minted for another project', async () => {
    await expect(
      verifyFirebaseIdToken(await fixture.signToken({ audience: 'someone-else' }), PROJECT_ID, fixture.jwks)
    ).rejects.toBeInstanceOf(GoogleTokenError);
  });

  it('rejects a token from another issuer', async () => {
    await expect(
      verifyFirebaseIdToken(
        await fixture.signToken({ issuer: 'https://securetoken.google.com/someone-else' }),
        PROJECT_ID,
        fixture.jwks
      )
    ).rejects.toBeInstanceOf(GoogleTokenError);
  });

  it('rejects a token that was not a Google sign-in', async () => {
    await expect(
      verifyFirebaseIdToken(await fixture.signToken({ provider: 'password' }), PROJECT_ID, fixture.jwks)
    ).rejects.toBeInstanceOf(GoogleTokenError);
  });

  it('rejects an unverified Google email', async () => {
    await expect(
      verifyFirebaseIdToken(await fixture.signToken({ emailVerified: false }), PROJECT_ID, fixture.jwks)
    ).rejects.toBeInstanceOf(GoogleTokenError);
  });

  it('rejects a tampered token', async () => {
    const parts = (await fixture.signToken()).split('.');
    const forged = `${parts[0]}.${parts[1]}.${'A'.repeat(43)}`;

    await expect(verifyFirebaseIdToken(forged, PROJECT_ID, fixture.jwks)).rejects.toBeInstanceOf(
      GoogleTokenError
    );
  });
});

describe('signInWithGoogle', () => {
  it('reuses one account for repeated sign-ins', async () => {
    const idToken = await fixture.signToken({ email: 'repeat@example.com', subject: 'repeat-user' });

    const first = await service.signInWithGoogle({ idToken, meta: { userAgent: 'vitest' } });
    expect(first.user.email).toBe('repeat@example.com');
    expect(first.user.displayName).toBe('Demo Owner');

    const second = await service.signInWithGoogle({ idToken });
    expect(second.user.id).toBe(first.user.id);
    expect(second.session.token).not.toBe(first.session.token);

    // The session token is opaque and only its hash is stored.
    const principal = await service.authenticate(second.session.token);
    expect(principal?.user.id).toBe(first.user.id);
    expect(await service.authenticate('not-a-session')).toBeNull();
  });

  it('refuses a token for a different project', async () => {
    await expect(
      service.signInWithGoogle({ idToken: await fixture.signToken({ audience: 'someone-else' }) })
    ).rejects.toThrow(/could not be verified/i);
  });

  it('refuses every request when no project is configured', async () => {
    const unconfigured = new AuthService(new AuthStore('auth-memory.json', true), 24, null);
    await expect(
      unconfigured.signInWithGoogle({ idToken: await fixture.signToken() })
    ).rejects.toThrow(/not configured/i);
  });
});
