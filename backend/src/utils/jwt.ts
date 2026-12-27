import crypto from 'crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import type { UserRole } from '@prisma/client';
import { env } from '../config/env';
import { Errors } from './errors';

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  sid: string;
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  sid: string;
  jti: string;
  type: 'refresh';
}

const DURATION_UNITS_MS: Record<string, number> = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

export function parseDurationToMs(input: string, fallbackMs: number): number {
  const match = /^(\d+)([smhd])$/i.exec(input.trim());
  if (!match) return fallbackMs;
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  return value * DURATION_UNITS_MS[unit];
}

export function getRefreshExpiryDate(): Date {
  const ms = parseDurationToMs(
    env.JWT_REFRESH_EXPIRES_IN,
    30 * 24 * 60 * 60 * 1000
  );
  return new Date(Date.now() + ms);
}

export function signAccessToken(params: {
  userId: string;
  role: UserRole;
  sessionId: string;
}): string {
  const payload: AccessTokenPayload = {
    sub: params.userId,
    role: params.role,
    sid: params.sessionId,
    type: 'access',
  };

  const options: SignOptions = {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
    issuer: 'messurge-api',
    audience: 'messurge-client',
  };

  return jwt.sign(payload, env.JWT_ACCESS_SECRET, options);
}

export function signRefreshToken(params: {
  userId: string;
  sessionId: string;
}): { token: string; jti: string; expiresAt: Date } {
  const jti = crypto.randomUUID();
  const payload: RefreshTokenPayload = {
    sub: params.userId,
    sid: params.sessionId,
    jti,
    type: 'refresh',
  };

  const options: SignOptions = {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'],
    issuer: 'messurge-api',
    audience: 'messurge-client',
  };

  const token = jwt.sign(payload, env.JWT_REFRESH_SECRET, options);
  return { token, jti, expiresAt: getRefreshExpiryDate() };
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      issuer: 'messurge-api',
      audience: 'messurge-client',
    }) as Partial<AccessTokenPayload>;

    if (
      decoded.type !== 'access' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.sid !== 'string' ||
      typeof decoded.role !== 'string'
    ) {
      throw Errors.unauthorized('Invalid access token', 'INVALID_TOKEN');
    }

    return decoded as AccessTokenPayload;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw Errors.unauthorized('Access token expired', 'TOKEN_EXPIRED');
    }
    throw Errors.unauthorized('Invalid access token', 'INVALID_TOKEN');
  }
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET, {
      issuer: 'messurge-api',
      audience: 'messurge-client',
    }) as Partial<RefreshTokenPayload>;

    if (
      decoded.type !== 'refresh' ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.sid !== 'string' ||
      typeof decoded.jti !== 'string'
    ) {
      throw Errors.unauthorized('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
    }

    return decoded as RefreshTokenPayload;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw Errors.unauthorized('Refresh token expired', 'REFRESH_TOKEN_EXPIRED');
    }
    throw Errors.unauthorized('Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }
}
