import { paramStr } from '../../utils/params.js';
import {
  CampaignStatus,
  InstagramAccountStatus,
  InstagramVerificationStatus,
  NotificationType,
  PaymentStatus,
  Prisma,
  ReferralStatus,
  ReportStatus,
  TicketStatus,
  UserStatus,
  VerificationDecision,
  WalletTransactionType,
} from '@prisma/client';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { authenticator } from 'otplib';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { withSystemRls } from '../../config/prisma.js';
import {
  AuthenticatedRequest,
  requireAdminAuth,
  requireAdminPermission,
  signAdminAccessToken,
  signAdminRefreshToken,
} from '../../middleware/auth.js';
import { authRateLimiter } from '../../middleware/rateLimit.js';
import { validateBody } from '../../middleware/validate.js';
import { recordAuditLog } from '../../services/auditService.js';
import { createUserNotification } from '../../services/notificationService.js';
import { fulfillVerifiedPaymentInTx } from '../../services/paymentFulfillment.js';
import { getEffectiveGPayConfig } from '../../services/paymentProvider.js';
import { creditWallet, debitWallet } from '../../services/walletService.js';
import { hashIdentifier, hashToken, verifyPassword } from '../../utils/crypto.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/errors.js';

const router = Router();

const adminLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  mfaCode: z.string().length(6).optional(),
});

const adminRefreshSchema = z.object({
  refreshToken: z.string().min(20),
});

const approvePaymentSchema = z.object({
  gpayRecordRef: z.string().min(3).max(80).optional(),
  adminNotes: z.string().max(300).optional(),
});

const rejectPaymentSchema = z.object({
  reason: z.string().min(3).max(300),
});

const refundPaymentSchema = z.object({
  reason: z.string().min(3).max(300),
});

const packageSchema = z.object({
  slug: z.string().min(2).max(40).regex(/^[a-z0-9-]+$/).optional(),
  name: z.string().min(2).max(60),
  description: z.string().min(5).max(300),
  priceInrPaise: z.number().int().min(100),
  pointsCost: z.number().int().min(1).nullable().optional(),
  durationDays: z.number().int().min(1).max(365),
  maxImpressions: z.number().int().min(10),
  priorityWeight: z.number().int().min(1).max(10),
  isActive: z.boolean().optional(),
});

const rewardRulePatchSchema = z.object({
  pointsAmount: z.number().int().min(1).max(10000).optional(),
  dailyCap: z.number().int().min(1).max(50000).optional(),
  weeklyCap: z.number().int().min(1).max(200000).optional(),
  minDurationSeconds: z.number().int().min(0).max(300).optional(),
  expirationDays: z.number().int().min(1).max(3650).nullable().optional(),
  suspiciousVelocityThreshold: z.number().int().min(3).max(1000).optional(),
  isActive: z.boolean().optional(),
});

const rankingConfigPatchSchema = z.object({
  weightProfileCompleteness: z.number().min(0).max(1).optional(),
  weightGenuineVisits: z.number().min(0).max(1).optional(),
  weightViewerRelevance: z.number().min(0).max(1).optional(),
  weightRecentActivity: z.number().min(0).max(1).optional(),
  weightQualityCompliance: z.number().min(0).max(1).optional(),
  weightCampaignEligibility: z.number().min(0).max(1).optional(),
  promotedSlotRatio: z.number().min(0).max(1).optional(),
  defaultFrequencyCapHours: z.number().int().min(1).max(720).optional(),
  minDiscoveryDurationSec: z.number().int().min(0).max(120).optional(),
});

const gpaySettingsSchema = z.object({
  enabled: z.boolean(),
  upiVpa: z.string().max(120),
  payeeName: z.string().min(2).max(100),
  merchantCode: z.string().max(32).optional().default(''),
  instructions: z.string().min(10).max(500),
});

// --- Admin Authentication ---

