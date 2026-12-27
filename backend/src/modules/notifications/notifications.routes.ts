import { paramStr } from '../../utils/params.js';
import { Router } from 'express';
import { z } from 'zod';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { NotFoundError } from '../../utils/errors.js';

const router = Router();

const deviceTokenSchema = z.object({
  token: z.string().min(10).max(512),
  platform: z.enum(['ANDROID', 'WEB']).optional().default('ANDROID'),
});

router.get('/', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const notifications = await withSystemRls((tx) =>
      tx.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    );
    const unreadCount = notifications.filter((n) => !n.isRead).length;
    return res.json({ success: true, data: { unreadCount, items: notifications } });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/read', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    await withSystemRls(async (tx) => {
      const updated = await tx.notification.updateMany({
        where: { id: paramStr(req.params.id), userId },
        data: { isRead: true },
      });
      if (updated.count === 0) throw new NotFoundError('Notification not found');
    });
    return res.json({ success: true, data: { read: true } });
  } catch (err) {
    return next(err);
  }
});

router.post('/read-all', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    await withSystemRls((tx) =>
      tx.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true },
      }),
    );
    return res.json({ success: true, data: { readAll: true } });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/device-token',
  requireUserAuth,
  validateBody(deviceTokenSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.authUser!.userId;
      const tokenRecord = await withSystemRls((tx) =>
        tx.deviceToken.upsert({
          where: { token: req.body.token },
          update: { userId, platform: req.body.platform, isActive: true },
          create: { userId, token: req.body.token, platform: req.body.platform, isActive: true },
        }),
      );
      return res.json({ success: true, data: tokenRecord });
    } catch (err) {
      return next(err);
    }
  },
);

export const notificationsRouter = router;
