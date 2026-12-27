import { Router } from 'express';
import {
  CampaignStatus,
  InstagramAccountStatus,
  NotificationCategory,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { requireAuth } from '../../middleware/auth';
import { writeActionLimiter } from '../../middleware/rateLimit';
import { getMaxInstagramLinksLimit } from '../../utils/audit';
import { generateInstagramVerificationCode } from '../../utils/crypto';
import { asyncHandler, Errors } from '../../utils/errors';
import { createNotification } from '../notifications/notification.service';

export const instagramRouter = Router();

// All Instagram management routes require an authenticated MESSURGE session
instagramRouter.use(requireAuth);

const IG_USERNAME_REGEX = /^(?!.*\.\.)(?!.*\.$)[a-z0-9._]{1,30}$/;

const linkInstagramSchema = z.object({
  username: z
    .string()
    .trim()
    .transform((v) => v.replace(/^@+/, '').toLowerCase())
    .refine((v) => IG_USERNAME_REGEX.test(v), {
      message: 'Enter a valid Instagram username (1-30 chars, letters, numbers, . or _)',
    }),
  displayName: z.string().trim().min(1).max(80).optional(),
  bio: z.string().trim().max(300).optional(),
  category: z.string().trim().max(60).optional(),
  profileImageUrl: z
    .string()
    .trim()
    .url()
    .max(500)
    .optional()
    .or(z.literal('')),
});

const updateInstagramSchema = z.object({
  displayName: z.string().trim().min(1).max(80).nullable().optional(),
  bio: z.string().trim().max(300).nullable().optional(),
  category: z.string().trim().max(60).nullable().optional(),
  profileImageUrl: z
    .string()
    .trim()
    .url()
    .max(500)
    .nullable()
    .optional()
    .or(z.literal('')),
});

const optInSchema = z.object({
  isOptedIn: z.boolean(),
});

const verifyBioSchema = z.object({
  // Only respected when NODE_ENV=development for local Termux testing
  devConfirm: z.boolean().optional(),
});

function computeBaseCompletenessScore(profile: {
  displayName?: string | null;
  bio?: string | null;
  category?: string | null;
  profileImageUrl?: string | null;
  isVerified: boolean;
}): number {
  let filled = 0;
  if (profile.displayName) filled += 2;
  if (profile.bio) filled += 2;
  if (profile.category) filled += 2;
  if (profile.profileImageUrl) filled += 2;
  if (profile.isVerified) filled += 2;
  // Completeness weight starts at up to 10 points out of 100
  return Math.min(10, filled);
}

function serializeOwnerInstagramAccount(account: {
  id: string;
  username: string;
  profileUrl: string;
  displayName: string | null;
  bio: string | null;
  category: string | null;
  profileImageUrl: string | null;
  verificationCode: string | null;
  isVerified: boolean;
  verifiedAt: Date | null;
  isOptedIn: boolean;
  verifiedFollowerCount: number | null;
  followerSyncedAt: Date | null;
  messurgeScore: number;
  status: InstagramAccountStatus;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: account.id,
    username: account.username,
    profileUrl: account.profileUrl,
    displayName: account.displayName,
    bio: account.bio,
    category: account.category,
    profileImageUrl: account.profileImageUrl,
    isVerified: account.isVerified,
    verifiedAt: account.verifiedAt,
    verificationCode: account.isVerified ? null : account.verificationCode,
    isOptedIn: account.isOptedIn,
    instagramFollowers: {
      verifiedCount: account.verifiedFollowerCount,
      displayLabel:
        account.verifiedFollowerCount !== null
          ? String(account.verifiedFollowerCount)
          : 'Not verified',
      lastSyncedAt: account.followerSyncedAt,
    },
    messurgeScore: Number(account.messurgeScore.toFixed(1)),
    status: account.status,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

async function checkPublicBioForCode(
  username: string,
  verificationCode: string
): Promise<{ matched: boolean; reachable: boolean }> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    const res = await fetch(`https://www.instagram.com/${username}/`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MESSURGEVerify/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    clearTimeout(timeout);

    if (!res.ok) {
      return { matched: false, reachable: false };
    }

    const html = await res.text();
    const matched = html.toUpperCase().includes(verificationCode.toUpperCase());
    return { matched, reachable: true };
  } catch {
    return { matched: false, reachable: false };
  }
}

// GET /api/v1/instagram
instagramRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.auth!.userId;
    const [accounts, maxLinks] = await Promise.all([
      prisma.instagramAccount.findMany({
        where: { userId, status: { not: InstagramAccountStatus.UNLINKED } },
        orderBy: { createdAt: 'desc' },
      }),
      getMaxInstagramLinksLimit(),
    ]);

    res.json({
      ok: true,
      data: {
        maxAllowedLinks: maxLinks,
        activeCount: accounts.filter(
          (a) => a.status === InstagramAccountStatus.ACTIVE
        ).length,
        accounts: accounts.map(serializeOwnerInstagramAccount),
      },
    });
  })
);