router.post('/auth/login', authRateLimiter, validateBody(adminLoginSchema), async (req, res, next) => {
  try {
    const email = req.body.email.trim().toLowerCase();
    const ipHash = hashIdentifier(req.ip);

    const result = await withSystemRls(async (tx) => {
      const admin = await tx.adminUser.findUnique({
        where: { email },
        include: {
          role: { include: { permissions: true } },
        },
      });

      if (!admin || !admin.isActive) {
        throw new UnauthorizedError('Invalid administrator credentials');
      }

      const valid = await verifyPassword(admin.passwordHash, req.body.password);
      if (!valid) {
        throw new UnauthorizedError('Invalid administrator credentials');
      }

      if (admin.mfaEnabled && admin.mfaSecretEncrypted) {
        if (!req.body.mfaCode || !authenticator.check(req.body.mfaCode, admin.mfaSecretEncrypted)) {
          throw new UnauthorizedError('Valid 6-digit MFA code is required', 'MFA_REQUIRED');
        }
      }

      const session = await tx.adminSession.create({
        data: {
          adminUserId: admin.id,
          refreshTokenHash: 'pending',
          ipHash,
          userAgent: req.headers['user-agent']?.slice(0, 255) || null,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      const accessToken = signAdminAccessToken(admin.id, session.id, admin.role.name);
      const refreshToken = signAdminRefreshToken(admin.id, session.id);

      await tx.adminSession.update({
        where: { id: session.id },
        data: { refreshTokenHash: hashToken(refreshToken) },
      });

      await tx.adminUser.update({
        where: { id: admin.id },
        data: { lastLoginAt: new Date() },
      });

      await recordAuditLog(
        {
          actorType: 'ADMIN',
          actorId: admin.id,
          adminUserId: admin.id,
          action: 'ADMIN_LOGIN',
          resourceType: 'AdminSession',
          resourceId: session.id,
          ipHash,
        },
        tx,
      );

      return {
        admin: {
          id: admin.id,
          email: admin.email,
          name: admin.name,
          role: admin.role.name,
          mfaEnabled: admin.mfaEnabled,
          permissions: admin.role.permissions.map((p) => p.permission),
        },
        tokens: { accessToken, refreshToken },
      };
    });

    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/refresh', authRateLimiter, validateBody(adminRefreshSchema), async (req, res, next) => {
  try {
    let decoded: { sub: string; sid: string; typ: string };
    try {
      decoded = jwt.verify(req.body.refreshToken, env.ADMIN_JWT_REFRESH_SECRET, {
        audience: 'messurge-admin-refresh',
        issuer: 'messurge-api',
      }) as { sub: string; sid: string; typ: string };
    } catch {
      throw new UnauthorizedError('Invalid or expired admin refresh token');
    }
    if (decoded.typ !== 'admin_refresh') throw new UnauthorizedError('Invalid refresh token type');

    const tokens = await withSystemRls(async (tx) => {
      const session = await tx.adminSession.findUnique({
        where: { id: decoded.sid },
        include: { adminUser: { include: { role: true } } },
      });
      if (
        !session ||
        session.adminUserId !== decoded.sub ||
        session.isRevoked ||
        session.expiresAt < new Date() ||
        session.refreshTokenHash !== hashToken(req.body.refreshToken) ||
        !session.adminUser.isActive
      ) {
        throw new UnauthorizedError('Admin session revoked or expired');
      }

      await tx.adminSession.update({ where: { id: session.id }, data: { isRevoked: true } });

      const nextSession = await tx.adminSession.create({
        data: {
          adminUserId: session.adminUserId,
          refreshTokenHash: 'pending',
          ipHash: hashIdentifier(req.ip),
          userAgent: req.headers['user-agent']?.slice(0, 255) || null,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      });

      const accessToken = signAdminAccessToken(
        session.adminUserId,
        nextSession.id,
        session.adminUser.role.name,
      );
      const refreshToken = signAdminRefreshToken(session.adminUserId, nextSession.id);

      await tx.adminSession.update({
        where: { id: nextSession.id },
        data: { refreshTokenHash: hashToken(refreshToken) },
      });

      return { accessToken, refreshToken };
    });

    return res.json({ success: true, data: { tokens } });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/logout', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    await withSystemRls((tx) =>
      tx.adminSession.update({
        where: { id: req.authAdmin!.sessionId },
        data: { isRevoked: true },
      }),
    );
    return res.json({ success: true, data: { message: 'Admin logged out' } });
  } catch (err) {
    return next(err);
  }
});

router.get('/auth/me', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const admin = await withSystemRls((tx) =>
      tx.adminUser.findUniqueOrThrow({
        where: { id: req.authAdmin!.adminUserId },
        select: { id: true, email: true, name: true, mfaEnabled: true, lastLoginAt: true },
      }),
    );
    return res.json({
      success: true,
      data: {
        ...admin,
        role: req.authAdmin!.roleName,
        permissions: req.authAdmin!.permissions,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/mfa/setup', requireAdminAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const secret = authenticator.generateSecret();
    const admin = await withSystemRls((tx) =>
      tx.adminUser.update({
        where: { id: req.authAdmin!.adminUserId },
        data: { mfaSecretEncrypted: secret, mfaEnabled: false },
      }),
    );
    const otpauthUrl = authenticator.keyuri(admin.email, 'MESSURGE Admin', secret);
    return res.json({ success: true, data: { secret, otpauthUrl } });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/auth/mfa/enable',
  requireAdminAuth,
  validateBody(z.object({ code: z.string().length(6) })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      await withSystemRls(async (tx) => {
        const admin = await tx.adminUser.findUniqueOrThrow({
          where: { id: req.authAdmin!.adminUserId },
        });
        if (!admin.mfaSecretEncrypted || !authenticator.check(req.body.code, admin.mfaSecretEncrypted)) {
          throw new BadRequestError('Invalid 6-digit verification code');
        }
        await tx.adminUser.update({
          where: { id: admin.id },
          data: { mfaEnabled: true },
        });
        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: admin.id,
            adminUserId: admin.id,
            action: 'ADMIN_MFA_ENABLED',
            resourceType: 'AdminUser',
            resourceId: admin.id,
          },
          tx,
        );
      });
      return res.json({ success: true, data: { mfaEnabled: true } });
    } catch (err) {
      return next(err);
    }
  },
);

// --- Dashboard Overview ---

router.get(
  '/dashboard',
  requireAdminAuth,
  requireAdminPermission('analytics:read'),
  async (_req: AuthenticatedRequest, res, next) => {
    try {
      const kpis = await withSystemRls(async (tx) => {
        const [
          totalUsers,
          activeUsers,
          linkedIgAccounts,
          totalCampaigns,
          activeCampaigns,
          pendingPayments,
          verifiedPayments,
          failedPayments,
          revenueAgg,
          walletAgg,
          discoveryAgg,
          suspiciousUsers,
          openTickets,
          openReports,
        ] = await Promise.all([
          tx.user.count({ where: { deletedAt: null } }),
          tx.user.count({ where: { status: UserStatus.ACTIVE, deletedAt: null } }),
          tx.instagramAccount.count({ where: { deletedAt: null } }),
          tx.campaign.count(),
          tx.campaign.count({ where: { status: CampaignStatus.ACTIVE } }),
          tx.payment.count({
            where: { status: { in: [PaymentStatus.PENDING, PaymentStatus.AWAITING_VERIFICATION] } },
          }),
          tx.payment.count({ where: { status: PaymentStatus.PAID } }),
          tx.payment.count({ where: { status: { in: [PaymentStatus.FAILED, PaymentStatus.REJECTED] } } }),
          tx.payment.aggregate({
            where: { status: PaymentStatus.PAID },
            _sum: { amountPaise: true },
          }),
          tx.walletAccount.aggregate({
            _sum: { totalEarned: true, totalSpent: true, availableBalance: true },
          }),
          tx.discoveryProfile.aggregate({
            _sum: { totalImpressions: true, totalUniqueVisits: true, totalLinkOpens: true },
          }),
          tx.user.count({ where: { suspiciousFlag: true, deletedAt: null } }),
          tx.supportTicket.count({ where: { status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] } } }),
          tx.report.count({ where: { status: ReportStatus.OPEN } }),
        ]);

        return {
          totalUsers,
          activeUsers,
          linkedIgAccounts,
          totalCampaigns,
          activeCampaigns,
          pendingPayments,
          verifiedPayments,
          failedPayments,
          totalRevenueInr: (revenueAgg._sum.amountPaise ?? 0) / 100,
          pointsIssued: walletAgg._sum.totalEarned ?? 0,
          pointsSpent: walletAgg._sum.totalSpent ?? 0,
          pointsOutstanding: walletAgg._sum.availableBalance ?? 0,
          campaignImpressions: discoveryAgg._sum.totalImpressions ?? 0,
          profileVisits: discoveryAgg._sum.totalUniqueVisits ?? 0,
          instagramLinkOpens: discoveryAgg._sum.totalLinkOpens ?? 0,
          suspiciousActivities: suspiciousUsers,
          openSupportTickets: openTickets,
          openReports,
        };
      });

      return res.json({ success: true, data: kpis });
    } catch (err) {
      return next(err);
    }
  },
);

// --- User Management ---

router.get(
  '/users',
  requireAdminAuth,
  requireAdminPermission('users:read'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const q = req.query.q?.toString().trim();
      const status = req.query.status?.toString() as UserStatus | undefined;

      const users = await withSystemRls((tx) =>
        tx.user.findMany({
          where: {
            deletedAt: null,
            ...(status ? { status } : {}),
            ...(q
              ? {
                  OR: [
                    { email: { contains: q, mode: 'insensitive' } },
                    { username: { contains: q, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          select: {
            id: true,
            email: true,
            username: true,
            status: true,
            emailVerified: true,
            suspiciousFlag: true,
            fraudFlagsCount: true,
            createdAt: true,
            profile: { select: { displayName: true } },
            walletAccount: { select: { availableBalance: true, totalEarned: true, totalSpent: true } },
            _count: { select: { instagramAccounts: true, campaigns: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      );

      return res.json({ success: true, data: users });
    } catch (err) {
      return next(err);
    }
  },
);

router.get(
  '/users/:id',
  requireAdminAuth,
  requireAdminPermission('users:read'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await withSystemRls((tx) =>
        tx.user.findUnique({
          where: { id: paramStr(req.params.id) },
          select: {
            id: true,
            email: true,
            username: true,
            status: true,
            emailVerified: true,
            referralCode: true,
            suspiciousFlag: true,
            fraudFlagsCount: true,
            createdAt: true,
            profile: true,
            walletAccount: true,
            instagramAccounts: { where: { deletedAt: null } },
            campaigns: { include: { package: true }, orderBy: { createdAt: 'desc' }, take: 20 },
          },
        }),
      );
      if (!user) throw new NotFoundError('User not found');
      return res.json({ success: true, data: user });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/users/:id/suspend',
  requireAdminAuth,
  requireAdminPermission('users:suspend'),
  validateBody(z.object({ reason: z.string().min(3).max(300) })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const updated = await withSystemRls(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: paramStr(req.params.id) } });
        if (!user) throw new NotFoundError('User not found');

        const nextUser = await tx.user.update({
          where: { id: user.id },
          data: { status: UserStatus.SUSPENDED },
        });
        await tx.userSession.updateMany({
          where: { userId: user.id, isRevoked: false },
          data: { isRevoked: true, revokedReason: 'ADMIN_SUSPENDED' },
        });
        await tx.campaign.updateMany({
          where: { userId: user.id, status: CampaignStatus.ACTIVE },
          data: { status: CampaignStatus.PAUSED },
        });

        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'USER_SUSPENDED',
            resourceType: 'User',
            resourceId: user.id,
            previousState: { status: user.status },
            newState: { status: UserStatus.SUSPENDED, reason: req.body.reason },
          },
          tx,
        );

        return nextUser;
      });
      return res.json({ success: true, data: { id: updated.id, status: updated.status } });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/users/:id/reactivate',
  requireAdminAuth,
  requireAdminPermission('users:suspend'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const updated = await withSystemRls(async (tx) => {
        const user = await tx.user.findUnique({ where: { id: paramStr(req.params.id) } });
        if (!user) throw new NotFoundError('User not found');

        const nextUser = await tx.user.update({
          where: { id: user.id },
          data: { status: user.emailVerified ? UserStatus.ACTIVE : UserStatus.PENDING_VERIFICATION },
        });

        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'USER_REACTIVATED',
            resourceType: 'User',
            resourceId: user.id,
            previousState: { status: user.status },
            newState: { status: nextUser.status },
          },
          tx,
        );
        return nextUser;
      });
      return res.json({ success: true, data: { id: updated.id, status: updated.status } });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/users/:id/wallet-adjustment',
  requireAdminAuth,
  requireAdminPermission('payments:refund'),
  validateBody(
    z.object({
      amount: z.number().int().refine((v) => v !== 0, 'Adjustment cannot be 0'),
      reason: z.string().min(3).max(300),
      idempotencyKey: z.string().min(8).max(128),
    }),
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const userId = paramStr(req.params.id);
      const result = await withSystemRls(
        async (tx) => {
          const mut =
            req.body.amount > 0
              ? await creditWallet(tx, {
                  userId,
                  amount: req.body.amount,
                  transactionType: WalletTransactionType.ADMIN_ADJUSTMENT,
                  source: 'ADMIN_PANEL',
                  idempotencyKey: req.body.idempotencyKey,
                  auditInfo: { adminUserId: adminId, reason: req.body.reason },
                })
              : await debitWallet(tx, {
                  userId,
                  amount: Math.abs(req.body.amount),
                  transactionType: WalletTransactionType.ADMIN_ADJUSTMENT,
                  source: 'ADMIN_PANEL',
                  idempotencyKey: req.body.idempotencyKey,
                  auditInfo: { adminUserId: adminId, reason: req.body.reason },
                });

          await recordAuditLog(
            {
              actorType: 'ADMIN',
              actorId: adminId,
              adminUserId: adminId,
              action: 'WALLET_ADMIN_ADJUSTMENT',
              resourceType: 'WalletAccount',
              resourceId: mut.wallet.id,
              newState: { amount: req.body.amount, reason: req.body.reason, balanceAfter: mut.wallet.availableBalance },
            },
            tx,
          );
          return mut;
        },
        { isolationLevel: 'Serializable' },
      );

      return res.json({ success: true, data: result });
    } catch (err) {
      return next(err);
    }
  },
);

// --- Instagram Profiles Review ---

router.get(
  '/instagram-accounts',
  requireAdminAuth,
  requireAdminPermission('instagram:review'),
  async (_req, res, next) => {
    try {
      const accounts = await withSystemRls((tx) =>
        tx.instagramAccount.findMany({
          where: { deletedAt: null },
          include: {
            user: { select: { id: true, username: true, email: true } },
            discoveryProfile: true,
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      );
      return res.json({ success: true, data: accounts });
    } catch (err) {
      return next(err);
    }
  },
);

router.patch(
  '/instagram-accounts/:id/review',
  requireAdminAuth,
  requireAdminPermission('instagram:review'),
  validateBody(
    z.object({
      verificationStatus: z.nativeEnum(InstagramVerificationStatus),
      status: z.nativeEnum(InstagramAccountStatus).optional(),
      rejectionReason: z.string().max(300).optional(),
    }),
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const updated = await withSystemRls(async (tx) => {
        const existing = await tx.instagramAccount.findUnique({ where: { id: paramStr(req.params.id) } });
        if (!existing) throw new NotFoundError('Instagram account not found');

        const nextStatus = req.body.status ?? existing.status;
        const acc = await tx.instagramAccount.update({
          where: { id: existing.id },
          data: {
            verificationStatus: req.body.verificationStatus,
            status: nextStatus,
            rejectionReason: req.body.rejectionReason ?? null,
            verifiedAt:
              req.body.verificationStatus === InstagramVerificationStatus.VERIFIED
                ? existing.verifiedAt ?? new Date()
                : null,
          },
        });

        await tx.discoveryProfile.updateMany({
          where: { instagramAccountId: acc.id },
          data: {
            isEligible:
              acc.optedInForDiscovery &&
              acc.status === InstagramAccountStatus.ACTIVE &&
              acc.verificationStatus === InstagramVerificationStatus.VERIFIED,
          },
        });

        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'INSTAGRAM_ACCOUNT_REVIEWED',
            resourceType: 'InstagramAccount',
            resourceId: acc.id,
            previousState: { verificationStatus: existing.verificationStatus, status: existing.status },
            newState: { verificationStatus: acc.verificationStatus, status: acc.status },
          },
          tx,
        );
        return acc;
      });

      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  },
);

// --- Payment Verification & Reconciliation ---

router.get(
  '/payments',
  requireAdminAuth,
  requireAdminPermission('payments:read'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const status = req.query.status?.toString() as PaymentStatus | undefined;
      const payments = await withSystemRls((tx) =>
        tx.payment.findMany({
          where: status ? { status } : {},
          include: {
            user: { select: { id: true, username: true, email: true } },
            package: { select: { id: true, name: true, durationDays: true } },
            campaign: {
              select: {
                id: true,
                name: true,
                status: true,
                instagramAccount: { select: { id: true, username: true } },
              },
            },
            verifications: { orderBy: { createdAt: 'desc' } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      );

      return res.json({
        success: true,
        data: payments.map((p) => ({ ...p, amountInr: p.amountPaise / 100 })),
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/payments/:id/approve',
  requireAdminAuth,
  requireAdminPermission('payments:verify'),
  validateBody(approvePaymentSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const paymentId = paramStr(req.params.id);

      const outcome = await withSystemRls(
        async (tx) => {
          const payment = await tx.payment.findUnique({ where: { id: paymentId } });
          if (!payment) throw new NotFoundError('Payment not found');

          if (payment.status === PaymentStatus.PAID) {
            throw new ConflictError('Payment has already been verified and activated', 'PAYMENT_ALREADY_VERIFIED');
          }
          if (payment.status !== PaymentStatus.AWAITING_VERIFICATION && payment.status !== PaymentStatus.PENDING) {
            throw new BadRequestError(`Cannot approve payment in status ${payment.status}`);
          }

          await tx.paymentVerification.updateMany({
            where: { paymentId, decision: VerificationDecision.PENDING },
            data: {
              decision: VerificationDecision.APPROVED,
              reviewedByAdminId: adminId,
              adminNotes: req.body.adminNotes || 'Verified against owner GPay records',
              gpayRecordRef: req.body.gpayRecordRef || payment.upiTransactionRef,
              reviewedAt: new Date(),
            },
          });

          const fulfilled = await fulfillVerifiedPaymentInTx(tx, {
            paymentId,
            actorType: 'ADMIN',
            actorId: adminId,
            providerPaymentId: req.body.gpayRecordRef || payment.upiTransactionRef || undefined,
          });

          if (fulfilled.alreadyProcessed) {
            throw new ConflictError('Payment has already been verified and activated', 'PAYMENT_ALREADY_VERIFIED');
          }

          await recordAuditLog(
            {
              actorType: 'ADMIN',
              actorId: adminId,
              adminUserId: adminId,
              action: 'PAYMENT_APPROVED',
              resourceType: 'Payment',
              resourceId: paymentId,
              previousState: { status: payment.status },
              newState: {
                status: PaymentStatus.PAID,
                gpayRecordRef: req.body.gpayRecordRef || payment.upiTransactionRef,
              },
            },
            tx,
          );

          const updatedCampaign = payment.campaignId
            ? await tx.campaign.findUnique({ where: { id: payment.campaignId } })
            : null;

          return { payment: fulfilled.payment, campaign: updatedCampaign };
        },
        { isolationLevel: 'Serializable' },
      );

      return res.json({ success: true, data: outcome });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/payments/:id/reject',
  requireAdminAuth,
  requireAdminPermission('payments:verify'),
  validateBody(rejectPaymentSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const paymentId = paramStr(req.params.id);

      const updated = await withSystemRls(async (tx) => {
        const payment = await tx.payment.findUnique({ where: { id: paymentId } });
        if (!payment) throw new NotFoundError('Payment not found');
        if (payment.status === PaymentStatus.PAID || payment.status === PaymentStatus.REFUNDED) {
          throw new BadRequestError(`Cannot reject payment in status ${payment.status}`);
        }

        const nextPayment = await tx.payment.update({
          where: { id: paymentId },
          data: { status: PaymentStatus.REJECTED, failureReason: req.body.reason },
        });

        await tx.paymentVerification.updateMany({
          where: { paymentId, decision: VerificationDecision.PENDING },
          data: {
            decision: VerificationDecision.REJECTED,
            reviewedByAdminId: adminId,
            adminNotes: req.body.reason,
            reviewedAt: new Date(),
          },
        });

        if (payment.campaignId) {
          await tx.campaign.update({
            where: { id: payment.campaignId },
            data: { status: CampaignStatus.CANCELLED },
          });
          await tx.campaignEvent.create({
            data: {
              campaignId: payment.campaignId,
              eventType: 'CANCELLED',
              actorType: 'ADMIN',
              actorId: adminId,
              metadata: { reason: req.body.reason },
            },
          });
        }

        await createUserNotification(
          {
            userId: payment.userId,
            type: NotificationType.PAYMENT_FAILED,
            title: 'Payment Verification Rejected',
            body: `Order ${payment.orderCode} could not be verified: ${req.body.reason}`,
            data: { paymentId: payment.id },
          },
          tx,
        );

        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'PAYMENT_REJECTED',
            resourceType: 'Payment',
            resourceId: paymentId,
            previousState: { status: payment.status },
            newState: { status: PaymentStatus.REJECTED, reason: req.body.reason },
          },
          tx,
        );

        return nextPayment;
      });

      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/payments/:id/refund',
  requireAdminAuth,
  requireAdminPermission('payments:refund'),
  validateBody(refundPaymentSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const paymentId = paramStr(req.params.id);

      const refunded = await withSystemRls(
        async (tx) => {
          const payment = await tx.payment.findUnique({ where: { id: paymentId } });
          if (!payment) throw new NotFoundError('Payment not found');
          if (payment.status !== PaymentStatus.PAID) {
            throw new BadRequestError('Only PAID orders can be refunded');
          }

          const nextPayment = await tx.payment.update({
            where: { id: paymentId },
            data: {
              status: PaymentStatus.REFUNDED,
              refundedAt: new Date(),
              failureReason: req.body.reason,
            },
          });

          if (payment.campaignId) {
            await tx.campaign.update({
              where: { id: payment.campaignId },
              data: { status: CampaignStatus.REFUNDED },
            });
            await tx.campaignEvent.create({
              data: {
                campaignId: payment.campaignId,
                eventType: 'REFUNDED',
                actorType: 'ADMIN',
                actorId: adminId,
                metadata: { reason: req.body.reason },
              },
            });
          }

          if (payment.purpose === 'POINTS_PACK' && payment.pointsToCredit > 0) {
            await debitWallet(tx, {
              userId: payment.userId,
              amount: payment.pointsToCredit,
              transactionType: WalletTransactionType.REVERSAL_DEBIT,
              source: 'PAYMENT_REFUND',
              idempotencyKey: `refund-debit:${payment.id}`,
              paymentId: payment.id,
              allowPartialOnReversal: true,
              auditInfo: { adminUserId: adminId, reason: req.body.reason },
            });
          }

          await recordAuditLog(
            {
              actorType: 'ADMIN',
              actorId: adminId,
              adminUserId: adminId,
              action: 'PAYMENT_REFUNDED',
              resourceType: 'Payment',
              resourceId: paymentId,
              previousState: { status: payment.status },
              newState: { status: PaymentStatus.REFUNDED, reason: req.body.reason },
            },
            tx,
          );

          return nextPayment;
        },
        { isolationLevel: 'Serializable' },
      );

      return res.json({ success: true, data: refunded });
    } catch (err) {
      return next(err);
    }
  },
);

// --- Packages, Campaigns, Reward Rules, Ranking Config ---

router.get('/packages', requireAdminAuth, requireAdminPermission('packages:manage'), async (_req, res, next) => {
  try {
    const packages = await withSystemRls((tx) =>
      tx.campaignPackage.findMany({ orderBy: { priceInrPaise: 'asc' } }),
    );
    return res.json({ success: true, data: packages });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/packages',
  requireAdminAuth,
  requireAdminPermission('packages:manage'),
  validateBody(packageSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const slug = req.body.slug || req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const created = await withSystemRls(async (tx) => {
        const pkg = await tx.campaignPackage.create({
          data: {
            slug,
            name: req.body.name,
            description: req.body.description,
            priceInrPaise: req.body.priceInrPaise,
            pointsCost: req.body.pointsCost ?? null,
            durationDays: req.body.durationDays,
            maxImpressions: req.body.maxImpressions,
            priorityWeight: req.body.priorityWeight,
            isActive: req.body.isActive ?? true,
          },
        });
        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'PACKAGE_CREATED',
            resourceType: 'CampaignPackage',
            resourceId: pkg.id,
            newState: pkg,
          },
          tx,
        );
        return pkg;
      });
      return res.status(201).json({ success: true, data: created });
    } catch (err) {
      return next(err);
    }
  },
);

router.patch(
  '/packages/:id',
  requireAdminAuth,
  requireAdminPermission('packages:manage'),
  validateBody(packageSchema.partial()),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const updated = await withSystemRls(async (tx) => {
        const prev = await tx.campaignPackage.findUnique({ where: { id: paramStr(req.params.id) } });
        if (!prev) throw new NotFoundError('Package not found');
        const pkg = await tx.campaignPackage.update({
          where: { id: prev.id },
          data: req.body,
        });
        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'PACKAGE_UPDATED',
            resourceType: 'CampaignPackage',
            resourceId: pkg.id,
            previousState: prev,
            newState: pkg,
          },
          tx,
        );
        return pkg;
      });
      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/campaigns', requireAdminAuth, requireAdminPermission('campaigns:read'), async (_req, res, next) => {
  try {
    const campaigns = await withSystemRls((tx) =>
      tx.campaign.findMany({
        include: {
          user: { select: { id: true, username: true } },
          instagramAccount: { select: { id: true, username: true, displayName: true } },
          package: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
    return res.json({ success: true, data: campaigns });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/campaigns/:id/pause',
  requireAdminAuth,
  requireAdminPermission('campaigns:manage'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const updated = await withSystemRls(async (tx) => {
        const c = await tx.campaign.update({
          where: { id: paramStr(req.params.id) },
          data: { status: CampaignStatus.PAUSED },
        });
        await tx.campaignEvent.create({
          data: { campaignId: c.id, eventType: 'PAUSED', actorType: 'ADMIN', actorId: adminId },
        });
        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'CAMPAIGN_PAUSED',
            resourceType: 'Campaign',
            resourceId: c.id,
          },
          tx,
        );
        return c;
      });
      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/campaigns/:id/extend',
  requireAdminAuth,
  requireAdminPermission('campaigns:manage'),
  validateBody(z.object({ extraHours: z.number().int().min(1).max(720), extraImpressions: z.number().int().min(0).max(50000).optional() })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const updated = await withSystemRls(async (tx) => {
        const c = await tx.campaign.findUnique({ where: { id: paramStr(req.params.id) } });
        if (!c) throw new NotFoundError('Campaign not found');
        const baseExpiry = c.expiresAt && c.expiresAt > new Date() ? c.expiresAt : new Date();
        const nextExpiry = new Date(baseExpiry.getTime() + req.body.extraHours * 3600 * 1000);
        const nextCampaign = await tx.campaign.update({
          where: { id: c.id },
          data: {
            status: CampaignStatus.ACTIVE,
            expiresAt: nextExpiry,
            extensionGrantedHours: { increment: req.body.extraHours },
            maxImpressions: { increment: req.body.extraImpressions ?? 0 },
          },
        });
        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'CAMPAIGN_EXTENDED',
            resourceType: 'Campaign',
            resourceId: c.id,
            newState: { extraHours: req.body.extraHours, extraImpressions: req.body.extraImpressions ?? 0 },
          },
          tx,
        );
        return nextCampaign;
      });
      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/reward-rules', requireAdminAuth, requireAdminPermission('rewards:manage'), async (_req, res, next) => {
  try {
    const rules = await withSystemRls((tx) => tx.rewardRule.findMany({ orderBy: { key: 'asc' } }));
    return res.json({ success: true, data: rules });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/reward-rules/:id',
  requireAdminAuth,
  requireAdminPermission('rewards:manage'),
  validateBody(rewardRulePatchSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const updated = await withSystemRls(async (tx) => {
        const prev = await tx.rewardRule.findUnique({ where: { id: paramStr(req.params.id) } });
        if (!prev) throw new NotFoundError('Reward rule not found');
        const nextRule = await tx.rewardRule.update({
          where: { id: prev.id },
          data: req.body,
        });
        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'REWARD_RULE_UPDATED',
            resourceType: 'RewardRule',
            resourceId: prev.id,
            previousState: prev,
            newState: nextRule,
          },
          tx,
        );
        return nextRule;
      });
      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/ranking-config', requireAdminAuth, requireAdminPermission('ranking:manage'), async (_req, res, next) => {
  try {
    const cfg = await withSystemRls((tx) =>
      tx.rankingConfig.findFirst({ where: { isActive: true }, orderBy: { updatedAt: 'desc' } }),
    );
    return res.json({ success: true, data: cfg });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/ranking-config',
  requireAdminAuth,
  requireAdminPermission('ranking:manage'),
  validateBody(rankingConfigPatchSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const updated = await withSystemRls(async (tx) => {
        const current = await tx.rankingConfig.findFirst({ where: { isActive: true } });
        if (!current) throw new NotFoundError('Ranking config not found');
        const nextCfg = await tx.rankingConfig.update({
          where: { id: current.id },
          data: { ...req.body, updatedByAdminId: adminId },
        });
        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'RANKING_CONFIG_UPDATED',
            resourceType: 'RankingConfig',
            resourceId: current.id,
            previousState: current,
            newState: nextCfg,
          },
          tx,
        );
        return nextCfg;
      });
      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  },
);

// --- Referrals Fraud Reversal ---

router.get('/referrals', requireAdminAuth, requireAdminPermission('referrals:manage'), async (_req, res, next) => {
  try {
    const referrals = await withSystemRls((tx) =>
      tx.referral.findMany({
        include: {
          referrer: { select: { id: true, username: true, email: true } },
          referred: { select: { id: true, username: true, email: true, emailVerified: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
    return res.json({ success: true, data: referrals });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/referrals/:id/reverse',
  requireAdminAuth,
  requireAdminPermission('referrals:manage'),
  validateBody(z.object({ reason: z.string().min(3).max(300) })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const reversed = await withSystemRls(
        async (tx) => {
          const ref = await tx.referral.findUnique({ where: { id: paramStr(req.params.id) } });
          if (!ref) throw new NotFoundError('Referral not found');
          if (ref.status === ReferralStatus.REVERSED) {
            throw new ConflictError('Referral reward already reversed');
          }
          if (ref.rewardPoints > 0 && ref.status === ReferralStatus.REWARDED) {
            await debitWallet(tx, {
              userId: ref.referrerUserId,
              amount: ref.rewardPoints,
              transactionType: WalletTransactionType.REVERSAL_DEBIT,
              source: 'FRAUDULENT_REFERRAL_REVERSAL',
              idempotencyKey: `ref-reverse:${ref.id}`,
              referralId: ref.id,
              allowPartialOnReversal: true,
              auditInfo: { adminUserId: adminId, reason: req.body.reason },
            });
          }
          const updatedRef = await tx.referral.update({
            where: { id: ref.id },
            data: { status: ReferralStatus.REVERSED, reversedAt: new Date(), fraudReason: req.body.reason },
          });
          await recordAuditLog(
            {
              actorType: 'ADMIN',
              actorId: adminId,
              adminUserId: adminId,
              action: 'REFERRAL_REWARD_REVERSED',
              resourceType: 'Referral',
              resourceId: ref.id,
              newState: { reason: req.body.reason },
            },
            tx,
          );
          return updatedRef;
        },
        { isolationLevel: 'Serializable' },
      );
      return res.json({ success: true, data: reversed });
    } catch (err) {
      return next(err);
    }
  },
);

// --- Support Tickets & Reports ---

router.get('/support/tickets', requireAdminAuth, requireAdminPermission('support:manage'), async (_req, res, next) => {
  try {
    const tickets = await withSystemRls((tx) =>
      tx.supportTicket.findMany({
        include: {
          user: { select: { id: true, username: true, email: true } },
          messages: { orderBy: { createdAt: 'asc' } },
        },
        orderBy: { updatedAt: 'desc' },
        take: 100,
      }),
    );
    return res.json({ success: true, data: tickets });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/support/tickets/:id/reply',
  requireAdminAuth,
  requireAdminPermission('support:manage'),
  validateBody(z.object({ message: z.string().min(2).max(2000), status: z.nativeEnum(TicketStatus).optional() })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const ticket = await withSystemRls(async (tx) => {
        const existing = await tx.supportTicket.findUnique({ where: { id: paramStr(req.params.id) } });
        if (!existing) throw new NotFoundError('Support ticket not found');
        await tx.supportMessage.create({
          data: {
            ticketId: existing.id,
            senderType: 'ADMIN',
            senderId: adminId,
            message: req.body.message.trim(),
          },
        });
        const nextTicket = await tx.supportTicket.update({
          where: { id: existing.id },
          data: {
            status: req.body.status ?? TicketStatus.IN_PROGRESS,
            assignedAdminId: adminId,
          },
          include: { messages: { orderBy: { createdAt: 'asc' } } },
        });
        await createUserNotification(
          {
            userId: existing.userId,
            type: NotificationType.SUPPORT_RESPONSE,
            title: `Support Update: ${existing.subject}`,
            body: req.body.message.trim().slice(0, 140),
            data: { ticketId: existing.id },
          },
          tx,
        );
        return nextTicket;
      });
      return res.json({ success: true, data: ticket });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/reports', requireAdminAuth, requireAdminPermission('instagram:review'), async (_req, res, next) => {
  try {
    const reports = await withSystemRls((tx) =>
      tx.report.findMany({
        include: {
          reporter: { select: { id: true, username: true } },
          discoveryProfile: { select: { id: true, username: true, displayName: true, isEligible: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );
    return res.json({ success: true, data: reports });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/reports/:id',
  requireAdminAuth,
  requireAdminPermission('instagram:review'),
  validateBody(z.object({ status: z.nativeEnum(ReportStatus), resolutionNote: z.string().max(300).optional(), disableProfile: z.boolean().optional() })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      const report = await withSystemRls(async (tx) => {
        const updated = await tx.report.update({
          where: { id: paramStr(req.params.id) },
          data: {
            status: req.body.status,
            resolutionNote: req.body.resolutionNote ?? null,
            reviewedByAdminId: adminId,
          },
        });
        if (req.body.disableProfile) {
          await tx.discoveryProfile.update({
            where: { id: updated.discoveryProfileId },
            data: { isEligible: false },
          });
        }
        return updated;
      });
      return res.json({ success: true, data: report });
    } catch (err) {
      return next(err);
    }
  },
);

// --- System Settings & Audit Logs ---

router.get('/settings', requireAdminAuth, requireAdminPermission('settings:manage'), async (_req, res, next) => {
  try {
    const data = await withSystemRls(async (tx) => {
      const gpay = await getEffectiveGPayConfig(tx);
      const settings = await tx.systemSetting.findMany({ orderBy: { key: 'asc' } });
      return {
        gpayConfig: {
          enabled: gpay.enabled,
          upiVpaMasked: gpay.upiVpa ? `${gpay.upiVpa.slice(0, 3)}***@${gpay.upiVpa.split('@')[1] || 'upi'}` : '',
          upiVpaConfigured: gpay.upiVpa.length > 0,
          payeeName: gpay.payeeName,
          merchantCode: gpay.merchantCode,
          instructions: gpay.instructions,
        },
        settings: settings.map((s) => ({
          key: s.key,
          value: s.isSecret ? '[PROTECTED_SERVER_SETTING]' : s.value,
          description: s.description,
          updatedAt: s.updatedAt,
        })),
      };
    });
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

router.put(
  '/settings/gpay',
  requireAdminAuth,
  requireAdminPermission('settings:manage'),
  validateBody(gpaySettingsSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const adminId = req.authAdmin!.adminUserId;
      await withSystemRls(async (tx) => {
        await tx.systemSetting.upsert({
          where: { key: 'gpay_manual_config' },
          update: {
            value: req.body as Prisma.InputJsonValue,
            isSecret: true,
            updatedByAdminId: adminId,
          },
          create: {
            key: 'gpay_manual_config',
            value: req.body as Prisma.InputJsonValue,
            isSecret: true,
            description: 'Server-side Google Pay UPI manual checkout configuration',
            updatedByAdminId: adminId,
          },
        });
        await recordAuditLog(
          {
            actorType: 'ADMIN',
            actorId: adminId,
            adminUserId: adminId,
            action: 'GPAY_SETTINGS_UPDATED',
            resourceType: 'SystemSetting',
            resourceId: 'gpay_manual_config',
            newState: { enabled: req.body.enabled, payeeName: req.body.payeeName },
          },
          tx,
        );
      });
      return res.json({ success: true, data: { updated: true } });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/audit-logs', requireAdminAuth, requireAdminPermission('audit:read'), async (_req, res, next) => {
  try {
    const logs = await withSystemRls((tx) =>
      tx.auditLog.findMany({
        include: { adminUser: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: 'desc' },
        take: 150,
      }),
    );
    return res.json({ success: true, data: logs });
  } catch (err) {
    return next(err);
  }
});

// Explicit deny fallback for unknown admin paths so unauthorized probes don't hit generic 404 silently when unauthenticated
router.use((_req, _res, next) => {
  next(new ForbiddenError('Unknown or unauthorized admin endpoint'));
});

export const adminRouter = router;
