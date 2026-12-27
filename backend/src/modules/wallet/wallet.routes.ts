import { WalletTransactionType } from '@prisma/client';
import { Router } from 'express';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';

const router = Router();

router.get('/', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const data = await withSystemRls(async (tx) => {
      const wallet = await tx.walletAccount.findUniqueOrThrow({
        where: { userId },
      });
      const linkedProfiles = await tx.instagramAccount.findMany({
        where: { userId, deletedAt: null },
        select: { id: true, username: true, displayName: true, isPrimary: true },
      });
      const recentTransactions = await tx.walletTransaction.findMany({
        where: { userId },
        include: {
          instagramAccount: { select: { id: true, username: true } },
          campaign: { select: { id: true, name: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      });

      return { wallet, linkedProfiles, recentTransactions };
    });

    return res.json({
      success: true,
      data: {
        walletId: data.wallet.id,
        sharedAcrossAccounts: true,
        availableBalance: data.wallet.availableBalance,
        pendingBalance: data.wallet.pendingBalance,
        totalEarned: data.wallet.totalEarned,
        totalSpent: data.wallet.totalSpent,
        linkedInstagramProfiles: data.linkedProfiles,
        recentTransactions: data.recentTransactions,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/transactions', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const typeFilter = req.query.type as WalletTransactionType | undefined;
    const instagramAccountId = req.query.instagramAccountId as string | undefined;
    const limit = Math.min(Number(req.query.limit) || 50, 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const data = await withSystemRls(async (tx) => {
      const where = {
        userId,
        ...(typeFilter ? { transactionType: typeFilter } : {}),
        ...(instagramAccountId ? { instagramAccountId } : {}),
      };

      const [items, total] = await Promise.all([
        tx.walletTransaction.findMany({
          where,
          include: {
            instagramAccount: { select: { id: true, username: true } },
            campaign: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: limit,
          skip: offset,
        }),
        tx.walletTransaction.count({ where }),
      ]);

      return { items, total };
    });

    return res.json({
      success: true,
      data: {
        items: data.items,
        pagination: { total: data.total, limit, offset },
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/earnings', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const items = await withSystemRls((tx) =>
      tx.rewardEvent.findMany({
        where: { userId },
        include: {
          rule: { select: { key: true, name: true, activityType: true } },
          instagramAccount: { select: { id: true, username: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );

    return res.json({ success: true, data: items });
  } catch (err) {
    return next(err);
  }
});

router.get('/spending', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const items = await withSystemRls((tx) =>
      tx.walletTransaction.findMany({
        where: {
          userId,
          transactionType: { in: [WalletTransactionType.CAMPAIGN_SPEND, WalletTransactionType.REVERSAL_DEBIT] },
        },
        include: {
          instagramAccount: { select: { id: true, username: true } },
          campaign: { select: { id: true, name: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    );

    return res.json({ success: true, data: items });
  } catch (err) {
    return next(err);
  }
});

export const walletRouter = router;