// POST /api/v1/instagram
instagramRouter.post(
  '/',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const userId = req.auth!.userId;
    const body = linkInstagramSchema.parse(req.body);
    const maxLinks = await getMaxInstagramLinksLimit();

    const activeCount = await prisma.instagramAccount.count({
      where: {
        userId,
        status: InstagramAccountStatus.ACTIVE,
      },
    });

    if (activeCount >= maxLinks) {
      throw Errors.badRequest(
        `You can link up to ${maxLinks} active Instagram profiles per MESSURGE account`,
        'INSTAGRAM_LINK_LIMIT_REACHED',
        { maxAllowedLinks: maxLinks }
      );
    }

    const existing = await prisma.instagramAccount.findUnique({
      where: { username: body.username },
    });

    if (existing) {
      if (existing.status !== InstagramAccountStatus.UNLINKED) {
        if (existing.userId === userId) {
          throw Errors.conflict(
            'This Instagram profile is already linked to your account',
            'INSTAGRAM_ALREADY_LINKED'
          );
        }
        throw Errors.conflict(
          'This Instagram username is currently linked to another account',
          'INSTAGRAM_USERNAME_TAKEN'
        );
      }

      // Reactivate previously unlinked profile owned by the same user
      if (existing.userId === userId) {
        const verificationCode = generateInstagramVerificationCode();
        const profileImageUrl = body.profileImageUrl || null;
        const reactivated = await prisma.instagramAccount.update({
          where: { id: existing.id },
          data: {
            displayName: body.displayName ?? existing.displayName,
            bio: body.bio ?? existing.bio,
            category: body.category ?? existing.category,
            profileImageUrl:
              body.profileImageUrl !== undefined
                ? profileImageUrl
                : existing.profileImageUrl,
            verificationCode,
            isVerified: false,
            verifiedAt: null,
            isOptedIn: false,
            status: InstagramAccountStatus.ACTIVE,
            messurgeScore: computeBaseCompletenessScore({
              displayName: body.displayName ?? existing.displayName,
              bio: body.bio ?? existing.bio,
              category: body.category ?? existing.category,
              profileImageUrl:
                body.profileImageUrl !== undefined
                  ? profileImageUrl
                  : existing.profileImageUrl,
              isVerified: false,
            }),
          },
        });

        res.status(201).json({
          ok: true,
          data: {
            account: serializeOwnerInstagramAccount(reactivated),
            verificationInstructions: `Place "${verificationCode}" temporarily in your Instagram bio, then run verification.`,
          },
        });
        return;
      }

      throw Errors.conflict(
        'This Instagram username cannot be re-linked automatically. Contact support if you are the current owner.',
        'INSTAGRAM_RECLAIM_REQUIRED'
      );
    }

    const verificationCode = generateInstagramVerificationCode();
    const profileUrl = `https://www.instagram.com/${body.username}/`;
    const profileImageUrl = body.profileImageUrl || null;

    const account = await prisma.instagramAccount.create({
      data: {
        userId,
        username: body.username,
        profileUrl,
        displayName: body.displayName ?? null,
        bio: body.bio ?? null,
        category: body.category ?? null,
        profileImageUrl,
        verificationCode,
        isVerified: false,
        isOptedIn: false,
        messurgeScore: computeBaseCompletenessScore({
          displayName: body.displayName ?? null,
          bio: body.bio ?? null,
          category: body.category ?? null,
          profileImageUrl,
          isVerified: false,
        }),
      },
    });

    res.status(201).json({
      ok: true,
      data: {
        account: serializeOwnerInstagramAccount(account),
        verificationInstructions: `Place "${verificationCode}" temporarily in your Instagram bio, then run verification.`,
      },
    });
  })
);

