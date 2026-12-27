import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { env } from '../../config/env';
import { requireAuth } from '../../middleware/auth';
import { writeActionLimiter } from '../../middleware/rateLimit';
import { asyncHandler, Errors } from '../../utils/errors';
import {
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notification.service';

export const notificationsRouter = Router();

notificationsRouter.use(requireAuth);

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

const fcmTokenSchema = z.object({
  fcmToken: z.string().trim().min(16).max(512),
});

const uuidParamSchema = z.string().uuid('Invalid notification ID');

// GET /api/v1/notifications
notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = listQuerySchema.parse(req.query);
    const userId = req.auth!.userId;

    if (!query.unreadOnly) {
      const result = await listUserNotifications(
        userId,
        query.page,
        query.limit
      );
      res.json({ ok: true, data: result });
      return;
    }

    const skip = (query.page - 1) * query.limit;
    const whereClause = { userId, isRead: false };

    const [items, total] = await Promise.all([
      prisma.notification.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
      prisma.notification.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items,
        unreadCount: total,
        pagination: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.ceil(total / query.limit),
        },
      },
    });
  })
);

// POST /api/v1/notifications/read-all
notificationsRouter.post(
  '/read-all',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const updatedCount = await markAllNotificationsRead(req.auth!.userId);
    res.json({
      ok: true,
      data: { updatedCount },
    });
  })
);

// POST /api/v1/notifications/fcm-token
notificationsRouter.post(
  '/fcm-token',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const { fcmToken } = fcmTokenSchema.parse(req.body);

    await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { fcmToken },
    });

    res.json({
      ok: true,
      data: {
        registered: true,
        pushConfigured: env.hasFcm,
      },
    });
  })
);

// DELETE /api/v1/notifications/fcm-token
notificationsRouter.delete(
  '/fcm-token',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    await prisma.user.update({
      where: { id: req.auth!.userId },
      data: { fcmToken: null },
    });

    res.json({
      ok: true,
      data: { cleared: true },
    });
  })
);

// PATCH /api/v1/notifications/:id/read
notificationsRouter.patch(
  '/:id/read',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = uuidParamSchema.parse(String(req.params.id));
    const updated = await markNotificationRead(req.auth!.userId, id);

    if (!updated) {
      throw Errors.notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
    }

    res.json({
      ok: true,
      data: { id, isRead: true },
    });
  })
);

// DELETE /api/v1/notifications/:id
notificationsRouter.delete(
  '/:id',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = uuidParamSchema.parse(String(req.params.id));
    const result = await prisma.notification.deleteMany({
      where: { id, userId: req.auth!.userId },
    });

    if (result.count === 0) {
      throw Errors.notFound('Notification not found', 'NOTIFICATION_NOT_FOUND');
    }

    res.json({
      ok: true,
      data: { deleted: true, id },
    });
  })
);
