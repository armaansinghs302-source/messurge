import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env';

// Unambiguous characters (no 0/O or 1/I/L) for human-readable codes
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, env.BCRYPT_ROUNDS);
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hashIpAddress(ip: string): string {
  return crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update(ip.trim())
    .digest('hex')
    .slice(0, 32);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

function randomAlphabetString(length: number): string {
  const randomBytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[randomBytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function generateReferralCode(): string {
  return `MSRG${randomAlphabetString(6)}`;
}

export function generateInstagramVerificationCode(): string {
  return `MESSURGE-${randomAlphabetString(6)}`;
}

export function generatePaymentOrderCode(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `ORD-${y}${m}${d}-${randomAlphabetString(6)}`;
}
