import { Router } from 'express';
import { prisma } from '../../config/prisma.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const packages = await prisma.campaignPackage.findMany({
      where: { isActive: true },
      orderBy: { priceInrPaise: 'asc' },
    });

    return res.json({
      success: true,
      data: packages.map((pkg) => ({
        ...pkg,
        priceInr: pkg.priceInrPaise / 100,
        exposureDisclaimer:
          'Impression allowance is the maximum campaign delivery cap; followers are voluntary and never guaranteed.',
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/subscription-plans', async (_req, res, next) => {
  try {
    const plans = await prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { priceInrPaise: 'asc' },
    });

    return res.json({
      success: true,
      data: plans.map((plan) => ({
        ...plan,
        priceInr: plan.priceInrPaise / 100,
        disclaimer: 'Membership unlocks higher account/discovery limits and analytics. Does not guarantee followers.',
      })),
    });
  } catch (err) {
    return next(err);
  }
});

export const packagesRouter = router;
