import { paramStr } from '../../utils/params.js';
import {
  InstagramAccountStatus,
  InstagramVerificationMethod,
  InstagramVerificationStatus,
  Prisma,
} from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { recordAuditLog } from '../../services/auditService.js';
import { computeBaseQualityScore } from '../../services/rankingService.js';
import { generateBioVerificationCode, normalizeIgUsername } from '../../utils/crypto.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '../../utils/errors.js';

const router = Router();

const createIgAccountSchema = z.object({
  username: z
    .string()
    .min(2)
    .max(32)
    .regex(/^@?[a-zA-Z0-9._]+$/, 'Invalid Instagram handle format'),
  displayName: z.string().min(1).max(80),
  bio: z.string().max(300).optional(),
  category: z.string().min(2).max(50),
  region: z.string().max(60).optional(),
  language: z.string().max(16).optional(),
  profileImageUrl: z.string().url().max(500).optional(),
  optedInForDiscovery: z.boolean().optional().default(true),
});

const updateIgAccountSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  bio: z.string().max(300).nullable().optional(),
  category: z.string().min(2).max(50).optional(),
  region: z.string().max(60).nullable().optional(),
  language: z.string().max(16).nullable().optional(),
  profileImageUrl: z.string().url().max(500).nullable().optional(),
  optedInForDiscovery: z.boolean().optional(),
});

async function getUserAccountLimit(tx: Prisma.TransactionClient, userId: string): Promise<number> {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      maxLinkedAccountsOverride: true,
      subscriptions: {
        where: { status: 'ACTIVE', expiresAt: { gt: new Date() } },
        include: { plan: true },
        orderBy: { expiresAt: 'desc' },
        take: 1,
      },
    },
  });

  if (user.maxLinkedAccountsOverride) return user.maxLinkedAccountsOverride;
  if (user.subscriptions[0]?.plan?.maxLinkedIgAccounts) {
    return user.subscriptions[0].plan.maxLinkedIgAccounts;
  }

  const setting = await tx.systemSetting.findUnique({ where: { key: 'max_linked_instagram_accounts' } });
  const configured = (setting?.value as { defaultLimit?: number } | null)?.defaultLimit;
  return configured ?? env.MAX_LINKED_IG_ACCOUNTS_DEFAULT;
}

