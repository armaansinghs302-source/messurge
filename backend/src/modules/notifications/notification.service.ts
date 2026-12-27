import crypto from 'crypto';
import type { NotificationCategory, Prisma } from '@prisma/client';
import { prisma } from '../../config/db';
import { env } from '../../config/env';

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface CreateNotificationInput {
  userId: string;
  category: NotificationCategory;
  title: string;
  body: string;
  metadata?: Prisma.InputJsonValue;
  sendPush?: boolean;
}

// Cached Google OAuth2 access token for FCM HTTP v1
let cachedFcmToken: { token: string; expiresAt: number } | null = null;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getFcmAccessToken(): Promise<string | null> {
  if (!env.hasFcm) return null;

  const now = Date.now();
  if (cachedFcmToken && cachedFcmToken.expiresAt > now + 60_000) {
    return cachedFcmToken.token;
  }

  try {
    const iat = Math.floor(now / 1000);
    const exp = iat + 3600;

    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = base64UrlEncode(
      JSON.stringify({
        iss: env.FCM_CLIENT_EMAIL,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat,
        exp,
      })
    );

    const unsignedJwt = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsignedJwt);
    const signature = base64UrlEncode(signer.sign(env.FCM_PRIVATE_KEY!));
    const assertion = `${unsignedJwt}.${signature}`;

    const form = new URLSearchParams();
    form.set('grant_type', 'urn:ietf:params:oauth:grant-type:jwt-bearer');
    form.set('assertion', assertion);

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form,
    });

    if (!res.ok) {
      console.warn(`[fcm] OAuth token request failed: HTTP ${res.status}`);
      return null;
    }

    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
    };

    if (!data.access_token) return null;

    cachedFcmToken = {
      token: data.access_token,
      expiresAt: now + (data.expires_in ?? 3600) * 1000,
    };
    return cachedFcmToken.token;
  } catch (err) {
    console.warn('[fcm] Failed to acquire OAuth token:', err);
    return null;
  }
}

async function sendFcmPush(params: {
  fcmToken: string;
  category: NotificationCategory;
  title: string;
  body: string;
}): Promise<void> {
  if (!env.hasFcm) return;

  const accessToken = await getFcmAccessToken();
  if (!accessToken) return;

  try {
    const url = `https://fcm.googleapis.com/v1/projects/${env.FCM_PROJECT_ID}/messages:send`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token: params.fcmToken,
          notification: {
            title: params.title,
            body: params.body,
          },
          data: {
            category: params.category,
          },
          android: {
            priority: 'normal',
            notification: {
              visibility: 'PRIVATE',
            },
          },
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn(`[fcm] Push send failed (${res.status}): ${errText.slice(0, 200)}`);
    }
  } catch (err) {
    console.warn('[fcm] Push send error:', err);
  }
}

export async function createNotification(
  input: CreateNotificationInput,
  db: DbClient = prisma
) {
  const notification = await db.notification.create({
    data: {
      userId: input.userId,
      category: input.category,
      title: input.title,
      body: input.body,
      metadata: input.metadata ?? undefined,
    },
  });

  // Fire-and-forget push notification (never blocks or fails core transaction)
  if (input.sendPush !== false && env.hasFcm) {
    prisma.user
      .findUnique({
        where: { id: input.userId },
        select: { fcmToken: true },
      })
      .then((user) => {
        if (user?.fcmToken) {
          return sendFcmPush({
            fcmToken: user.fcmToken,
            category: input.category,
            title: input.title,
            body: input.body,
          });
        }
        return undefined;
      })
      .catch((err) => console.warn('[fcm] Lookup error:', err));
  }

  return notification;
}

export async function listUserNotifications(
  userId: string,
  page = 1,
  limit = 20
) {
  const safePage = Math.max(1, page);
  const safeLimit = Math.min(50, Math.max(1, limit));
  const skip = (safePage - 1) * safeLimit;

  const [items, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip,
      take: safeLimit,
    }),
    prisma.notification.count({ where: { userId } }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);

  return {
    items,
    unreadCount,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}

export async function markNotificationRead(
  userId: string,
  notificationId: string
): Promise<boolean> {
  const result = await prisma.notification.updateMany({
    where: { id: notificationId, userId },
    data: { isRead: true },
  });
  return result.count > 0;
}

export async function markAllNotificationsRead(userId: string): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true },
  });
  return result.count;
}
