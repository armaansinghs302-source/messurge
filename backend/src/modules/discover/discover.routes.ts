import { Router } from 'express';
import {
  CampaignStatus,
  DiscoveryEventType,
  InstagramAccountStatus,
  NotificationCategory,
  UserStatus,
  WalletTransactionType,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { redis } from '../../config/redis';
import { extractClientIp, requireAuth } from '../../middleware/auth';
import { discoveryEventLimiter } from '../../middleware/rateLimit';
import { hashIpAddress } from '../../utils/crypto';
import { asyncHandler, Errors } from '../../utils/errors';
import { createNotification } from '../notifications/notification.service';
import { creditWalletTx } from '../wallet/wallet.service';
import { calculateInstagramScore } from './ranking.service';

export const discoverRouter = Router();

discoverRouter.use(requireAuth);

const feedQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(30).default(15),
  category: z.string().trim().max(60).optional(),
  search: z.string().trim().max(60).optional(),
});

const trackEventSchema = z.object({
  instagramAccountId: z.string().uuid(),
  campaignId: z.string().uuid().optional(),
  eventType: z.enum([
    'IMPRESSION',
    'UNIQUE_VISIT',
    'LINK_OPEN',
    'ELIGIBLE_VIEW_REWARD',
  ]),
  viewDurationSeconds: z.coerce.number().int().min(0).max(3600).optional(),
});

function utcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function startOfUtcDay(date = new Date()): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function serializePublicDiscoverCard(
  account: {
    id: string;
    username: string;
    profileUrl: string;
    displayName: string | null;
    bio: string | null;
    category: string | null;
    profileImageUrl: string | null;
    isVerified: boolean;
    verifiedFollowerCount: number | null;
    followerSyncedAt: Date | null;
    messurgeScore: number;
  },
  activeCampaignId: string | null
) {
  return {
    id: account.id,
    username: account.username,
    profileUrl: account.profileUrl,
    displayName: account.displayName,
    bio: account.bio,
    category: account.category,
    profileImageUrl: account.profileImageUrl,
    ownershipVerified: account.isVerified,
    // Metric 1: Instagram followers (strictly separated from MESSURGE metrics)
    instagramFollowers: {
      source: 'INSTAGRAM',
      verifiedCount: account.verifiedFollowerCount,
      displayLabel:
        account.verifiedFollowerCount !== null
          ? String(account.verifiedFollowerCount)
          : 'Not verified',
      lastSyncedAt: account.followerSyncedAt,
    },
    // Metric 2: Platform-generated MESSURGE Score (0-100)
    messurgeScore: {
      source: 'MESSURGE',
      label: 'MESSURGE Score',
      value: Number(account.messurgeScore.toFixed(1)),
      scaleMax: 100,
    },
    // Promotional delivery state inside MESSURGE
    promotion: {
      isPromoted: Boolean(activeCampaignId),
      activeCampaignId,
    },
  };
}

async function expireElapsedCampaigns(): Promise<void> {
  const now = new Date();
  await prisma.campaign.updateMany({
    where: {
      status: CampaignStatus.ACTIVE,
      endsAt: { lte: now },
    },
    data: {
      status: CampaignStatus.EXPIRED,
      completedAt: now,
    },
  });
}

function scheduleScoreRefresh(instagramAccountId: string): void {
  // Throttle score recalculations to at most once every 5 minutes per profile
  redis
    .setOnce(`score:refresh:${instagramAccountId}`, '1', 300)
    .then((acquired) => {
      if (acquired) {
        return calculateInstagramScore(instagramAccountId, true);
      }
      return null;
    })
    .catch((err) =>
      console.warn('[discover] Async score refresh error:', err)
    );
}

