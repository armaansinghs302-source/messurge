import {
  NotificationCategory,
  Prisma,
  UserRole,
  WalletTransactionStatus,
  WalletTransactionType,
} from '@prisma/client';
import { prisma } from '../../config/db';
import { recordAuditLog } from '../../utils/audit';
import { Errors } from '../../utils/errors';
import { createNotification } from '../notifications/notification.service';

interface LockedWalletRow {
  id: string;
  balance: number;
  totalEarned: number;
  totalSpent: number;
}

export interface WalletCreditInput {
  userId: string;
  amount: number;
  type: 'DISCOVERY_REWARD' | 'REFERRAL_REWARD' | 'ADMIN_CREDIT' | 'REFUND' | 'FOLLOW_REWARD' | 'TRANSFER_IN';
  idempotencyKey: string;
  description: string;
  referenceType?: string;
  referenceId?: string;
  createdByAdminId?: string;
  notify?: boolean;
}

export interface WalletDebitInput {
  userId: string;
  amount: number;
  type: 'CAMPAIGN_SPEND' | 'ADMIN_DEBIT' | 'TRANSFER_OUT' | 'PENALTY_DEBIT';
  idempotencyKey: string;
  description: string;
  referenceType?: string;
  referenceId?: string;
  createdByAdminId?: string;
  notify?: boolean;
}

async function lockWalletForUpdate(
  tx: Prisma.TransactionClient,
  userId: string
): Promise<LockedWalletRow> {
  let rows = await tx.$queryRaw<LockedWalletRow[]>`
    SELECT "id", "balance", "totalEarned", "totalSpent"
    FROM "WalletAccount"
    WHERE "userId" = ${userId}
    FOR UPDATE
  `;

  if (rows.length === 0) {
    // Ensure a shared wallet exists for valid accounts if created out-of-band
    const userExists = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!userExists) {
      throw Errors.notFound('User account not found', 'USER_NOT_FOUND');
    }

    await tx.walletAccount.upsert({
      where: { userId },
      update: {},
      create: { userId, balance: 0, totalEarned: 0, totalSpent: 0 },
    });

    rows = await tx.$queryRaw<LockedWalletRow[]>`
      SELECT "id", "balance", "totalEarned", "totalSpent"
      FROM "WalletAccount"
      WHERE "userId" = ${userId}
      FOR UPDATE
    `;
  }

  return rows[0];
}

export async function creditWalletTx(
  tx: Prisma.TransactionClient,
  input: WalletCreditInput
) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw Errors.badRequest(
      'Credit amount must be a positive integer',
      'INVALID_WALLET_AMOUNT'
    );
  }

  const existing = await tx.walletTransaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    const wallet = await tx.walletAccount.findUnique({
      where: { id: existing.walletId },
    });
    return {
      duplicate: true,
      transaction: existing,
      balance: wallet?.balance ?? existing.balanceAfter,
    };
  }

  const locked = await lockWalletForUpdate(tx, input.userId);
  const newBalance = locked.balance + input.amount;
  const countAsEarned =
    input.type === WalletTransactionType.DISCOVERY_REWARD ||
    input.type === WalletTransactionType.FOLLOW_REWARD ||
    input.type === WalletTransactionType.REFERRAL_REWARD ||
    input.type === WalletTransactionType.ADMIN_CREDIT;

  await tx.walletAccount.update({
    where: { id: locked.id },
    data: {
      balance: newBalance,
      ...(countAsEarned
        ? { totalEarned: locked.totalEarned + input.amount }
        : {}),
    },
  });

  const transaction = await tx.walletTransaction.create({
    data: {
      walletId: locked.id,
      userId: input.userId,
      type: input.type,
      status: WalletTransactionStatus.COMPLETED,
      amount: input.amount,
      balanceAfter: newBalance,
      idempotencyKey: input.idempotencyKey,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      description: input.description,
      createdByAdminId: input.createdByAdminId ?? null,
    },
  });

  if (input.notify !== false) {
    await createNotification(
      {
        userId: input.userId,
        category: NotificationCategory.WALLET,
        title: 'Points credited',
        body: `+${input.amount} points added to your MESSURGE wallet.`,
        metadata: {
          transactionId: transaction.id,
          type: input.type,
          amount: input.amount,
        },
      },
      tx
    );
  }

  return {
    duplicate: false,
    transaction,
    balance: newBalance,
  };
}

