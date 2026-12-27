import { Router } from 'express';
import {
  CampaignStatus,
  DiscoveryEventType,
  InstagramAccountStatus,
  NotificationCategory,
  PaymentStatus,
  Prisma,
  ReferralStatus,
  SupportTicketStatus,
  UserRole,
  UserStatus,
  WalletTransactionType,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import {
  requireAdmin,
  requireAuth,
  requireRoles,
} from '../../middleware/auth';
import { writeActionLimiter } from '../../middleware/rateLimit';
import {
  getRankingWeights,
  recordAuditLog,
  setSystemSetting,
} from '../../utils/audit';
import { asyncHandler, Errors } from '../../utils/errors';
import {
  calculateInstagramScore,
  recalculateEligibleScores,
} from '../discover/ranking.service';
import { createNotification } from '../notifications/notification.service';
import { evaluateAndRewardReferral } from '../referrals/referrals.routes';
import { adminAdjustWallet } from '../wallet/wallet.service';

export const adminRouter = Router();

// Every admin route requires a validated session AND an authorized staff role
adminRouter.use(requireAuth, requireAdmin);

const uuidSchema = z.string().uuid('Invalid UUID parameter');

const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// =========================================================
// 1. DASHBOARD OVERVIEW (Role-scoped metrics)
// =========================================================

adminRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const role = req.auth!.role;
    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      activeUsers24h,
      linkedIgTotal,
      verifiedIgTotal,
      activeCampaigns,
      pendingCampaigns,
      completedCampaigns,
      pendingPayments,
      openTickets,
      impressionsTotal,
      uniqueVisitsTotal,
      pointsIssuedAgg,
      pointsSpentAgg,
    ] = await Promise.all([
      prisma.user.count({ where: { status: { not: UserStatus.DELETED } } }),
      prisma.user.count({
        where: { status: UserStatus.ACTIVE, lastLoginAt: { gte: last24h } },
      }),
      prisma.instagramAccount.count({
        where: { status: InstagramAccountStatus.ACTIVE },
      }),
      prisma.instagramAccount.count({
        where: { status: InstagramAccountStatus.ACTIVE, isVerified: true },
      }),
      prisma.campaign.count({ where: { status: CampaignStatus.ACTIVE } }),
      prisma.campaign.count({
        where: {
          status: {
            in: [CampaignStatus.PENDING, CampaignStatus.AWAITING_VERIFICATION],
          },
        },
      }),
      prisma.campaign.count({ where: { status: CampaignStatus.COMPLETED } }),
      prisma.paymentOrder.count({
        where: { status: PaymentStatus.AWAITING_VERIFICATION },
      }),
      prisma.supportTicket.count({
        where: {
          status: {
            in: [SupportTicketStatus.OPEN, SupportTicketStatus.IN_PROGRESS],
          },
        },
      }),
      prisma.discoveryEvent.count({
        where: { eventType: DiscoveryEventType.IMPRESSION },
      }),
      prisma.discoveryEvent.count({
        where: { eventType: DiscoveryEventType.UNIQUE_VISIT, isUnique: true },
      }),
      prisma.walletTransaction.aggregate({
        where: {
          type: {
            in: [
              WalletTransactionType.DISCOVERY_REWARD,
              WalletTransactionType.REFERRAL_REWARD,
              WalletTransactionType.ADMIN_CREDIT,
            ],
          },
        },
        _sum: { amount: true },
      }),
      prisma.walletTransaction.aggregate({
        where: {
          type: {
            in: [
              WalletTransactionType.CAMPAIGN_SPEND,
              WalletTransactionType.ADMIN_DEBIT,
            ],
          },
        },
        _sum: { amount: true },
      }),
    ]);

    res.json({
      ok: true,
      data: {
        viewerRole: role,
        overview: {
          users: { total: totalUsers, activeLast24h: activeUsers24h },
          instagramProfiles: {
            linkedActive: linkedIgTotal,
            verified: verifiedIgTotal,
          },
          campaigns: {
            active: activeCampaigns,
            pending: pendingCampaigns,
            completed: completedCampaigns,
          },
          delivery: {
            impressions: impressionsTotal,
            uniqueVisits: uniqueVisitsTotal,
          },
          queues: {
            pendingPaymentVerifications: pendingPayments,
            openSupportTickets: openTickets,
          },
          pointsEconomy: {
            totalIssued: pointsIssuedAgg._sum.amount ?? 0,
            totalSpent: Math.abs(pointsSpentAgg._sum.amount ?? 0),
          },
        },
      },
    });
  })
);

