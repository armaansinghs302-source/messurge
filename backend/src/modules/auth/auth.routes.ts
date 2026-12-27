import {
  NotificationType,
  ReferralStatus,
  UserStatus,
  WalletTransactionType,
} from '@prisma/client';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { withSystemRls } from '../../config/prisma.js';
import {
  AuthenticatedRequest,
  requireUserAuth,
  signUserAccessToken,
  signUserRefreshToken,
} from '../../middleware/auth.js';
import { authRateLimiter } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';
import { recordAuditLog } from '../../services/auditService.js';
import { createUserNotification } from '../../services/notificationService.js';
import { creditWallet } from '../../services/walletService.js';
import {
  generateRandomToken,
  generateReferralCode,
  hashIdentifier,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../../utils/crypto.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
} from '../../utils/errors.js';

const router = Router();

const registerSchema = z.object({
  email: z.string().email().max(255),
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/, 'Username may contain only letters, numbers, and underscores'),
  password: z.string().min(8).max(128),
  displayName: z.string().min(2).max(60).optional(),
  referralCode: z.string().max(32).optional(),
  deviceFingerprint: z.string().max(256).optional(),
  deviceName: z.string().max(120).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  deviceFingerprint: z.string().max(256).optional(),
  deviceName: z.string().max(120).optional(),
});

const verifyEmailSchema = z.object({
  token: z.string().min(10).max(256),
});

const resendVerificationSchema = z.object({
  email: z.string().email(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20),
});

const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

const resetPasswordSchema = z.object({
  token: z.string().min(10).max(256),
  newPassword: z.string().min(8).max(128),
});

