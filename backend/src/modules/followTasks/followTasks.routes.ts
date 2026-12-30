import { createHmac, timingSafeEqual } from 'crypto';
import { Router } from 'express';
import { commandCenterRouter } from './commandCenter.routes';
import {
  FollowTaskStatus,
  InstagramAccountStatus,
  NotificationCategory,
  WalletTransactionType,
} from '@prisma/client';
import { prisma } from '../../config/db';
import { requireAdmin, requireAuth } from '../../middleware/auth';
import { recordAuditLog } from '../../utils/audit';
import { Errors } from '../../utils/errors';
import { createNotification } from '../notifications/notification.service';
import {
  applyPenaltyDebitTx,
  creditWalletTx,
  transferWalletPoints,
} from '../wallet/wallet.service';

export const followTasksRouter = Router();
followTasksRouter.use('/admin/command-center', commandCenterRouter);

const MIN_WAIT_SECONDS = 12;
const DEFAULT_FOLLOW_REWARD = 10;
const TRUST_GAIN_CLEAN = 3;
const TRUST_PENALTY_FAKE = 20;

function decideScreenshotRequired(
  trustScore: number,
  completedFollowsCount: number
): boolean {
  if (completedFollowsCount < 5) return true;
  if (trustScore < 40) return true;
  if (trustScore >= 85) return Math.random() < 0.1;
  return Math.random() < 0.2;
}

// 1. Get Follow-to-Earn feed + user's Trust Score
followTasksRouter.get('/feed', requireAuth, async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const category =
      typeof req.query.category === 'string' && req.query.category.trim()
        ? req.query.category.trim()
        : undefined;

    const [user, existingTasks] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          trustScore: true,
          completedFollowsCount: true,
          instagramAccounts: {
            select: { id: true, username: true, isVerified: true, isOptedIn: true },
          },
        },
      }),
      prisma.followTask.findMany({
        where: { userId },
        select: { targetInstagramId: true, status: true, id: true, startedAt: true, requiresScreenshot: true },
      }),
    ]);

    if (!user) throw Errors.notFound('User not found', 'USER_NOT_FOUND');

    const excludedIds = existingTasks
      .filter((t) => t.status !== FollowTaskStatus.STARTED)
      .map((t) => t.targetInstagramId);

    const activeTaskMap = new Map(
      existingTasks
        .filter((t) => t.status === FollowTaskStatus.STARTED)
        .map((t) => [t.targetInstagramId, t])
    );

    const now = new Date();
    const accounts = await prisma.instagramAccount.findMany({
      where: {
        userId: { not: userId },
        isVerified: true,
        isOptedIn: true,
        status: InstagramAccountStatus.ACTIVE,
        ...(excludedIds.length > 0 ? { id: { notIn: excludedIds } } : {}),
        ...(category ? { category: { equals: category, mode: 'insensitive' } } : {}),
      },
      orderBy: [{ messurgeScore: 'desc' }, { updatedAt: 'desc' }],
      take: 40,
      select: {
        id: true,
        username: true,
        displayName: true,
        bio: true,
        category: true,
        profileUrl: true,
        profileImageUrl: true,
        messurgeScore: true,
        campaigns: {
          where: {
            activatedAt: { not: null },
            completedAt: null,
            OR: [{ endsAt: null }, { endsAt: { gt: now } }],
          },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { id: true, endsAt: true },
        },
      },
    });

    // Prioritize actively boosted accounts at the top of the Follow-to-Earn feed
    const items = accounts
      .map((acc) => {
        const activeCampaign = acc.campaigns[0] ?? null;
        const activeTask = activeTaskMap.get(acc.id) ?? null;
        return {
          instagramAccountId: acc.id,
          username: acc.username,
          displayName: acc.displayName || acc.username,
          bio: acc.bio,
          category: acc.category || 'General',
          profileUrl: acc.profileUrl || `https://instagram.com/${acc.username}`,
          profileImageUrl: acc.profileImageUrl,
          isBoosted: Boolean(activeCampaign),
          campaignId: activeCampaign?.id ?? null,
          rewardPoints: DEFAULT_FOLLOW_REWARD,
          minWaitSeconds: MIN_WAIT_SECONDS,
          activeTask: activeTask
            ? {
                taskId: activeTask.id,
                startedAt: activeTask.startedAt,
                requiresScreenshot: activeTask.requiresScreenshot,
              }
            : null,
        };
      })
      .sort((a, b) => Number(b.isBoosted) - Number(a.isBoosted));

    res.json({
      ok: true,
      data: {
        trustScore: user.trustScore,
        completedFollowsCount: user.completedFollowsCount,
        earningSuspended: user.trustScore < 20,
        linkedAccounts: user.instagramAccounts,
        items,
      },
    });
  } catch (err) {
    next(err);
  }
});

