import crypto from 'crypto';
import { Router } from 'express';
import {
  CampaignFundingSource,
  CampaignStatus,
  InstagramAccountStatus,
  NotificationCategory,
  PaymentStatus,
  WalletTransactionType,
  type Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { requireAuth } from '../../middleware/auth';
import { writeActionLimiter } from '../../middleware/rateLimit';
import { getSystemSetting } from '../../utils/audit';
import { generatePaymentOrderCode } from '../../utils/crypto';
import { asyncHandler, Errors } from '../../utils/errors';
import { calculateInstagramScore } from '../discover/ranking.service';
import { createNotification } from '../notifications/notification.service';
import { debitWalletTx } from '../wallet/wallet.service';

export const campaignsRouter = Router();

campaignsRouter.use(requireAuth);

const listCampaignsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.nativeEnum(CampaignStatus).optional(),
});

const createCampaignSchema = z.object({
  instagramAccountId: z.string().uuid(),
  packageId: z.string().uuid(),
  fundingSource: z.nativeEnum(CampaignFundingSource),
  paymentMethod: z.string().trim().min(2).max(40).default('MANUAL_UPI'),
  idempotencyKey: z.string().trim().min(8).max(100).optional(),
});

interface ManualPaymentInstructions {
  method: string;
  payeeName: string;
  upiId: string;
  instructions: string;
}

const DEFAULT_PAYMENT_INSTRUCTIONS: ManualPaymentInstructions = {
  method: 'MANUAL_UPI',
  payeeName: 'MESSURGE Merchant (Configure in Admin Settings)',
  upiId: 'configure-in-admin-settings@upi',
  instructions:
    'Complete payment for the exact order amount, then submit your UTR reference. Campaigns activate only after independent payment verification.',
};