// =========================================================
// 2. USER MANAGEMENT (SUPER_ADMIN; read-only minimal search for SUPPORT_ADMIN)
// =========================================================

const listUsersQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(100).optional(),
  status: z.nativeEnum(UserStatus).optional(),
  role: z.nativeEnum(UserRole).optional(),
});

adminRouter.get(
  '/users',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.SUPPORT_ADMIN),
  asyncHandler(async (req, res) => {
    const query = listUsersQuerySchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const whereClause: Prisma.UserWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(query.search
        ? {
            OR: [
              { email: { contains: query.search, mode: 'insensitive' } },
              { displayName: { contains: query.search, mode: 'insensitive' } },
              { referralCode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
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
          wallet: {
            select: { balance: true, totalEarned: true, totalSpent: true },
          },
          _count: {
            select: { instagramAccounts: true, campaigns: true },
          },
        },
      }),
      prisma.user.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      },
    });
  })
);

const updateUserStatusSchema = z.object({
  status: z.nativeEnum(UserStatus),
  reason: z.string().trim().min(5).max(300),
});

adminRouter.patch(
  '/users/:id/status',
  requireRoles(UserRole.SUPER_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const targetId = uuidSchema.parse(String(req.params.id));
    const { status, reason } = updateUserStatusSchema.parse(req.body);

    if (targetId === req.auth!.userId && status !== UserStatus.ACTIVE) {
      throw Errors.badRequest(
        'You cannot suspend or delete your own Super Admin account',
        'SELF_STATUS_FORBIDDEN'
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetId },
        data: { status },
        select: { id: true, email: true, status: true, role: true },
      });

      if (status !== UserStatus.ACTIVE) {
        await tx.session.updateMany({
          where: { userId: targetId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'USER_STATUS_UPDATED',
          targetType: 'User',
          targetId,
          reason,
          metadata: { status },
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      return user;
    });

    res.json({ ok: true, data: { user: updated } });
  })
);

const updateUserRoleSchema = z.object({
  role: z.nativeEnum(UserRole),
  reason: z.string().trim().min(5).max(300),
});

adminRouter.patch(
  '/users/:id/role',
  requireRoles(UserRole.SUPER_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const targetId = uuidSchema.parse(String(req.params.id));
    const { role, reason } = updateUserRoleSchema.parse(req.body);

    if (targetId === req.auth!.userId && role !== UserRole.SUPER_ADMIN) {
      throw Errors.badRequest(
        'Cannot downgrade your own Super Admin role',
        'SELF_ROLE_FORBIDDEN'
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetId },
        data: { role },
        select: { id: true, email: true, role: true, status: true },
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'USER_ROLE_UPDATED',
          targetType: 'User',
          targetId,
          reason,
          metadata: { role },
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      return user;
    });

    res.json({ ok: true, data: { user: updated } });
  })
);

// =========================================================
// 3. INSTAGRAM PROFILE MANAGEMENT (SUPER_ADMIN, CAMPAIGN_ADMIN)
// =========================================================

const listIgQuerySchema = paginationSchema.extend({
  search: z.string().trim().max(60).optional(),
  status: z.nativeEnum(InstagramAccountStatus).optional(),
  verified: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

adminRouter.get(
  '/instagram-accounts',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.CAMPAIGN_ADMIN),
  asyncHandler(async (req, res) => {
    const query = listIgQuerySchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const whereClause: Prisma.InstagramAccountWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.verified !== undefined ? { isVerified: query.verified } : {}),
      ...(query.search
        ? {
            OR: [
              { username: { contains: query.search, mode: 'insensitive' } },
              { displayName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.instagramAccount.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          user: { select: { id: true, email: true, displayName: true } },
        },
      }),
      prisma.instagramAccount.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      },
    });
  })
);

const updateIgAdminSchema = z.object({
  isVerified: z.boolean().optional(),
  isOptedIn: z.boolean().optional(),
  status: z.nativeEnum(InstagramAccountStatus).optional(),
  verifiedFollowerCount: z.number().int().min(0).nullable().optional(),
  reason: z.string().trim().min(5).max(300),
});