// 2. Start a Follow-to-Earn task (starts 12-second server timer)
followTasksRouter.post('/start', requireAuth, async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const targetInstagramId = String(req.body?.targetInstagramId || '').trim();
    const campaignId = req.body?.campaignId ? String(req.body.campaignId).trim() : null;
    const followerIgUsername = req.body?.followerIgUsername
      ? String(req.body.followerIgUsername).trim().replace(/^@+/, '')
      : null;

    if (!targetInstagramId) {
      throw Errors.badRequest('targetInstagramId is required', 'TARGET_REQUIRED');
    }

    const [user, target] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          trustScore: true,
          completedFollowsCount: true,
          instagramAccounts: { select: { username: true }, take: 1 },
        },
      }),
      prisma.instagramAccount.findUnique({
        where: { id: targetInstagramId },
        select: { id: true, userId: true, username: true, profileUrl: true, isVerified: true, isOptedIn: true },
      }),
    ]);

    if (!user) throw Errors.notFound('User not found', 'USER_NOT_FOUND');
    if (user.trustScore < 20) {
      throw Errors.forbidden(
        'Earning is locked because your Trust Score dropped below 20',
        'EARNING_SUSPENDED'
      );
    }
    if (!target || !target.isVerified || !target.isOptedIn) {
      throw Errors.notFound('Target creator profile is unavailable', 'TARGET_UNAVAILABLE');
    }
    if (target.userId === userId) {
      throw Errors.badRequest('You cannot earn coins by following your own profile', 'SELF_FOLLOW_BLOCKED');
    }

    const existing = await prisma.followTask.findUnique({
      where: { userId_targetInstagramId: { userId, targetInstagramId } },
    });

    if (existing && existing.status !== FollowTaskStatus.STARTED) {
      throw Errors.badRequest('You already completed or were flagged on this creator', 'TASK_ALREADY_DONE');
    }

    const resolvedFollowerHandle =
      followerIgUsername || user.instagramAccounts[0]?.username || null;

    const task = existing
      ? await prisma.followTask.update({
          where: { id: existing.id },
          data: {
            startedAt: new Date(),
            followerIgUsername: resolvedFollowerHandle,
            ...(campaignId ? { campaignId } : {}),
          },
        })
      : await prisma.followTask.create({
          data: {
            userId,
            targetInstagramId,
            campaignId,
            followerIgUsername: resolvedFollowerHandle,
            status: FollowTaskStatus.STARTED,
            requiresScreenshot: decideScreenshotRequired(
              user.trustScore,
              user.completedFollowsCount
            ),
          },
        });

    res.status(201).json({
      ok: true,
      data: {
        taskId: task.id,
        targetUsername: target.username,
        profileUrl: target.profileUrl || `https://instagram.com/${target.username}`,
        minWaitSeconds: MIN_WAIT_SECONDS,
        rewardPoints: DEFAULT_FOLLOW_REWARD,
        requiresScreenshot: task.requiresScreenshot,
        startedAt: task.startedAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

// 3. Complete a Follow-to-Earn task after >= 12s (+ screenshot if required)
followTasksRouter.post('/:taskId/complete', requireAuth, async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const taskId = String(req.params.taskId || '').trim();
    const screenshotUrl = req.body?.screenshotUrl
      ? String(req.body.screenshotUrl).trim()
      : null;
    const followerIgUsername = req.body?.followerIgUsername
      ? String(req.body.followerIgUsername).trim().replace(/^@+/, '')
      : null;

    const task = await prisma.followTask.findUnique({
      where: { id: taskId },
      include: {
        targetInstagram: { select: { username: true } },
      },
    });

    if (!task || task.userId !== userId) {
      throw Errors.notFound('Follow task not found', 'TASK_NOT_FOUND');
    }
    if (task.status !== FollowTaskStatus.STARTED) {
      throw Errors.badRequest('This follow task is already completed', 'TASK_NOT_ACTIVE');
    }

    const elapsedSeconds = Math.floor((Date.now() - task.startedAt.getTime()) / 1000);
    if (elapsedSeconds < MIN_WAIT_SECONDS) {
      throw Errors.badRequest(
        `Spend at least ${MIN_WAIT_SECONDS} seconds on Instagram before claiming (${MIN_WAIT_SECONDS - elapsedSeconds}s left)`,
        'TIMER_NOT_ELAPSED',
        { remainingSeconds: MIN_WAIT_SECONDS - elapsedSeconds }
      );
    }

    if (task.requiresScreenshot && (!screenshotUrl || screenshotUrl.length < 20)) {
      throw Errors.badRequest(
        'Spot-check required: upload a screenshot showing the creator username and Following button',
        'SCREENSHOT_REQUIRED'
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const updatedTask = await tx.followTask.update({
        where: { id: task.id },
        data: {
          status: FollowTaskStatus.COMPLETED,
          pointsAwarded: DEFAULT_FOLLOW_REWARD,
          completedAt: new Date(),
          ...(screenshotUrl ? { screenshotUrl } : {}),
          ...(followerIgUsername ? { followerIgUsername } : {}),
        },
      });

      const worker = await tx.user.findUnique({
        where: { id: userId },
        select: { trustScore: true, completedFollowsCount: true },
      });
      const nextTrust = Math.min(100, (worker?.trustScore ?? 50) + TRUST_GAIN_CLEAN);

      await tx.user.update({
        where: { id: userId },
        data: {
          trustScore: nextTrust,
          completedFollowsCount: { increment: 1 },
        },
      });

      const walletResult = await creditWalletTx(tx, {
        userId,
        amount: DEFAULT_FOLLOW_REWARD,
        type: WalletTransactionType.FOLLOW_REWARD,
        idempotencyKey: `follow_task:${task.id}`,
        description: `Follow-to-Earn reward for @${task.targetInstagram.username}`,
        referenceType: 'FOLLOW_TASK',
        referenceId: task.id,
      });

      if (task.campaignId) {
        await tx.campaign.update({
          where: { id: task.campaignId },
          data: {
            impressionsDelivered: { increment: 1 },
            uniqueVisits: { increment: 1 },
            linkOpens: { increment: 1 },
          },
        });
      }

      return {
        taskId: updatedTask.id,
        pointsAwarded: DEFAULT_FOLLOW_REWARD,
        balance: walletResult.balance,
        trustScore: nextTrust,
      };
    });

    res.json({ ok: true, data: result });
  } catch (err) {
    next(err);
  }
});

// 4. Creator audit log: see who claimed to follow your linked Instagram accounts
followTasksRouter.get('/my-followers', requireAuth, async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const myAccounts = await prisma.instagramAccount.findMany({
      where: { userId },
      select: { id: true },
    });
    const myIds = myAccounts.map((a) => a.id);

    if (myIds.length === 0) {
      res.json({ ok: true, data: { items: [] } });
      return;
    }

    const claims = await prisma.followTask.findMany({
      where: {
        targetInstagramId: { in: myIds },
        status: { in: [FollowTaskStatus.COMPLETED, FollowTaskStatus.FLAGGED] },
      },
      orderBy: { completedAt: 'desc' },
      take: 50,
      select: {
        id: true,
        status: true,
        followerIgUsername: true,
        screenshotUrl: true,
        pointsAwarded: true,
        completedAt: true,
        flaggedAt: true,
        flagReason: true,
        targetInstagram: { select: { username: true } },
        user: { select: { displayName: true, trustScore: true } },
      },
    });

    res.json({ ok: true, data: { items: claims } });
  } catch (err) {
    next(err);
  }
});

