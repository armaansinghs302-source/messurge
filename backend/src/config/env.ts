import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_BASE_URL: z.string().url().default('http://localhost:4000'),
  ADMIN_CORS_ORIGIN: z.string().default('http://localhost:5173'),
  PUBLIC_SHARE_BASE_URL: z.string().default('http://localhost:4000'),

  DATABASE_URL: z.string().min(1),
  APP_DATABASE_URL: z.string().optional(),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),

  ADMIN_JWT_ACCESS_SECRET: z.string().min(32),
  ADMIN_JWT_REFRESH_SECRET: z.string().min(32),
  ADMIN_JWT_ACCESS_EXPIRES_IN: z.string().default('30m'),
  ADMIN_JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  ACTIVE_PAYMENT_PROVIDER: z.enum(['GPAY_MANUAL_UPI', 'RAZORPAY', 'GOOGLE_PLAY']).default('GPAY_MANUAL_UPI'),
  GPAY_ENABLED: z.string().default('false').transform((v) => v === 'true'),
  GPAY_UPI_VPA: z.string().default(''),
  GPAY_PAYEE_NAME: z.string().default('MESSURGE Promotions'),
  GPAY_MERCHANT_CODE: z.string().default(''),
  GPAY_INSTRUCTIONS: z
    .string()
    .default('Pay exact order amount via Google Pay UPI, then submit your 12-digit UTR reference for admin verification.'),

  RAZORPAY_KEY_ID: z.string().default(''),
  RAZORPAY_KEY_SECRET: z.string().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().default(''),

  GOOGLE_PLAY_PACKAGE_NAME: z.string().default('com.messurge.app'),
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: z.string().default(''),

  META_APP_ID: z.string().default(''),
  META_APP_SECRET: z.string().default(''),
  META_REDIRECT_URI: z.string().default(''),

  FIREBASE_PROJECT_ID: z.string().default(''),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().default(''),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(50),
  DISCOVERY_SESSION_MIN_SECONDS: z.coerce.number().int().nonnegative().default(5),
  MAX_LINKED_IG_ACCOUNTS_DEFAULT: z.coerce.number().int().positive().default(3),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Environment validation failed');
}

if (parsed.data.NODE_ENV === 'production') {
  const {
    JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET,
    ADMIN_JWT_ACCESS_SECRET,
    ADMIN_JWT_REFRESH_SECRET,
    DATABASE_URL,
  } = parsed.data;

  const uniqueSecrets = new Set([
    JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET,
    ADMIN_JWT_ACCESS_SECRET,
    ADMIN_JWT_REFRESH_SECRET,
  ]);
  if (uniqueSecrets.size < 4) {
    throw new Error('Production requires 4 distinct JWT secrets for user and admin isolation');
  }
  if (
    DATABASE_URL.includes('change_me') ||
    DATABASE_URL.includes('messurge_local_dev_pw_2026')
  ) {
    throw new Error('Production DATABASE_URL must not use local template credentials');
  }
}

export const env = parsed.data;