adminRouter.patch(
  '/instagram-accounts/:id',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.CAMPAIGN_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const targetId = uuidSchema.parse(String(req.params.id));
    const body = updateIgAdminSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const account = await tx.instagramAccount.update({
        where: { id: targetId },
        data: {
          ...(body.isVerified !== undefined
            ? {
                isVerified: body.isVerified,
                verifiedAt: body.isVerified ? new Date() : null,
                ...(body.isVerified ? { verificationCode: null } : {}),
              }
            : {}),
          ...(body.isOptedIn !== undefined ? { isOptedIn: body.isOptedIn } : {}),
          ...(body.status !== undefined
            ? {
                status: body.status,
                ...(body.status !== InstagramAccountStatus.ACTIVE
                  ? { isOptedIn: false }
                  : {}),
              }
            : {}),
          ...(body.verifiedFollowerCount !== undefined
            ? {
                verifiedFollowerCount: body.verifiedFollowerCount,
                followerSyncedAt:
                  body.verifiedFollowerCount !== null ? new Date() : null,
              }
            : {}),
        },
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INSTAGRAM_ACCOUNT_ADMIN_UPDATED',
          targetType: 'InstagramAccount',
          targetId,
          reason: body.reason,
          metadata: {
            isVerified: body.isVerified,
            isOptedIn: body.isOptedIn,
            status: body.status,
            verifiedFollowerCount: body.verifiedFollowerCount,
          },
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      return account;
    });

    calculateInstagramScore(targetId, true).catch(() => {});

    res.json({ ok: true, data: { account: updated } });
  })
);

// =========================================================
// 4. PAYMENT VERIFICATION QUEUE (SUPER_ADMIN, PAYMENT_ADMIN)
// =========================================================

const listPaymentsQuerySchema = paginationSchema.extend({
  status: z.nativeEnum(PaymentStatus).optional(),
  search: z.string().trim().max(64).optional(),
});

adminRouter.get(
  '/payments',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.PAYMENT_ADMIN),
  asyncHandler(async (req, res) => {
    const query = listPaymentsQuerySchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const whereClause: Prisma.PaymentOrderWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { orderCode: { contains: query.search, mode: 'insensitive' } },
              { utrReference: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      prisma.paymentOrder.findMany({
        where: whereClause,
        orderBy: [{ submittedAt: 'asc' }, { createdAt: 'desc' }],
        skip,
        take: query.limit,
        include: {
          user: { select: { id: true, email: true, displayName: true } },
          package: {
            select: {
              id: true,
              name: true,
              priceMinor: true,
              currency: true,
              durationHours: true,
              impressionAllowance: true,
            },
          },
          campaign: {
            select: {
              id: true,
              status: true,
              instagramAccount: { select: { id: true, username: true } },
            },
          },
          reviewedByAdmin: { select: { id: true, email: true, displayName: true } },
        },
      }),
      prisma.paymentOrder.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      },
    });
  })
);

const paymentReviewSchema = z.object({
  reason: z.string().trim().min(5).max(300),
});