// 5. Creator (or Admin) flags a fake follow / immediate unfollow -> -20 Trust Score + 2x coin penalty
followTasksRouter.post('/:taskId/flag', requireAuth, async (req, res, next) => {
  try {
    const actorUserId = req.auth!.userId;
    const taskId = String(req.params.taskId || '').trim();
    const reason =
      String(req.body?.reason || 'Not found in followers list / unfollowed').trim().slice(0, 200);

    const task = await prisma.followTask.findUnique({
      where: { id: taskId },
      include: {
        targetInstagram: { select: { userId: true, username: true } },
      },
    });

    if (!task) throw Errors.notFound('Follow task not found', 'TASK_NOT_FOUND');

    const isOwner = task.targetInstagram.userId === actorUserId;
    const isStaff = req.auth!.role !== 'USER';
    if (!isOwner && !isStaff) {
      throw Errors.forbidden('Only the boosted creator or staff can flag this claim', 'FLAG_FORBIDDEN');
    }
    if (task.status !== FollowTaskStatus.COMPLETED) {
      throw Errors.badRequest('Only completed claims can be flagged', 'INVALID_TASK_STATUS');
    }

    const penaltyPoints = Math.max(DEFAULT_FOLLOW_REWARD * 2, task.pointsAwarded * 2);

    const outcome = await prisma.$transaction(async (tx) => {
      await tx.followTask.update({
        where: { id: task.id },
        data: {
          status: FollowTaskStatus.FLAGGED,
          flaggedAt: new Date(),
          flaggedByUserId: actorUserId,
          flagReason: reason,
        },
      });

      const worker = await tx.user.findUnique({
        where: { id: task.userId },
        select: { trustScore: true },
      });
      const nextTrust = Math.max(0, (worker?.trustScore ?? 50) - TRUST_PENALTY_FAKE);

      await tx.user.update({
        where: { id: task.userId },
        data: { trustScore: nextTrust },
      });

      const debit = await applyPenaltyDebitTx(tx, {
        userId: task.userId,
        maxPenalty: penaltyPoints,
        idempotencyKey: `follow_penalty:${task.id}`,
        description: `Fake follow / unfollow penalty on @${task.targetInstagram.username}`,
        referenceType: 'FOLLOW_PENALTY',
        referenceId: task.id,
      });

      await createNotification(
        {
          userId: task.userId,
          category: NotificationCategory.WALLET,
          title: 'Trust Score & Coin Penalty',
          body: `Your follow claim on @${task.targetInstagram.username} was flagged (-${TRUST_PENALTY_FAKE} Trust Score, -${debit.deducted} coins).`,
          metadata: { taskId: task.id, nextTrust, deducted: debit.deducted },
        },
        tx
      );

      return {
        taskId: task.id,
        workerNewTrustScore: nextTrust,
        coinsDeducted: debit.deducted,
      };
    });

    res.json({ ok: true, data: outcome });
  } catch (err) {
    next(err);
  }
});

