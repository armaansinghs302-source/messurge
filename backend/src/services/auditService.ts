import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma.js';

export interface AuditLogInput {
  actorType: 'ADMIN' | 'USER' | 'SYSTEM';
  actorId?: string | null;
  adminUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  previousState?: unknown;
  newState?: unknown;
  ipHash?: string | null;
  userAgent?: string | null;
}

export async function recordAuditLog(
  input: AuditLogInput,
  tx?: Prisma.TransactionClient,
): Promise<void> {
  const client = tx ?? prisma;
  await client.auditLog.create({
    data: {
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      adminUserId: input.adminUserId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      previousState: input.previousState === undefined ? undefined : (input.previousState as Prisma.InputJsonValue),
      newState: input.newState === undefined ? undefined : (input.newState as Prisma.InputJsonValue),
      ipHash: input.ipHash ?? null,
      userAgent: input.userAgent ?? null,
    },
  });
}
