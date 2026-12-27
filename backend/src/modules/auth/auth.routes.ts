import crypto from 'crypto';
import { Router } from 'express';
import {
  NotificationCategory,
  ReferralStatus,
  UserStatus,
  type Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { extractClientIp, requireAuth } from '../../middleware/auth';
import {
  authRateLimiter,
  verifyTurnstile,
  writeActionLimiter,
} from '../../middleware/rateLimit';
import { getMaxUsersLimit } from '../../utils/audit';
import {
  generateOpaqueToken,
  generateReferralCode,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../../utils/crypto';
import { asyncHandler, Errors } from '../../utils/errors';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../utils/jwt';
import { createNotification } from '../notifications/notification.service';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  displayName: z.string().trim().min(2).max(60),
  referralCode: z
    .string()
    .trim()
    .toUpperCase()
    .max(20)
    .optional()
    .or(z.literal('')),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
  password: z.string().min(1).max(128),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20),
});

const verifyEmailSchema = z.object({
  token: z.string().min(16).max(256),
});

const emailOnlySchema = z.object({
  email: z.string().trim().email().max(254).transform((v) => v.toLowerCase()),
});

const resetPasswordSchema = z.object({
  token: z.string().min(16).max(256),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
});

const updateMeSchema = z.object({
  displayName: z.string().trim().min(2).max(60).optional(),
  fcmToken: z.string().trim().max(512).nullable().optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
});

