/**
 * Authentication.
 *
 * Google is the only credential. The browser obtains a Firebase ID token from
 * a Google popup and posts it here; the token is verified against Google's
 * published keys (see `lib/firebase.ts`) before any claim is used. An account
 * is created on first sign-in and matched by verified email afterwards.
 *
 * Session strategy: an opaque 256-bit random token is issued in a secure,
 * HTTP-only, SameSite cookie. Only its SHA-256 hash is stored, so a database
 * (or JSON document) leak cannot be replayed as a login.
 */

import { createHash, randomBytes } from 'node:crypto';

import type { AuthSession, SessionUser } from '@biosphere/shared';

import type { AppConfig } from '../config.js';
import { GoogleTokenError, verifyFirebaseIdToken } from '../lib/firebase.js';
import { authStore, type AuthStore, type AuthUserRecord } from '../store/authStore.js';

export interface IssuedSession {
  token: string;
  expiresAt: Date;
  userId: string;
}

export interface AuthenticatedPrincipal {
  user: SessionUser;
  sessionId: string;
}

/** An error the HTTP layer renders with the shared error envelope. */
function authError(message: string, statusCode: number, code: string): Error {
  return Object.assign(new Error(message), { statusCode, code });
}

export class AuthService {
  constructor(
    private readonly store: AuthStore,
    private readonly sessionTtlHours: number,
    private readonly firebaseProjectId: string | null = null
  ) {}

  /**
   * Signs in with a Firebase ID token obtained from a Google popup.
   *
   * The token is the only credential: it is verified against Google's
   * published keys and this project before any claim is used. Accounts are
   * matched by verified email, so signing in again reaches the same account.
   */
  async signInWithGoogle(input: {
    idToken: string;
    meta?: { ipAddress?: string | null; userAgent?: string | null };
  }): Promise<{ user: SessionUser; session: IssuedSession }> {
    if (!this.firebaseProjectId) {
      throw authError(
        'Google sign-in is not configured on this server.',
        503,
        'INTEGRATION_UNAVAILABLE'
      );
    }

    let email: string;
    let displayName: string | null;
    try {
      const identity = await verifyFirebaseIdToken(input.idToken, this.firebaseProjectId);
      email = identity.email;
      displayName = identity.displayName;
    } catch (error) {
      if (error instanceof GoogleTokenError) {
        throw authError('Google sign-in could not be verified. Please try again.', 401, 'UNAUTHENTICATED');
      }
      throw error;
    }

    const user = await this.store.upsertUser({
      email,
      displayName: displayName ?? email.split('@')[0]!.slice(0, 120)
    });

    if (user.disabledAt) {
      throw authError('This account has been disabled.', 401, 'UNAUTHENTICATED');
    }

    await this.store.markLogin(user.id);
    const session = await this.createSession(user.id, input.meta);
    return { user: toSessionUser(user), session };
  }

  async createSession(
    userId: string,
    meta?: { ipAddress?: string | null; userAgent?: string | null }
  ): Promise<IssuedSession> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.sessionTtlHours * 3_600_000);
    await this.store.createSession({
      userId,
      tokenHash: sha256Hex(token),
      expiresAt: expiresAt.toISOString(),
      userAgent: meta?.userAgent?.slice(0, 300) ?? null,
      ipAddress: meta?.ipAddress ?? null
    });
    return { token, expiresAt, userId };
  }

  async authenticate(token: string | undefined): Promise<AuthenticatedPrincipal | null> {
    if (!token) return null;
    const session = await this.store.findSessionByTokenHash(sha256Hex(token));
    if (!session || session.revokedAt) return null;
    if (Date.parse(session.expiresAt) <= Date.now()) return null;

    const user = await this.store.findUserById(session.userId);
    if (!user || user.disabledAt) return null;

    return { user: toSessionUser(user), sessionId: session.id };
  }

  async revokeSession(token: string | undefined): Promise<void> {
    if (!token) return;
    await this.store.revokeSession(sha256Hex(token));
  }

  /** The payload returned by the auth endpoints for a signed-in caller. */
  sessionPayload(user: SessionUser): AuthSession {
    return { user };
  }
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function toSessionUser(row: AuthUserRecord): SessionUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    createdAt: row.createdAt
  };
}

export function createAuthService(config: AppConfig): AuthService {
  return new AuthService(authStore, config.SESSION_TTL_HOURS, config.FIREBASE_PROJECT_ID ?? null);
}
