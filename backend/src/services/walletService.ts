import {
  Prisma,
  WalletAccount,
  WalletTransaction,
  WalletTransactionStatus,
  WalletTransactionType,
} from '@prisma/client';
import { BadRequestError, NotFoundError } from '../utils/errors.js';

interface LockedWalletRow {
  id: string;
  user_id: string;
  available_balance: number;
  pending_balance: number;
  total_earned: number;
  total_spent: number;
  version: number;
}

export interface WalletMutationResult {
  wallet: WalletAccount;
  transaction: WalletTransaction;
  deduplicated: boolean;
}

async function lockWalletForUpdate(tx: Prisma.TransactionClient, userId: string): Promise<LockedWalletRow> {
  const rows = await tx.$queryRaw<LockedWalletRow[]>`
    SELECT id, user_id, available_balance, pending_balance, total_earned, total_spent, version
    FROM wallet_accounts
    WHERE user_id = ${userId}
    FOR UPDATE
  `;
  if (!rows || rows.length === 0) {
    throw new NotFoundError('Shared wallet account not found for user', 'WALLET_NOT_FOUND');
  }
  return rows[0];
}

export async function creditWallet(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    amount: number;
    transactionType: WalletTransactionType;
    source: string;
    idempotencyKey: string;
    instagramAccountId?: string | null;
    campaignId?: string | null;
    paymentId?: string | null;
    rewardEventId?: string | null;
    referralId?: string | null;
    reversedTransactionId?: string | null;
    auditInfo?: Record<string, unknown>;
    expiresAt?: Date | null;
  },
): Promise<WalletMutationResult> {
  if (!Number.isInteger(params.amount) || params.amount <= 0) {
    throw new BadRequestError('Credit amount must be a positive integer', 'INVALID_AMOUNT');
  }

  const existingTx = await tx.walletTransaction.findUnique({
    where: { idempotencyKey: params.idempotencyKey },
  });
  if (existingTx) {
    const wallet = await tx.walletAccount.findUniqueOrThrow({ where: { userId: params.userId } });
    return { wallet, transaction: existingTx, deduplicated: true };
  }

  const locked = await lockWalletForUpdate(tx, params.userId);
  const balanceBefore = locked.available_balance;
  const balanceAfter = balanceBefore + params.amount;

  const isEarnedType =
    params.transactionType === WalletTransactionType.REWARD_EARN ||
    params.transactionType === WalletTransactionType.ONBOARDING_BONUS ||
    params.transactionType === WalletTransactionType.REFERRAL_BONUS ||
    params.transactionType === WalletTransactionType.PAYMENT_CREDIT;

  const wallet = await tx.walletAccount.update({
    where: { id: locked.id },
    data: {
      availableBalance: balanceAfter,
      ...(isEarnedType ? { totalEarned: { increment: params.amount } } : {}),
      version: { increment: 1 },
    },
  });

  const transaction = await tx.walletTransaction.create({
    data: {
      walletId: locked.id,
      userId: params.userId,
      amount: params.amount,
      balanceBefore,
      balanceAfter,
      transactionType: params.transactionType,
      source: params.source,
      instagramAccountId: params.instagramAccountId ?? null,
      campaignId: params.campaignId ?? null,
      paymentId: params.paymentId ?? null,
      rewardEventId: params.rewardEventId ?? null,
      referralId: params.referralId ?? null,
      reversedTransactionId: params.reversedTransactionId ?? null,
      status: WalletTransactionStatus.COMPLETED,
      idempotencyKey: params.idempotencyKey,
      auditInfo: (params.auditInfo ?? {}) as Prisma.InputJsonValue,
      expiresAt: params.expiresAt ?? null,
    },
  });

  return { wallet, transaction, deduplicated: false };
}

export async function debitWallet(
  tx: Prisma.TransactionClient,
  params: {
    userId: string;
    amount: number;
    transactionType: WalletTransactionType;
    source: string;
    idempotencyKey: string;
    instagramAccountId?: string | null;
    campaignId?: string | null;
    paymentId?: string | null;
    referralId?: string | null;
    reversedTransactionId?: string | null;
    allowPartialOnReversal?: boolean;
    auditInfo?: Record<string, unknown>;
  },
): Promise<WalletMutationResult> {
  if (!Number.isInteger(params.amount) || params.amount <= 0) {
    throw new BadRequestError('Debit amount must be a positive integer', 'INVALID_AMOUNT');
  }

  const existingTx = await tx.walletTransaction.findUnique({
    where: { idempotencyKey: params.idempotencyKey },
  });
  if (existingTx) {
    const wallet = await tx.walletAccount.findUniqueOrThrow({ where: { userId: params.userId } });
    return { wallet, transaction: existingTx, deduplicated: true };
  }

  const locked = await lockWalletForUpdate(tx, params.userId);
  const balanceBefore = locked.available_balance;

  let actualDebit = params.amount;
  let unrecoveredShortfall = 0;

  if (balanceBefore < params.amount) {
    if (params.allowPartialOnReversal) {
      actualDebit = balanceBefore;
      unrecoveredShortfall = params.amount - balanceBefore;
    } else {
      throw new BadRequestError(
        `Insufficient shared wallet points. Available: ${balanceBefore}, required: ${params.amount}`,
        'INSUFFICIENT_WALLET_BALANCE',
      );
    }
  }

  const balanceAfter = balanceBefore - actualDebit;
  const isSpentType = params.transactionType === WalletTransactionType.CAMPAIGN_SPEND;

  const wallet = await tx.walletAccount.update({
    where: { id: locked.id },
    data: {
      availableBalance: balanceAfter,
      ...(isSpentType ? { totalSpent: { increment: actualDebit } } : {}),
      version: { increment: 1 },
    },
  });

  const transaction = await tx.walletTransaction.create({
    data: {
      walletId: locked.id,
      userId: params.userId,
      amount: -actualDebit,
      balanceBefore,
      balanceAfter,
      transactionType: params.transactionType,
      source: params.source,
      instagramAccountId: params.instagramAccountId ?? null,
      campaignId: params.campaignId ?? null,
      paymentId: params.paymentId ?? null,
      referralId: params.referralId ?? null,
      reversedTransactionId: params.reversedTransactionId ?? null,
      status: WalletTransactionStatus.COMPLETED,
      idempotencyKey: params.idempotencyKey,
      auditInfo: {
        ...(params.auditInfo ?? {}),
        ...(unrecoveredShortfall > 0 ? { unrecoveredShortfall } : {}),
      } as Prisma.InputJsonValue,
    },
  });

  return { wallet, transaction, deduplicated: false };
}