// POST /api/v1/admin/payments/:id/approve
// Independently verified payment approval -> marks PAID & activates campaign atomically
adminRouter.post(
  '/payments/:id/approve',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.PAYMENT_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const orderId = uuidSchema.parse(String(req.params.id));
    const { reason } = paymentReviewSchema.parse(req.body);
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.paymentOrder.findUnique({
        where: { id: orderId },
        include: {
          campaign: {
            include: {
              instagramAccount: { select: { id: true, username: true } },
            },
          },
        },
      });

      if (!order) {
        throw Errors.notFound('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
      }

      // Atomic transition prevents duplicate approval or double activation
      const claimed = await tx.paymentOrder.updateMany({
        where: {
          id: orderId,
          status: PaymentStatus.AWAITING_VERIFICATION,
        },
        data: {
          status: PaymentStatus.PAID,
          reviewedByAdminId: req.auth!.userId,
          reviewedAt: now,
          reviewReason: reason,
        },
      });

      if (claimed.count === 0) {
        throw Errors.conflict(
          `Payment order cannot be approved from ${order.status} state`,
          'INVALID_PAYMENT_STATE'
        );
      }

      const endsAt = new Date(
        now.getTime() + order.campaign.durationHours * 60 * 60 * 1000
      );

      const activatedCampaign = await tx.campaign.update({
        where: { id: order.campaignId },
        data: {
          status: CampaignStatus.ACTIVE,
          startsAt: now,
          endsAt,
          activatedAt: now,
        },
        select: { id: true, status: true, startsAt: true, endsAt: true },
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PAYMENT_APPROVED',
          targetType: 'PaymentOrder',
          targetId: orderId,
          reason,
          metadata: {
            orderCode: order.orderCode,
            utrReference: order.utrReference,
            expectedAmountMinor: order.expectedAmountMinor,
            campaignId: order.campaignId,
          },
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      await createNotification(
        {
          userId: order.userId,
          category: NotificationCategory.PAYMENT,
          title: 'Payment verified & campaign active',
          body: `Order ${order.orderCode} has been verified. Your campaign for @${order.campaign.instagramAccount.username} is now live in Discover.`,
          metadata: {
            orderId: order.id,
            campaignId: order.campaignId,
          },
        },
        tx
      );

      return {
        orderId: order.id,
        orderCode: order.orderCode,
        paymentStatus: PaymentStatus.PAID,
        campaign: activatedCampaign,
        instagramAccountId: order.campaign.instagramAccountId,
      };
    });

    calculateInstagramScore(result.instagramAccountId, true).catch(() => {});

    res.json({
      ok: true,
      data: {
        orderId: result.orderId,
        orderCode: result.orderCode,
        paymentStatus: result.paymentStatus,
        campaign: result.campaign,
      },
    });
  })
);

// POST /api/v1/admin/payments/:id/reject
adminRouter.post(
  '/payments/:id/reject',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.PAYMENT_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const orderId = uuidSchema.parse(String(req.params.id));
    const { reason } = paymentReviewSchema.parse(req.body);
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.paymentOrder.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          orderCode: true,
          userId: true,
          campaignId: true,
          status: true,
          utrReference: true,
        },
      });

      if (!order) {
        throw Errors.notFound('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
      }

      const claimed = await tx.paymentOrder.updateMany({
        where: {
          id: orderId,
          status: {
            in: [PaymentStatus.PENDING, PaymentStatus.AWAITING_VERIFICATION],
          },
        },
        data: {
          status: PaymentStatus.REJECTED,
          reviewedByAdminId: req.auth!.userId,
          reviewedAt: now,
          reviewReason: reason,
        },
      });

      if (claimed.count === 0) {
        throw Errors.conflict(
          `Payment order cannot be rejected from ${order.status} state`,
          'INVALID_PAYMENT_STATE'
        );
      }

      await tx.campaign.update({
        where: { id: order.campaignId },
        data: {
          status: CampaignStatus.REJECTED,
          rejectionReason: reason,
        },
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PAYMENT_REJECTED',
          targetType: 'PaymentOrder',
          targetId: orderId,
          reason,
          metadata: {
            orderCode: order.orderCode,
            utrReference: order.utrReference,
            campaignId: order.campaignId,
          },
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      await createNotification(
        {
          userId: order.userId,
          category: NotificationCategory.PAYMENT,
          title: 'Payment verification rejected',
          body: `Order ${order.orderCode} could not be verified: ${reason}`,
          metadata: { orderId: order.id, campaignId: order.campaignId },
        },
        tx
      );

      return {
        orderId: order.id,
        orderCode: order.orderCode,
        paymentStatus: PaymentStatus.REJECTED,
        campaignStatus: CampaignStatus.REJECTED,
      };
    });

    res.json({ ok: true, data: result });
  })
);

