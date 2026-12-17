/**
 * A local Google/Firebase token factory for tests.
 *
 * The production verifier fetches Google's published keys. These helpers mint
 * tokens with a local RSA key pair so tests can exercise the exact same code
 * path - including the cached remote key set - without reaching the network.
 */

import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey } from 'jose';

export interface TokenOverrides {
  audience?: string;
  issuer?: string;
  provider?: string;
  emailVerified?: boolean;
  email?: string;
  subject?: string;
  expired?: boolean;
}

export interface GoogleTokenFixture {
  jwks: JWTVerifyGetKey;
  /** The JWKS document the stubbed fetch endpoint returns. */
  jwksDocument: { keys: Array<Record<string, unknown>> };
  signToken: (overrides?: TokenOverrides) => Promise<string>;
  /** A fetch stand-in that serves the local JWKS document. */
  jwksFetch: () => typeof fetch;
}

export async function createGoogleTokenFixture(projectId: string): Promise<GoogleTokenFixture> {
  const pair = await generateKeyPair('RS256');
  const publicJwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
  const jwksDocument = { keys: [publicJwk] };
  const jwks = createLocalJWKSet({ keys: [publicJwk] });

  const signToken = (overrides: TokenOverrides = {}) =>
    new SignJWT({
      email: overrides.email ?? 'Owner@Example.com',
      email_verified: overrides.emailVerified ?? true,
      name: 'Demo Owner',
      firebase: { sign_in_provider: overrides.provider ?? 'google.com' }
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(overrides.issuer ?? `https://securetoken.google.com/${projectId}`)
      .setAudience(overrides.audience ?? projectId)
      .setSubject(overrides.subject ?? 'firebase-user-1')
      .setIssuedAt()
      .setExpirationTime(overrides.expired ? '-1m' : '5m')
      .sign(pair.privateKey);

  return {
    jwks,
    jwksDocument,
    signToken,
    jwksFetch: () =>
      (async () =>
        new Response(JSON.stringify(jwksDocument), {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=600' }
        })) as typeof fetch
  };
}
