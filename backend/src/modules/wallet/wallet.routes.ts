import { Router } from 'express';
import { WalletTransactionType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { requireAuth } from '../../middleware/auth';
import { asyncHandler } from '../../utils/errors';
import { getWalletSummary } from './wallet.service';

export const walletRouter = Router();

walletRouter.use(requireAuth);

const ledgerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  type: z.nativeEnum(WalletTransactionType).optional(),
});

function startOfUtcDay(date = new Date()): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

// GET /api/v1/wallet
walletRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.auth!.userId;
    const [wallet, earnedTodayAgg, discoveryRule] = await Promise.all([
      getWalletSummary(userId),
      prisma.walletTransaction.aggregate({
        where: {
          userId,
          type: WalletTransactionType.DISCOVERY_REWARD,
          createdAt: { gte: startOfUtcDay() },
        },
        _sum: { amount: true },
      }),
      prisma.rewardRule.findUnique({
        where: { key: 'DISCOVERY_VIEW' },
        select: { pointsAmount: true, dailyCap: true, isActive: true },
      }),
    ]);

    const dailyCap = discoveryRule?.dailyCap ?? env.DAILY_REWARD_CAP_POINTS;
    const earnedToday = earnedTodayAgg._sum.amount ?? 0;

    res.json({
      ok: true,
      data: {
        wallet,
        dailyDiscoveryProgress: {
          earnedToday,
          dailyCap,
          remainingToday: Math.max(0, dailyCap - earnedToday),
          rewardsActive: discoveryRule ? discoveryRule.isActive : true,
        },
        note: 'One shared MESSURGE points wallet is used across all your linked Instagram profiles.',
      },
    });
  })
);

// GET /api/v1/wallet/transactions
walletRouter.get(
  '/transactions',
  asyncHandler(async (req, res) => {
    const query = ledgerQuerySchema.parse(req.query);
    const userId = req.auth!.userId;
    const skip = (query.page - 1) * query.limit;

    const whereClause = {
      userId,
      ...(query.type ? { type: query.type } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.walletTransaction.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        select: {
          id: true,
          type: true,
          status: true,
          amount: true,
          balanceAfter: true,
          referenceType: true,
          referenceId: true,
          description: true,
          createdAt: true,
        },
      }),
      prisma.walletTransaction.count({ where: whereClause }),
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

// GET /api/v1/wallet/reward-rules
walletRouter.get(
  '/reward-rules',
  asyncHandler(async (_req, res) => {
    const rules = await prisma.rewardRule.findMany({
      where: { isActive: true },
      orderBy: { key: 'asc' },
      select: {
        key: true,
        name: true,
        description: true,
        pointsAmount: true,
        dailyCap: true,
        cooldownSeconds: true,
      },
    });

    res.json({
      ok: true,
      data: {
        rules,
        prohibitedCondition:
          'Following an Instagram account is always voluntary and never rewarded with points.',
      },
    });
  })
);