// POST /api/v1/admin/payments/:id/refund
adminRouter.post(
  '/payments/:id/refund',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.PAYMENT_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const orderId = uuidSchema.parse(String(req.params.id));
    const { reason } = paymentReviewSchema.parse(req.body);
    const now = new Date();

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.paymentOrder.findUnique({
        where: { id: orderId },
        select: { id: true, orderCode: true, userId: true, campaignId: true, status: true },
      });

      if (!order) {
        throw Errors.notFound('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
      }

      const claimed = await tx.paymentOrder.updateMany({
        where: { id: orderId, status: PaymentStatus.PAID },
        data: {
          status: PaymentStatus.REFUNDED,
          reviewedByAdminId: req.auth!.userId,
          reviewedAt: now,
          reviewReason: reason,
        },
      });

      if (claimed.count === 0) {
        throw Errors.conflict(
          'Only PAID orders can be marked as refunded',
          'INVALID_PAYMENT_STATE'
        );
      }

      await tx.campaign.updateMany({
        where: {
          id: order.campaignId,
          status: { in: [CampaignStatus.ACTIVE, CampaignStatus.PAUSED] },
        },
        data: {
          status: CampaignStatus.CANCELLED,
          rejectionReason: `Refunded: ${reason}`,
          completedAt: now,
        },
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PAYMENT_REFUNDED',
          targetType: 'PaymentOrder',
          targetId: orderId,
          reason,
          metadata: { orderCode: order.orderCode, campaignId: order.campaignId },
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      await createNotification(
        {
          userId: order.userId,
          category: NotificationCategory.PAYMENT,
          title: 'Payment refunded',
          body: `Order ${order.orderCode} has been recorded as refunded.`,
          metadata: { orderId: order.id },
        },
        tx
      );

      return { orderId: order.id, status: PaymentStatus.REFUNDED };
    });

    res.json({ ok: true, data: result });
  })
);

// =========================================================
// 5. CAMPAIGN & PACKAGE MANAGEMENT (SUPER_ADMIN, CAMPAIGN_ADMIN)
// =========================================================

const listAdminCampaignsQuerySchema = paginationSchema.extend({
  status: z.nativeEnum(CampaignStatus).optional(),
});

adminRouter.get(
  '/campaigns',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.CAMPAIGN_ADMIN),
  asyncHandler(async (req, res) => {
    const query = listAdminCampaignsQuerySchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const whereClause: Prisma.CampaignWhereInput = {
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.campaign.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          user: { select: { id: true, email: true, displayName: true } },
          instagramAccount: { select: { id: true, username: true } },
          package: { select: { id: true, name: true } },
          paymentOrder: {
            select: { id: true, orderCode: true, status: true },
          },
        },
      }),
      prisma.campaign.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      },
    });
  })
);

const campaignActionSchema = z.object({
  action: z.enum(['PAUSE', 'RESUME', 'REJECT', 'CANCEL']),
  reason: z.string().trim().min(5).max(300),
});

adminRouter.post(
  '/campaigns/:id/action',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.CAMPAIGN_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const campaignId = uuidSchema.parse(String(req.params.id));
    const { action, reason } = campaignActionSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.findUnique({
        where: { id: campaignId },
        include: {
          instagramAccount: { select: { id: true, username: true } },
        },
      });

      if (!campaign) {
        throw Errors.notFound('Campaign not found', 'CAMPAIGN_NOT_FOUND');
      }

      let nextStatus: CampaignStatus;
      if (action === 'PAUSE') {
        if (campaign.status !== CampaignStatus.ACTIVE) {
          throw Errors.conflict('Only ACTIVE campaigns can be paused');
        }
        nextStatus = CampaignStatus.PAUSED;
      } else if (action === 'RESUME') {
        if (campaign.status !== CampaignStatus.PAUSED) {
          throw Errors.conflict('Only PAUSED campaigns can be resumed');
        }
        nextStatus = CampaignStatus.ACTIVE;
      } else if (action === 'REJECT') {
        if (
          campaign.status === CampaignStatus.COMPLETED ||
          campaign.status === CampaignStatus.EXPIRED
        ) {
          throw Errors.conflict('Completed or expired campaigns cannot be rejected');
        }
        nextStatus = CampaignStatus.REJECTED;
      } else {
        if (
          campaign.status === CampaignStatus.COMPLETED ||
          campaign.status === CampaignStatus.EXPIRED
        ) {
          throw Errors.conflict('Completed or expired campaigns cannot be cancelled');
        }
        nextStatus = CampaignStatus.CANCELLED;
      }

      const saved = await tx.campaign.update({
        where: { id: campaignId },
        data: {
          status: nextStatus,
          ...(action === 'REJECT' || action === 'CANCEL'
            ? { rejectionReason: reason, completedAt: new Date() }
            : {}),
        },
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: `CAMPAIGN_${action}`,
          targetType: 'Campaign',
          targetId: campaignId,
          reason,
          metadata: { previousStatus: campaign.status, nextStatus },
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      await createNotification(
        {
          userId: campaign.userId,
          category: NotificationCategory.CAMPAIGN,
          title: `Campaign ${nextStatus.toLowerCase()}`,
          body: `Your campaign for @${campaign.instagramAccount.username} was updated to ${nextStatus.toLowerCase()}: ${reason}`,
          metadata: { campaignId },
        },
        tx
      );

      return saved;
    });

    calculateInstagramScore(updated.instagramAccountId, true).catch(() => {});

    res.json({ ok: true, data: { campaign: updated } });
  })
);

