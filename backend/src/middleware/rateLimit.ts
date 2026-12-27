import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { redis } from '../config/redis';
import { hashIpAddress } from '../utils/crypto';
import { Errors } from '../utils/errors';
import { extractClientIp } from './auth';

export interface RateLimitOptions {
  keyPrefix: string;
  maxRequests: number;
  windowSeconds: number;
  keyBy?: 'ip' | 'user' | 'ip_and_user';
  message?: string;
}

export function createRateLimiter(options: RateLimitOptions) {
  const keyBy = options.keyBy ?? 'ip';

  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const ipHash = hashIpAddress(extractClientIp(req));
      const userId = req.auth?.userId;

      let identity: string;
      if (keyBy === 'user' && userId) {
        identity = `u:${userId}`;
      } else if (keyBy === 'ip_and_user' && userId) {
        identity = `u:${userId}:ip:${ipHash}`;
      } else {
        identity = `ip:${ipHash}`;
      }

      const key = `rl:${options.keyPrefix}:${identity}`;
      const { count, ttlSeconds } = await redis.incrementWindow(
        key,
        options.windowSeconds
      );

      const remaining = Math.max(0, options.maxRequests - count);
      res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Reset', String(ttlSeconds));

      if (count > options.maxRequests) {
        res.setHeader('Retry-After', String(ttlSeconds));
        next(
          Errors.tooManyRequests(
            options.message ?? 'Too many requests, please slow down.',
            ttlSeconds
          )
        );
        return;
      }

      next();
    } catch (err) {
      // Fail open only if limiter storage itself throws unexpectedly
      console.warn('[rateLimit] Limiter check error:', err);
      next();
    }
  };
}

// Pre-configured traffic & abuse shields for up to 5,000 users
export const globalApiLimiter = createRateLimiter({
  keyPrefix: 'global',
  maxRequests: 120,
  windowSeconds: 60,
  keyBy: 'ip',
  message: 'Global API rate limit exceeded. Please try again shortly.',
});

export const authRateLimiter = createRateLimiter({
  keyPrefix: 'auth',
  maxRequests: 10,
  windowSeconds: 900, // 15 minutes
  keyBy: 'ip',
  message: 'Too many authentication attempts. Please wait 15 minutes.',
});

export const writeActionLimiter = createRateLimiter({
  keyPrefix: 'write',
  maxRequests: 30,
  windowSeconds: 60,
  keyBy: 'ip_and_user',
  message: 'Action rate limit exceeded. Please slow down.',
});

export const discoveryEventLimiter = createRateLimiter({
  keyPrefix: 'discover_evt',
  maxRequests: 45,
  windowSeconds: 60,
  keyBy: 'user',
  message: 'Discovery activity rate limit reached. Please pause briefly.',
});

export const paymentSubmitLimiter = createRateLimiter({
  keyPrefix: 'payment_utr',
  maxRequests: 5,
  windowSeconds: 900,
  keyBy: 'user',
  message: 'Too many payment submissions. Please wait before retrying.',
});

interface TurnstileResponse {
  success: boolean;
  'error-codes'?: string[];
}

export async function verifyTurnstile(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  if (!env.hasTurnstile) {
    next();
    return;
  }

  try {
    const bodyToken =
      typeof req.body?.turnstileToken === 'string'
        ? req.body.turnstileToken.trim()
        : '';
    const headerToken =
      typeof req.headers['x-turnstile-token'] === 'string'
        ? req.headers['x-turnstile-token'].trim()
        : '';
    const token = bodyToken || headerToken;

    if (!token) {
      next(
        Errors.badRequest(
          'Human verification token is required.',
          'CAPTCHA_REQUIRED'
        )
      );
      return;
    }

    const form = new URLSearchParams();
    form.set('secret', env.TURNSTILE_SECRET_KEY!);
    form.set('response', token);
    form.set('remoteip', extractClientIp(req));

    const response = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        body: form,
      }
    );

    if (!response.ok) {
      next(
        Errors.badRequest(
          'Unable to verify human challenge right now. Please retry.',
          'CAPTCHA_UNAVAILABLE'
        )
      );
      return;
    }

    const result = (await response.json()) as TurnstileResponse;
    if (!result.success) {
      next(
        Errors.badRequest(
          'Human verification failed. Please retry.',
          'CAPTCHA_FAILED'
        )
      );
      return;
    }

    next();
  } catch {
    next(
      Errors.badRequest(
        'Human verification failed. Please retry.',
        'CAPTCHA_ERROR'
      )
    );
  }
}
