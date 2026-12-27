import { paramStr } from '../../utils/params.js';
import { ReportReason } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { generateDiscoveryFeed } from '../../services/rankingService.js';
import { generateRandomToken, hashIdentifier } from '../../utils/crypto.js';
import { NotFoundError } from '../../utils/errors.js';

const router = Router();

const startSessionSchema = z.object({
  discoveryProfileId: z.string().uuid(),
  campaignId: z.string().uuid().nullable().optional(),
  deviceFingerprint: z.string().max(256).optional(),
});

const visitSchema = z.object({
  visitType: z.enum(['CARD_EXPAND', 'IG_LINK_OPEN']),
  campaignId: z.string().uuid().nullable().optional(),
  deviceFingerprint: z.string().max(256).optional(),
});

const skipSchema = z.object({
  campaignId: z.string().uuid().nullable().optional(),
});

const reportSchema = z.object({
  reason: z.nativeEnum(ReportReason),
  details: z.string().max(500).optional(),
});

router.get('/', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const category = req.query.category?.toString().trim() || undefined;
    const region = req.query.region?.toString().trim() || undefined;
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 30);

    const feed = await generateDiscoveryFeed({
      viewerUserId: userId,
      category,
      region,
      limit,
      ipHash: hashIdentifier(req.ip),
      deviceHash: hashIdentifier(req.headers['x-device-id']?.toString()),
    });

    return res.json({
      success: true,
      data: feed,
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/sessions/start',
  requireUserAuth,
  validateBody(startSessionSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.authUser!.userId;
      const ipHash = hashIdentifier(req.ip);
      const deviceHash = hashIdentifier(req.body.deviceFingerprint || req.headers['x-device-id']?.toString());

      const session = await withSystemRls(async (tx) => {
        const dp = await tx.discoveryProfile.findUnique({
          where: { id: req.body.discoveryProfileId },
          include: { instagramAccount: { select: { userId: true } } },
        });
        if (!dp || !dp.isEligible || !dp.optedIn) {
          throw new NotFoundError('Discovery profile not available');
        }
        if (dp.instagramAccount.userId === userId) {
          throw new NotFoundError('Cannot start discovery session on your own profile');
        }

        const token = generateRandomToken(24);
        return tx.discoverySession.create({
          data: {
            viewerUserId: userId,
            discoveryProfileId: dp.id,
            campaignId: req.body.campaignId ?? null,
            sessionToken: token,
            ipHash,
            deviceHash,
          },
        });
      });

      return res.status(201).json({
        success: true,
        data: {
          sessionId: session.id,
          sessionToken: session.sessionToken,
          startedAt: session.startedAt,
        },
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/profiles/:id/visit',
  requireUserAuth,
  validateBody(visitSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.authUser!.userId;
      const discoveryProfileId = paramStr(req.params.id);
      const ipHash = hashIdentifier(req.ip);
      const deviceHash = hashIdentifier(req.body.deviceFingerprint || req.headers['x-device-id']?.toString());

      const result = await withSystemRls(async (tx) => {
        const dp = await tx.discoveryProfile.findUnique({
          where: { id: discoveryProfileId },
          include: { instagramAccount: { select: { userId: true } } },
        });
        if (!dp) throw new NotFoundError('Discovery profile not found');
        if (dp.instagramAccount.userId === userId) {
          return { recorded: false, reason: 'SELF_VISIT_IGNORED' };
        }

        const priorVisit = await tx.profileVisit.findFirst({
          where: { viewerUserId: userId, discoveryProfileId },
        });
        const isUniqueVisitor = !priorVisit;

        await tx.profileVisit.create({
          data: {
            viewerUserId: userId,
            discoveryProfileId,
            campaignId: req.body.campaignId ?? null,
            visitType: req.body.visitType,
            isUniqueVisitor,
            ipHash,
            deviceHash,
          },
        });

        await tx.discoveryProfile.update({
          where: { id: discoveryProfileId },
          data: {
            ...(isUniqueVisitor ? { totalUniqueVisits: { increment: 1 } } : {}),
            ...(req.body.visitType === 'IG_LINK_OPEN' ? { totalLinkOpens: { increment: 1 } } : {}),
            lastActiveAt: new Date(),
          },
        });

        if (req.body.campaignId) {
          await tx.campaign.updateMany({
            where: { id: req.body.campaignId },
            data: {
              ...(isUniqueVisitor ? { uniqueVisitsCount: { increment: 1 } } : {}),
              ...(req.body.visitType === 'IG_LINK_OPEN' ? { linkOpensCount: { increment: 1 } } : {}),
            },
          });
          await tx.campaignEvent.create({
            data: {
              campaignId: req.body.campaignId,
              eventType: req.body.visitType === 'IG_LINK_OPEN' ? 'LINK_OPEN' : 'UNIQUE_VISIT',
              actorType: 'USER',
              metadata: { isUniqueVisitor },
            },
          });
        }

        return {
          recorded: true,
          isUniqueVisitor,
          visitType: req.body.visitType,
          instagramUrl: `https://www.instagram.com/${dp.username}/`,
        };
      });

      return res.json({ success: true, data: result });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/profiles/:id/skip',
  requireUserAuth,
  validateBody(skipSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const discoveryProfileId = paramStr(req.params.id);
      await withSystemRls(async (tx) => {
        const dp = await tx.discoveryProfile.findUnique({ where: { id: discoveryProfileId } });
        if (!dp) throw new NotFoundError('Discovery profile not found');
        await tx.discoveryProfile.update({
          where: { id: discoveryProfileId },
          data: { totalSkips: { increment: 1 } },
        });
      });
      return res.json({ success: true, data: { skipped: true } });
    } catch (err) {
      return next(err);
    }
  },
);

router.post('/profiles/:id/save', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const discoveryProfileId = paramStr(req.params.id);

    await withSystemRls(async (tx) => {
      const dp = await tx.discoveryProfile.findUnique({ where: { id: discoveryProfileId } });
      if (!dp) throw new NotFoundError('Discovery profile not found');

      const existing = await tx.savedProfile.findUnique({
        where: { userId_discoveryProfileId: { userId, discoveryProfileId } },
      });
      if (!existing) {
        await tx.savedProfile.create({ data: { userId, discoveryProfileId } });
        await tx.discoveryProfile.update({
          where: { id: discoveryProfileId },
          data: { totalSaves: { increment: 1 } },
        });
      }
    });

    return res.json({ success: true, data: { saved: true } });
  } catch (err) {
    return next(err);
  }
});

router.delete('/profiles/:id/save', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const discoveryProfileId = paramStr(req.params.id);

    await withSystemRls(async (tx) => {
      const deleted = await tx.savedProfile.deleteMany({
        where: { userId, discoveryProfileId },
      });
      if (deleted.count > 0) {
        await tx.discoveryProfile.updateMany({
          where: { id: discoveryProfileId, totalSaves: { gt: 0 } },
          data: { totalSaves: { decrement: 1 } },
        });
      }
    });

    return res.json({ success: true, data: { saved: false } });
  } catch (err) {
    return next(err);
  }
});