export async function debitWalletTx(
  tx: Prisma.TransactionClient,
  input: WalletDebitInput
) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw Errors.badRequest(
      'Debit amount must be a positive integer',
      'INVALID_WALLET_AMOUNT'
    );
  }

  const existing = await tx.walletTransaction.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    const wallet = await tx.walletAccount.findUnique({
      where: { id: existing.walletId },
    });
    return {
      duplicate: true,
      transaction: existing,
      balance: wallet?.balance ?? existing.balanceAfter,
    };
  }

  const locked = await lockWalletForUpdate(tx, input.userId);
  if (locked.balance < input.amount) {
    throw Errors.badRequest(
      'Insufficient MESSURGE points balance',
      'INSUFFICIENT_POINTS',
      {
        available: locked.balance,
        required: input.amount,
      }
    );
  }

  const newBalance = locked.balance - input.amount;

  await tx.walletAccount.update({
    where: { id: locked.id },
    data: {
      balance: newBalance,
      totalSpent: locked.totalSpent + input.amount,
    },
  });

  const transaction = await tx.walletTransaction.create({
    data: {
      walletId: locked.id,
      userId: input.userId,
      type: input.type,
      status: WalletTransactionStatus.COMPLETED,
      amount: -input.amount,
      balanceAfter: newBalance,
      idempotencyKey: input.idempotencyKey,
      referenceType: input.referenceType ?? null,
      referenceId: input.referenceId ?? null,
      description: input.description,
      createdByAdminId: input.createdByAdminId ?? null,
    },
  });

  if (input.notify !== false) {
    await createNotification(
      {
        userId: input.userId,
        category: NotificationCategory.WALLET,
        title: 'Points deducted',
        body: `${input.amount} points used from your MESSURGE wallet.`,
        metadata: {
          transactionId: transaction.id,
          type: input.type,
          amount: -input.amount,
        },
      },
      tx
    );
  }

  return {
    duplicate: false,
    transaction,
    balance: newBalance,
  };
}

export async function creditWallet(input: WalletCreditInput) {
  return prisma.$transaction((tx) => creditWalletTx(tx, input));
}

export async function debitWallet(input: WalletDebitInput) {
  return prisma.$transaction((tx) => debitWalletTx(tx, input));
}

export async function adminAdjustWallet(params: {
  targetUserId: string;
  deltaPoints: number;
  reason: string;
  idempotencyKey: string;
  adminUserId: string;
  adminRole: UserRole;
  ipAddress?: string | null;
}) {
  if (!Number.isInteger(params.deltaPoints) || params.deltaPoints === 0) {
    throw Errors.badRequest(
      'Adjustment amount must be a non-zero integer',
      'INVALID_ADJUSTMENT'
    );
  }

  const trimmedReason = params.reason.trim();
  if (trimmedReason.length < 5) {
    throw Errors.badRequest(
      'A clear administrative reason (at least 5 characters) is required',
      'REASON_REQUIRED'
    );
  }

  return prisma.$transaction(async (tx) => {
    const result =
      params.deltaPoints > 0
        ? await creditWalletTx(tx, {
            userId: params.targetUserId,
            amount: params.deltaPoints,
            type: WalletTransactionType.ADMIN_CREDIT,
            idempotencyKey: params.idempotencyKey,
            description: `Admin adjustment: ${trimmedReason}`,
            referenceType: 'ADMIN_ADJUSTMENT',
            createdByAdminId: params.adminUserId,
          })
        : await debitWalletTx(tx, {
            userId: params.targetUserId,
            amount: Math.abs(params.deltaPoints),
            type: WalletTransactionType.ADMIN_DEBIT,
            idempotencyKey: params.idempotencyKey,
            description: `Admin adjustment: ${trimmedReason}`,
            referenceType: 'ADMIN_ADJUSTMENT',
            createdByAdminId: params.adminUserId,
          });

    if (!result.duplicate) {
      await recordAuditLog(
        {
          actorUserId: params.adminUserId,
          actorRole: params.adminRole,
          action:
            params.deltaPoints > 0 ? 'WALLET_ADMIN_CREDIT' : 'WALLET_ADMIN_DEBIT',
          targetType: 'User',
          targetId: params.targetUserId,
          reason: trimmedReason,
          metadata: {
            deltaPoints: params.deltaPoints,
            transactionId: result.transaction.id,
            balanceAfter: result.balance,
          },
          ipAddress: params.ipAddress,
        },
        tx
      );
    }

    return result;
  });
}

export async function getWalletSummary(userId: string) {
  let wallet = await prisma.walletAccount.findUnique({
    where: { userId },
    select: {
      id: true,
      balance: true,
      totalEarned: true,
      totalSpent: true,
      updatedAt: true,
    },
  });

  if (!wallet) {
    wallet = await prisma.walletAccount.create({
      data: { userId, balance: 0, totalEarned: 0, totalSpent: 0 },
      select: {
        id: true,
        balance: true,
        totalEarned: true,
        totalSpent: true,
        updatedAt: true,
      },
    });
  }

  return wallet;
}

