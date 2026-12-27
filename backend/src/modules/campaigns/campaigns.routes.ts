import { paramStr } from '../../utils/params.js';
import {
  CampaignStatus,
  FundingSource,
  InstagramAccountStatus,
  InstagramVerificationStatus,
  WalletTransactionType,
} from '@prisma/client';
import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { activateCampaignInTx, processCampaignLifecycle } from '../../services/campaignScheduler.js';
import { debitWallet } from '../../services/walletService.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

const router = Router();

const createPointsCampaignSchema = z.object({
  instagramAccountId: z.string().uuid(),
  packageId: z.string().uuid(),
  name: z.string().min(2).max(100).optional(),
  targetCategories: z.array(z.string().max(50)).max(5).optional(),
  targetRegions: z.array(z.string().max(60)).max(5).optional(),
  idempotencyKey: z.string().min(8).max(128),
});

router.get('/', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    await processCampaignLifecycle();
    const userId = req.authUser!.userId;
    const instagramAccountId = req.query.instagramAccountId?.toString();

    const campaigns = await withSystemRls((tx) =>
      tx.campaign.findMany({
        where: {
          userId,
          ...(instagramAccountId ? { instagramAccountId } : {}),
        },
        include: {
          instagramAccount: {
            select: {
              id: true,
              username: true,
              displayName: true,
              profileImageUrl: true,
              followersVerified: true,
              followersCount: true,
              followersLastSyncedAt: true,
            },
          },
          package: true,
          payment: {
            select: {
              id: true,
              orderCode: true,
              status: true,
              paymentMethod: true,
              amountPaise: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    );

    const now = Date.now();
    return res.json({
      success: true,
      data: campaigns.map((c) => {
        const remainingMs = c.expiresAt ? Math.max(0, c.expiresAt.getTime() - now) : 0;
        const costPerVisit =
          c.uniqueVisitsCount > 0 && c.pointsSpent > 0
            ? Math.round((c.pointsSpent / c.uniqueVisitsCount) * 100) / 100
            : null;
        return {
          ...c,
          remainingHours: Math.round((remainingMs / (1000 * 60 * 60)) * 10) / 10,
          metrics: {
            impressions: c.impressionsDelivered,
            maxImpressions: c.maxImpressions,
            uniqueVisits: c.uniqueVisitsCount,
            instagramLinkOpens: c.linkOpensCount,
            costPerVisitPoints: costPerVisit,
          },
        };
      }),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    await processCampaignLifecycle();
    const userId = req.authUser!.userId;
    const campaign = await withSystemRls((tx) =>
      tx.campaign.findFirst({
        where: { id: paramStr(req.params.id), userId },
        include: {
          instagramAccount: true,
          package: true,
          payment: true,
          events: { orderBy: { createdAt: 'desc' }, take: 30 },
        },
      }),
    );
    if (!campaign) throw new NotFoundError('Campaign not found');

    const now = Date.now();
    const remainingMs = campaign.expiresAt ? Math.max(0, campaign.expiresAt.getTime() - now) : 0;

    return res.json({
      success: true,
      data: {
        ...campaign,
        remainingHours: Math.round((remainingMs / (1000 * 60 * 60)) * 10) / 10,
        metrics: {
          impressions: campaign.impressionsDelivered,
          maxImpressions: campaign.maxImpressions,
          uniqueVisits: campaign.uniqueVisitsCount,
          instagramLinkOpens: campaign.linkOpensCount,
        },
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/create-with-points',
  requireUserAuth,
  validateBody(createPointsCampaignSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.authUser!.userId;

      const result = await withSystemRls(
        async (tx) => {
          // Idempotency check via wallet_transactions
          const existingDebit = await tx.walletTransaction.findUnique({
            where: { idempotencyKey: req.body.idempotencyKey },
          });
          if (existingDebit) {
            if (existingDebit.userId !== userId) {
              throw new ConflictError('Idempotency key belongs to another transaction');
            }
            const existingCampaign = existingDebit.campaignId
              ? await tx.campaign.findUnique({ where: { id: existingDebit.campaignId } })
              : null;
            const wallet = await tx.walletAccount.findUniqueOrThrow({ where: { userId } });
            return { campaign: existingCampaign, walletBalance: wallet.availableBalance, deduplicated: true };
          }

          // Strict ownership verification for selected Instagram profile
          const igAccount = await tx.instagramAccount.findFirst({
            where: { id: req.body.instagramAccountId, userId, deletedAt: null },
          });
          if (!igAccount) {
            throw new ForbiddenError('You can only promote Instagram profiles linked to your own account.');
          }
          if (igAccount.status !== InstagramAccountStatus.ACTIVE) {
            throw new BadRequestError('Selected Instagram profile is paused or suspended.');
          }
          if (igAccount.verificationStatus !== InstagramVerificationStatus.VERIFIED) {
            throw new BadRequestError(
              'Please verify ownership of your Instagram profile before launching a promotion campaign.',
              'INSTAGRAM_NOT_VERIFIED',
            );
          }

          const pkg = await tx.campaignPackage.findFirst({
            where: { id: req.body.packageId, isActive: true },
          });
          if (!pkg || !pkg.pointsCost || pkg.pointsCost <= 0) {
            throw new NotFoundError('Points-eligible promotion package not found');
          }

          // Ensure profile is opted into discovery so promotion works without unnecessary write contention
          if (!igAccount.optedInForDiscovery) {
            await tx.instagramAccount.update({
              where: { id: igAccount.id },
              data: { optedInForDiscovery: true },
            });
            await tx.discoveryProfile.updateMany({
              where: { instagramAccountId: igAccount.id },
              data: { optedIn: true, isEligible: true },
            });
          }

          const campaignId = uuidv4();
          const campaign = await tx.campaign.create({
            data: {
              id: campaignId,
              userId,
              instagramAccountId: igAccount.id,
              packageId: pkg.id,
              name: req.body.name?.trim() || `${pkg.name} • @${igAccount.username}`,
              status: CampaignStatus.PENDING,
              fundingSource: FundingSource.POINTS,
              pointsSpent: pkg.pointsCost,
              amountPaidPaise: 0,
              maxImpressions: pkg.maxImpressions,
              priorityWeight: pkg.priorityWeight,
              targetCategories: req.body.targetCategories ?? [],
              targetRegions: req.body.targetRegions ?? [],
            },
          });

          const debitRes = await debitWallet(tx, {
            userId,
            amount: pkg.pointsCost,
            transactionType: WalletTransactionType.CAMPAIGN_SPEND,
            source: 'CAMPAIGN_PROMOTION',
            idempotencyKey: req.body.idempotencyKey,
            instagramAccountId: igAccount.id,
            campaignId: campaign.id,
            auditInfo: {
              packageSlug: pkg.slug,
              packageName: pkg.name,
              targetInstagramUsername: igAccount.username,
            },
          });

          const activeCampaign = await activateCampaignInTx(tx, {
            campaignId: campaign.id,
            durationDays: pkg.durationDays,
            actorType: 'USER',
            actorId: userId,
          });

          return {
            campaign: activeCampaign,
            walletBalance: debitRes.wallet.availableBalance,
            deduplicated: false,
          };
        },
        { isolationLevel: 'Serializable' },
      );

      return res.status(201).json({ success: true, data: result });
    } catch (err) {
      return next(err);
    }
  },
);

router.post('/:id/pause', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const updated = await withSystemRls(async (tx) => {
      const campaign = await tx.campaign.findFirst({ where: { id: paramStr(req.params.id), userId } });
      if (!campaign) throw new NotFoundError('Campaign not found');
      if (campaign.status !== CampaignStatus.ACTIVE) {
        throw new BadRequestError('Only active campaigns can be paused');
      }
      const resCampaign = await tx.campaign.update({
        where: { id: campaign.id },
        data: { status: CampaignStatus.PAUSED },
      });
      await tx.campaignEvent.create({
        data: { campaignId: campaign.id, eventType: 'PAUSED', actorType: 'USER', actorId: userId },
      });
      return resCampaign;
    });
    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/resume', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const updated = await withSystemRls(async (tx) => {
      const campaign = await tx.campaign.findFirst({ where: { id: paramStr(req.params.id), userId } });
      if (!campaign) throw new NotFoundError('Campaign not found');
      if (campaign.status !== CampaignStatus.PAUSED) {
        throw new BadRequestError('Only paused campaigns can be resumed');
      }
      if (campaign.expiresAt && campaign.expiresAt <= new Date()) {
        throw new BadRequestError('Campaign has already expired');
      }
      const resCampaign = await tx.campaign.update({
        where: { id: campaign.id },
        data: { status: CampaignStatus.ACTIVE },
      });
      await tx.campaignEvent.create({
        data: { campaignId: campaign.id, eventType: 'RESUMED', actorType: 'USER', actorId: userId },
      });
      return resCampaign;
    });
    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
});

export const campaignsRouter = router;
