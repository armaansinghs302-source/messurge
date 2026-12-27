import { Router } from 'express';
import { env } from '../../config/env.js';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';

const router = Router();

router.get('/', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const data = await withSystemRls(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { referralCode: true },
      });

      const referrals = await tx.referral.findMany({
        where: { referrerUserId: userId },
        include: {
          referred: {
            select: {
              username: true,
              emailVerified: true,
              createdAt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      const rule = await tx.rewardRule.findUnique({ where: { key: 'REFERRAL_VERIFIED_USER' } });

      // Never disclose referred users' email addresses or private PII!
      const sanitizedHistory = referrals.map((r) => ({
        id: r.id,
        referredUsername: r.referred.username,
        referredEmailVerified: r.referred.emailVerified,
        status: r.status,
        rewardPoints: r.rewardPoints,
        createdAt: r.createdAt,
        rewardedAt: r.rewardedAt,
      }));

      return {
        referralCode: user.referralCode,
        shareLink: `${env.PUBLIC_SHARE_BASE_URL}/invite/${user.referralCode}`,
        rewardPerVerifiedReferral: rule?.pointsAmount ?? 0,
        stats: {
          totalInvited: referrals.length,
          verifiedCount: referrals.filter((r) => r.referred.emailVerified).length,
          rewardedCount: referrals.filter((r) => r.status === 'REWARDED').length,
          totalPointsEarned: referrals.reduce((sum, r) => sum + r.rewardPoints, 0),
        },
        history: sanitizedHistory,
      };
    });

    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
});

export const referralsRouter = router;
