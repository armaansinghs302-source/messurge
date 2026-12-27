import type { Prisma, UserRole } from '@prisma/client';
import { prisma } from '../config/db';
import { env } from '../config/env';

type DbClient = Prisma.TransactionClient | typeof prisma;

export interface AuditLogInput {
  actorUserId: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  reason?: string | null;
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string | null;
}

export async function recordAuditLog(
  input: AuditLogInput,
  db: DbClient = prisma
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason ?? null,
      metadata: input.metadata ?? undefined,
      ipAddress: input.ipAddress ?? null,
    },
  });
}

// Short TTL cache to protect Supabase free-tier query budget
const SETTINGS_TTL_MS = 30_000;
const settingsCache = new Map<string, { value: unknown; expiresAt: number }>();

export async function getSystemSetting<T>(
  key: string,
  fallback: T
): Promise<T> {
  const now = Date.now();
  const cached = settingsCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.value as T;
  }

  try {
    const row = await prisma.systemSetting.findUnique({ where: { key } });
    const value = row ? (row.value as T) : fallback;
    settingsCache.set(key, { value, expiresAt: now + SETTINGS_TTL_MS });
    return value;
  } catch {
    return fallback;
  }
}

export async function setSystemSetting(params: {
  key: string;
  value: Prisma.InputJsonValue;
  description?: string;
  adminUserId: string;
  adminRole: UserRole;
  reason?: string;
  ipAddress?: string | null;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.systemSetting.upsert({
      where: { key: params.key },
      update: {
        value: params.value,
        description: params.description,
        updatedByAdminId: params.adminUserId,
      },
      create: {
        key: params.key,
        value: params.value,
        description: params.description,
        updatedByAdminId: params.adminUserId,
      },
    });

    await recordAuditLog(
      {
        actorUserId: params.adminUserId,
        actorRole: params.adminRole,
        action: 'SYSTEM_SETTING_UPDATED',
        targetType: 'SystemSetting',
        targetId: params.key,
        reason: params.reason ?? 'Configuration updated',
        metadata: { value: params.value },
        ipAddress: params.ipAddress,
      },
      tx
    );
  });

  settingsCache.delete(params.key);
}

export function clearSettingsCache(key?: string): void {
  if (key) {
    settingsCache.delete(key);
  } else {
    settingsCache.clear();
  }
}

export interface RankingWeights {
  campaignActivity: number;
  genuineVisits: number;
  viewerInterest: number;
  profileCompleteness: number;
  recentActivity: number;
  qualityCompliance: number;
}

export const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  campaignActivity: 0.3,
  genuineVisits: 0.2,
  viewerInterest: 0.2,
  profileCompleteness: 0.1,
  recentActivity: 0.1,
  qualityCompliance: 0.1,
};

export async function getMaxUsersLimit(): Promise<number> {
  const val = await getSystemSetting<number>('max_users', env.MAX_USERS);
  return typeof val === 'number' && val > 0 ? val : env.MAX_USERS;
}

export async function getMaxInstagramLinksLimit(): Promise<number> {
  const val = await getSystemSetting<number>(
    'max_instagram_links_per_user',
    env.MAX_INSTAGRAM_LINKS_PER_USER
  );
  return typeof val === 'number' && val > 0
    ? val
    : env.MAX_INSTAGRAM_LINKS_PER_USER;
}

export async function getRankingWeights(): Promise<RankingWeights> {
  return getSystemSetting<RankingWeights>(
    'ranking_weights',
    DEFAULT_RANKING_WEIGHTS
  );
}