// Packages CRUD
const packageInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).nullable().optional(),
  priceMinor: z.number().int().min(0),
  currency: z.string().trim().length(3).toUpperCase().default('INR'),
  pointsCost: z.number().int().min(1).nullable().optional(),
  durationHours: z.number().int().min(1).max(2160),
  impressionAllowance: z.number().int().min(10).max(5_000_000),
  isActive: z.boolean().default(true),
  displayOrder: z.number().int().min(0).default(0),
});

adminRouter.get(
  '/packages',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.CAMPAIGN_ADMIN),
  asyncHandler(async (_req, res) => {
    const packages = await prisma.promotionalPackage.findMany({
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
    });
    res.json({ ok: true, data: { packages } });
  })
);

adminRouter.post(
  '/packages',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.CAMPAIGN_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const body = packageInputSchema.parse(req.body);

    const pkg = await prisma.$transaction(async (tx) => {
      const created = await tx.promotionalPackage.create({
        data: {
          name: body.name,
          description: body.description ?? null,
          priceMinor: body.priceMinor,
          currency: body.currency,
          pointsCost: body.pointsCost ?? null,
          durationHours: body.durationHours,
          impressionAllowance: body.impressionAllowance,
          isActive: body.isActive,
          displayOrder: body.displayOrder,
        },
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PACKAGE_CREATED',
          targetType: 'PromotionalPackage',
          targetId: created.id,
          metadata: { name: created.name, priceMinor: created.priceMinor },
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      return created;
    });

    res.status(201).json({ ok: true, data: { package: pkg } });
  })
);

adminRouter.patch(
  '/packages/:id',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.CAMPAIGN_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const pkgId = uuidSchema.parse(String(req.params.id));
    const body = packageInputSchema.partial().parse(req.body);

    const pkg = await prisma.$transaction(async (tx) => {
      const updated = await tx.promotionalPackage.update({
        where: { id: pkgId },
        data: body,
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PACKAGE_UPDATED',
          targetType: 'PromotionalPackage',
          targetId: pkgId,
          metadata: body as Prisma.InputJsonValue,
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      return updated;
    });

    res.json({ ok: true, data: { package: pkg } });
  })
);

// =========================================================
// 6. WALLET ADJUSTMENTS & REWARD RULES (SUPER_ADMIN)
// =========================================================

const walletAdjustSchema = z.object({
  userId: z.string().uuid(),
  deltaPoints: z
    .number()
    .int()
    .refine((n) => n !== 0, 'deltaPoints must be non-zero'),
  reason: z.string().trim().min(5).max(300),
  idempotencyKey: z.string().trim().min(8).max(100),
});

adminRouter.post(
  '/wallet/adjust',
  requireRoles(UserRole.SUPER_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const body = walletAdjustSchema.parse(req.body);
    const result = await adminAdjustWallet({
      targetUserId: body.userId,
      deltaPoints: body.deltaPoints,
      reason: body.reason,
      idempotencyKey: `adm_adj:${body.idempotencyKey}`,
      adminUserId: req.auth!.userId,
      adminRole: req.auth!.role,
      ipAddress: req.auth!.ipAddress,
    });

    res.json({ ok: true, data: result });
  })
);

const rewardRuleUpsertSchema = z.object({
  key: z.string().trim().min(3).max(60).toUpperCase(),
  name: z.string().trim().min(3).max(100),
  description: z.string().trim().max(300).optional(),
  pointsAmount: z.number().int().min(0).max(10_000),
  dailyCap: z.number().int().min(0).max(100_000),
  cooldownSeconds: z.number().int().min(0).max(86_400),
  isActive: z.boolean(),
});

adminRouter.get(
  '/reward-rules',
  requireRoles(UserRole.SUPER_ADMIN),
  asyncHandler(async (_req, res) => {
    const rules = await prisma.rewardRule.findMany({ orderBy: { key: 'asc' } });
    res.json({ ok: true, data: { rules } });
  })
);