router.get('/saved', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const saved = await withSystemRls((tx) =>
      tx.savedProfile.findMany({
        where: { userId },
        include: {
          discoveryProfile: {
            select: {
              id: true,
              username: true,
              displayName: true,
              bio: true,
              profileImageUrl: true,
              category: true,
              region: true,
              followersCount: true,
              followersVerified: true,
              followersLastSyncedAt: true,
              messurgeScore: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
    );

    return res.json({
      success: true,
      data: saved.map((s) => ({
        savedAt: s.createdAt,
        profile: {
          ...s.discoveryProfile,
          followersCount: s.discoveryProfile.followersVerified ? s.discoveryProfile.followersCount : null,
          followersDisplay:
            s.discoveryProfile.followersVerified && s.discoveryProfile.followersCount !== null
              ? `${s.discoveryProfile.followersCount}`
              : 'Not verified',
        },
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/history', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const history = await withSystemRls((tx) =>
      tx.discoveryImpression.findMany({
        where: { viewerUserId: userId },
        include: {
          discoveryProfile: {
            select: {
              id: true,
              username: true,
              displayName: true,
              profileImageUrl: true,
              category: true,
              region: true,
              messurgeScore: true,
              followersVerified: true,
              followersCount: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    );

    return res.json({
      success: true,
      data: history.map((h) => ({
        impressionId: h.id,
        viewedAt: h.createdAt,
        badge: h.isPromoted ? 'PROMOTED' : 'RECOMMENDED',
        profile: {
          ...h.discoveryProfile,
          followersCount: h.discoveryProfile.followersVerified ? h.discoveryProfile.followersCount : null,
          followersDisplay:
            h.discoveryProfile.followersVerified && h.discoveryProfile.followersCount !== null
              ? `${h.discoveryProfile.followersCount}`
              : 'Not verified',
        },
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/profiles/:id/report',
  requireUserAuth,
  validateBody(reportSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.authUser!.userId;
      const discoveryProfileId = paramStr(req.params.id);

      const report = await withSystemRls(async (tx) => {
        const dp = await tx.discoveryProfile.findUnique({ where: { id: discoveryProfileId } });
        if (!dp) throw new NotFoundError('Discovery profile not found');

        const created = await tx.report.create({
          data: {
            reporterUserId: userId,
            discoveryProfileId,
            reason: req.body.reason,
            details: req.body.details || null,
          },
        });

        const updatedDp = await tx.discoveryProfile.update({
          where: { id: discoveryProfileId },
          data: { totalReports: { increment: 1 } },
        });

        if (updatedDp.totalReports >= 5) {
          await tx.discoveryProfile.update({
            where: { id: discoveryProfileId },
            data: { isEligible: false },
          });
        }

        return created;
      });

      return res.status(201).json({ success: true, data: report });
    } catch (err) {
      return next(err);
    }
  },
);

export const discoveryRouter = router;