async function createUniqueReferralCode(
  tx: Prisma.TransactionClient
): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const code = generateReferralCode();
    const existing = await tx.user.findUnique({
      where: { referralCode: code },
      select: { id: true },
    });
    if (!existing) return code;
  }
  return `MSRG${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function serializeUser(user: {
  id: string;
  email: string;
  displayName: string;
  role: string;
  status: string;
  emailVerified: boolean;
  referralCode: string;
  createdAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerified,
    referralCode: user.referralCode,
    createdAt: user.createdAt,
  };
}

// POST /api/v1/auth/register
authRouter.post(
  '/register',
  authRateLimiter,
  verifyTurnstile,
  asyncHandler(async (req, res) => {
    const body = registerSchema.parse(req.body);

    const [activeUserCount, maxUsers] = await Promise.all([
      prisma.user.count({ where: { status: { not: UserStatus.DELETED } } }),
      getMaxUsersLimit(),
    ]);

    if (activeUserCount >= maxUsers) {
      throw Errors.capacityReached(
        'MESSURGE has reached its current registration capacity. Please try again later.'
      );
    }

    const existingEmail = await prisma.user.findUnique({
      where: { email: body.email },
      select: { id: true },
    });
    if (existingEmail) {
      throw Errors.conflict(
        'An account with this email already exists',
        'EMAIL_EXISTS'
      );
    }

    let referrerId: string | null = null;
    if (body.referralCode) {
      const referrer = await prisma.user.findUnique({
        where: { referralCode: body.referralCode },
        select: { id: true, status: true },
      });
      if (referrer && referrer.status === UserStatus.ACTIVE) {
        referrerId = referrer.id;
      }
    }

    const passwordHash = await hashPassword(body.password);
    const verifyToken = generateOpaqueToken(32);
    const verifyTokenHash = sha256Hex(verifyToken);
    const sessionId = crypto.randomUUID();
    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 250)
        : null;
    const ipAddress = extractClientIp(req);

    const created = await prisma.$transaction(async (tx) => {
      const referralCode = await createUniqueReferralCode(tx);

      const user = await tx.user.create({
        data: {
          email: body.email,
          passwordHash,
          displayName: body.displayName,
          referralCode,
          referredByUserId: referrerId,
          emailVerifyTokenHash: verifyTokenHash,
          lastLoginAt: new Date(),
        },
      });

      await tx.walletAccount.create({
        data: {
          userId: user.id,
          balance: 0,
          totalEarned: 0,
          totalSpent: 0,
        },
      });

      if (referrerId) {
        await tx.referral.create({
          data: {
            referrerUserId: referrerId,
            referredUserId: user.id,
            status: ReferralStatus.PENDING,
            qualificationNote: 'Awaiting email verification and account activity',
          },
        });
      }

      const refresh = signRefreshToken({ userId: user.id, sessionId });
      await tx.session.create({
        data: {
          id: sessionId,
          userId: user.id,
          refreshTokenHash: sha256Hex(refresh.token),
          userAgent,
          ipAddress,
          expiresAt: refresh.expiresAt,
        },
      });

      await createNotification(
        {
          userId: user.id,
          category: NotificationCategory.AUTH,
          title: 'Welcome to MESSURGE',
          body: 'Verify your email and link up to 3 Instagram profiles to get started.',
          sendPush: false,
        },
        tx
      );

      const accessToken = signAccessToken({
        userId: user.id,
        role: user.role,
        sessionId,
      });

      return { user, accessToken, refreshToken: refresh.token };
    });

    res.status(201).json({
      ok: true,
      data: {
        user: serializeUser(created.user),
        tokens: {
          accessToken: created.accessToken,
          refreshToken: created.refreshToken,
        },
        ...(env.isDevelopment ? { devEmailVerifyToken: verifyToken } : {}),
      },
    });
  })
);

// POST /api/v1/auth/verify-email
authRouter.post(
  '/verify-email',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const { token } = verifyEmailSchema.parse(req.body);
    const tokenHash = sha256Hex(token);

    const user = await prisma.user.findFirst({
      where: {
        emailVerifyTokenHash: tokenHash,
        status: UserStatus.ACTIVE,
      },
      select: { id: true, emailVerified: true },
    });

    if (!user) {
      throw Errors.badRequest(
        'Invalid or expired verification token',
        'INVALID_VERIFY_TOKEN'
      );
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerified: true,
        emailVerifyTokenHash: null,
      },
    });

    res.json({
      ok: true,
      data: { verified: true },
    });
  })
);

// POST /api/v1/auth/verify-email/resend
authRouter.post(
  '/verify-email/resend',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const { email } = emailOnlySchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, emailVerified: true, status: true },
    });

    let devToken: string | undefined;
    if (user && !user.emailVerified && user.status === UserStatus.ACTIVE) {
      const token = generateOpaqueToken(32);
      await prisma.user.update({
        where: { id: user.id },
        data: { emailVerifyTokenHash: sha256Hex(token) },
      });
      if (env.isDevelopment) devToken = token;
    }

    // Generic response prevents account enumeration
    res.json({
      ok: true,
      data: {
        message:
          'If an unverified account matches this email, verification instructions have been prepared.',
        ...(devToken ? { devEmailVerifyToken: devToken } : {}),
      },
    });
  })
);

// POST /api/v1/auth/login
authRouter.post(
  '/login',
  authRateLimiter,
  verifyTurnstile,
  asyncHandler(async (req, res) => {
    const body = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: body.email },
    });

    if (!user) {
      throw Errors.unauthorized(
        'Invalid email or password',
        'INVALID_CREDENTIALS'
      );
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw Errors.forbidden(
        'This account is suspended or inactive',
        'ACCOUNT_INACTIVE'
      );
    }

    const validPassword = await verifyPassword(body.password, user.passwordHash);
    if (!validPassword) {
      throw Errors.unauthorized(
        'Invalid email or password',
        'INVALID_CREDENTIALS'
      );
    }

    const sessionId = crypto.randomUUID();
    const refresh = signRefreshToken({ userId: user.id, sessionId });
    const accessToken = signAccessToken({
      userId: user.id,
      role: user.role,
      sessionId,
    });

    const userAgent =
      typeof req.headers['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 250)
        : null;
    const ipAddress = extractClientIp(req);

    await prisma.$transaction([
      prisma.session.create({
        data: {
          id: sessionId,
          userId: user.id,
          refreshTokenHash: sha256Hex(refresh.token),
          userAgent,
          ipAddress,
          expiresAt: refresh.expiresAt,
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
    ]);

    res.json({
      ok: true,
      data: {
        user: serializeUser(user),
        tokens: {
          accessToken,
          refreshToken: refresh.token,
        },
      },
    });
  })
);

// POST /api/v1/auth/refresh
authRouter.post(
  '/refresh',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const { refreshToken } = refreshSchema.parse(req.body);
    const payload = verifyRefreshToken(refreshToken);
    const incomingHash = sha256Hex(refreshToken);

    const session = await prisma.session.findUnique({
      where: { id: payload.sid },
      include: {
        user: {
          select: { id: true, role: true, status: true },
        },
      },
    });

    if (!session || session.userId !== payload.sub) {
      throw Errors.unauthorized('Invalid refresh session', 'SESSION_INVALID');
    }

    // Reuse detection: if a revoked or replaced token is presented, revoke all user sessions
    if (
      session.revokedAt !== null ||
      session.refreshTokenHash !== incomingHash
    ) {
      await prisma.session.updateMany({
        where: { userId: session.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw Errors.unauthorized(
        'Refresh token reuse detected. Please sign in again.',
        'SESSION_COMPROMISED'
      );
    }

    if (session.expiresAt <= new Date()) {
      throw Errors.unauthorized('Session expired. Please sign in again.', 'SESSION_EXPIRED');
    }

    if (session.user.status !== UserStatus.ACTIVE) {
      throw Errors.forbidden('Account is suspended or inactive', 'ACCOUNT_INACTIVE');
    }

    const rotated = signRefreshToken({
      userId: session.userId,
      sessionId: session.id,
    });
    const accessToken = signAccessToken({
      userId: session.userId,
      role: session.user.role,
      sessionId: session.id,
    });

    await prisma.session.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: sha256Hex(rotated.token),
        expiresAt: rotated.expiresAt,
        ipAddress: extractClientIp(req),
      },
    });

    res.json({
      ok: true,
      data: {
        tokens: {
          accessToken,
          refreshToken: rotated.token,
        },
      },
    });
  })
);

// POST /api/v1/auth/logout
authRouter.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    await prisma.session.updateMany({
      where: {
        id: req.auth!.sessionId,
        userId: req.auth!.userId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    res.json({ ok: true, data: { loggedOut: true } });
  })
);

// POST /api/v1/auth/logout-all
authRouter.post(
  '/logout-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await prisma.session.updateMany({
      where: { userId: req.auth!.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    res.json({
      ok: true,
      data: { revokedSessions: result.count },
    });
  })
);

// POST /api/v1/auth/forgot-password
authRouter.post(
  '/forgot-password',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const { email } = emailOnlySchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, status: true },
    });

    let devToken: string | undefined;
    if (user && user.status === UserStatus.ACTIVE) {
      const token = generateOpaqueToken(32);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordResetTokenHash: sha256Hex(token),
          passwordResetExpiresAt: expiresAt,
        },
      });
      if (env.isDevelopment) devToken = token;
    }

    res.json({
      ok: true,
      data: {
        message:
          'If an account matches this email, password recovery instructions have been prepared.',
        ...(devToken ? { devPasswordResetToken: devToken } : {}),
      },
    });
  })
);

// POST /api/v1/auth/reset-password
authRouter.post(
  '/reset-password',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const { token, newPassword } = resetPasswordSchema.parse(req.body);
    const tokenHash = sha256Hex(token);

    const user = await prisma.user.findFirst({
      where: {
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { gt: new Date() },
        status: UserStatus.ACTIVE,
      },
      select: { id: true },
    });

    if (!user) {
      throw Errors.badRequest(
        'Invalid or expired password reset token',
        'INVALID_RESET_TOKEN'
      );
    }

    const passwordHash = await hashPassword(newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordResetTokenHash: null,
          passwordResetExpiresAt: null,
        },
      });

      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await createNotification(
        {
          userId: user.id,
          category: NotificationCategory.SECURITY,
          title: 'Password reset completed',
          body: 'Your password was reset and all previous sessions were signed out.',
        },
        tx
      );
    });

    res.json({ ok: true, data: { reset: true } });
  })
);

// GET /api/v1/auth/me
authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = req.auth!.userId;

    const [user, wallet, linkedCount, unreadNotifications] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true,
          status: true,
          emailVerified: true,
          referralCode: true,
          lastLoginAt: true,
          createdAt: true,
        },
      }),
      prisma.walletAccount.findUnique({
        where: { userId },
        select: { balance: true, totalEarned: true, totalSpent: true },
      }),
      prisma.instagramAccount.count({
        where: { userId, status: 'ACTIVE' },
      }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);

    if (!user) {
      throw Errors.notFound('Account not found', 'USER_NOT_FOUND');
    }

    res.json({
      ok: true,
      data: {
        user,
        wallet: wallet ?? { balance: 0, totalEarned: 0, totalSpent: 0 },
        linkedInstagramCount: linkedCount,
        unreadNotifications,
      },
    });
  })
);

// PATCH /api/v1/auth/me
authRouter.patch(
  '/me',
  requireAuth,
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const body = updateMeSchema.parse(req.body);

    const updated = await prisma.user.update({
      where: { id: req.auth!.userId },
      data: {
        ...(body.displayName !== undefined
          ? { displayName: body.displayName }
          : {}),
        ...(body.fcmToken !== undefined ? { fcmToken: body.fcmToken } : {}),
      },
      select: {
        id: true,
        email: true,
        displayName: true,
        role: true,
        status: true,
        emailVerified: true,
        referralCode: true,
        createdAt: true,
      },
    });

    res.json({ ok: true, data: { user: updated } });
  })
);

// POST /api/v1/auth/change-password
authRouter.post(
  '/change-password',
  requireAuth,
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const body = changePasswordSchema.parse(req.body);
    const userId = req.auth!.userId;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, passwordHash: true },
    });
    if (!user) {
      throw Errors.notFound('Account not found', 'USER_NOT_FOUND');
    }

    const matches = await verifyPassword(body.currentPassword, user.passwordHash);
    if (!matches) {
      throw Errors.unauthorized(
        'Current password is incorrect',
        'INVALID_PASSWORD'
      );
    }

    const newHash = await hashPassword(body.newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: newHash },
      });

      // Revoke all other sessions while keeping current session active
      await tx.session.updateMany({
        where: {
          userId,
          id: { not: req.auth!.sessionId },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });

      await createNotification(
        {
          userId,
          category: NotificationCategory.SECURITY,
          title: 'Password changed',
          body: 'Your account password was updated and other sessions were signed out.',
        },
        tx
      );
    });

    res.json({ ok: true, data: { changed: true } });
  })
);

// GET /api/v1/auth/sessions
authRouter.get(
  '/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessions = await prisma.session.findMany({
      where: {
        userId: req.auth!.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        userAgent: true,
        ipAddress: true,
        createdAt: true,
        expiresAt: true,
      },
    });

    res.json({
      ok: true,
      data: {
        sessions: sessions.map((s) => ({
          ...s,
          isCurrent: s.id === req.auth!.sessionId,
        })),
      },
    });
  })
);

// DELETE /api/v1/auth/sessions/:sessionId
authRouter.delete(
  '/sessions/:sessionId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await prisma.session.updateMany({
      where: {
        id: String(req.params.sessionId),
        userId: req.auth!.userId,
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });

    if (result.count === 0) {
      throw Errors.notFound('Session not found', 'SESSION_NOT_FOUND');
    }

    res.json({ ok: true, data: { revoked: true } });
  })
);