// GET /api/v1/instagram/:id
instagramRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const account = await prisma.instagramAccount.findFirst({
      where: {
        id,
        userId: req.auth!.userId,
        status: { not: InstagramAccountStatus.UNLINKED },
      },
    });

    if (!account) {
      throw Errors.notFound('Instagram profile not found', 'INSTAGRAM_NOT_FOUND');
    }

    res.json({
      ok: true,
      data: { account: serializeOwnerInstagramAccount(account) },
    });
  })
);

// PATCH /api/v1/instagram/:id
instagramRouter.patch(
  '/:id',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = updateInstagramSchema.parse(req.body);

    const existing = await prisma.instagramAccount.findFirst({
      where: {
        id,
        userId: req.auth!.userId,
        status: InstagramAccountStatus.ACTIVE,
      },
    });

    if (!existing) {
      throw Errors.notFound('Active Instagram profile not found', 'INSTAGRAM_NOT_FOUND');
    }

    const nextDisplayName =
      body.displayName !== undefined ? body.displayName : existing.displayName;
    const nextBio = body.bio !== undefined ? body.bio : existing.bio;
    const nextCategory =
      body.category !== undefined ? body.category : existing.category;
    const nextImage =
      body.profileImageUrl !== undefined
        ? body.profileImageUrl || null
        : existing.profileImageUrl;

    const updated = await prisma.instagramAccount.update({
      where: { id: existing.id },
      data: {
        displayName: nextDisplayName,
        bio: nextBio,
        category: nextCategory,
        profileImageUrl: nextImage,
        messurgeScore: Math.max(
          existing.messurgeScore,
          computeBaseCompletenessScore({
            displayName: nextDisplayName,
            bio: nextBio,
            category: nextCategory,
            profileImageUrl: nextImage,
            isVerified: existing.isVerified,
          })
        ),
      },
    });

    res.json({
      ok: true,
      data: { account: serializeOwnerInstagramAccount(updated) },
    });
  })
);

// POST /api/v1/instagram/:id/verification-code
instagramRouter.post(
  '/:id/verification-code',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.instagramAccount.findFirst({
      where: {
        id,
        userId: req.auth!.userId,
        status: InstagramAccountStatus.ACTIVE,
      },
    });

    if (!existing) {
      throw Errors.notFound('Active Instagram profile not found', 'INSTAGRAM_NOT_FOUND');
    }

    if (existing.isVerified) {
      res.json({
        ok: true,
        data: {
          verified: true,
          message: 'This Instagram profile is already verified.',
        },
      });
      return;
    }

    const verificationCode = generateInstagramVerificationCode();
    const updated = await prisma.instagramAccount.update({
      where: { id: existing.id },
      data: { verificationCode },
    });

    res.json({
      ok: true,
      data: {
        account: serializeOwnerInstagramAccount(updated),
        verificationInstructions: `Place "${verificationCode}" temporarily in your Instagram bio, then tap Verify.`,
      },
    });
  })
);

