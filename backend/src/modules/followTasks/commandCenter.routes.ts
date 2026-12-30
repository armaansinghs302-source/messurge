import { Router } from 'express';
import { prisma } from '../../config/db';
import { requireAdmin, requireAuth } from '../../middleware/auth';

export const commandCenterRouter = Router();

function toDayKey(date: Date): string {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function toShortLabel(dayKey: string): string {
  const d = new Date(`${dayKey}T00:00:00Z`);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

commandCenterRouter.get('/', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const now = new Date();
    const todayKey = toDayKey(now);
    const sevenDaysAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);

    const [
      users,
      activeSessions,
      wallets,
      igAccounts,
      campaigns,
      payments,
      followTasks,
      walletTxs,
      supportTickets,
    ] = await Promise.all([
      prisma.user.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          displayName: true,
          role: true,
          status: true,
          emailVerified: true,
          trustScore: true,
          completedFollowsCount: true,
          lastLoginAt: true,
          createdAt: true,
        },
      }),
      prisma.session.findMany({
        where: { revokedAt: null, expiresAt: { gt: now } },
        select: { userId: true },
      }),
      prisma.walletAccount.findMany({
        select: { userId: true, balance: true, totalEarned: true, totalSpent: true },
      }),
      prisma.instagramAccount.findMany({
        orderBy: [{ isVerified: 'asc' }, { createdAt: 'desc' }],
        select: {
          id: true,
          userId: true,
          username: true,
          displayName: true,
          category: true,
          isVerified: true,
          isOptedIn: true,
          status: true,
          createdAt: true,
        },
      }),
      prisma.campaign.findMany({
        select: { id: true, userId: true, status: true, impressionsDelivered: true, createdAt: true },
      }),
      prisma.paymentOrder.findMany({
        orderBy: { createdAt: 'desc' },
        take: 250,
        select: {
          id: true,
          userId: true,
          orderCode: true,
          status: true,
          expectedAmountMinor: true,
          currency: true,
          utrReference: true,
          createdAt: true,
        },
      }),
      prisma.followTask.findMany({
        orderBy: { createdAt: 'desc' },
        take: 300,
        select: {
          id: true,
          userId: true,
          status: true,
          pointsAwarded: true,
          followerIgUsername: true,
          createdAt: true,
          completedAt: true,
          flaggedAt: true,
          targetInstagram: { select: { username: true } },
        },
      }),
      prisma.walletTransaction.findMany({
        orderBy: { createdAt: 'desc' },
        take: 250,
        select: {
          id: true,
          userId: true,
          type: true,
          amount: true,
          referenceType: true,
          referenceId: true,
          description: true,
          createdAt: true,
        },
      }),
      prisma.supportTicket.findMany({
        select: { id: true, status: true },
      }),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u]));
    const walletMap = new Map(wallets.map((w) => [w.userId, w]));

    const igByUser = new Map<string, string[]>();
    for (const ig of igAccounts) {
      const list = igByUser.get(ig.userId) ?? [];
      list.push(ig.username);
      igByUser.set(ig.userId, list);
    }

    const campaignsByUser = new Map<string, number>();
    for (const c of campaigns) {
      campaignsByUser.set(c.userId, (campaignsByUser.get(c.userId) ?? 0) + 1);
    }

    const dayKeys: string[] = [];
    const buckets = new Map<
      string,
      { date: string; label: string; revenueInr: number; users: number; follows: number; gifts: number }
    >();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = toDayKey(d);
      dayKeys.push(key);
      buckets.set(key, {
        date: key,
        label: toShortLabel(key),
        revenueInr: 0,
        users: 0,
        follows: 0,
        gifts: 0,
      });
    }

    let newUsersToday = 0;
    let newUsers7d = 0;
    let trustSum = 0;
    for (const u of users) {
      trustSum += u.trustScore;
      const k = toDayKey(u.createdAt);
      if (k === todayKey) newUsersToday += 1;
      if (u.createdAt >= sevenDaysAgo) newUsers7d += 1;
      const b = buckets.get(k);
      if (b) b.users += 1;
    }

    let totalRevenueMinor = 0;
    let revenue7dMinor = 0;
    let pendingRevenueMinor = 0;
    let pendingPaymentsCount = 0;
    let paidOrdersCount = 0;

    for (const p of payments) {
      const status = String(p.status);
      if (status === 'PAID') {
        totalRevenueMinor += p.expectedAmountMinor;
        paidOrdersCount += 1;
        const k = toDayKey(p.createdAt);
        const b = buckets.get(k);
        if (b) {
          b.revenueInr += Math.round(p.expectedAmountMinor / 100);
          revenue7dMinor += p.expectedAmountMinor;
        }
      } else if (status === 'AWAITING_VERIFICATION' || status === 'PENDING') {
        pendingRevenueMinor += p.expectedAmountMinor;
        if (status === 'AWAITING_VERIFICATION') pendingPaymentsCount += 1;
      }
    }

    let completedFollows = 0;
    let flaggedFollows = 0;
    for (const f of followTasks) {
      const st = String(f.status);
      if (st === 'COMPLETED') {
        completedFollows += 1;
        const k = toDayKey(f.completedAt || f.createdAt);
        const b = buckets.get(k);
        if (b) b.follows += 1;
      } else if (st === 'FLAGGED') {
        flaggedFollows += 1;
      }
    }

    let mysteryGiftsClaimed = 0;
    let mysteryGiftCoins = 0;
    for (const tx of walletTxs) {
      if (tx.referenceType === 'OFFICIAL_GIFT') {
        mysteryGiftsClaimed += 1;
        mysteryGiftCoins += Math.max(0, tx.amount);
        const k = toDayKey(tx.createdAt);
        const b = buckets.get(k);
        if (b) b.gifts += 1;
      }
    }

    let coinsCirculation = 0;
    let coinsEarnedTotal = 0;
    let coinsSpentTotal = 0;
    for (const w of wallets) {
      coinsCirculation += w.balance;
      coinsEarnedTotal += w.totalEarned;
      coinsSpentTotal += w.totalSpent;
    }

    const activeCampaigns = campaigns.filter((c) => String(c.status) === 'ACTIVE').length;
    const totalImpressions = campaigns.reduce((acc, c) => acc + c.impressionsDelivered, 0);
    const verifiedIgCount = igAccounts.filter((a) => a.isVerified).length;
    const unverifiedIg = igAccounts.filter((a) => !a.isVerified || !a.isOptedIn);
    const openSupportTickets = supportTickets.filter(
      (t) => String(t.status) === 'OPEN' || String(t.status) === 'IN_PROGRESS'
    ).length;

    const rawActivity: Array<{
      id: string;
      kind: 'SIGNUP' | 'PAYMENT' | 'FOLLOW' | 'GIFT' | 'TRANSFER' | 'FLAG';
      title: string;
      subtitle: string;
      badge: string;
      at: string;
    }> = [];

    for (const u of users.slice(0, 10)) {
      rawActivity.push({
        id: `u:${u.id}`,
        kind: 'SIGNUP',
        title: `${u.displayName || u.email} joined MESSURGE`,
        subtitle: u.email,
        badge: 'NEW USER',
        at: u.createdAt.toISOString(),
      });
    }

    for (const p of payments.slice(0, 10)) {
      const owner = userMap.get(p.userId);
      const inr = Math.round(p.expectedAmountMinor / 100);
      rawActivity.push({
        id: `p:${p.id}`,
        kind: 'PAYMENT',
        title: `₹${inr} UPI order ${p.orderCode}`,
        subtitle: `${owner?.displayName || owner?.email || 'User'}${p.utrReference ? ` • UTR ${p.utrReference}` : ''}`,
        badge: String(p.status),
        at: p.createdAt.toISOString(),
      });
    }

    for (const f of followTasks.slice(0, 12)) {
      const owner = userMap.get(f.userId);
      const st = String(f.status);
      if (st === 'COMPLETED') {
        rawActivity.push({
          id: `f:${f.id}`,
          kind: 'FOLLOW',
          title: `${f.followerIgUsername ? `@${f.followerIgUsername}` : owner?.displayName || 'User'} followed @${f.targetInstagram.username}`,
          subtitle: 'Follow-to-Earn verified',
          badge: `+${f.pointsAwarded} COINS`,
          at: (f.completedAt || f.createdAt).toISOString(),
        });
      } else if (st === 'FLAGGED') {
        rawActivity.push({
          id: `fl:${f.id}`,
          kind: 'FLAG',
          title: `Fake follow flagged on @${f.targetInstagram.username}`,
          subtitle: `${owner?.displayName || owner?.email || 'Worker'} penalized`,
          badge: 'FLAGGED',
          at: (f.flaggedAt || f.createdAt).toISOString(),
        });
      }
    }

    for (const tx of walletTxs.slice(0, 16)) {
      const owner = userMap.get(tx.userId);
      if (tx.referenceType === 'OFFICIAL_GIFT') {
        rawActivity.push({
          id: `g:${tx.id}`,
          kind: 'GIFT',
          title: `${owner?.displayName || 'User'} unlocked @messco.co Gift`,
          subtitle: tx.description,
          badge: `+${tx.amount} GIFT`,
          at: tx.createdAt.toISOString(),
        });
      } else if (String(tx.type) === 'TRANSFER_OUT') {
        rawActivity.push({
          id: `t:${tx.id}`,
          kind: 'TRANSFER',
          title: `${owner?.displayName || 'User'} transferred coins`,
          subtitle: tx.description,
          badge: `${Math.abs(tx.amount)} COINS`,
          at: tx.createdAt.toISOString(),
        });
      }
    }

    const activityFeed = rawActivity
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, 24);

    const allUsers = users.slice(0, 200).map((u) => {
      const w = walletMap.get(u.id);
      return {
        id: u.id,
        displayName: u.displayName || u.email.split('@')[0],
        email: u.email,
        role: String(u.role),
        status: String(u.status),
        emailVerified: u.emailVerified,
        trustScore: u.trustScore,
        completedFollows: u.completedFollowsCount,
        balance: w?.balance ?? 0,
        totalEarned: w?.totalEarned ?? 0,
        totalSpent: w?.totalSpent ?? 0,
        instagramHandles: igByUser.get(u.id) ?? [],
        campaignsCount: campaignsByUser.get(u.id) ?? 0,
        lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
        createdAt: u.createdAt.toISOString(),
      };
    });

    const topUsers = [...allUsers]
      .sort((a, b) => b.totalEarned + b.completedFollows * 10 - (a.totalEarned + a.completedFollows * 10))
      .slice(0, 6);

    const pendingVerifications = unverifiedIg.slice(0, 12).map((ig) => {
      const owner = userMap.get(ig.userId);
      return {
        id: ig.id,
        username: ig.username,
        category: ig.category || 'General',
        isVerified: ig.isVerified,
        isOptedIn: ig.isOptedIn,
        ownerName: owner?.displayName || owner?.email || 'Creator',
      };
    });

    const recentPayments = payments.slice(0, 25).map((p) => {
      const owner = userMap.get(p.userId);
      return {
        id: p.id,
        orderCode: p.orderCode,
        status: String(p.status),
        amountInr: Math.round(p.expectedAmountMinor / 100),
        utrReference: p.utrReference,
        userName: owner?.displayName || owner?.email || 'User',
        createdAt: p.createdAt.toISOString(),
      };
    });

    res.json({
      ok: true,
      data: {
        generatedAt: now.toISOString(),
        kpis: {
          totalUsers: users.length,
          newUsersToday,
          newUsers7d,
          activeSessions: new Set(activeSessions.map((s) => s.userId)).size,
          avgTrustScore: users.length > 0 ? Math.round(trustSum / users.length) : 50,
          totalRevenueInr: Math.round(totalRevenueMinor / 100),
          revenue7dInr: Math.round(revenue7dMinor / 100),
          pendingRevenueInr: Math.round(pendingRevenueMinor / 100),
          pendingPaymentsCount,
          paidOrdersCount,
          activeCampaigns,
          totalCampaigns: campaigns.length,
          totalImpressions,
          verifiedIgCount,
          unverifiedIgCount: unverifiedIg.length,
          completedFollows,
          flaggedFollows,
          mysteryGiftsClaimed,
          mysteryGiftCoins,
          coinsCirculation,
          coinsEarnedTotal,
          coinsSpentTotal,
          openSupportTickets,
        },
        dailySeries: dayKeys.map((k) => buckets.get(k)!),
        pendingVerifications,
        recentPayments,
        topUsers,
        allUsers,
        activityFeed,
      },
    });
  } catch (err) {
    next(err);
  }
});
