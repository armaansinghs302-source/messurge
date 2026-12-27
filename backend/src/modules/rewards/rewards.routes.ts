import {
  NotificationType,
  RewardActivityType,
  RewardEventStatus,
  WalletTransactionType,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { createUserNotification } from '../../services/notificationService.js';
import { creditWallet } from '../../services/walletService.js';
import { hashIdentifier } from '../../utils/crypto.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors.js';

const router = Router();

const claimRewardSchema = z.object({
  sessionToken: z.string().min(10),
  instagramAccountId: z.string().uuid().optional(),
  idempotencyKey: z.string().min(8).max(128),
  deviceFingerprint: z.string().max(256).optional(),
});

router.get('/rules', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const data = await withSystemRls(async (tx) => {
      const rules = await tx.rewardRule.findMany({
        where: { isActive: true },
        orderBy: { pointsAmount: 'desc' },
      });

      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);

      const dailyEarned = await tx.rewardEvent.aggregate({
        where: { userId, status: RewardEventStatus.GRANTED, createdAt: { gte: startOfDay } },
        _sum: { pointsAwarded: true },
      });

      return { rules, earnedToday: dailyEarned._sum.pointsAwarded ?? 0 };
    });

    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

router.post('/claim', requireUserAuth, validateBody(claimRewardSchema), async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const ipHash = hashIdentifier(req.ip);
    const deviceHash = hashIdentifier(req.body.deviceFingerprint || req.headers['x-device-id']?.toString());

    const result = await withSystemRls(
      async (tx) => {
        // 1. Idempotency check
        const existingReward = await tx.rewardEvent.findUnique({
          where: { idempotencyKey: req.body.idempotencyKey },
        });
        if (existingReward) {
          if (existingReward.userId !== userId) {
            throw new ConflictError('Idempotency key belongs to another transaction');
          }
          const wallet = await tx.walletAccount.findUniqueOrThrow({ where: { userId } });
          return {
            rewardEvent: existingReward,
            walletBalance: wallet.availableBalance,
            deduplicated: true,
          };
        }

        // 2. Verify discovery session belongs to user and has not been claimed
        const session = await tx.discoverySession.findUnique({
          where: { sessionToken: req.body.sessionToken },
          include: { discoveryProfile: true },
        });
        if (!session || session.viewerUserId !== userId) {
          throw new NotFoundError('Valid discovery session not found');
        }
        if (session.rewardClaimed) {
          throw new ConflictError('Reward already claimed for this discovery session', 'DUPLICATE_REWARD_ATTEMPT');
        }

        // Optional IG account attribution MUST belong to the authenticated user
        let instagramAccountId: string | null = null;
        if (req.body.instagramAccountId) {
          const ig = await tx.instagramAccount.findFirst({
            where: { id: req.body.instagramAccountId, userId, deletedAt: null },
            select: { id: true },
          });
          if (!ig) {
            throw new ForbiddenError('Selected Instagram account does not belong to your account');
          }
          instagramAccountId = ig.id;
        }

        // 3. Determine applicable active reward rule (never Instagram follow)
        const ruleKey = session.campaignId ? 'PROMOTED_PROFILE_VIEW' : 'DISCOVERY_SESSION_COMPLETE';
        const rule = await tx.rewardRule.findUnique({ where: { key: ruleKey } });
        if (!rule || !rule.isActive) {
          throw new BadRequestError('Discovery reward rule is currently inactive', 'REWARD_RULE_INACTIVE');
        }
        if (
          rule.activityType !== RewardActivityType.DISCOVERY_SESSION &&
          rule.activityType !== RewardActivityType.PROMOTED_PROFILE_VIEW
        ) {
          throw new BadRequestError('Invalid reward activity type');
        }

        // 4. Verify minimum view duration server-side
        const elapsedSeconds = (Date.now() - session.startedAt.getTime()) / 1000;
        if (elapsedSeconds < rule.minDurationSeconds) {
          throw new BadRequestError(
            `Please view the profile for at least ${rule.minDurationSeconds} seconds before claiming.`,
            'MIN_DURATION_NOT_MET',
          );
        }

        // 5. Prevent repeated reward for the exact same profile within 24 hours
        const targetCooldownCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const alreadyRewardedForTarget = await tx.rewardEvent.findFirst({
          where: {
            userId,
            targetDiscoveryProfileId: session.discoveryProfileId,
            status: RewardEventStatus.GRANTED,
            createdAt: { gte: targetCooldownCutoff },
          },
        });
        if (alreadyRewardedForTarget) {
          throw new ConflictError(
            'You have already earned discovery points for this profile within the cooldown window.',
            'TARGET_COOLDOWN_ACTIVE',
          );
        }

        // 6. Enforce daily & weekly earning caps
        const startOfDay = new Date();
        startOfDay.setUTCHours(0, 0, 0, 0);
        const startOfWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

        const [dailyAgg, weeklyAgg, hourlyCount] = await Promise.all([
          tx.rewardEvent.aggregate({
            where: { userId, ruleId: rule.id, status: RewardEventStatus.GRANTED, createdAt: { gte: startOfDay } },
            _sum: { pointsAwarded: true },
          }),
          tx.rewardEvent.aggregate({
            where: { userId, ruleId: rule.id, status: RewardEventStatus.GRANTED, createdAt: { gte: startOfWeek } },
            _sum: { pointsAwarded: true },
          }),
          tx.rewardEvent.count({
            where: { userId, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
          }),
        ]);

        const dailySum = dailyAgg._sum.pointsAwarded ?? 0;
        const weeklySum = weeklyAgg._sum.pointsAwarded ?? 0;

        if (dailySum + rule.pointsAmount > rule.dailyCap) {
          throw new ForbiddenError('Daily discovery points cap reached. Come back tomorrow!', 'DAILY_CAP_REACHED');
        }
        if (weeklySum + rule.pointsAmount > rule.weeklyCap) {
          throw new ForbiddenError('Weekly discovery points cap reached.', 'WEEKLY_CAP_REACHED');
        }

        // 7. Suspicious velocity check
        if (hourlyCount >= rule.suspiciousVelocityThreshold) {
          await tx.user.update({
            where: { id: userId },
            data: { suspiciousFlag: true, fraudFlagsCount: { increment: 1 } },
          });
          await tx.rewardEvent.create({
            data: {
              userId,
              ruleId: rule.id,
              instagramAccountId,
              targetDiscoveryProfileId: session.discoveryProfileId,
              discoverySessionId: session.id,
              pointsAwarded: 0,
              status: RewardEventStatus.FLAGGED,
              idempotencyKey: req.body.idempotencyKey,
              deviceHash,
              ipHash,
              fraudFlagReason: 'HOURLY_VELOCITY_THRESHOLD_EXCEEDED',
            },
          });
          throw new ForbiddenError(
            'Unusual activity velocity detected. Reward flagged for review.',
            'SUSPICIOUS_VELOCITY',
          );
        }

        // 8. Mark session claimed & atomically credit shared wallet
        const sessionUpdate = await tx.discoverySession.updateMany({
          where: { id: session.id, rewardClaimed: false },
          data: { rewardClaimed: true, completedAt: new Date() },
        });
        if (sessionUpdate.count === 0) {
          throw new ConflictError('Reward already claimed for this discovery session');
        }

        const expiresAt = rule.expirationDays
          ? new Date(Date.now() + rule.expirationDays * 86400000)
          : null;

        const rewardEvent = await tx.rewardEvent.create({
          data: {
            userId,
            ruleId: rule.id,
            instagramAccountId,
            targetDiscoveryProfileId: session.discoveryProfileId,
            discoverySessionId: session.id,
            pointsAwarded: rule.pointsAmount,
            status: RewardEventStatus.GRANTED,
            idempotencyKey: req.body.idempotencyKey,
            deviceHash,
            ipHash,
            verificationMetadata: {
              elapsedSeconds: Math.round(elapsedSeconds * 10) / 10,
              ruleKey: rule.key,
              targetUsername: session.discoveryProfile.username,
            },
            expiresAt,
          },
        });

        const walletRes = await creditWallet(tx, {
          userId,
          amount: rule.pointsAmount,
          transactionType: WalletTransactionType.REWARD_EARN,
          source: rule.key,
          idempotencyKey: `reward:${rewardEvent.id}`,
          instagramAccountId,
          rewardEventId: rewardEvent.id,
          auditInfo: {
            targetDiscoveryProfileId: session.discoveryProfileId,
            elapsedSeconds: Math.round(elapsedSeconds * 10) / 10,
          },
          expiresAt,
        });

        await createUserNotification(
          {
            userId,
            type: NotificationType.POINTS_EARNED,
            title: `+${rule.pointsAmount} Points Earned`,
            body: `You earned ${rule.pointsAmount} points in your shared wallet for discovering @${session.discoveryProfile.username}.`,
            data: { points: rule.pointsAmount, rewardEventId: rewardEvent.id },
          },
          tx,
        );

        return {
          rewardEvent,
          walletBalance: walletRes.wallet.availableBalance,
          deduplicated: false,
        };
      },
      { isolationLevel: 'Serializable' },
    );

    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

export const rewardsRouter = router;