// 6. Transfer earned coins (Secondary account -> Main account by email or @username)
followTasksRouter.post('/transfer-coins', requireAuth, async (req, res, next) => {
  try {
    const recipientIdentifier = String(req.body?.recipient || '').trim();
    const amount = Number(req.body?.amount);
    const note = req.body?.note ? String(req.body.note) : undefined;

    const result = await transferWalletPoints({
      senderUserId: req.auth!.userId,
      recipientIdentifier,
      amount,
      note,
    });

    res.json({ ok: true, data: result });
  } catch (err) {
    next(err);
  }
});

// 7. Admin: List linked Instagram accounts for 1-click verification override
followTasksRouter.get(
  '/admin/instagram-accounts',
  requireAuth,
  requireAdmin,
  async (_req, res, next) => {
    try {
      const items = await prisma.instagramAccount.findMany({
        orderBy: [{ isVerified: 'asc' }, { createdAt: 'desc' }],
        take: 100,
        select: {
          id: true,
          username: true,
          displayName: true,
          category: true,
          verificationCode: true,
          isVerified: true,
          isOptedIn: true,
          status: true,
          createdAt: true,
          user: { select: { id: true, email: true, displayName: true, trustScore: true } },
        },
      });
      res.json({ ok: true, data: { items } });
    } catch (err) {
      next(err);
    }
  }
);