async function createUniqueOrderCode(
  tx: Prisma.TransactionClient
): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const code = generatePaymentOrderCode();
    const existing = await tx.paymentOrder.findUnique({
      where: { orderCode: code },
      select: { id: true },
    });
    if (!existing) return code;
  }
  return `ORD-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

function serializeCampaign(campaign: {
  id: string;
  instagramAccountId: string;
  packageId: string | null;
  fundingSource: CampaignFundingSource;
  status: CampaignStatus;
  impressionAllowance: number;
  impressionsDelivered: number;
  uniqueVisits: number;
  linkOpens: number;
  pointsSpent: number;
  durationHours: number;
  startsAt: Date | null;
  endsAt: Date | null;
  activatedAt: Date | null;
  completedAt: Date | null;
  rejectionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  instagramAccount?: {
    id: string;
    username: string;
    displayName: string | null;
    profileImageUrl: string | null;
    verifiedFollowerCount: number | null;
    followerSyncedAt: Date | null;
  };
  package?: {
    id: string;
    name: string;
    priceMinor: number;
    currency: string;
    pointsCost: number | null;
  } | null;
  paymentOrder?: {
    id: string;
    orderCode: string;
    expectedAmountMinor: number;
    currency: string;
    paymentMethod: string;
    status: PaymentStatus;
    utrReference: string | null;
    submittedAt: Date | null;
    reviewedAt: Date | null;
    reviewReason: string | null;
  } | null;
}) {
  const remainingImpressions = Math.max(
    0,
    campaign.impressionAllowance - campaign.impressionsDelivered
  );
  const deliveryProgressPercent =
    campaign.impressionAllowance > 0
      ? Number(
          Math.min(
            100,
            (campaign.impressionsDelivered / campaign.impressionAllowance) * 100
          ).toFixed(1)
        )
      : 0;

  return {
    id: campaign.id,
    instagramAccountId: campaign.instagramAccountId,
    packageId: campaign.packageId,
    fundingSource: campaign.fundingSource,
    status: campaign.status,
    durationHours: campaign.durationHours,
    pointsSpent: campaign.pointsSpent,
    startsAt: campaign.startsAt,
    endsAt: campaign.endsAt,
    activatedAt: campaign.activatedAt,
    completedAt: campaign.completedAt,
    rejectionReason: campaign.rejectionReason,
    createdAt: campaign.createdAt,
    updatedAt: campaign.updatedAt,
    // Strictly MESSURGE in-app campaign metrics (never claimed as Instagram followers)
    analytics: {
      impressionAllowance: campaign.impressionAllowance,
      impressionsDelivered: campaign.impressionsDelivered,
      remainingImpressions,
      deliveryProgressPercent,
      uniqueVisits: campaign.uniqueVisits,
      linkOpens: campaign.linkOpens,
      disclaimer:
        'Metrics reflect exposure inside MESSURGE only. Impressions, visits, and link opens do not guarantee Instagram followers.',
    },
    ...(campaign.instagramAccount
      ? {
          instagramAccount: {
            id: campaign.instagramAccount.id,
            username: campaign.instagramAccount.username,
            displayName: campaign.instagramAccount.displayName,
            profileImageUrl: campaign.instagramAccount.profileImageUrl,
            instagramFollowers: {
              verifiedCount: campaign.instagramAccount.verifiedFollowerCount,
              displayLabel:
                campaign.instagramAccount.verifiedFollowerCount !== null
                  ? String(campaign.instagramAccount.verifiedFollowerCount)
                  : 'Not verified',
              lastSyncedAt: campaign.instagramAccount.followerSyncedAt,
            },
          },
        }
      : {}),
    ...(campaign.package !== undefined ? { package: campaign.package } : {}),
    ...(campaign.paymentOrder !== undefined
      ? { paymentOrder: campaign.paymentOrder }
      : {}),
  };
}

// GET /api/v1/campaigns/packages
campaignsRouter.get(
  '/packages',
  asyncHandler(async (_req, res) => {
    const packages = await prisma.promotionalPackage.findMany({
      where: { isActive: true },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        name: true,
        description: true,
        priceMinor: true,
        currency: true,
        pointsCost: true,
        durationHours: true,
        impressionAllowance: true,
        eligibilityRules: true,
        displayOrder: true,
      },
    });

    res.json({
      ok: true,
      data: {
        packages: packages.map((pkg) => ({
          ...pkg,
          supportsPoints: pkg.pointsCost !== null && pkg.pointsCost > 0,
          supportsPayment: pkg.priceMinor > 0,
        })),
      },
    });
  })
);

// GET /api/v1/campaigns
campaignsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listCampaignsQuerySchema.parse(req.query);
    const userId = req.auth!.userId;
    const now = new Date();

    // Auto-expire any of the user's elapsed active campaigns
    await prisma.campaign.updateMany({
      where: {
        userId,
        status: CampaignStatus.ACTIVE,
        endsAt: { lte: now },
      },
      data: {
        status: CampaignStatus.EXPIRED,
        completedAt: now,
      },
    });

    const whereClause = {
      userId,
      ...(query.status ? { status: query.status } : {}),
    };

    const skip = (query.page - 1) * query.limit;

    const [items, total] = await Promise.all([
      prisma.campaign.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          instagramAccount: {
            select: {
              id: true,
              username: true,
              displayName: true,
              profileImageUrl: true,
              verifiedFollowerCount: true,
              followerSyncedAt: true,
            },
          },
          package: {
            select: {
              id: true,
              name: true,
              priceMinor: true,
              currency: true,
              pointsCost: true,
            },
          },
          paymentOrder: {
            select: {
              id: true,
              orderCode: true,
              expectedAmountMinor: true,
              currency: true,
              paymentMethod: true,
              status: true,
              utrReference: true,
              submittedAt: true,
              reviewedAt: true,
              reviewReason: true,
            },
          },
        },
      }),
      prisma.campaign.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items: items.map(serializeCampaign),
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

// POST /api/v1/campaigns
campaignsRouter.post(
  '/',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const body = createCampaignSchema.parse(req.body);
    const userId = req.auth!.userId;

    const [igAccount, pkg] = await Promise.all([
      prisma.instagramAccount.findFirst({
        where: {
          id: body.instagramAccountId,
          userId,
          status: InstagramAccountStatus.ACTIVE,
        },
      }),
      prisma.promotionalPackage.findFirst({
        where: {
          id: body.packageId,
          isActive: true,
        },
      }),
    ]);

    if (!igAccount) {
      throw Errors.notFound(
        'Linked active Instagram profile not found',
        'INSTAGRAM_NOT_FOUND'
      );
    }

    if (!igAccount.isVerified || !igAccount.isOptedIn) {
      throw Errors.badRequest(
        'Instagram profile must be ownership-verified and opted into Discover before creating a campaign',
        'PROFILE_NOT_ELIGIBLE'
      );
    }

    if (!pkg) {
      throw Errors.notFound(
        'Selected promotional package is unavailable',
        'PACKAGE_NOT_FOUND'
      );
    }

    // Prevent stacking multiple simultaneous active/pending campaigns on the same profile
    const existingOpenCampaign = await prisma.campaign.findFirst({
      where: {
        instagramAccountId: igAccount.id,
        status: {
          in: [
            CampaignStatus.PENDING,
            CampaignStatus.AWAITING_VERIFICATION,
            CampaignStatus.ACTIVE,
            CampaignStatus.PAUSED,
          ],
        },
      },
      select: { id: true, status: true },
    });

    if (existingOpenCampaign) {
      throw Errors.conflict(
        'This Instagram profile already has an active or pending campaign',
        'CAMPAIGN_ALREADY_EXISTS'
      );
    }

    // Flow A: Points-funded campaign (deduct from shared wallet & activate immediately)
    if (body.fundingSource === CampaignFundingSource.POINTS) {
      if (pkg.pointsCost === null || pkg.pointsCost <= 0) {
        throw Errors.badRequest(
          'This promotional package cannot be funded with MESSURGE points',
          'POINTS_FUNDING_UNSUPPORTED'
        );
      }

      const now = new Date();
      const endsAt = new Date(
        now.getTime() + pkg.durationHours * 60 * 60 * 1000
      );
      const campaignId = crypto.randomUUID();
      const walletKey = body.idempotencyKey
        ? `camp_pts:${userId}:${body.idempotencyKey}`
        : `camp_pts:${campaignId}`;

      const result = await prisma.$transaction(async (tx) => {
        const debit = await debitWalletTx(tx, {
          userId,
          amount: pkg.pointsCost!,
          type: WalletTransactionType.CAMPAIGN_SPEND,
          idempotencyKey: walletKey,
          description: `Campaign (${pkg.name}) for @${igAccount.username}`,
          referenceType: 'CAMPAIGN',
          referenceId: campaignId,
          notify: true,
        });

        // If client retried with same idempotencyKey, return existing campaign
        if (debit.duplicate && debit.transaction.referenceId) {
          const existingCamp = await tx.campaign.findFirst({
            where: { id: debit.transaction.referenceId, userId },
            include: {
              instagramAccount: {
                select: {
                  id: true,
                  username: true,
                  displayName: true,
                  profileImageUrl: true,
                  verifiedFollowerCount: true,
                  followerSyncedAt: true,
                },
              },
              package: {
                select: {
                  id: true,
                  name: true,
                  priceMinor: true,
                  currency: true,
                  pointsCost: true,
                },
              },
            },
          });
          if (existingCamp) {
            return {
              campaign: existingCamp,
              walletBalance: debit.balance,
              duplicate: true,
            };
          }
        }

        const campaign = await tx.campaign.create({
          data: {
            id: campaignId,
            userId,
            instagramAccountId: igAccount.id,
            packageId: pkg.id,
            fundingSource: CampaignFundingSource.POINTS,
            status: CampaignStatus.ACTIVE,
            impressionAllowance: pkg.impressionAllowance,
            durationHours: pkg.durationHours,
            pointsSpent: pkg.pointsCost!,
            startsAt: now,
            endsAt,
            activatedAt: now,
          },
          include: {
            instagramAccount: {
              select: {
                id: true,
                username: true,
                displayName: true,
                profileImageUrl: true,
                verifiedFollowerCount: true,
                followerSyncedAt: true,
              },
            },
            package: {
              select: {
                id: true,
                name: true,
                priceMinor: true,
                currency: true,
                pointsCost: true,
              },
            },
          },
        });

        await createNotification(
          {
            userId,
            category: NotificationCategory.CAMPAIGN,
            title: 'Campaign activated',
            body: `Your ${pkg.name} campaign for @${igAccount.username} is now active in Discover.`,
            metadata: { campaignId: campaign.id },
          },
          tx
        );

        return {
          campaign,
          walletBalance: debit.balance,
          duplicate: false,
        };
      });

      // Update profile MESSURGE Score in background to reflect active campaign eligibility
      calculateInstagramScore(igAccount.id, true).catch((err) =>
        console.warn('[campaigns] Score refresh error:', err)
      );

      res.status(result.duplicate ? 200 : 201).json({
        ok: true,
        data: {
          campaign: serializeCampaign(result.campaign),
          walletBalance: result.walletBalance,
        },
      });
      return;
    }

    // Flow B: Paid campaign (creates PENDING campaign + PaymentOrder; never activates before admin verification)
    if (pkg.priceMinor <= 0) {
      throw Errors.badRequest(
        'This package is not configured for paid checkout',
        'PAYMENT_FUNDING_UNSUPPORTED'
      );
    }

    const paymentInstructions = await getSystemSetting<ManualPaymentInstructions>(
      'manual_payment_instructions',
      DEFAULT_PAYMENT_INSTRUCTIONS
    );

    const created = await prisma.$transaction(async (tx) => {
      const orderCode = await createUniqueOrderCode(tx);

      const campaign = await tx.campaign.create({
        data: {
          userId,
          instagramAccountId: igAccount.id,
          packageId: pkg.id,
          fundingSource: CampaignFundingSource.PAYMENT,
          status: CampaignStatus.PENDING,
          impressionAllowance: pkg.impressionAllowance,
          durationHours: pkg.durationHours,
          pointsSpent: 0,
        },
      });

      const paymentOrder = await tx.paymentOrder.create({
        data: {
          orderCode,
          userId,
          campaignId: campaign.id,
          packageId: pkg.id,
          expectedAmountMinor: pkg.priceMinor,
          currency: pkg.currency,
          paymentMethod: body.paymentMethod,
          status: PaymentStatus.CREATED,
        },
      });

      const fullCampaign = await tx.campaign.findUniqueOrThrow({
        where: { id: campaign.id },
        include: {
          instagramAccount: {
            select: {
              id: true,
              username: true,
              displayName: true,
              profileImageUrl: true,
              verifiedFollowerCount: true,
              followerSyncedAt: true,
            },
          },
          package: {
            select: {
              id: true,
              name: true,
              priceMinor: true,
              currency: true,
              pointsCost: true,
            },
          },
          paymentOrder: {
            select: {
              id: true,
              orderCode: true,
              expectedAmountMinor: true,
              currency: true,
              paymentMethod: true,
              status: true,
              utrReference: true,
              submittedAt: true,
              reviewedAt: true,
              reviewReason: true,
            },
          },
        },
      });

      return { campaign: fullCampaign, paymentOrder };
    });

    res.status(201).json({
      ok: true,
      data: {
        campaign: serializeCampaign(created.campaign),
        paymentInstructions,
      },
    });
  })
);

// GET /api/v1/campaigns/:id
campaignsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const userId = req.auth!.userId;

    const campaign = await prisma.campaign.findFirst({
      where: { id, userId },
      include: {
        instagramAccount: {
          select: {
            id: true,
            username: true,
            displayName: true,
            profileImageUrl: true,
            verifiedFollowerCount: true,
            followerSyncedAt: true,
          },
        },
        package: {
          select: {
            id: true,
            name: true,
            priceMinor: true,
            currency: true,
            pointsCost: true,
          },
        },
        paymentOrder: {
          select: {
            id: true,
            orderCode: true,
            expectedAmountMinor: true,
            currency: true,
            paymentMethod: true,
            status: true,
            utrReference: true,
            submittedAt: true,
            reviewedAt: true,
            reviewReason: true,
          },
        },
      },
    });

    if (!campaign) {
      throw Errors.notFound('Campaign not found', 'CAMPAIGN_NOT_FOUND');
    }

    // Expire on read if elapsed
    if (
      campaign.status === CampaignStatus.ACTIVE &&
      campaign.endsAt &&
      campaign.endsAt <= new Date()
    ) {
      const expired = await prisma.campaign.update({
        where: { id: campaign.id },
        data: { status: CampaignStatus.EXPIRED, completedAt: new Date() },
      });
      campaign.status = expired.status;
      campaign.completedAt = expired.completedAt;
    }

    res.json({
      ok: true,
      data: { campaign: serializeCampaign(campaign) },
    });
  })
);

// POST /api/v1/campaigns/:id/cancel
campaignsRouter.post(
  '/:id/cancel',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const userId = req.auth!.userId;

    const campaign = await prisma.campaign.findFirst({
      where: { id, userId },
      include: { paymentOrder: true },
    });

    if (!campaign) {
      throw Errors.notFound('Campaign not found', 'CAMPAIGN_NOT_FOUND');
    }

    const cancellableStates: CampaignStatus[] = [
      CampaignStatus.CREATED,
      CampaignStatus.PENDING,
      CampaignStatus.AWAITING_VERIFICATION,
    ];

    if (!cancellableStates.includes(campaign.status)) {
      throw Errors.conflict(
        'Only unpaid or pending campaigns can be cancelled directly. Contact Support for active campaign assistance.',
        'CAMPAIGN_NOT_CANCELLABLE'
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.campaign.update({
        where: { id: campaign.id },
        data: {
          status: CampaignStatus.CANCELLED,
          rejectionReason: 'Cancelled by user',
        },
      });

      if (
        campaign.paymentOrder &&
        campaign.paymentOrder.status !== PaymentStatus.PAID &&
        campaign.paymentOrder.status !== PaymentStatus.REFUNDED
      ) {
        await tx.paymentOrder.update({
          where: { id: campaign.paymentOrder.id },
          data: {
            status: PaymentStatus.FAILED,
            reviewReason: 'Cancelled by user before verification',
          },
        });
      }

      return saved;
    });

    res.json({
      ok: true,
      data: {
        id: updated.id,
        status: updated.status,
      },
    });
  })
);
