import { z } from 'zod';

const booleanish = z
  .union([z.boolean(), z.string()])
  .transform((value) =>
    typeof value === 'boolean'
      ? value
      : ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase())
  );

/**
 * Runtime configuration. Everything is validated once at startup so the
 * process fails fast instead of misbehaving in production.
 */
export const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(4000),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  PUBLIC_BASE_URL: z.string().url().default('http://localhost:5173'),
  /**
   * Firebase project id used to verify Google sign-in ID tokens. Optional:
   * with no value the Google button is disabled and the endpoint refuses work.
   * This is an identifier, not a secret.
   */
  FIREBASE_PROJECT_ID: z.string().trim().min(1).optional(),
  SESSION_COOKIE_NAME: z.string().trim().min(1).default('biosphere_session'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 365).default(24 * 14),
  /** Defaults to true when NODE_ENV=production. */
  COOKIE_SECURE: booleanish.optional(),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(20)
});

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return configSchema.parse(env);
}
