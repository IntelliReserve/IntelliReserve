/**
 * Environment configuration, validated once at startup. The process refuses to
 * start with a missing or weak secret in production rather than failing later.
 */
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4100),
    MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27117/intellireserve?replicaSet=rs0'),
    SESSION_SECRET: z.string().min(1).default('dev-only-insecure-session-secret-change-me'),
    SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(12),
    /** Comma-separated list of browser origins allowed to call the API. */
    CORS_ORIGINS: z.string().default('http://localhost:5180,http://127.0.0.1:5180'),
    /** Number of reverse proxies in front of the app (Render = 1). */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    COOKIE_SECURE: bool.optional(),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
    LOGIN_RATE_LIMIT: z.coerce.number().int().min(1).default(10),
    /** Public demo: block every state-changing request except login/logout. */
    DEMO_READ_ONLY: bool.default(false),
    /** Serve the built web app from apps/web/dist (single-service deployment). */
    SERVE_WEB: bool.default(false),
    /** Run the background lifecycle sweep (complete/expire bookings). */
    LIFECYCLE_SWEEP: bool.default(true),
    ENABLE_API_DOCS: bool.default(true),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.SESSION_SECRET.length < 32 || env.SESSION_SECRET.startsWith('dev-only')) {
        ctx.addIssue({
          code: 'custom',
          path: ['SESSION_SECRET'],
          message: 'SESSION_SECRET must be a random string of at least 32 characters in production',
        });
      }
    }
  });

export type Env = z.infer<typeof schema> & { corsOrigins: string[]; cookieSecure: boolean };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  return {
    ...env,
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
  };
}
