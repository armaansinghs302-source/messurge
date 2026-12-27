import 'dotenv/config';
import { z } from 'zod';

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const optionalString = z.preprocess(emptyToUndefined, z.string().min(1).optional());
const optionalUrl = z.preprocess(emptyToUndefined, z.string().url().optional());

const envSchema = z.object({
  // Server & Networking
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  API_BASE_URL: z.string().url().default('http://localhost:4000'),
  ADMIN_CORS_ORIGIN: z.string().default('http://localhost:5173'),

  // Supabase PostgreSQL
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_URL: optionalString,

  // Authentication & Token Rotation
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),

  // Traffic, Rate Limiting & Anti-Bot
  UPSTASH_REDIS_REST_URL: optionalUrl,
  UPSTASH_REDIS_REST_TOKEN: optionalString,
  TURNSTILE_SECRET_KEY: optionalString,

  // Capacity & Product Rules
  MAX_USERS: z.coerce.number().int().positive().default(5000),
  MAX_INSTAGRAM_LINKS_PER_USER: z.coerce.number().int().min(1).max(20).default(3),
  DISCOVERY_REWARD_POINTS: z.coerce.number().int().min(0).default(5),
  REFERRAL_REWARD_POINTS: z.coerce.number().int().min(0).default(25),
  DAILY_REWARD_CAP_POINTS: z.coerce.number().int().min(0).default(100),

  // Firebase Cloud Messaging (Optional)
  FCM_PROJECT_ID: optionalString,
  FCM_CLIENT_EMAIL: optionalString,
  FCM_PRIVATE_KEY: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .transform((v) => v.replace(/\\n/g, '\n'))
      .optional()
  ),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment configuration:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.') || 'env'}: ${issue.message}`);
  }
  process.exit(1);
}

const data = parsed.data;

export const env = {
  ...data,
  isProduction: data.NODE_ENV === 'production',
  isDevelopment: data.NODE_ENV === 'development',
  corsOrigins: data.ADMIN_CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  hasUpstashRedis: Boolean(
    data.UPSTASH_REDIS_REST_URL && data.UPSTASH_REDIS_REST_TOKEN
  ),
  hasTurnstile: Boolean(data.TURNSTILE_SECRET_KEY),
  hasFcm: Boolean(
    data.FCM_PROJECT_ID && data.FCM_CLIENT_EMAIL && data.FCM_PRIVATE_KEY
  ),
} as const;

export type Env = typeof env;
