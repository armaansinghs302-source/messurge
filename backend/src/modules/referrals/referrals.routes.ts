import { Router } from 'express';
import {
  InstagramAccountStatus,
  NotificationCategory,
  ReferralStatus,
  UserStatus,
  WalletTransactionType,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { requireAuth } from '../../middleware/auth';
import { writeActionLimiter } from '../../middleware/rateLimit';
import { asyncHandler, Errors } from '../../utils/errors';
import { createNotification } from '../notifications/notification.service';
import { creditWalletTx } from '../wallet/wallet.service';

export const referralsRouter = Router();

referralsRouter.use(requireAuth);

const listReferralsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.nativeEnum(ReferralStatus).optional(),
});

function maskDisplayName(name: string): string {
  const clean = name.trim();
  if (clean.length <= 2) return `${clean[0] ?? 'U'}*`;
  return `${clean.slice(0, 2)}${'*'.repeat(Math.min(5, clean.length - 2))}`;
}

async function getReferralRewardPoints(): Promise<{
  points: number;
  isActive: boolean;
}> {
  const rule = await prisma.rewardRule.findUnique({
    where: { key: 'REFERRAL_QUALIFIED' },
    select: { pointsAmount: true, isActive: true },
  });

  if (rule) {
    return { points: rule.pointsAmount, isActive: rule.isActive };
  }

  return {
    points: env.REFERRAL_REWARD_POINTS,
    isActive: env.REFERRAL_REWARD_POINTS > 0,
  };
}

/**
 * Evaluates a single pending/qualified referral with anti-abuse checks
 * and grants the referral reward at most once.
 */
export async function evaluateAndRewardReferral(referralId: string): Promise<{
  status: ReferralStatus;
  rewarded: boolean;
  pointsAwarded: number;
  note: string;
}> {
  const referral = await prisma.referral.findUnique({
    where: { id: referralId },
    include: {
      referrer: {
        select: {
          id: true,
          status: true,
          emailVerified: true,
          sessions: {
            select: { ipAddress: true },
            orderBy: { createdAt: 'desc' },
            take: 3,
          },
        },
      },
      referred: {
        select: {
          id: true,
          status: true,
          emailVerified: true,
          sessions: {
            select: { ipAddress: true },
            orderBy: { createdAt: 'desc' },
            take: 3,
          },
        },
      },
    },
  });

  if (!referral) {
    throw Errors.notFound('Referral record not found', 'REFERRAL_NOT_FOUND');
  }

  if (
    referral.status === ReferralStatus.REWARDED ||
    referral.status === ReferralStatus.REJECTED
  ) {
    return {
      status: referral.status,
      rewarded: false,
      pointsAwarded: 0,
      note: referral.qualificationNote ?? `Already ${referral.status.toLowerCase()}`,
    };
  }

  // Anti-abuse check 1: Block self-referrals
  if (referral.referrerUserId === referral.referredUserId) {
    await prisma.referral.update({
      where: { id: referral.id },
      data: {
        status: ReferralStatus.REJECTED,
        qualificationNote: 'Self-referrals are not eligible',
      },
    });
    return {
      status: ReferralStatus.REJECTED,
      rewarded: false,
      pointsAwarded: 0,
      note: 'Self-referrals are not eligible',
    };
  }

  // Anti-abuse check 2: Both accounts must be ACTIVE
  if (
    referral.referrer.status !== UserStatus.ACTIVE ||
    referral.referred.status !== UserStatus.ACTIVE
  ) {
    return {
      status: referral.status,
      rewarded: false,
      pointsAwarded: 0,
      note: 'Both accounts must be active to qualify',
    };
  }

  // Qualification check 1: Referred user must have verified their email
  if (!referral.referred.emailVerified) {
    return {
      status: referral.status,
      rewarded: false,
      pointsAwarded: 0,
      note: 'Referred user has not verified their email yet',
    };
  }

  // Qualification check 2: Referred user must have verified an IG profile or used Discover
  const [verifiedIgCount, discoveryCount] = await Promise.all([
    prisma.instagramAccount.count({
      where: {
        userId: referral.referredUserId,
        status: InstagramAccountStatus.ACTIVE,
        isVerified: true,
      },
    }),
    prisma.discoveryEvent.count({
      where: { viewerUserId: referral.referredUserId },
    }),
  ]);

  if (verifiedIgCount === 0 && discoveryCount === 0) {
    return {
      status: referral.status,
      rewarded: false,
      pointsAwarded: 0,
      note: 'Referred account must verify an Instagram profile or explore Discover to qualify',
    };
  }

  // Anti-abuse check 3: Flag shared IP addresses for manual admin review
  const referrerIps = new Set(
    referral.referrer.sessions
      .map((s) => s.ipAddress)
      .filter((ip): ip is string => Boolean(ip && ip !== '0.0.0.0'))
  );
  const sharedIp = referral.referred.sessions.some(
    (s) => s.ipAddress && referrerIps.has(s.ipAddress)
  );

  if (sharedIp) {
    await prisma.referral.update({
      where: { id: referral.id },
      data: {
        status: ReferralStatus.PENDING,
        qualificationNote: 'Pending review: duplicate network pattern detected',
      },
    });
    return {
      status: ReferralStatus.PENDING,
      rewarded: false,
      pointsAwarded: 0,
      note: 'Pending review: duplicate network pattern detected',
    };
  }

  const rewardConfig = await getReferralRewardPoints();
  if (!rewardConfig.isActive || rewardConfig.points <= 0) {
    await prisma.referral.update({
      where: { id: referral.id },
      data: {
        status: ReferralStatus.QUALIFIED,
        qualificationNote: 'Qualified while referral rewards are paused',
      },
    });
    return {
      status: ReferralStatus.QUALIFIED,
      rewarded: false,
      pointsAwarded: 0,
      note: 'Qualified while referral rewards are paused',
    };
  }

  // Atomic, idempotent single payout
  const payout = await prisma.$transaction(async (tx) => {
    const claimed = await tx.referral.updateMany({
      where: {
        id: referral.id,
        status: { in: [ReferralStatus.PENDING, ReferralStatus.QUALIFIED] },
      },
      data: {
        status: ReferralStatus.REWARDED,
        qualificationNote: 'Qualified and rewarded',
        rewardedAt: new Date(),
      },
    });

    if (claimed.count === 0) {
      return { rewarded: false, pointsAwarded: 0 };
    }

    const credit = await creditWalletTx(tx, {
      userId: referral.referrerUserId,
      amount: rewardConfig.points,
      type: WalletTransactionType.REFERRAL_REWARD,
      idempotencyKey: `ref_rew:${referral.id}`,
      description: 'Qualified referral reward',
      referenceType: 'REFERRAL',
      referenceId: referral.id,
      notify: false,
    });

    if (!credit.duplicate) {
      await createNotification(
        {
          userId: referral.referrerUserId,
          category: NotificationCategory.REFERRAL,
          title: 'Referral reward credited',
          body: `You earned +${rewardConfig.points} MESSURGE points from a qualified referral.`,
          metadata: {
            referralId: referral.id,
            points: rewardConfig.points,
          },
        },
        tx
      );
    }

    return {
      rewarded: !credit.duplicate,
      pointsAwarded: credit.duplicate ? 0 : rewardConfig.points,
    };
  });

  return {
    status: ReferralStatus.REWARDED,
    rewarded: payout.rewarded,
    pointsAwarded: payout.pointsAwarded,
    note: payout.rewarded ? 'Qualified and rewarded' : 'Already rewarded',
  };
}

