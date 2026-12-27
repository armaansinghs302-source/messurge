import { NotificationType, Prisma } from '@prisma/client';
import admin from 'firebase-admin';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';

let firebaseInitialized = false;

function initFirebaseIfConfigured(): boolean {
  if (firebaseInitialized) return true;
  if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) return false;
  try {
    const serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
    if (admin.apps.length === 0) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: env.FIREBASE_PROJECT_ID || serviceAccount.project_id,
      });
    }
    firebaseInitialized = true;
    return true;
  } catch (err) {
    logger.warn({ err }, 'Failed to initialize Firebase Admin SDK; push dispatch skipped');
    return false;
  }
}

export async function createUserNotification(
  params: {
    userId: string;
    type: NotificationType;
    title: string;
    body: string;
    data?: Record<string, unknown>;
  },
  tx?: Prisma.TransactionClient,
) {
  const client = tx ?? prisma;

  const profile = await client.userProfile.findUnique({
    where: { userId: params.userId },
    select: {
      notifyPoints: true,
      notifyCampaigns: true,
      notifyPayments: true,
      notifyPromotions: true,
      notifySecurity: true,
    },
  });

  // Security & core verification notifications always persist; optional channels respect user preferences
  const allowPush =
    params.type === NotificationType.SECURITY_ALERT ||
    params.type === NotificationType.EMAIL_VERIFICATION ||
    params.type === NotificationType.SUPPORT_RESPONSE ||
    (params.type === NotificationType.POINTS_EARNED && (profile?.notifyPoints ?? true)) ||
    (params.type === NotificationType.REFERRAL_REWARD && (profile?.notifyPoints ?? true)) ||
    ((params.type === NotificationType.CAMPAIGN_STARTED || params.type === NotificationType.CAMPAIGN_COMPLETED) &&
      (profile?.notifyCampaigns ?? true)) ||
    ((params.type === NotificationType.PAYMENT_PENDING ||
      params.type === NotificationType.PAYMENT_SUCCESS ||
      params.type === NotificationType.PAYMENT_FAILED) &&
      (profile?.notifyPayments ?? true)) ||
    (params.type === NotificationType.PROMOTION_OPPORTUNITY && (profile?.notifyPromotions ?? true)) ||
    params.type === NotificationType.REGISTRATION_SUCCESS;

  const notification = await client.notification.create({
    data: {
      userId: params.userId,
      type: params.type,
      title: params.title,
      body: params.body,
      data: (params.data ?? {}) as Prisma.InputJsonValue,
      pushSent: false,
    },
  });

  if (allowPush && !tx && initFirebaseIfConfigured()) {
    try {
      const tokens = await prisma.deviceToken.findMany({
        where: { userId: params.userId, isActive: true },
        select: { token: true },
      });
      if (tokens.length > 0) {
        await admin.messaging().sendEachForMulticast({
          tokens: tokens.map((t) => t.token),
          notification: { title: params.title, body: params.body },
          data: {
            notificationId: notification.id,
            type: params.type,
          },
        });
        await prisma.notification.update({
          where: { id: notification.id },
          data: { pushSent: true },
        });
      }
    } catch (err) {
      logger.warn({ err, userId: params.userId }, 'FCM push delivery failed; in-app notification preserved');
    }
  }

  return notification;
}
