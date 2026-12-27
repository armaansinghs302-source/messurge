import { AdminRoleName, UserStatus } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import jwt, { SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export interface AuthUserContext {
  userId: string;
  sessionId: string;
  emailVerified: boolean;
}

export interface AuthAdminContext {
  adminUserId: string;
  sessionId: string;
  roleName: AdminRoleName;
  permissions: string[];
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUserContext;
  authAdmin?: AuthAdminContext;
}

interface UserJwtPayload {
  sub: string;
  sid: string;
  typ: 'user';
}

interface AdminJwtPayload {
  sub: string;
  sid: string;
  role: AdminRoleName;
  typ: 'admin';
}

export function signUserAccessToken(userId: string, sessionId: string): string {
  return jwt.sign({ sub: userId, sid: sessionId, typ: 'user' }, env.JWT_ACCESS_SECRET, {
    audience: 'messurge-user',
    issuer: 'messurge-api',
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

export function signUserRefreshToken(userId: string, sessionId: string, familyId: string): string {
  return jwt.sign({ sub: userId, sid: sessionId, fid: familyId, typ: 'user_refresh' }, env.JWT_REFRESH_SECRET, {
    audience: 'messurge-user-refresh',
    issuer: 'messurge-api',
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

export function signAdminAccessToken(adminUserId: string, sessionId: string, role: AdminRoleName): string {
  return jwt.sign(
    { sub: adminUserId, sid: sessionId, role, typ: 'admin' },
    env.ADMIN_JWT_ACCESS_SECRET,
    {
      audience: 'messurge-admin',
      issuer: 'messurge-api',
      expiresIn: env.ADMIN_JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
    },
  );
}

export function signAdminRefreshToken(adminUserId: string, sessionId: string): string {
  return jwt.sign({ sub: adminUserId, sid: sessionId, typ: 'admin_refresh' }, env.ADMIN_JWT_REFRESH_SECRET, {
    audience: 'messurge-admin-refresh',
    issuer: 'messurge-api',
    expiresIn: env.ADMIN_JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

export async function requireUserAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or invalid Authorization header');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      audience: 'messurge-user',
      issuer: 'messurge-api',
    }) as UserJwtPayload;

    if (decoded.typ !== 'user' || !decoded.sub || !decoded.sid) {
      throw new UnauthorizedError('Invalid access token');
    }

    const session = await prisma.userSession.findUnique({
      where: { id: decoded.sid },
      include: { user: true },
    });

    if (!session || session.userId !== decoded.sub || session.isRevoked || session.expiresAt < new Date()) {
      throw new UnauthorizedError('Session is expired or revoked');
    }

    if (
      session.user.deletedAt ||
      session.user.status === UserStatus.DELETED ||
      session.user.status === UserStatus.SUSPENDED
    ) {
      throw new ForbiddenError('Account is suspended or deleted');
    }

    req.authUser = {
      userId: session.userId,
      sessionId: session.id,
      emailVerified: session.user.emailVerified,
    };

    return next();
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return next(err);
    }
    return next(new UnauthorizedError('Invalid or expired authentication token'));
  }
}

export async function requireAdminAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Admin authentication required');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const decoded = jwt.verify(token, env.ADMIN_JWT_ACCESS_SECRET, {
      audience: 'messurge-admin',
      issuer: 'messurge-api',
    }) as AdminJwtPayload;

    if (decoded.typ !== 'admin' || !decoded.sub || !decoded.sid) {
      throw new UnauthorizedError('Invalid admin token');
    }

    const session = await prisma.adminSession.findUnique({
      where: { id: decoded.sid },
      include: {
        adminUser: {
          include: {
            role: {
              include: { permissions: true },
            },
          },
        },
      },
    });

    if (!session || session.adminUserId !== decoded.sub || session.isRevoked || session.expiresAt < new Date()) {
      throw new UnauthorizedError('Admin session is expired or revoked');
    }

    if (!session.adminUser.isActive) {
      throw new ForbiddenError('Admin account is disabled');
    }

    req.authAdmin = {
      adminUserId: session.adminUserId,
      sessionId: session.id,
      roleName: session.adminUser.role.name,
      permissions: session.adminUser.role.permissions.map((p) => p.permission),
    };

    return next();
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return next(err);
    }
    return next(new UnauthorizedError('Invalid or expired admin token'));
  }
}

export function requireAdminPermission(permission: string) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    if (!req.authAdmin) {
      return next(new UnauthorizedError('Admin authentication required'));
    }
    if (!req.authAdmin.permissions.includes(permission)) {
      return next(new ForbiddenError(`Missing required admin permission: ${permission}`));
    }
    return next();
  };
}
