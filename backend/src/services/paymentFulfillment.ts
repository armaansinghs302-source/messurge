import {
  NotificationType,
  PaymentStatus,
  Prisma,
  SubscriptionStatus,
  WalletTransactionType,
} from '@prisma/client';
import { activateCampaignInTx } from './campaignScheduler.js';
import { createUserNotification } from './notificationService.js';
import { creditWallet } from './walletService.js';

export async function fulfillVerifiedPaymentInTx(
  tx: Prisma.TransactionClient,
  params: {
    paymentId: string;
    actorType: 'ADMIN' | 'PAYMENT_SYSTEM';
    actorId?: string | null;
    providerPaymentId?: string;
  },
) {
  const payment = await tx.payment.findUnique({
    where: { id: params.paymentId },
    include: {
      package: true,
      subscriptionPlan: true,
      campaign: true,
    },
  });

  if (!payment) {
    return { found: false, alreadyProcessed: false, payment: null };
  }

  // Atomic CAS transition: only PENDING or AWAITING_VERIFICATION can transition to PAID
  const transitioned = await tx.payment.updateMany({
    where: {
      id: payment.id,
      status: { in: [PaymentStatus.PENDING, PaymentStatus.AWAITING_VERIFICATION] },
    },
    data: {
      status: PaymentStatus.PAID,
      verifiedAt: new Date(),
      ...(params.providerPaymentId ? { providerPaymentId: params.providerPaymentId } : {}),
    },
  });

  if (transitioned.count === 0) {
    return { found: true, alreadyProcessed: true, payment };
  }

  if (payment.purpose === 'CAMPAIGN_PACKAGE' && payment.campaignId && payment.package) {
    if (payment.campaign) {
      await tx.discoveryProfile.updateMany({
        where: { instagramAccountId: payment.campaign.instagramAccountId },
        data: { optedIn: true, isEligible: true },
      });
    }
    await activateCampaignInTx(tx, {
      campaignId: payment.campaignId,
      durationDays: payment.package.durationDays,
      actorType: params.actorType,
      actorId: params.actorId ?? null,
    });
  } else if (payment.purpose === 'POINTS_PACK' && payment.pointsToCredit > 0) {
    await creditWallet(tx, {
      userId: payment.userId,
      amount: payment.pointsToCredit,
      transactionType: WalletTransactionType.PAYMENT_CREDIT,
      source: 'PAYMENT_POINTS_PACK',
      idempotencyKey: `payment:${payment.id}`,
      paymentId: payment.id,
      auditInfo: { orderCode: payment.orderCode },
    });
  } else if (payment.purpose === 'PREMIUM_SUBSCRIPTION' && payment.subscriptionPlan) {
    const startsAt = new Date();
    const expiresAt = new Date(startsAt.getTime() + payment.subscriptionPlan.durationDays * 86400000);
    await tx.subscription.create({
      data: {
        userId: payment.userId,
        planId: payment.subscriptionPlan.id,
        paymentId: payment.id,
        status: SubscriptionStatus.ACTIVE,
        startsAt,
        expiresAt,
      },
    });
  }

  await createUserNotification(
    {
      userId: payment.userId,
      type: NotificationType.PAYMENT_SUCCESS,
      title: 'Payment Verified',
      body: `Order ${payment.orderCode} has been verified and activated.`,
      data: { paymentId: payment.id, orderCode: payment.orderCode, campaignId: payment.campaignId },
    },
    tx,
  );

  const updatedPayment = await tx.payment.findUnique({ where: { id: payment.id } });
  return { found: true, alreadyProcessed: false, payment: updatedPayment };
}