// GET /api/v1/discover/feed
discoverRouter.get(
  '/feed',
  asyncHandler(async (req, res) => {
    const query = feedQuerySchema.parse(req.query);
    const viewerUserId = req.auth!.userId;
    const now = new Date();

    await expireElapsedCampaigns();

    const whereClause = {
      status: InstagramAccountStatus.ACTIVE,
      isVerified: true,
      isOptedIn: true,
      userId: { not: viewerUserId },
      user: { status: UserStatus.ACTIVE },
      ...(query.category
        ? { category: { equals: query.category, mode: 'insensitive' as const } }
        : {}),
      ...(query.search
        ? {
            OR: [
              {
                username: {
                  contains: query.search,
                  mode: 'insensitive' as const,
                },
              },
              {
                displayName: {
                  contains: query.search,
                  mode: 'insensitive' as const,
                },
              },
              {
                category: {
                  contains: query.search,
                  mode: 'insensitive' as const,
                },
              },
            ],
          }
        : {}),
    };

    const [total, candidates] = await Promise.all([
      prisma.instagramAccount.count({ where: whereClause }),
      prisma.instagramAccount.findMany({
        where: whereClause,
        select: {
          id: true,
          username: true,
          profileUrl: true,
          displayName: true,
          bio: true,
          category: true,
          profileImageUrl: true,
          isVerified: true,
          verifiedFollowerCount: true,
          followerSyncedAt: true,
          messurgeScore: true,
          campaigns: {
            where: {
              status: CampaignStatus.ACTIVE,
              OR: [{ endsAt: null }, { endsAt: { gt: now } }],
            },
            select: {
              id: true,
              impressionAllowance: true,
              impressionsDelivered: true,
            },
            orderBy: { activatedAt: 'asc' },
          },
        },
        orderBy: [{ messurgeScore: 'desc' }, { updatedAt: 'desc' }],
        take: 150,
      }),
    ]);

    const ranked = candidates
      .map((acc) => {
        const eligibleCampaign = acc.campaigns.find(
          (c) => c.impressionsDelivered < c.impressionAllowance
        );
        return {
          account: acc,
          activeCampaignId: eligibleCampaign?.id ?? null,
        };
      })
      .sort((a, b) => {
        const promoA = a.activeCampaignId ? 1 : 0;
        const promoB = b.activeCampaignId ? 1 : 0;
        if (promoA !== promoB) return promoB - promoA;
        return b.account.messurgeScore - a.account.messurgeScore;
      });

    const start = (query.page - 1) * query.limit;
    const pageItems = ranked
      .slice(start, start + query.limit)
      .map((item) =>
        serializePublicDiscoverCard(item.account, item.activeCampaignId)
      );

    res.json({
      ok: true,
      data: {
        items: pageItems,
        policyNotice:
          'Following on Instagram is always voluntary and never rewarded with MESSURGE points.',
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

// GET /api/v1/discover/profiles/:id
discoverRouter.get(
  '/profiles/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const now = new Date();

    const account = await prisma.instagramAccount.findFirst({
      where: {
        id,
        status: InstagramAccountStatus.ACTIVE,
        isVerified: true,
        isOptedIn: true,
        user: { status: UserStatus.ACTIVE },
      },
      select: {
        id: true,
        username: true,
        profileUrl: true,
        displayName: true,
        bio: true,
        category: true,
        profileImageUrl: true,
        isVerified: true,
        verifiedFollowerCount: true,
        followerSyncedAt: true,
        messurgeScore: true,
        campaigns: {
          where: {
            status: CampaignStatus.ACTIVE,
            OR: [{ endsAt: null }, { endsAt: { gt: now } }],
          },
          select: {
            id: true,
            impressionAllowance: true,
            impressionsDelivered: true,
          },
          orderBy: { activatedAt: 'asc' },
        },
      },
    });

    if (!account) {
      throw Errors.notFound(
        'Discoverable Instagram profile not found',
        'DISCOVER_PROFILE_NOT_FOUND'
      );
    }

    const activeCampaign = account.campaigns.find(
      (c) => c.impressionsDelivered < c.impressionAllowance
    );

    res.json({
      ok: true,
      data: {
        profile: serializePublicDiscoverCard(
          account,
          activeCampaign?.id ?? null
        ),
        policyNotice:
          'Opening an Instagram link is optional. MESSURGE never rewards Instagram follows.',
      },
    });
  })
);

// POST /api/v1/discover/events
discoverRouter.post(
  '/events',
  discoveryEventLimiter,
  asyncHandler(async (req, res) => {
    const body = trackEventSchema.parse(req.body);
    const viewerUserId = req.auth!.userId;
    const ipHash = hashIpAddress(extractClientIp(req));
    const now = new Date();

    const account = await prisma.instagramAccount.findFirst({
      where: {
        id: body.instagramAccountId,
        status: InstagramAccountStatus.ACTIVE,
        isVerified: true,
        isOptedIn: true,
        user: { status: UserStatus.ACTIVE },
      },
      select: {
        id: true,
        userId: true,
        username: true,
      },
    });

    if (!account) {
      throw Errors.notFound(
        'Discoverable Instagram profile not found',
        'DISCOVER_PROFILE_NOT_FOUND'
      );
    }

    // Ignore owner self-interactions (prevents campaign drain & self-reward farming)
    if (account.userId === viewerUserId) {
      res.json({
        ok: true,
        data: {
          recorded: false,
          reason: 'SELF_INTERACTION_IGNORED',
          pointsAwarded: 0,
        },
      });
      return;
    }

    // Resolve active eligible campaign if present
    let targetCampaign: {
      id: string;
      userId: string;
      impressionAllowance: number;
      impressionsDelivered: number;
      endsAt: Date | null;
    } | null = null;

    if (body.campaignId) {
      const camp = await prisma.campaign.findFirst({
        where: {
          id: body.campaignId,
          instagramAccountId: account.id,
          status: CampaignStatus.ACTIVE,
        },
        select: {
          id: true,
          userId: true,
          impressionAllowance: true,
          impressionsDelivered: true,
          endsAt: true,
        },
      });
      if (camp) {
        if (camp.endsAt && camp.endsAt <= now) {
          await prisma.campaign.update({
            where: { id: camp.id },
            data: { status: CampaignStatus.EXPIRED, completedAt: now },
          });
        } else if (camp.impressionsDelivered < camp.impressionAllowance) {
          targetCampaign = camp;
        }
      }
    } else {
      const camps = await prisma.campaign.findMany({
        where: {
          instagramAccountId: account.id,
          status: CampaignStatus.ACTIVE,
          OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        },
        select: {
          id: true,
          userId: true,
          impressionAllowance: true,
          impressionsDelivered: true,
          endsAt: true,
        },
        orderBy: { activatedAt: 'asc' },
      });
      targetCampaign =
        camps.find((c) => c.impressionsDelivered < c.impressionAllowance) ??
        null;
    }

    // 1. IMPRESSION
    if (body.eventType === DiscoveryEventType.IMPRESSION) {
      const dedupKey = `evt:imp:${viewerUserId}:${account.id}:${targetCampaign?.id ?? 'org'}`;
      const isFresh = await redis.setOnce(dedupKey, '1', 6 * 3600);
      if (!isFresh) {
        res.json({
          ok: true,
          data: { recorded: false, duplicate: true, pointsAwarded: 0 },
        });
        return;
      }

      await prisma.$transaction(async (tx) => {
        let countedCampaignId: string | null = null;

        if (targetCampaign) {
          const updated = await tx.$queryRaw<
            Array<{
              id: string;
              impressionsDelivered: number;
              impressionAllowance: number;
            }>
          >`
            UPDATE "Campaign"
            SET "impressionsDelivered" = "impressionsDelivered" + 1,
                "updatedAt" = NOW()
            WHERE "id" = ${targetCampaign.id}
              AND "status" = 'ACTIVE'
              AND "impressionsDelivered" < "impressionAllowance"
              AND ("endsAt" IS NULL OR "endsAt" > NOW())
            RETURNING "id", "impressionsDelivered", "impressionAllowance"
          `;

          if (updated.length > 0) {
            countedCampaignId = updated[0].id;
            if (
              updated[0].impressionsDelivered >= updated[0].impressionAllowance
            ) {
              await tx.campaign.update({
                where: { id: updated[0].id },
                data: {
                  status: CampaignStatus.COMPLETED,
                  completedAt: new Date(),
                },
              });
              await createNotification(
                {
                  userId: targetCampaign.userId,
                  category: NotificationCategory.CAMPAIGN,
                  title: 'Campaign completed',
                  body: `Your promotional campaign for @${account.username} reached its impression allowance.`,
                  metadata: { campaignId: updated[0].id },
                },
                tx
              );
            }
          }
        }

        await tx.discoveryEvent.create({
          data: {
            viewerUserId,
            instagramAccountId: account.id,
            campaignId: countedCampaignId,
            eventType: DiscoveryEventType.IMPRESSION,
            isUnique: true,
            ipHash,
          },
        });
      });

      res.json({
        ok: true,
        data: { recorded: true, duplicate: false, pointsAwarded: 0 },
      });
      return;
    }

    // 2. UNIQUE_VISIT
    if (body.eventType === DiscoveryEventType.UNIQUE_VISIT) {
      const dedupKey = `evt:visit:${viewerUserId}:${account.id}`;
      const isUniqueWindow = await redis.setOnce(dedupKey, '1', 24 * 3600);

      await prisma.$transaction(async (tx) => {
        await tx.discoveryEvent.create({
          data: {
            viewerUserId,
            instagramAccountId: account.id,
            campaignId: targetCampaign?.id ?? null,
            eventType: DiscoveryEventType.UNIQUE_VISIT,
            isUnique: isUniqueWindow,
            ipHash,
          },
        });

        if (isUniqueWindow && targetCampaign) {
          await tx.campaign.updateMany({
            where: { id: targetCampaign.id, status: CampaignStatus.ACTIVE },
            data: { uniqueVisits: { increment: 1 } },
          });
        }
      });

      if (isUniqueWindow) {
        scheduleScoreRefresh(account.id);
      }

      res.json({
        ok: true,
        data: {
          recorded: true,
          isUnique: isUniqueWindow,
          pointsAwarded: 0,
        },
      });
      return;
    }

    // 3. LINK_OPEN (outbound Instagram link open — never proof of a follow)
    if (body.eventType === DiscoveryEventType.LINK_OPEN) {
      const dedupKey = `evt:open:${viewerUserId}:${account.id}`;
      const isFresh = await redis.setOnce(dedupKey, '1', 3600);
      if (!isFresh) {
        res.json({
          ok: true,
          data: { recorded: false, duplicate: true, pointsAwarded: 0 },
        });
        return;
      }

      await prisma.$transaction(async (tx) => {
        await tx.discoveryEvent.create({
          data: {
            viewerUserId,
            instagramAccountId: account.id,
            campaignId: targetCampaign?.id ?? null,
            eventType: DiscoveryEventType.LINK_OPEN,
            isUnique: true,
            ipHash,
          },
        });

        if (targetCampaign) {
          await tx.campaign.updateMany({
            where: { id: targetCampaign.id, status: CampaignStatus.ACTIVE },
            data: { linkOpens: { increment: 1 } },
          });
        }
      });

      scheduleScoreRefresh(account.id);

      res.json({
        ok: true,
        data: { recorded: true, duplicate: false, pointsAwarded: 0 },
      });
      return;
    }

    // 4. ELIGIBLE_VIEW_REWARD (qualifying in-app discovery viewing session only)
    const minViewSeconds = 5;
    if ((body.viewDurationSeconds ?? 0) < minViewSeconds) {
      throw Errors.badRequest(
        `View the profile for at least ${minViewSeconds} seconds to qualify for discovery points`,
        'VIEW_DURATION_TOO_SHORT'
      );
    }

    const rule = await prisma.rewardRule.findUnique({
      where: { key: 'DISCOVERY_VIEW' },
    });

    if (rule && !rule.isActive) {
      res.json({
        ok: true,
        data: {
          recorded: false,
          rewardGranted: false,
          reason: 'DISCOVERY_REWARDS_PAUSED',
          pointsAwarded: 0,
        },
      });
      return;
    }

    const pointsAmount = rule?.pointsAmount ?? env.DISCOVERY_REWARD_POINTS;
    const dailyCap = rule?.dailyCap ?? env.DAILY_REWARD_CAP_POINTS;
    const cooldownSeconds = rule?.cooldownSeconds ?? 30;

    if (pointsAmount <= 0 || dailyCap <= 0) {
      res.json({
        ok: true,
        data: {
          recorded: false,
          rewardGranted: false,
          reason: 'REWARDS_DISABLED',
          pointsAwarded: 0,
        },
      });
      return;
    }

    // Enforce anti-bot cooldown between rewards
    const cooldownKey = `rew:cooldown:${viewerUserId}`;
    const passedCooldown = await redis.setOnce(
      cooldownKey,
      '1',
      cooldownSeconds
    );
    if (!passedCooldown) {
      throw Errors.tooManyRequests(
        `Please wait ${cooldownSeconds} seconds between discovery reward claims`,
        cooldownSeconds
      );
    }

    const todayKey = utcDateKey(now);
    const idempotencyKey = `disc_rew:${viewerUserId}:${account.id}:${todayKey}`;

    const rewardResult = await prisma.$transaction(async (tx) => {
      // Check authoritative daily earned discovery points in DB
      const earnedToday = await tx.walletTransaction.aggregate({
        where: {
          userId: viewerUserId,
          type: WalletTransactionType.DISCOVERY_REWARD,
          createdAt: { gte: startOfUtcDay(now) },
        },
        _sum: { amount: true },
      });

      const currentDailyTotal = earnedToday._sum.amount ?? 0;
      if (currentDailyTotal + pointsAmount > dailyCap) {
        return {
          granted: false,
          duplicate: false,
          reason: 'DAILY_REWARD_CAP_REACHED' as const,
          pointsAwarded: 0,
          balance: null as number | null,
        };
      }

      const credit = await creditWalletTx(tx, {
        userId: viewerUserId,
        amount: pointsAmount,
        type: WalletTransactionType.DISCOVERY_REWARD,
        idempotencyKey,
        description: `Discovery session reward (@${account.username})`,
        referenceType: 'INSTAGRAM_PROFILE',
        referenceId: account.id,
        notify: false,
      });

      if (!credit.duplicate) {
        await tx.discoveryEvent.create({
          data: {
            viewerUserId,
            instagramAccountId: account.id,
            campaignId: targetCampaign?.id ?? null,
            eventType: DiscoveryEventType.ELIGIBLE_VIEW_REWARD,
            isUnique: true,
            rewardGranted: true,
            ipHash,
          },
        });
      }

      return {
        granted: !credit.duplicate,
        duplicate: credit.duplicate,
        reason: credit.duplicate ? ('ALREADY_REWARDED_TODAY' as const) : null,
        pointsAwarded: credit.duplicate ? 0 : pointsAmount,
        balance: credit.balance,
      };
    });

    res.json({
      ok: true,
      data: {
        recorded: rewardResult.granted,
        rewardGranted: rewardResult.granted,
        duplicate: rewardResult.duplicate,
        reason: rewardResult.reason,
        pointsAwarded: rewardResult.pointsAwarded,
        walletBalance: rewardResult.balance,
      },
    });
  })
);