// 8. Admin: 1-click manual IG ownership verification + Discover opt-in override
followTasksRouter.post(
  '/admin/verify-instagram/:instagramId',
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const instagramId = String(req.params.instagramId || '').trim();
      const reason = String(req.body?.reason || 'Manual staff verification override').trim();
      const optIn = req.body?.isOptedIn !== false;

      const updated = await prisma.$transaction(async (tx) => {
        const ig = await tx.instagramAccount.findUnique({
          where: { id: instagramId },
          select: { id: true, userId: true, username: true },
        });
        if (!ig) throw Errors.notFound('Instagram account not found', 'IG_NOT_FOUND');

        const nextIg = await tx.instagramAccount.update({
          where: { id: ig.id },
          data: {
            isVerified: true,
            verifiedAt: new Date(),
            isOptedIn: optIn,
          },
          select: {
            id: true,
            username: true,
            isVerified: true,
            isOptedIn: true,
            verifiedAt: true,
          },
        });

        await recordAuditLog(
          {
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            action: 'INSTAGRAM_ADMIN_VERIFY',
            targetType: 'InstagramAccount',
            targetId: ig.id,
            reason,
            metadata: { username: ig.username, isOptedIn: optIn },
            ipAddress: req.auth!.ipAddress,
          },
          tx
        );

        await createNotification(
          {
            userId: ig.userId,
            category: NotificationCategory.WALLET,
            title: 'Instagram account verified',
            body: `@${ig.username} has been verified by MESSURGE staff and is ready for campaigns.`,
            metadata: { instagramAccountId: ig.id },
          },
          tx
        );

        return nextIg;
      });

      res.json({ ok: true, data: updated });
    } catch (err) {
      next(err);
    }
  }
);


// === Official @messco.co Mystery Gift (25 - 100 random coins, 1x per user) ===
const OFFICIAL_GIFT_HANDLE = 'messco.co';
const OFFICIAL_GIFT_URL = 'https://instagram.com/messco.co';
const OFFICIAL_GIFT_KEY_PREFIX = 'official_gift:messco.co:';
const OFFICIAL_GIFT_SECRET =
  process.env.JWT_ACCESS_SECRET || 'messurge-official-gift-signing-key';