router.post('/register', authRateLimiter, validateBody(registerSchema), async (req, res, next) => {
  try {
    const email = req.body.email.trim().toLowerCase();
    const username = req.body.username.trim().toLowerCase();
    const displayName = (req.body.displayName || username).trim();
    const ipHash = hashIdentifier(req.ip);
    const deviceHash = hashIdentifier(req.body.deviceFingerprint || req.headers['x-device-id']?.toString());

    const passwordHash = await hashPassword(req.body.password);
    const rawVerificationToken = generateRandomToken(24);
    const verificationTokenHash = hashToken(rawVerificationToken);
    const verificationExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const result = await withSystemRls(async (tx) => {
      const existing = await tx.user.findFirst({
        where: { OR: [{ email }, { username }] },
        select: { id: true, email: true, username: true },
      });
      if (existing) {
        if (existing.email === email) {
          throw new ConflictError('An account with this email already exists', 'EMAIL_EXISTS');
        }
        throw new ConflictError('This username is already taken', 'USERNAME_EXISTS');
      }

      let referrerUserId: string | null = null;
      let referralSuspiciousReason: string | null = null;

      if (req.body.referralCode) {
        const cleanCode = req.body.referralCode.trim().toUpperCase();
        const referrer = await tx.user.findUnique({
          where: { referralCode: cleanCode },
          select: { id: true, status: true, registrationDeviceHash: true, registrationIpHash: true },
        });
        if (!referrer || referrer.status === UserStatus.DELETED || referrer.status === UserStatus.SUSPENDED) {
          throw new BadRequestError('Invalid referral code', 'INVALID_REFERRAL_CODE');
        }
        if (deviceHash && referrer.registrationDeviceHash && deviceHash === referrer.registrationDeviceHash) {
          referralSuspiciousReason = 'DUPLICATE_DEVICE_REFERRAL';
        } else if (ipHash && referrer.registrationIpHash && ipHash === referrer.registrationIpHash) {
          const recentSameIpReferrals = await tx.referral.count({
            where: {
              referrerUserId: referrer.id,
              ipHash,
              createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
            },
          });
          if (recentSameIpReferrals >= 2) {
            referralSuspiciousReason = 'IP_BURST_REFERRAL';
          }
        }
        referrerUserId = referrer.id;
      }

      // Generate unique referral code
      let userReferralCode = generateReferralCode();
      while (await tx.user.findUnique({ where: { referralCode: userReferralCode } })) {
        userReferralCode = generateReferralCode();
      }

      const user = await tx.user.create({
        data: {
          email,
          username,
          passwordHash,
          status: UserStatus.PENDING_VERIFICATION,
          emailVerified: false,
          emailVerificationTokenHash: verificationTokenHash,
          emailVerificationExpiresAt: verificationExpiry,
          referralCode: userReferralCode,
          referredByUserId: referrerUserId,
          registrationDeviceHash: deviceHash,
          registrationIpHash: ipHash,
          suspiciousFlag: Boolean(referralSuspiciousReason),
          fraudFlagsCount: referralSuspiciousReason ? 1 : 0,
          profile: {
            create: {
              displayName,
            },
          },
          walletAccount: {
            create: {
              availableBalance: 0,
              pendingBalance: 0,
              totalEarned: 0,
              totalSpent: 0,
            },
          },
        },
        include: {
          profile: true,
          walletAccount: true,
        },
      });

      if (referrerUserId) {
        await tx.referral.create({
          data: {
            referrerUserId,
            referredUserId: user.id,
            referralCodeUsed: req.body.referralCode.trim().toUpperCase(),
            status: referralSuspiciousReason ? ReferralStatus.FLAGGED : ReferralStatus.PENDING,
            deviceHash,
            ipHash,
            fraudReason: referralSuspiciousReason,
          },
        });
      }

      const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const session = await tx.userSession.create({
        data: {
          userId: user.id,
          familyId: generateRandomToken(16),
          refreshTokenHash: 'pending',
          deviceName: req.body.deviceName || null,
          deviceHash,
          ipHash,
          userAgent: req.headers['user-agent']?.slice(0, 255) || null,
          expiresAt: sessionExpiresAt,
        },
      });

      const accessToken = signUserAccessToken(user.id, session.id);
      const refreshToken = signUserRefreshToken(user.id, session.id, session.familyId);

      await tx.userSession.update({
        where: { id: session.id },
        data: { refreshTokenHash: hashToken(refreshToken) },
      });

      await createUserNotification(
        {
          userId: user.id,
          type: NotificationType.REGISTRATION_SUCCESS,
          title: 'Welcome to MESSURGE',
          body: 'Verify your email address to unlock your welcome bonus and full discovery features.',
          data: { action: 'VERIFY_EMAIL' },
        },
        tx,
      );

      await recordAuditLog(
        {
          actorType: 'USER',
          actorId: user.id,
          action: 'USER_REGISTERED',
          resourceType: 'User',
          resourceId: user.id,
          newState: { username: user.username, referred: Boolean(referrerUserId) },
          ipHash,
        },
        tx,
      );

      return { user, accessToken, refreshToken };
    });

    if (env.NODE_ENV !== 'production') {
      logger.info({ userId: result.user.id }, `Dev email verification token: ${rawVerificationToken}`);
    }

    return res.status(201).json({
      success: true,
      data: {
        user: {
          id: result.user.id,
          email: result.user.email,
          username: result.user.username,
          displayName: result.user.profile?.displayName,
          status: result.user.status,
          emailVerified: result.user.emailVerified,
          referralCode: result.user.referralCode,
          createdAt: result.user.createdAt,
        },
        tokens: {
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        },
        ...(env.NODE_ENV === 'test' || env.NODE_ENV === 'development'
          ? { devVerificationToken: rawVerificationToken }
          : {}),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/verify-email', authRateLimiter, validateBody(verifyEmailSchema), async (req, res, next) => {
  try {
    const tokenHash = hashToken(req.body.token.trim());
    const now = new Date();

    const verifiedUser = await withSystemRls(async (tx) => {
      const user = await tx.user.findFirst({
        where: {
          emailVerificationTokenHash: tokenHash,
          deletedAt: null,
        },
      });

      if (!user) {
        throw new BadRequestError('Invalid verification token', 'INVALID_VERIFICATION_TOKEN');
      }
      if (user.emailVerified) {
        return { user, alreadyVerified: true };
      }
      if (user.emailVerificationExpiresAt && user.emailVerificationExpiresAt < now) {
        throw new BadRequestError('Verification token has expired', 'EXPIRED_VERIFICATION_TOKEN');
      }

      const updated = await tx.user.update({
        where: { id: user.id },
        data: {
          emailVerified: true,
          status: user.status === UserStatus.PENDING_VERIFICATION ? UserStatus.ACTIVE : user.status,
          emailVerificationTokenHash: null,
          emailVerificationExpiresAt: null,
        },
      });

      // Grant onboarding bonus if rule is active
      const onboardingRule = await tx.rewardRule.findUnique({ where: { key: 'ONBOARDING_COMPLETE' } });
      if (onboardingRule && onboardingRule.isActive && onboardingRule.pointsAmount > 0) {
        const idemKey = `onboarding:${user.id}`;
        const existingEvent = await tx.rewardEvent.findUnique({ where: { idempotencyKey: idemKey } });
        if (!existingEvent) {
          const rewardEvent = await tx.rewardEvent.create({
            data: {
              userId: user.id,
              ruleId: onboardingRule.id,
              pointsAwarded: onboardingRule.pointsAmount,
              idempotencyKey: idemKey,
              verificationMetadata: { reason: 'EMAIL_VERIFIED' },
              expiresAt: onboardingRule.expirationDays
                ? new Date(Date.now() + onboardingRule.expirationDays * 86400000)
                : null,
            },
          });

          await creditWallet(tx, {
            userId: user.id,
            amount: onboardingRule.pointsAmount,
            transactionType: WalletTransactionType.ONBOARDING_BONUS,
            source: 'ONBOARDING_VERIFICATION',
            idempotencyKey: idemKey,
            rewardEventId: rewardEvent.id,
            auditInfo: { ruleKey: onboardingRule.key },
            expiresAt: rewardEvent.expiresAt,
          });
        }
      }

      // Process pending referral reward cleanly once referred user verifies email
      const pendingReferral = await tx.referral.findUnique({
        where: { referredUserId: user.id },
      });
      if (pendingReferral && pendingReferral.status === ReferralStatus.PENDING) {
        const refRule = await tx.rewardRule.findUnique({ where: { key: 'REFERRAL_VERIFIED_USER' } });
        if (refRule && refRule.isActive && refRule.pointsAmount > 0) {
          const startOfDay = new Date();
          startOfDay.setUTCHours(0, 0, 0, 0);
          const dailyAgg = await tx.rewardEvent.aggregate({
            where: {
              userId: pendingReferral.referrerUserId,
              ruleId: refRule.id,
              status: 'GRANTED',
              createdAt: { gte: startOfDay },
            },
            _sum: { pointsAwarded: true },
          });
          const earnedToday = dailyAgg._sum.pointsAwarded ?? 0;

          if (earnedToday + refRule.pointsAmount <= refRule.dailyCap) {
            const refIdemKey = `referral:${pendingReferral.id}`;
            const refRewardEvent = await tx.rewardEvent.create({
              data: {
                userId: pendingReferral.referrerUserId,
                ruleId: refRule.id,
                pointsAwarded: refRule.pointsAmount,
                idempotencyKey: refIdemKey,
                verificationMetadata: { referredUserId: user.id, referralId: pendingReferral.id },
              },
            });

            await creditWallet(tx, {
              userId: pendingReferral.referrerUserId,
              amount: refRule.pointsAmount,
              transactionType: WalletTransactionType.REFERRAL_BONUS,
              source: 'REFERRAL_VERIFIED',
              idempotencyKey: refIdemKey,
              rewardEventId: refRewardEvent.id,
              referralId: pendingReferral.id,
              auditInfo: { referredUserId: user.id },
            });

            await tx.referral.update({
              where: { id: pendingReferral.id },
              data: {
                status: ReferralStatus.REWARDED,
                rewardPoints: refRule.pointsAmount,
                rewardedAt: new Date(),
              },
            });

            await createUserNotification(
              {
                userId: pendingReferral.referrerUserId,
                type: NotificationType.REFERRAL_REWARD,
                title: 'Referral Reward Credited',
                body: `You earned ${refRule.pointsAmount} points after your invited friend verified their account.`,
                data: { referralId: pendingReferral.id, points: refRule.pointsAmount },
              },
              tx,
            );
          } else {
            await tx.referral.update({
              where: { id: pendingReferral.id },
              data: { status: ReferralStatus.VERIFIED },
            });
          }
        }
      }

      await createUserNotification(
        {
          userId: user.id,
          type: NotificationType.EMAIL_VERIFICATION,
          title: 'Email Verified',
          body: 'Your email address has been verified successfully.',
        },
        tx,
      );

      return { user: updated, alreadyVerified: false };
    });

    return res.json({
      success: true,
      data: {
        emailVerified: verifiedUser.user.emailVerified,
        status: verifiedUser.user.status,
        alreadyVerified: verifiedUser.alreadyVerified,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/resend-verification',
  authRateLimiter,
  validateBody(resendVerificationSchema),
  async (req, res, next) => {
    try {
      const email = req.body.email.trim().toLowerCase();
      const rawToken = generateRandomToken(24);

      const user = await withSystemRls(async (tx) => {
        const found = await tx.user.findUnique({ where: { email } });
        if (!found || found.deletedAt || found.emailVerified) return null;
        return tx.user.update({
          where: { id: found.id },
          data: {
            emailVerificationTokenHash: hashToken(rawToken),
            emailVerificationExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        });
      });

      if (user && env.NODE_ENV !== 'production') {
        logger.info({ userId: user.id }, `Dev resent email verification token: ${rawToken}`);
      }

      return res.json({
        success: true,
        data: {
          message: 'If the account exists and is unverified, a verification message has been dispatched.',
          ...(user && (env.NODE_ENV === 'test' || env.NODE_ENV === 'development')
            ? { devVerificationToken: rawToken }
            : {}),
        },
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post('/login', authRateLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const email = req.body.email.trim().toLowerCase();
    const ipHash = hashIdentifier(req.ip);
    const deviceHash = hashIdentifier(req.body.deviceFingerprint || req.headers['x-device-id']?.toString());

    const result = await withSystemRls(async (tx) => {
      const user = await tx.user.findUnique({
        where: { email },
        include: { profile: true, walletAccount: true },
      });

      if (!user || user.deletedAt) {
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }
      if (user.status === UserStatus.SUSPENDED) {
        throw new ForbiddenError('Your account has been suspended. Please contact support.', 'ACCOUNT_SUSPENDED');
      }

      const valid = await verifyPassword(user.passwordHash, req.body.password);
      if (!valid) {
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }

      const session = await tx.userSession.create({
        data: {
          userId: user.id,
          familyId: generateRandomToken(16),
          refreshTokenHash: 'pending',
          deviceName: req.body.deviceName || null,
          deviceHash,
          ipHash,
          userAgent: req.headers['user-agent']?.slice(0, 255) || null,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });

      const accessToken = signUserAccessToken(user.id, session.id);
      const refreshToken = signUserRefreshToken(user.id, session.id, session.familyId);

      await tx.userSession.update({
        where: { id: session.id },
        data: { refreshTokenHash: hashToken(refreshToken) },
      });

      await recordAuditLog(
        {
          actorType: 'USER',
          actorId: user.id,
          action: 'USER_LOGIN',
          resourceType: 'UserSession',
          resourceId: session.id,
          ipHash,
        },
        tx,
      );

      return { user, accessToken, refreshToken };
    });

    return res.json({
      success: true,
      data: {
        user: {
          id: result.user.id,
          email: result.user.email,
          username: result.user.username,
          displayName: result.user.profile?.displayName,
          avatarUrl: result.user.profile?.avatarUrl,
          status: result.user.status,
          emailVerified: result.user.emailVerified,
          referralCode: result.user.referralCode,
          createdAt: result.user.createdAt,
        },
        wallet: {
          availableBalance: result.user.walletAccount?.availableBalance ?? 0,
        },
        tokens: {
          accessToken: result.accessToken,
          refreshToken: result.refreshToken,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/refresh', authRateLimiter, validateBody(refreshSchema), async (req, res, next) => {
  try {
    const rawRefresh = req.body.refreshToken;
    let decoded: { sub: string; sid: string; fid: string; typ: string };
    try {
      decoded = jwt.verify(rawRefresh, env.JWT_REFRESH_SECRET, {
        audience: 'messurge-user-refresh',
        issuer: 'messurge-api',
      }) as { sub: string; sid: string; fid: string; typ: string };
    } catch {
      throw new UnauthorizedError('Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN');
    }

    if (decoded.typ !== 'user_refresh') {
      throw new UnauthorizedError('Invalid refresh token type');
    }

    const rotated = await withSystemRls(async (tx) => {
      const session = await tx.userSession.findUnique({
        where: { id: decoded.sid },
        include: { user: true },
      });

      if (!session || session.userId !== decoded.sub) {
        throw new UnauthorizedError('Session not found');
      }

      // Reuse detection: if session was already revoked or hash doesn't match, revoke entire token family!
      const incomingHash = hashToken(rawRefresh);
      if (session.isRevoked || session.refreshTokenHash !== incomingHash) {
        await tx.userSession.updateMany({
          where: { userId: session.userId, familyId: session.familyId },
          data: { isRevoked: true, revokedReason: 'REFRESH_TOKEN_REUSE_DETECTED' },
        });
        await createUserNotification(
          {
            userId: session.userId,
            type: NotificationType.SECURITY_ALERT,
            title: 'Security Alert: Session Revoked',
            body: 'We detected an unexpected token refresh attempt and signed out that session for your protection.',
          },
          tx,
        );
        return { reuseDetected: true as const };
      }

      if (session.expiresAt < new Date()) {
        throw new UnauthorizedError('Refresh token expired');
      }
      if (session.user.status === UserStatus.SUSPENDED || session.user.deletedAt) {
        throw new ForbiddenError('Account suspended or deleted');
      }

      // Rotate: revoke old session and issue child session in same family
      await tx.userSession.update({
        where: { id: session.id },
        data: { isRevoked: true, revokedReason: 'ROTATED' },
      });

      const newSession = await tx.userSession.create({
        data: {
          userId: session.userId,
          familyId: session.familyId,
          refreshTokenHash: 'pending',
          deviceName: session.deviceName,
          deviceHash: session.deviceHash,
          ipHash: hashIdentifier(req.ip),
          userAgent: req.headers['user-agent']?.slice(0, 255) || session.userAgent,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });

      const accessToken = signUserAccessToken(session.userId, newSession.id);
      const refreshToken = signUserRefreshToken(session.userId, newSession.id, newSession.familyId);

      await tx.userSession.update({
        where: { id: newSession.id },
        data: { refreshTokenHash: hashToken(refreshToken) },
      });

      return { reuseDetected: false as const, accessToken, refreshToken };
    });

    if (rotated.reuseDetected) {
      throw new UnauthorizedError('Refresh token was already used or revoked', 'TOKEN_REUSE_DETECTED');
    }

    return res.json({
      success: true,
      data: { tokens: { accessToken: rotated.accessToken, refreshToken: rotated.refreshToken } },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/forgot-password', authRateLimiter, validateBody(forgotPasswordSchema), async (req, res, next) => {
  try {
    const email = req.body.email.trim().toLowerCase();
    const rawResetToken = generateRandomToken(24);

    const updated = await withSystemRls(async (tx) => {
      const user = await tx.user.findUnique({ where: { email } });
      if (!user || user.deletedAt) return null;
      return tx.user.update({
        where: { id: user.id },
        data: {
          passwordResetTokenHash: hashToken(rawResetToken),
          passwordResetExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
    });

    if (updated && env.NODE_ENV !== 'production') {
      logger.info({ userId: updated.id }, `Dev password reset token: ${rawResetToken}`);
    }

    return res.json({
      success: true,
      data: {
        message: 'If an account with that email exists, password reset instructions have been issued.',
        ...(updated && (env.NODE_ENV === 'test' || env.NODE_ENV === 'development')
          ? { devResetToken: rawResetToken }
          : {}),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/reset-password', authRateLimiter, validateBody(resetPasswordSchema), async (req, res, next) => {
  try {
    const tokenHash = hashToken(req.body.token.trim());
    const newHash = await hashPassword(req.body.newPassword);

    await withSystemRls(async (tx) => {
      const user = await tx.user.findFirst({
        where: {
          passwordResetTokenHash: tokenHash,
          deletedAt: null,
        },
      });
      if (!user || !user.passwordResetExpiresAt || user.passwordResetExpiresAt < new Date()) {
        throw new BadRequestError('Invalid or expired password reset token', 'INVALID_RESET_TOKEN');
      }

      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newHash,
          passwordResetTokenHash: null,
          passwordResetExpiresAt: null,
        },
      });

      // Revoke all existing sessions on password reset
      await tx.userSession.updateMany({
        where: { userId: user.id, isRevoked: false },
        data: { isRevoked: true, revokedReason: 'PASSWORD_RESET' },
      });

      await createUserNotification(
        {
          userId: user.id,
          type: NotificationType.SECURITY_ALERT,
          title: 'Password Changed',
          body: 'Your MESSURGE password was reset and all previous sessions were signed out.',
        },
        tx,
      );
    });

    return res.json({ success: true, data: { message: 'Password updated successfully.' } });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    await withSystemRls(async (tx) => {
      await tx.userSession.update({
        where: { id: req.authUser!.sessionId },
        data: { isRevoked: true, revokedReason: 'USER_LOGOUT' },
      });
    });
    return res.json({ success: true, data: { message: 'Logged out successfully.' } });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout-all', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    await withSystemRls(async (tx) => {
      await tx.userSession.updateMany({
        where: { userId: req.authUser!.userId, isRevoked: false },
        data: { isRevoked: true, revokedReason: 'USER_LOGOUT_ALL' },
      });
    });
    return res.json({ success: true, data: { message: 'All sessions signed out.' } });
  } catch (err) {
    return next(err);
  }
});

router.get('/sessions', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const sessions = await withSystemRls((tx) =>
      tx.userSession.findMany({
        where: { userId: req.authUser!.userId, isRevoked: false, expiresAt: { gt: new Date() } },
        select: {
          id: true,
          deviceName: true,
          userAgent: true,
          lastUsedAt: true,
          createdAt: true,
          expiresAt: true,
        },
        orderBy: { lastUsedAt: 'desc' },
      }),
    );

    return res.json({
      success: true,
      data: sessions.map((s) => ({ ...s, isCurrent: s.id === req.authUser!.sessionId })),
    });
  } catch (err) {
    return next(err);
  }
});

export const authRouter = router;