// POST /api/v1/instagram/:id/verify-bio
instagramRouter.post(
  '/:id/verify-bio',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const body = verifyBioSchema.parse(req.body ?? {});

    const existing = await prisma.instagramAccount.findFirst({
      where: {
        id,
        userId: req.auth!.userId,
        status: InstagramAccountStatus.ACTIVE,
      },
    });

    if (!existing) {
      throw Errors.notFound('Active Instagram profile not found', 'INSTAGRAM_NOT_FOUND');
    }

    if (existing.isVerified) {
      res.json({
        ok: true,
        data: {
          verified: true,
          account: serializeOwnerInstagramAccount(existing),
        },
      });
      return;
    }

    if (!existing.verificationCode) {
      throw Errors.badRequest(
        'Generate a verification code first before verifying',
        'VERIFICATION_CODE_MISSING'
      );
    }

    let verified = false;
    if (env.isDevelopment && body.devConfirm === true) {
      verified = true;
    } else {
      const check = await checkPublicBioForCode(
        existing.username,
        existing.verificationCode
      );
      if (!check.reachable) {
        throw Errors.badRequest(
          'Could not fetch the public Instagram profile automatically. Ensure the account is public or request manual verification from Support.',
          'INSTAGRAM_PROFILE_UNREACHABLE'
        );
      }
      verified = check.matched;
    }

    if (!verified) {
      throw Errors.badRequest(
        `Verification code "${existing.verificationCode}" was not found in the public bio for @${existing.username}.`,
        'VERIFICATION_CODE_NOT_FOUND'
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.instagramAccount.update({
        where: { id: existing.id },
        data: {
          isVerified: true,
          verifiedAt: new Date(),
          verificationCode: null,
          messurgeScore: Math.max(
            existing.messurgeScore,
            computeBaseCompletenessScore({
              displayName: existing.displayName,
              bio: existing.bio,
              category: existing.category,
              profileImageUrl: existing.profileImageUrl,
              isVerified: true,
            })
          ),
        },
      });

      await createNotification(
        {
          userId: req.auth!.userId,
          category: NotificationCategory.PROFILE,
          title: 'Instagram profile verified',
          body: `@${existing.username} ownership is verified. You can now opt in to Discover.`,
          metadata: { instagramAccountId: existing.id },
        },
        tx
      );

      return saved;
    });

    res.json({
      ok: true,
      data: {
        verified: true,
        account: serializeOwnerInstagramAccount(updated),
      },
    });
  })
);

// PATCH /api/v1/instagram/:id/opt-in
instagramRouter.patch(
  '/:id/opt-in',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const { isOptedIn } = optInSchema.parse(req.body);

    const existing = await prisma.instagramAccount.findFirst({
      where: {
        id,
        userId: req.auth!.userId,
        status: InstagramAccountStatus.ACTIVE,
      },
    });

    if (!existing) {
      throw Errors.notFound('Active Instagram profile not found', 'INSTAGRAM_NOT_FOUND');
    }

    if (isOptedIn && !existing.isVerified) {
      throw Errors.badRequest(
        'Verify ownership of this Instagram profile before opting into Discover',
        'PROFILE_VERIFICATION_REQUIRED'
      );
    }

    if (!isOptedIn) {
      const runningCampaign = await prisma.campaign.findFirst({
        where: {
          instagramAccountId: existing.id,
          status: { in: [CampaignStatus.ACTIVE, CampaignStatus.PAUSED] },
        },
        select: { id: true, status: true },
      });

      if (runningCampaign) {
        throw Errors.conflict(
          'Cannot disable Discover visibility while a promotional campaign is active or paused for this profile',
          'ACTIVE_CAMPAIGN_EXISTS'
        );
      }
    }

    const updated = await prisma.instagramAccount.update({
      where: { id: existing.id },
      data: { isOptedIn },
    });

    res.json({
      ok: true,
      data: { account: serializeOwnerInstagramAccount(updated) },
    });
  })
);

// DELETE /api/v1/instagram/:id (Unlink profile)
instagramRouter.delete(
  '/:id',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.instagramAccount.findFirst({
      where: {
        id,
        userId: req.auth!.userId,
        status: { not: InstagramAccountStatus.UNLINKED },
      },
    });

    if (!existing) {
      throw Errors.notFound('Instagram profile not found', 'INSTAGRAM_NOT_FOUND');
    }

    const blockingCampaign = await prisma.campaign.findFirst({
      where: {
        instagramAccountId: existing.id,
        status: {
          in: [
            CampaignStatus.ACTIVE,
            CampaignStatus.PAUSED,
            CampaignStatus.AWAITING_VERIFICATION,
          ],
        },
      },
      select: { id: true, status: true },
    });

    if (blockingCampaign) {
      throw Errors.conflict(
        'Cannot unlink an Instagram profile with an active, paused, or payment-pending campaign',
        'ACTIVE_CAMPAIGN_BLOCKS_UNLINK'
      );
    }

    await prisma.instagramAccount.update({
      where: { id: existing.id },
      data: {
        status: InstagramAccountStatus.UNLINKED,
        isOptedIn: false,
        verificationCode: null,
      },
    });

    res.json({
      ok: true,
      data: { unlinked: true, id: existing.id },
    });
  })
);