router.get('/', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const data = await withSystemRls(async (tx) => {
      const limit = await getUserAccountLimit(tx, userId);
      const accounts = await tx.instagramAccount.findMany({
        where: { userId, deletedAt: null },
        include: {
          discoveryProfile: {
            select: {
              id: true,
              messurgeScore: true,
              totalImpressions: true,
              totalUniqueVisits: true,
              totalLinkOpens: true,
              totalSaves: true,
              optedIn: true,
              isEligible: true,
            },
          },
          _count: {
            select: { campaigns: true },
          },
        },
        orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      });
      return { limit, accounts };
    });

    return res.json({
      success: true,
      data: {
        maxAllowed: data.limit,
        currentCount: data.accounts.length,
        accounts: data.accounts.map((acc) => ({
          ...acc,
          followersDisplay:
            acc.followersVerified && acc.followersCount !== null
              ? `${acc.followersCount}`
              : 'Not verified',
        })),
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/', requireUserAuth, validateBody(createIgAccountSchema), async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const normalizedUsername = normalizeIgUsername(req.body.username);

    const created = await withSystemRls(async (tx) => {
      const maxAllowed = await getUserAccountLimit(tx, userId);
      const existingCount = await tx.instagramAccount.count({
        where: { userId, deletedAt: null },
      });

      if (existingCount >= maxAllowed) {
        throw new ForbiddenError(
          `Account limit reached. You can link up to ${maxAllowed} Instagram profiles.`,
          'INSTAGRAM_LIMIT_REACHED',
        );
      }

      // Check duplicate ownership of this handle across active accounts
      const alreadyOwned = await tx.instagramAccount.findFirst({
        where: {
          username: normalizedUsername,
          deletedAt: null,
          OR: [{ userId }, { verificationStatus: InstagramVerificationStatus.VERIFIED }],
        },
      });
      if (alreadyOwned) {
        throw new ConflictError(
          alreadyOwned.userId === userId
            ? 'You have already linked this Instagram profile.'
            : 'This Instagram profile is already verified by another MESSURGE account.',
          'INSTAGRAM_ALREADY_LINKED',
        );
      }

      const verificationCode = generateBioVerificationCode();
      const isFirst = existingCount === 0;
      const baseScore = await computeBaseQualityScore(tx, {
        bio: req.body.bio ?? null,
        profileImageUrl: req.body.profileImageUrl ?? null,
        category: req.body.category,
        region: req.body.region ?? null,
        language: req.body.language ?? 'en',
        verificationStatus: InstagramVerificationStatus.PENDING_VERIFICATION,
        optedInForDiscovery: req.body.optedInForDiscovery,
        totalImpressions: 0,
        totalUniqueVisits: 0,
        totalLinkOpens: 0,
        totalSaves: 0,
        totalSkips: 0,
        totalReports: 0,
      });

      const account = await tx.instagramAccount.create({
        data: {
          userId,
          username: normalizedUsername,
          displayName: req.body.displayName.trim(),
          bio: req.body.bio?.trim() || null,
          category: req.body.category.trim(),
          region: req.body.region?.trim() || null,
          language: req.body.language?.trim() || 'en',
          profileImageUrl: req.body.profileImageUrl || null,
          isPrimary: isFirst,
          optedInForDiscovery: req.body.optedInForDiscovery,
          verificationStatus: InstagramVerificationStatus.PENDING_VERIFICATION,
          verificationMethod: InstagramVerificationMethod.MANUAL_BIO_CODE,
          verificationCode,
          followersCount: null,
          followersVerified: false,
          status: InstagramAccountStatus.ACTIVE,
          messurgeScore: baseScore.score,
          scoreBreakdown: baseScore.breakdown as Prisma.InputJsonValue,
          lastScoredAt: new Date(),
        },
      });

      await tx.discoveryProfile.create({
        data: {
          instagramAccountId: account.id,
          username: account.username,
          displayName: account.displayName,
          bio: account.bio,
          profileImageUrl: account.profileImageUrl,
          category: account.category,
          region: account.region,
          language: account.language,
          followersCount: null,
          followersVerified: false,
          messurgeScore: baseScore.score,
          scoreBreakdown: baseScore.breakdown as Prisma.InputJsonValue,
          isEligible: false, // Becomes eligible once verified & opted in
          optedIn: account.optedInForDiscovery,
        },
      });

      await recordAuditLog(
        {
          actorType: 'USER',
          actorId: userId,
          action: 'INSTAGRAM_ACCOUNT_ADDED',
          resourceType: 'InstagramAccount',
          resourceId: account.id,
          newState: { username: account.username, method: 'MANUAL_BIO_CODE' },
        },
        tx,
      );

      return account;
    });

    return res.status(201).json({
      success: true,
      data: {
        ...created,
        verificationInstructions: `Add code "${created.verificationCode}" temporarily to your Instagram bio for @${created.username} (never share your password), then confirm verification.`,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/verify-manual', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const accountId = paramStr(req.params.id);

    const verified = await withSystemRls(async (tx) => {
      const account = await tx.instagramAccount.findFirst({
        where: { id: accountId, userId, deletedAt: null },
      });
      if (!account) {
        throw new NotFoundError('Instagram profile not found');
      }
      if (account.status === InstagramAccountStatus.SUSPENDED) {
        throw new ForbiddenError('This Instagram profile is suspended');
      }

      // Ensure no other user verified this handle concurrently
      const conflict = await tx.instagramAccount.findFirst({
        where: {
          username: account.username,
          verificationStatus: InstagramVerificationStatus.VERIFIED,
          deletedAt: null,
          id: { not: account.id },
        },
      });
      if (conflict) {
        throw new ConflictError('This Instagram handle is already verified by another account');
      }

      const updatedScore = await computeBaseQualityScore(tx, {
        bio: account.bio,
        profileImageUrl: account.profileImageUrl,
        category: account.category,
        region: account.region,
        language: account.language,
        verificationStatus: InstagramVerificationStatus.VERIFIED,
        optedInForDiscovery: account.optedInForDiscovery,
        totalImpressions: 0,
        totalUniqueVisits: 0,
        totalLinkOpens: 0,
        totalSaves: 0,
        totalSkips: 0,
        totalReports: 0,
      });

      const updated = await tx.instagramAccount.update({
        where: { id: account.id },
        data: {
          verificationStatus: InstagramVerificationStatus.VERIFIED,
          verificationRequestedAt: new Date(),
          verifiedAt: new Date(),
          followersVerified: false, // Manual bio verification NEVER marks follower count verified
          followersCount: null,
          messurgeScore: updatedScore.score,
          scoreBreakdown: updatedScore.breakdown as Prisma.InputJsonValue,
          lastScoredAt: new Date(),
        },
      });

      await tx.discoveryProfile.update({
        where: { instagramAccountId: account.id },
        data: {
          isEligible: updated.optedInForDiscovery && updated.status === InstagramAccountStatus.ACTIVE,
          optedIn: updated.optedInForDiscovery,
          messurgeScore: updatedScore.score,
          scoreBreakdown: updatedScore.breakdown as Prisma.InputJsonValue,
        },
      });

      return updated;
    });

    return res.json({
      success: true,
      data: {
        ...verified,
        followersDisplay: 'Not verified',
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/sync-meta', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const account = await withSystemRls((tx) =>
      tx.instagramAccount.findFirst({ where: { id: paramStr(req.params.id), userId, deletedAt: null } }),
    );
    if (!account) throw new NotFoundError('Instagram profile not found');

    if (!env.META_APP_ID || !env.META_APP_SECRET) {
      throw new ServiceUnavailableError(
        'Official Meta Graph API credentials (META_APP_ID / META_APP_SECRET) are not configured. Follower counts remain Not verified.',
        'META_API_NOT_CONFIGURED',
      );
    }

    // If Meta credentials were configured, official OAuth token exchange + Graph API sync runs here.
    // Without user's Meta OAuth token, we return clear instructions rather than fabricating numbers.
    throw new BadRequestError(
      'Meta Graph API OAuth authorization is required to sync verified follower counts.',
      'META_OAUTH_REQUIRED',
    );
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id', requireUserAuth, validateBody(updateIgAccountSchema), async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const accountId = paramStr(req.params.id);

    const updated = await withSystemRls(async (tx) => {
      const existing = await tx.instagramAccount.findFirst({
        where: { id: accountId, userId, deletedAt: null },
        include: { discoveryProfile: true },
      });
      if (!existing) throw new NotFoundError('Instagram profile not found');

      const merged = {
        displayName: req.body.displayName ?? existing.displayName,
        bio: req.body.bio !== undefined ? req.body.bio : existing.bio,
        category: req.body.category ?? existing.category,
        region: req.body.region !== undefined ? req.body.region : existing.region,
        language: req.body.language !== undefined ? req.body.language : existing.language,
        profileImageUrl:
          req.body.profileImageUrl !== undefined ? req.body.profileImageUrl : existing.profileImageUrl,
        optedInForDiscovery:
          req.body.optedInForDiscovery !== undefined
            ? req.body.optedInForDiscovery
            : existing.optedInForDiscovery,
      };

      const scoreRes = await computeBaseQualityScore(tx, {
        bio: merged.bio,
        profileImageUrl: merged.profileImageUrl,
        category: merged.category,
        region: merged.region,
        language: merged.language,
        verificationStatus: existing.verificationStatus,
        optedInForDiscovery: merged.optedInForDiscovery,
        totalImpressions: existing.discoveryProfile?.totalImpressions ?? 0,
        totalUniqueVisits: existing.discoveryProfile?.totalUniqueVisits ?? 0,
        totalLinkOpens: existing.discoveryProfile?.totalLinkOpens ?? 0,
        totalSaves: existing.discoveryProfile?.totalSaves ?? 0,
        totalSkips: existing.discoveryProfile?.totalSkips ?? 0,
        totalReports: existing.discoveryProfile?.totalReports ?? 0,
      });

      const acc = await tx.instagramAccount.update({
        where: { id: accountId },
        data: {
          ...merged,
          messurgeScore: scoreRes.score,
          scoreBreakdown: scoreRes.breakdown as Prisma.InputJsonValue,
          lastScoredAt: new Date(),
        },
      });

      await tx.discoveryProfile.update({
        where: { instagramAccountId: accountId },
        data: {
          displayName: merged.displayName,
          bio: merged.bio,
          category: merged.category,
          region: merged.region,
          language: merged.language,
          profileImageUrl: merged.profileImageUrl,
          optedIn: merged.optedInForDiscovery,
          isEligible:
            merged.optedInForDiscovery &&
            acc.status === InstagramAccountStatus.ACTIVE &&
            acc.verificationStatus === InstagramVerificationStatus.VERIFIED,
          messurgeScore: scoreRes.score,
          scoreBreakdown: scoreRes.breakdown as Prisma.InputJsonValue,
        },
      });

      return acc;
    });

    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/set-primary', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const accountId = paramStr(req.params.id);

    const updated = await withSystemRls(async (tx) => {
      const target = await tx.instagramAccount.findFirst({
        where: { id: accountId, userId, deletedAt: null },
      });
      if (!target) throw new NotFoundError('Instagram profile not found');

      await tx.instagramAccount.updateMany({
        where: { userId, deletedAt: null },
        data: { isPrimary: false },
      });

      return tx.instagramAccount.update({
        where: { id: accountId },
        data: { isPrimary: true },
      });
    });

    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/analytics', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const accountId = paramStr(req.params.id);

    const analytics = await withSystemRls(async (tx) => {
      const account = await tx.instagramAccount.findFirst({
        where: { id: accountId, userId, deletedAt: null },
        include: {
          discoveryProfile: true,
          campaigns: {
            include: { package: true },
            orderBy: { createdAt: 'desc' },
          },
        },
      });
      if (!account) throw new NotFoundError('Instagram profile not found');

      return {
        accountId: account.id,
        username: account.username,
        messurgeScore: account.messurgeScore,
        scoreBreakdown: account.scoreBreakdown,
        followersCount: account.followersVerified ? account.followersCount : null,
        followersVerified: account.followersVerified,
        followersLastSyncedAt: account.followersLastSyncedAt,
        followersDisplay:
          account.followersVerified && account.followersCount !== null
            ? `${account.followersCount}`
            : 'Not verified',
        metrics: {
          impressions: account.discoveryProfile?.totalImpressions ?? 0,
          uniqueVisits: account.discoveryProfile?.totalUniqueVisits ?? 0,
          instagramLinkOpens: account.discoveryProfile?.totalLinkOpens ?? 0,
          saves: account.discoveryProfile?.totalSaves ?? 0,
        },
        campaigns: account.campaigns,
      };
    });

    return res.json({ success: true, data: analytics });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const accountId = paramStr(req.params.id);

    await withSystemRls(async (tx) => {
      const account = await tx.instagramAccount.findFirst({
        where: { id: accountId, userId, deletedAt: null },
      });
      if (!account) throw new NotFoundError('Instagram profile not found');

      const activeCampaigns = await tx.campaign.count({
        where: { instagramAccountId: accountId, status: { in: ['ACTIVE', 'PENDING'] } },
      });
      if (activeCampaigns > 0) {
        throw new ConflictError(
          'Cannot unlink an Instagram profile while it has active or pending promotion campaigns.',
          'ACTIVE_CAMPAIGN_EXISTS',
        );
      }

      await tx.instagramAccount.update({
        where: { id: accountId },
        data: {
          status: InstagramAccountStatus.DELETED,
          optedInForDiscovery: false,
          isPrimary: false,
          deletedAt: new Date(),
        },
      });

      await tx.discoveryProfile.updateMany({
        where: { instagramAccountId: accountId },
        data: { isEligible: false, optedIn: false },
      });

      if (account.isPrimary) {
        const nextPrimary = await tx.instagramAccount.findFirst({
          where: { userId, deletedAt: null, id: { not: accountId } },
          orderBy: { createdAt: 'asc' },
        });
        if (nextPrimary) {
          await tx.instagramAccount.update({
            where: { id: nextPrimary.id },
            data: { isPrimary: true },
          });
        }
      }
    });

    return res.json({ success: true, data: { message: 'Instagram profile unlinked.' } });
  } catch (err) {
    return next(err);
  }
});

export const instagramRouter = router;
