import { Router, type CookieOptions, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';

import { googleSignInSchema } from '@biosphere/shared';

import type { AppConfig } from '../config.js';
import type { AuthService } from '../services/auth.service.js';
import { asyncHandler, requireAuthenticated, sessionTokenOf, validateBody } from './middleware.js';

export function createAuthRouter(auth: AuthService, config: AppConfig): Router {
  const router = Router();

  /**
   * Credential endpoints get a much tighter budget than the rest of the API:
   * they are the only routes where an attacker can guess a secret. Successful
   * requests are not counted, so a legitimate user who signs in repeatedly is
   * never locked out, while a run of failures is.
   */
  const credentialLimiter = rateLimit({
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    limit: config.AUTH_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (_req, res) => {
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many failed attempts. Please wait a minute and try again.'
        }
      });
    }
  });

  function setSessionCookie(res: Response, token: string, expiresAt: Date): void {
    const options: CookieOptions = {
      httpOnly: true,
      secure: config.COOKIE_SECURE ?? config.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      expires: expiresAt
    };
    res.cookie(config.SESSION_COOKIE_NAME, token, options);
  }

  router.post(
    '/google',
    credentialLimiter,
    validateBody(googleSignInSchema),
    asyncHandler(async (req, res) => {
      const { user, session } = await auth.signInWithGoogle({
        idToken: (req.body as { idToken: string }).idToken,
        meta: { ipAddress: req.ip ?? null, userAgent: req.header('user-agent') ?? null }
      });
      setSessionCookie(res, session.token, session.expiresAt);
      res.json(auth.sessionPayload(user));
    })
  );

  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      await auth.revokeSession(sessionTokenOf(req, config.SESSION_COOKIE_NAME));
      res.clearCookie(config.SESSION_COOKIE_NAME, { path: '/' });
      res.status(204).end();
    })
  );

  router.get(
    '/session',
    asyncHandler(async (req, res) => {
      if (!req.principal) {
        res.status(401).json({
          error: { code: 'UNAUTHENTICATED', message: 'No active session.' }
        });
        return;
      }
      res.json(auth.sessionPayload(req.principal.user));
    })
  );

  router.get('/me', requireAuthenticated(), (req, res) => {
    res.json({ user: req.principal!.user });
  });

  return router;
}
