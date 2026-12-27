import { CampaignStatus, UserStatus } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { recordAuditLog } from '../../services/auditService.js';
import { verifyPassword } from '../../utils/crypto.js';
import { BadRequestError, UnauthorizedError } from '../../utils/errors.js';

const router = Router();

const updateProfileSchema = z.object({
  displayName: z.string().min(2).max(60).optional(),
  bio: z.string().max(300).nullable().optional(),
  avatarUrl: z.string().url().max(500).nullable().optional(),
  preferredCategories: z.array(z.string().min(1).max(40)).max(10).optional(),
  preferredRegion: z.string().max(60).nullable().optional(),
  preferredLanguage: z.string().max(16).nullable().optional(),
});

const notificationPrefsSchema = z.object({
  notifyPoints: z.boolean().optional(),
  notifyCampaigns: z.boolean().optional(),
  notifyPayments: z.boolean().optional(),
  notifyPromotions: z.boolean().optional(),
  notifySecurity: z.boolean().optional(),
});

const deleteAccountSchema = z.object({
  password: z.string().min(1),
  confirmation: z.literal('DELETE_MY_ACCOUNT'),
});

router.get('/me', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const data = await withSystemRls(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          username: true,
          status: true,
          emailVerified: true,
          referralCode: true,
          createdAt: true,
          profile: true,
          walletAccount: {
            select: {
              id: true,
              availableBalance: true,
              pendingBalance: true,
              totalEarned: true,
              totalSpent: true,
            },
          },
          subscriptions: {
            where: { status: 'ACTIVE', expiresAt: { gt: new Date() } },
            include: { plan: true },
            orderBy: { expiresAt: 'desc' },
            take: 1,
          },
        },
      });
      return user;
    });

    return res.json({
      success: true,
      data: {
        id: data.id,
        email: data.email,
        username: data.username,
        status: data.status,
        emailVerified: data.emailVerified,
        referralCode: data.referralCode,
        registrationDate: data.createdAt,
        profile: data.profile,
        wallet: data.walletAccount,
        activeSubscription: data.subscriptions[0] ?? null,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.patch('/me', requireUserAuth, validateBody(updateProfileSchema), async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const updated = await withSystemRls(async (tx) => {
      return tx.userProfile.update({
        where: { userId },
        data: {
          ...(req.body.displayName !== undefined ? { displayName: req.body.displayName } : {}),
          ...(req.body.bio !== undefined ? { bio: req.body.bio } : {}),
          ...(req.body.avatarUrl !== undefined ? { avatarUrl: req.body.avatarUrl } : {}),
          ...(req.body.preferredCategories !== undefined
            ? { preferredCategories: req.body.preferredCategories }
            : {}),
          ...(req.body.preferredRegion !== undefined ? { preferredRegion: req.body.preferredRegion } : {}),
          ...(req.body.preferredLanguage !== undefined
            ? { preferredLanguage: req.body.preferredLanguage }
            : {}),
        },
      });
    });

    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
});

router.patch(
  '/me/notification-preferences',
  requireUserAuth,
  validateBody(notificationPrefsSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.authUser!.userId;
      const updated = await withSystemRls((tx) =>
        tx.userProfile.update({
          where: { userId },
          data: {
            ...(req.body.notifyPoints !== undefined ? { notifyPoints: req.body.notifyPoints } : {}),
            ...(req.body.notifyCampaigns !== undefined ? { notifyCampaigns: req.body.notifyCampaigns } : {}),
            ...(req.body.notifyPayments !== undefined ? { notifyPayments: req.body.notifyPayments } : {}),
            ...(req.body.notifyPromotions !== undefined ? { notifyPromotions: req.body.notifyPromotions } : {}),
            ...(req.body.notifySecurity !== undefined ? { notifySecurity: req.body.notifySecurity } : {}),
          },
          select: {
            notifyPoints: true,
            notifyCampaigns: true,
            notifyPayments: true,
            notifyPromotions: true,
            notifySecurity: true,
          },
        }),
      );
      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  },
);

router.delete('/me', requireUserAuth, validateBody(deleteAccountSchema), async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    await withSystemRls(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const valid = await verifyPassword(user.passwordHash, req.body.password);
      if (!valid) {
        throw new UnauthorizedError('Password verification failed', 'INVALID_PASSWORD');
      }

      const activeCampaigns = await tx.campaign.findMany({
        where: { userId, status: CampaignStatus.ACTIVE },
        select: { id: true },
      });
      if (activeCampaigns.length > 0) {
        await tx.campaign.updateMany({
          where: { userId, status: CampaignStatus.ACTIVE },
          data: { status: CampaignStatus.CANCELLED },
        });
      }

      // Soft delete and anonymize PII while preserving immutable financial ledger references
      const anonymizedSuffix = userId.slice(0, 8);
      await tx.user.update({
        where: { id: userId },
        data: {
          email: `deleted_${anonymizedSuffix}@deleted.messurge.local`,
          username: `deleted_${anonymizedSuffix}`,
          status: UserStatus.DELETED,
          deletedAt: new Date(),
        },
      });

      await tx.userProfile.update({
        where: { userId },
        data: {
          displayName: 'Deleted User',
          bio: null,
          avatarUrl: null,
        },
      });

      await tx.instagramAccount.updateMany({
        where: { userId, deletedAt: null },
        data: {
          status: 'DELETED',
          optedInForDiscovery: false,
          deletedAt: new Date(),
        },
      });

      await tx.discoveryProfile.updateMany({
        where: { instagramAccount: { userId } },
        data: { isEligible: false, optedIn: false },
      });

      await tx.userSession.updateMany({
        where: { userId, isRevoked: false },
        data: { isRevoked: true, revokedReason: 'ACCOUNT_DELETED' },
      });

      await recordAuditLog(
        {
          actorType: 'USER',
          actorId: userId,
          action: 'ACCOUNT_DELETED',
          resourceType: 'User',
          resourceId: userId,
        },
        tx,
      );
    });

    return res.json({ success: true, data: { message: 'Account deleted and active sessions revoked.' } });
  } catch (err) {
    if (err instanceof BadRequestError) return next(err);
    return next(err);
  }
});

export const usersRouter = router;