// GET /api/v1/referrals
referralsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listReferralsQuerySchema.parse(req.query);
    const userId = req.auth!.userId;
    const skip = (query.page - 1) * query.limit;

    const whereClause = {
      referrerUserId: userId,
      ...(query.status ? { status: query.status } : {}),
    };

    const [user, rewardConfig, statusCounts, earnedAgg, items, total] =
      await Promise.all([
        prisma.user.findUnique({
          where: { id: userId },
          select: { referralCode: true },
        }),
        getReferralRewardPoints(),
        prisma.referral.groupBy({
          by: ['status'],
          where: { referrerUserId: userId },
          _count: { _all: true },
        }),
        prisma.walletTransaction.aggregate({
          where: {
            userId,
            type: WalletTransactionType.REFERRAL_REWARD,
          },
          _sum: { amount: true },
        }),
        prisma.referral.findMany({
          where: whereClause,
          orderBy: { createdAt: 'desc' },
          skip,
          take: query.limit,
          select: {
            id: true,
            status: true,
            qualificationNote: true,
            rewardedAt: true,
            createdAt: true,
            referred: {
              select: {
                displayName: true,
                emailVerified: true,
              },
            },
          },
        }),
        prisma.referral.count({ where: whereClause }),
      ]);

    if (!user) {
      throw Errors.notFound('Account not found', 'USER_NOT_FOUND');
    }

    const counts: Record<string, number> = {
      PENDING: 0,
      QUALIFIED: 0,
      REWARDED: 0,
      REJECTED: 0,
    };
    for (const row of statusCounts) {
      counts[row.status] = row._count._all;
    }

    res.json({
      ok: true,
      data: {
        referralCode: user.referralCode,
        shareLink: `${env.API_BASE_URL}/invite/${user.referralCode}`,
        rewardProgram: {
          isActive: rewardConfig.isActive,
          pointsPerQualifiedReferral: rewardConfig.points,
          qualificationCriteria:
            'Referred user must verify their email and complete initial MESSURGE participation without duplicate-account abuse.',
        },
        summary: {
          totalReferrals:
            counts.PENDING +
            counts.QUALIFIED +
            counts.REWARDED +
            counts.REJECTED,
          pending: counts.PENDING,
          qualified: counts.QUALIFIED,
          rewarded: counts.REWARDED,
          rejected: counts.REJECTED,
          totalPointsEarned: earnedAgg._sum.amount ?? 0,
        },
        // Strict privacy: never expose referred users' email or private details
        history: items.map((item) => ({
          id: item.id,
          referredUserMasked: maskDisplayName(item.referred.displayName),
          referredEmailVerified: item.referred.emailVerified,
          status: item.status,
          qualificationNote: item.qualificationNote,
          rewardedAt: item.rewardedAt,
          createdAt: item.createdAt,
        })),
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

// POST /api/v1/referrals/evaluate
// Checks up to 20 pending referrals for the current user (as referrer or referred)
referralsRouter.post(
  '/evaluate',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const userId = req.auth!.userId;

    const pending = await prisma.referral.findMany({
      where: {
        status: { in: [ReferralStatus.PENDING, ReferralStatus.QUALIFIED] },
        OR: [{ referrerUserId: userId }, { referredUserId: userId }],
      },
      select: { id: true },
      take: 20,
      orderBy: { createdAt: 'asc' },
    });

    let newlyRewardedCount = 0;
    let totalPointsAwarded = 0;

    for (const ref of pending) {
      const result = await evaluateAndRewardReferral(ref.id);
      if (result.rewarded) {
        newlyRewardedCount += 1;
        totalPointsAwarded += result.pointsAwarded;
      }
    }

    res.json({
      ok: true,
      data: {
        checkedCount: pending.length,
        newlyRewardedCount,
        totalPointsAwarded,
      },
    });
  })
);
