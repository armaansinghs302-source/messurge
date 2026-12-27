import type { NextFunction, Request, Response } from 'express';
import { UserRole, UserStatus } from '@prisma/client';
import { prisma } from '../config/db';
import { verifyAccessToken } from '../utils/jwt';
import { Errors } from '../utils/errors';

export interface AuthContext {
  userId: string;
  email: string;
  role: UserRole;
  sessionId: string;
  ipAddress: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export const ALL_ADMIN_ROLES: readonly UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.PAYMENT_ADMIN,
  UserRole.CAMPAIGN_ADMIN,
  UserRole.SUPPORT_ADMIN,
];

export function extractClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim().length > 0) {
    return cfIp.trim();
  }

  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim();
  }

  return req.ip || req.socket.remoteAddress || '0.0.0.0';
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw Errors.unauthorized('Missing authorization token', 'MISSING_TOKEN');
    }

    const payload = verifyAccessToken(token);

    const session = await prisma.session.findUnique({
      where: { id: payload.sid },
      select: {
        id: true,
        userId: true,
        revokedAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            status: true,
          },
        },
      },
    });

    if (
      !session ||
      session.userId !== payload.sub ||
      session.revokedAt !== null ||
      session.expiresAt <= new Date()
    ) {
      throw Errors.unauthorized('Session is invalid or expired', 'SESSION_INVALID');
    }

    if (session.user.status !== UserStatus.ACTIVE) {
      throw Errors.forbidden('Account is suspended or inactive', 'ACCOUNT_INACTIVE');
    }

    req.auth = {
      userId: session.user.id,
      email: session.user.email,
      role: session.user.role,
      sessionId: session.id,
      ipAddress: extractClientIp(req),
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(Errors.unauthorized());
      return;
    }

    if (!allowedRoles.includes(req.auth.role)) {
      next(
        Errors.forbidden(
          'Insufficient role permissions for this operation',
          'ROLE_FORBIDDEN'
        )
      );
      return;
    }

    next();
  };
}

export const requireAdmin = requireRoles(...ALL_ADMIN_ROLES);