adminRouter.put(
  '/reward-rules',
  requireRoles(UserRole.SUPER_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const body = rewardRuleUpsertSchema.parse(req.body);

    const rule = await prisma.$transaction(async (tx) => {
      const saved = await tx.rewardRule.upsert({
        where: { key: body.key },
        update: {
          name: body.name,
          description: body.description ?? null,
          pointsAmount: body.pointsAmount,
          dailyCap: body.dailyCap,
          cooldownSeconds: body.cooldownSeconds,
          isActive: body.isActive,
        },
        create: {
          key: body.key,
          name: body.name,
          description: body.description ?? null,
          pointsAmount: body.pointsAmount,
          dailyCap: body.dailyCap,
          cooldownSeconds: body.cooldownSeconds,
          isActive: body.isActive,
        },
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'REWARD_RULE_UPSERTED',
          targetType: 'RewardRule',
          targetId: saved.key,
          metadata: body as Prisma.InputJsonValue,
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      return saved;
    });

    res.json({ ok: true, data: { rule } });
  })
);

// =========================================================
// 7. RANKING & REFERRALS MANAGEMENT
// =========================================================

const rankingWeightsSchema = z.object({
  campaignActivity: z.number().min(0).max(1),
  genuineVisits: z.number().min(0).max(1),
  viewerInterest: z.number().min(0).max(1),
  profileCompleteness: z.number().min(0).max(1),
  recentActivity: z.number().min(0).max(1),
  qualityCompliance: z.number().min(0).max(1),
  reason: z.string().trim().min(5).max(300),
});

adminRouter.get(
  '/ranking/weights',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.CAMPAIGN_ADMIN),
  asyncHandler(async (_req, res) => {
    const weights = await getRankingWeights();
    res.json({ ok: true, data: { weights } });
  })
);

adminRouter.put(
  '/ranking/weights',
  requireRoles(UserRole.SUPER_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const { reason, ...weights } = rankingWeightsSchema.parse(req.body);
    await setSystemSetting({
      key: 'ranking_weights',
      value: weights,
      description: 'MESSURGE Score ranking weights',
      adminUserId: req.auth!.userId,
      adminRole: req.auth!.role,
      reason,
      ipAddress: req.auth!.ipAddress,
    });
    res.json({ ok: true, data: { weights } });
  })
);

adminRouter.post(
  '/ranking/recalculate',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.CAMPAIGN_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const updatedCount = await recalculateEligibleScores(250);
    await recordAuditLog({
      actorUserId: req.auth!.userId,
      actorRole: req.auth!.role,
      action: 'RANKING_RECALCULATED',
      targetType: 'RankingEngine',
      targetId: 'batch',
      metadata: { updatedCount },
      ipAddress: req.auth!.ipAddress,
    });
    res.json({ ok: true, data: { updatedCount } });
  })
);

const listReferralsAdminSchema = paginationSchema.extend({
  status: z.nativeEnum(ReferralStatus).optional(),
});

adminRouter.get(
  '/referrals',
  requireRoles(UserRole.SUPER_ADMIN),
  asyncHandler(async (req, res) => {
    const query = listReferralsAdminSchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const whereClause = query.status ? { status: query.status } : {};

    const [items, total] = await Promise.all([
      prisma.referral.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          referrer: { select: { id: true, email: true, displayName: true } },
          referred: {
            select: {
              id: true,
              email: true,
              displayName: true,
              emailVerified: true,
            },
          },
        },
      }),
      prisma.referral.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      },
    });
  })
);

adminRouter.post(
  '/referrals/:id/evaluate',
  requireRoles(UserRole.SUPER_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const referralId = uuidSchema.parse(String(req.params.id));
    const outcome = await evaluateAndRewardReferral(referralId);
    res.json({ ok: true, data: outcome });
  })
);

// =========================================================
// 8. SUPPORT MANAGEMENT (SUPER_ADMIN, SUPPORT_ADMIN)
// =========================================================

const listSupportAdminSchema = paginationSchema.extend({
  status: z.nativeEnum(SupportTicketStatus).optional(),
});

adminRouter.get(
  '/support/tickets',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.SUPPORT_ADMIN),
  asyncHandler(async (req, res) => {
    const query = listSupportAdminSchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const whereClause = query.status ? { status: query.status } : {};

    const [items, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where: whereClause,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          user: { select: { id: true, email: true, displayName: true } },
          assignedAdmin: { select: { id: true, displayName: true } },
          _count: { select: { messages: true } },
        },
      }),
      prisma.supportTicket.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      },
    });
  })
);