function signGiftToken(userId: string, startedAtMs: number): string {
  const payload = Buffer.from(`${userId}:${startedAtMs}`).toString('base64url');
  const sig = createHmac('sha256', OFFICIAL_GIFT_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyGiftToken(token: string, expectedUserId: string): number {
  const parts = token.split('.');
  if (parts.length !== 2) {
    throw Errors.badRequest('Invalid gift session. Tap Follow @messco.co again.', 'INVALID_GIFT_TOKEN');
  }
  const [payload, sig] = parts;
  const expectedSig = createHmac('sha256', OFFICIAL_GIFT_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    throw Errors.badRequest('Gift timer verification failed. Try again.', 'INVALID_GIFT_TOKEN');
  }

  const decoded = Buffer.from(payload, 'base64url').toString('utf8');
  const [uid, tsStr] = decoded.split(':');
  const startedAtMs = Number(tsStr);
  if (uid !== expectedUserId || !Number.isFinite(startedAtMs)) {
    throw Errors.badRequest('Gift session mismatch. Try again.', 'INVALID_GIFT_TOKEN');
  }
  return startedAtMs;
}

function rollRandomGiftCoins(): { amount: number; tier: 'STANDARD' | 'RARE' | 'JACKPOT' } {
  const r = Math.random();
  const pickStep5 = (min: number, max: number) => {
    const steps = Math.floor((max - min) / 5) + 1;
    return min + Math.floor(Math.random() * steps) * 5;
  };
  if (r < 0.6) return { amount: pickStep5(25, 50), tier: 'STANDARD' };
  if (r < 0.9) return { amount: pickStep5(55, 75), tier: 'RARE' };
  return { amount: pickStep5(80, 100), tier: 'JACKPOT' };
}

followTasksRouter.get('/official-gift', requireAuth, async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const existing = await prisma.walletTransaction.findUnique({
      where: { idempotencyKey: `${OFFICIAL_GIFT_KEY_PREFIX}${userId}` },
      select: { amount: true, createdAt: true },
    });

    res.json({
      ok: true,
      data: {
        handle: OFFICIAL_GIFT_HANDLE,
        profileUrl: OFFICIAL_GIFT_URL,
        minCoins: 25,
        maxCoins: 100,
        minWaitSeconds: MIN_WAIT_SECONDS,
        claimed: Boolean(existing),
        amountAwarded: existing?.amount ?? null,
        claimedAt: existing?.createdAt ?? null,
      },
    });
  } catch (err) {
    next(err);
  }
});

followTasksRouter.post('/official-gift/start', requireAuth, async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const existing = await prisma.walletTransaction.findUnique({
      where: { idempotencyKey: `${OFFICIAL_GIFT_KEY_PREFIX}${userId}` },
      select: { id: true },
    });
    if (existing) {
      throw Errors.badRequest(
        'You already claimed the @messco.co Mystery Gift',
        'GIFT_ALREADY_CLAIMED'
      );
    }

    const startedAtMs = Date.now();
    const giftToken = signGiftToken(userId, startedAtMs);

    res.status(201).json({
      ok: true,
      data: {
        giftToken,
        handle: OFFICIAL_GIFT_HANDLE,
        profileUrl: OFFICIAL_GIFT_URL,
        minWaitSeconds: MIN_WAIT_SECONDS,
        startedAt: new Date(startedAtMs).toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

followTasksRouter.post('/official-gift/claim', requireAuth, async (req, res, next) => {
  try {
    const userId = req.auth!.userId;
    const giftToken = String(req.body?.giftToken || '').trim();
    if (!giftToken) {
      throw Errors.badRequest('Start the @messco.co follow first', 'GIFT_TOKEN_REQUIRED');
    }

    const startedAtMs = verifyGiftToken(giftToken, userId);
    const elapsedSeconds = Math.floor((Date.now() - startedAtMs) / 1000);
    if (elapsedSeconds < MIN_WAIT_SECONDS) {
      throw Errors.badRequest(
        `Stay on @messco.co for ${MIN_WAIT_SECONDS - elapsedSeconds}s more to unlock your Mystery Gift`,
        'TIMER_NOT_ELAPSED',
        { remainingSeconds: MIN_WAIT_SECONDS - elapsedSeconds }
      );
    }

    const roll = rollRandomGiftCoins();
    const idempotencyKey = `${OFFICIAL_GIFT_KEY_PREFIX}${userId}`;

    const walletResult = await prisma.$transaction((tx) =>
      creditWalletTx(tx, {
        userId,
        amount: roll.amount,
        type: WalletTransactionType.FOLLOW_REWARD,
        idempotencyKey,
        description: `Mystery Gift for following @${OFFICIAL_GIFT_HANDLE} (${roll.tier})`,
        referenceType: 'OFFICIAL_GIFT',
        referenceId: OFFICIAL_GIFT_HANDLE,
      })
    );

    if (walletResult.duplicate) {
      throw Errors.badRequest(
        'You already claimed the @messco.co Mystery Gift',
        'GIFT_ALREADY_CLAIMED'
      );
    }

    res.json({
      ok: true,
      data: {
        pointsAwarded: roll.amount,
        tier: roll.tier,
        balance: walletResult.balance,
      },
    });
  } catch (err) {
    next(err);
  }
});