export async function listWalletTransactions(
  userId: string,
  page = 1,
  limit = 20
) {
  const safePage = Math.max(1, page);
  const safeLimit = Math.min(50, Math.max(1, limit));
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    prisma.walletTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip,
      take: safeLimit,
      select: {
        id: true,
        type: true,
        status: true,
        amount: true,
        balanceAfter: true,
        referenceType: true,
        referenceId: true,
        description: true,
        createdAt: true,
      },
    }),
    prisma.walletTransaction.count({ where: { userId } }),
  ]);

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
}


export async function applyPenaltyDebitTx(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    maxPenalty: number;
    idempotencyKey: string;
    description: string;
    referenceType?: string;
    referenceId?: string;
  }
) {
  const locked = await lockWalletForUpdate(tx, params.userId);
  const actualDebit = Math.min(locked.balance, Math.max(0, params.maxPenalty));
  if (actualDebit <= 0) {
    return { deducted: 0, balance: locked.balance };
  }
  const result = await debitWalletTx(tx, {
    userId: params.userId,
    amount: actualDebit,
    type: WalletTransactionType.PENALTY_DEBIT,
    idempotencyKey: params.idempotencyKey,
    description: params.description,
    referenceType: params.referenceType,
    referenceId: params.referenceId,
  });
  return { deducted: actualDebit, balance: result.balance };
}

export async function transferWalletPoints(params: {
  senderUserId: string;
  recipientIdentifier: string;
  amount: number;
  note?: string;
}) {
  if (!Number.isInteger(params.amount) || params.amount < 10) {
    throw Errors.badRequest(
      'Transfer amount must be an integer of at least 10 points',
      'INVALID_TRANSFER_AMOUNT'
    );
  }

  const rawTarget = params.recipientIdentifier.trim().replace(/^@+/, '').toLowerCase();
  if (!rawTarget) {
    throw Errors.badRequest(
      'Enter recipient email or linked Instagram @username',
      'RECIPIENT_REQUIRED'
    );
  }

  return prisma.$transaction(async (tx) => {
    const sender = await tx.user.findUnique({
      where: { id: params.senderUserId },
      select: { id: true, email: true, displayName: true, trustScore: true },
    });
    if (!sender) {
      throw Errors.notFound('Sender account not found', 'USER_NOT_FOUND');
    }
    if (sender.trustScore < 40) {
      throw Errors.forbidden(
        'Coin transfers require a Trust Score of at least 40',
        'TRUST_SCORE_TOO_LOW'
      );
    }

    let recipient = await tx.user.findFirst({
      where: { email: { equals: rawTarget, mode: 'insensitive' } },
      select: { id: true, email: true, displayName: true },
    });

    if (!recipient) {
      const ig = await tx.instagramAccount.findFirst({
        where: { username: { equals: rawTarget, mode: 'insensitive' } },
        select: {
          user: { select: { id: true, email: true, displayName: true } },
        },
      });
      recipient = ig?.user ?? null;
    }

    if (!recipient) {
      throw Errors.notFound(
        'No MESSURGE user found for that email or Instagram username',
        'RECIPIENT_NOT_FOUND'
      );
    }
    if (recipient.id === sender.id) {
      throw Errors.badRequest(
        'You cannot transfer coins to the same MESSURGE account',
        'SELF_TRANSFER_NOT_ALLOWED'
      );
    }

    // Lock both wallets in deterministic order to avoid deadlocks
    const orderedIds = [sender.id, recipient.id].sort();
    for (const uid of orderedIds) {
      await lockWalletForUpdate(tx, uid);
    }

    const transferKey = `transfer:${sender.id}:${recipient.id}:${Date.now()}`;
    const cleanNote = params.note?.trim() ? ` (${params.note.trim().slice(0, 80)})` : '';

    const debit = await debitWalletTx(tx, {
      userId: sender.id,
      amount: params.amount,
      type: WalletTransactionType.TRANSFER_OUT,
      idempotencyKey: `${transferKey}:out`,
      description: `Sent ${params.amount} coins to ${recipient.displayName}${cleanNote}`,
      referenceType: 'COIN_TRANSFER',
      referenceId: recipient.id,
    });

    const credit = await creditWalletTx(tx, {
      userId: recipient.id,
      amount: params.amount,
      type: WalletTransactionType.TRANSFER_IN,
      idempotencyKey: `${transferKey}:in`,
      description: `Received ${params.amount} coins from ${sender.displayName}${cleanNote}`,
      referenceType: 'COIN_TRANSFER',
      referenceId: sender.id,
    });

    return {
      amount: params.amount,
      senderBalance: debit.balance,
      recipient: {
        id: recipient.id,
        displayName: recipient.displayName,
      },
      creditTransactionId: credit.transaction.id,
    };
  });
}