adminRouter.get(
  '/support/tickets/:id',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.SUPPORT_ADMIN),
  asyncHandler(async (req, res) => {
    const ticketId = uuidSchema.parse(String(req.params.id));

    const ticket = await prisma.supportTicket.findUnique({
      where: { id: ticketId },
      include: {
        user: { select: { id: true, email: true, displayName: true, status: true } },
        assignedAdmin: { select: { id: true, displayName: true } },
        messages: {
          orderBy: { createdAt: 'asc' },
          include: {
            sender: { select: { id: true, displayName: true, role: true } },
          },
        },
      },
    });

    if (!ticket) {
      throw Errors.notFound('Support ticket not found', 'TICKET_NOT_FOUND');
    }

    res.json({ ok: true, data: { ticket } });
  })
);

const supportReplySchema = z.object({
  body: z.string().trim().min(2).max(2000),
  status: z.nativeEnum(SupportTicketStatus).optional(),
});

adminRouter.post(
  '/support/tickets/:id/reply',
  requireRoles(UserRole.SUPER_ADMIN, UserRole.SUPPORT_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const ticketId = uuidSchema.parse(String(req.params.id));
    const { body, status } = supportReplySchema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const ticket = await tx.supportTicket.findUnique({
        where: { id: ticketId },
        select: { id: true, userId: true, subject: true },
      });

      if (!ticket) {
        throw Errors.notFound('Support ticket not found', 'TICKET_NOT_FOUND');
      }

      const nextStatus = status ?? SupportTicketStatus.WAITING_FOR_USER;

      const message = await tx.supportMessage.create({
        data: {
          ticketId,
          senderUserId: req.auth!.userId,
          isStaffReply: true,
          body,
        },
      });

      await tx.supportTicket.update({
        where: { id: ticketId },
        data: {
          status: nextStatus,
          assignedAdminId: req.auth!.userId,
        },
      });

      await recordAuditLog(
        {
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'SUPPORT_TICKET_REPLIED',
          targetType: 'SupportTicket',
          targetId: ticketId,
          metadata: { status: nextStatus },
          ipAddress: req.auth!.ipAddress,
        },
        tx
      );

      await createNotification(
        {
          userId: ticket.userId,
          category: NotificationCategory.SUPPORT,
          title: 'Support response received',
          body: `Staff replied to your ticket "${ticket.subject}".`,
          metadata: { ticketId },
        },
        tx
      );

      return { message, status: nextStatus };
    });

    res.status(201).json({ ok: true, data: result });
  })
);

// =========================================================
// 9. AUDIT LOGS & SYSTEM SETTINGS (SUPER_ADMIN)
// =========================================================

adminRouter.get(
  '/audit-logs',
  requireRoles(UserRole.SUPER_ADMIN),
  asyncHandler(async (req, res) => {
    const query = paginationSchema.parse(req.query);
    const skip = (query.page - 1) * query.limit;

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          actor: { select: { id: true, email: true, displayName: true } },
        },
      }),
      prisma.auditLog.count(),
    ]);

    res.json({
      ok: true,
      data: {
        items,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      },
    });
  })
);

adminRouter.get(
  '/settings',
  requireRoles(UserRole.SUPER_ADMIN),
  asyncHandler(async (_req, res) => {
    const settings = await prisma.systemSetting.findMany({
      orderBy: { key: 'asc' },
    });
    res.json({ ok: true, data: { settings } });
  })
);

const upsertSettingSchema = z.object({
  key: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9_]+$/, 'Setting key must use lowercase letters, digits, or _'),
  value: z.unknown(),
  description: z.string().trim().max(250).optional(),
  reason: z.string().trim().min(5).max(300),
});

adminRouter.put(
  '/settings',
  requireRoles(UserRole.SUPER_ADMIN),
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const body = upsertSettingSchema.parse(req.body);

    await setSystemSetting({
      key: body.key,
      value: body.value as Prisma.InputJsonValue,
      description: body.description,
      adminUserId: req.auth!.userId,
      adminRole: req.auth!.role,
      reason: body.reason,
      ipAddress: req.auth!.ipAddress,
    });

    res.json({ ok: true, data: { key: body.key, updated: true } });
  })
);
