import { paramStr } from '../../utils/params.js';
import {
  CampaignStatus,
  FundingSource,
  InstagramAccountStatus,
  InstagramVerificationStatus,
  NotificationType,
  PaymentMethod,
  PaymentPurpose,
  PaymentStatus,
  Prisma,
  VerificationDecision,
} from '@prisma/client';
import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { recordAuditLog } from '../../services/auditService.js';
import { createUserNotification } from '../../services/notificationService.js';
import { fulfillVerifiedPaymentInTx } from '../../services/paymentFulfillment.js';
import { getPaymentProvider } from '../../services/paymentProvider.js';
import { generateOrderCode } from '../../utils/crypto.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
} from '../../utils/errors.js';

const router = Router();

const POINTS_PACKS: Record<string, { name: string; priceInrPaise: number; points: number }> = {
  'points-250': { name: '250 MESSURGE Points', priceInrPaise: 9900, points: 250 },
  'points-600': { name: '600 MESSURGE Points', priceInrPaise: 19900, points: 600 },
  'points-1200': { name: '1,200 MESSURGE Points', priceInrPaise: 34900, points: 1200 },
};

const createOrderSchema = z.object({
  purpose: z.nativeEnum(PaymentPurpose),
  paymentMethod: z.enum(['GPAY_UPI', 'RAZORPAY', 'GOOGLE_PLAY']),
  instagramAccountId: z.string().uuid().optional(),
  packageId: z.string().uuid().optional(),
  pointsPackSlug: z.string().optional(),
  subscriptionPlanId: z.string().uuid().optional(),
  idempotencyKey: z.string().min(8).max(128),
});

const submitUtrSchema = z.object({
  upiTransactionRef: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{10,35}$/, 'Please provide a valid 10–35 character UPI transaction / UTR reference'),
  customerNote: z.string().max(300).optional(),
});

const googlePlayVerifySchema = z.object({
  orderId: z.string().uuid(),
  purchaseToken: z.string().min(10),
  productId: z.string().min(2),
});

router.get('/points-packs', (_req, res) => {
  const packs = Object.entries(POINTS_PACKS).map(([slug, p]) => ({
    slug,
    name: p.name,
    priceInrPaise: p.priceInrPaise,
    priceInr: p.priceInrPaise / 100,
    points: p.points,
  }));
  res.json({ success: true, data: packs });
});

router.post('/orders', requireUserAuth, validateBody(createOrderSchema), async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const method = req.body.paymentMethod as PaymentMethod;

    const result = await withSystemRls(async (tx) => {
      const existing = await tx.payment.findUnique({
        where: { idempotencyKey: req.body.idempotencyKey },
        include: { campaign: true, package: true },
      });
      if (existing) {
        if (existing.userId !== userId) {
          throw new ConflictError('Idempotency key conflict');
        }
        const provider = getPaymentProvider(existing.paymentMethod as 'GPAY_UPI' | 'RAZORPAY' | 'GOOGLE_PLAY');
        const instructions = await provider.buildCheckoutInstructions(tx, {
          orderCode: existing.orderCode,
          amountPaise: existing.amountPaise,
          currency: existing.currency,
          description: existing.purpose,
        });
        return { payment: existing, campaign: existing.campaign, checkoutInstructions: instructions, deduplicated: true };
      }

      let amountPaise = 0;
      let campaignId: string | null = null;
      let packageId: string | null = null;
      let subscriptionPlanId: string | null = null;
      let pointsToCredit = 0;
      let description = 'MESSURGE Order';

      if (req.body.purpose === PaymentPurpose.CAMPAIGN_PACKAGE) {
        if (!req.body.instagramAccountId || !req.body.packageId) {
          throw new BadRequestError('instagramAccountId and packageId are required for campaign orders');
        }
        const ig = await tx.instagramAccount.findFirst({
          where: { id: req.body.instagramAccountId, userId, deletedAt: null },
        });
        if (!ig) {
          throw new ForbiddenError('Selected Instagram profile does not belong to your account');
        }
        if (ig.status !== InstagramAccountStatus.ACTIVE) {
          throw new BadRequestError('Selected Instagram profile is paused or suspended');
        }
        if (ig.verificationStatus !== InstagramVerificationStatus.VERIFIED) {
          throw new BadRequestError('Verify Instagram profile ownership before purchasing a campaign');
        }

        const pkg = await tx.campaignPackage.findFirst({
          where: { id: req.body.packageId, isActive: true },
        });
        if (!pkg) throw new NotFoundError('Promotion package not found');

        amountPaise = pkg.priceInrPaise;
        packageId = pkg.id;
        description = `${pkg.name} promotion for @${ig.username}`;

        const pendingCampaign = await tx.campaign.create({
          data: {
            id: uuidv4(),
            userId,
            instagramAccountId: ig.id,
            packageId: pkg.id,
            name: `${pkg.name} • @${ig.username}`,
            status: CampaignStatus.PENDING,
            fundingSource: method === 'GPAY_UPI' ? FundingSource.GPAY_UPI : method === 'GOOGLE_PLAY' ? FundingSource.GOOGLE_PLAY : FundingSource.GATEWAY,
            pointsSpent: 0,
            amountPaidPaise: amountPaise,
            maxImpressions: pkg.maxImpressions,
            priorityWeight: pkg.priorityWeight,
          },
        });
        campaignId = pendingCampaign.id;

        await tx.campaignEvent.create({
          data: {
            campaignId: pendingCampaign.id,
            eventType: 'CREATED',
            actorType: 'USER',
            actorId: userId,
            metadata: { status: 'PENDING_PAYMENT' },
          },
        });
      } else if (req.body.purpose === PaymentPurpose.POINTS_PACK) {
        const pack = req.body.pointsPackSlug ? POINTS_PACKS[req.body.pointsPackSlug] : null;
        if (!pack) {
          throw new BadRequestError('Valid pointsPackSlug is required');
        }
        amountPaise = pack.priceInrPaise;
        pointsToCredit = pack.points;
        description = pack.name;
      } else if (req.body.purpose === PaymentPurpose.PREMIUM_SUBSCRIPTION) {
        if (!req.body.subscriptionPlanId) {
          throw new BadRequestError('subscriptionPlanId is required');
        }
        const plan = await tx.subscriptionPlan.findFirst({
          where: { id: req.body.subscriptionPlanId, isActive: true },
        });
        if (!plan) throw new NotFoundError('Subscription plan not found');
        amountPaise = plan.priceInrPaise;
        subscriptionPlanId = plan.id;
        description = `${plan.name} Membership`;
      }

      const provider = getPaymentProvider(method as 'GPAY_UPI' | 'RAZORPAY' | 'GOOGLE_PLAY');
      const orderCode = generateOrderCode();
      const checkoutInstructions = await provider.buildCheckoutInstructions(tx, {
        orderCode,
        amountPaise,
        currency: 'INR',
        description,
      });

      const payment = await tx.payment.create({
        data: {
          orderCode,
          userId,
          campaignId,
          packageId,
          subscriptionPlanId,
          purpose: req.body.purpose,
          amountPaise,
          currency: 'INR',
          paymentMethod: method,
          providerName: provider.name,
          status: PaymentStatus.PENDING,
          pointsToCredit,
          idempotencyKey: req.body.idempotencyKey,
          metadata: { description },
        },
        include: { campaign: true, package: true, subscriptionPlan: true },
      });

      return { payment, campaign: payment.campaign, checkoutInstructions, deduplicated: false };
    });

    return res.status(201).json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/orders/:id/submit-utr',
  requireUserAuth,
  validateBody(submitUtrSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.authUser!.userId;
      const paymentId = paramStr(req.params.id);
      const normalizedUtr = req.body.upiTransactionRef.trim().toUpperCase();

      const updated = await withSystemRls(async (tx) => {
        const payment = await tx.payment.findFirst({
          where: { id: paymentId, userId },
        });
        if (!payment) {
          throw new NotFoundError('Payment order not found');
        }
        if (payment.paymentMethod !== PaymentMethod.GPAY_UPI) {
          throw new BadRequestError('UTR submission is only valid for GPay / UPI orders');
        }
        if (payment.status !== PaymentStatus.PENDING && payment.status !== PaymentStatus.CREATED) {
          throw new ConflictError(`Order cannot accept UTR in status ${payment.status}`);
        }

        const duplicateUtr = await tx.payment.findUnique({
          where: { upiTransactionRef: normalizedUtr },
        });
        if (duplicateUtr) {
          throw new ConflictError(
            'This UPI transaction reference has already been submitted for an order.',
            'DUPLICATE_UPI_REFERENCE',
          );
        }

        const updatedPayment = await tx.payment.update({
          where: { id: payment.id },
          data: {
            upiTransactionRef: normalizedUtr,
            customerSubmissionNote: req.body.customerNote?.trim() || null,
            status: PaymentStatus.AWAITING_VERIFICATION,
          },
          include: { campaign: true },
        });

        await tx.paymentVerification.create({
          data: {
            paymentId: payment.id,
            submittedByUserId: userId,
            upiTransactionRef: normalizedUtr,
            customerNote: req.body.customerNote?.trim() || null,
            decision: VerificationDecision.PENDING,
          },
        });

        await createUserNotification(
          {
            userId,
            type: NotificationType.PAYMENT_PENDING,
            title: 'Payment Verification Pending',
            body: `Your GPay reference for order ${payment.orderCode} was received. Your campaign will activate once verified by an admin.`,
            data: { paymentId: payment.id, orderCode: payment.orderCode },
          },
          tx,
        );

        await recordAuditLog(
          {
            actorType: 'USER',
            actorId: userId,
            action: 'GPAY_UTR_SUBMITTED',
            resourceType: 'Payment',
            resourceId: payment.id,
            newState: { status: PaymentStatus.AWAITING_VERIFICATION },
          },
          tx,
        );

        return updatedPayment;
      });

      return res.json({
        success: true,
        data: {
          payment: updated,
          verificationMessage: 'Payment verification pending. Campaign remains PENDING until verified.',
        },
      });
    } catch (err) {
      return next(err);
    }
  },
);

router.post(
  '/google-play/verify',
  requireUserAuth,
  validateBody(googlePlayVerifySchema),
  async (_req: AuthenticatedRequest, _res, next) => {
    try {
      // Never fake Play Billing purchase verification when Google Play Developer credentials are absent
      throw new ServiceUnavailableError(
        'Google Play Billing server-side verification requires GOOGLE_PLAY_SERVICE_ACCOUNT_JSON credentials from Play Console.',
        'PLAY_BILLING_NOT_CONFIGURED',
      );
    } catch (err) {
      return next(err);
    }
  },
);

router.post('/webhooks/:provider', async (req, res, next) => {
  try {
    const providerKey = paramStr(req.params.provider).toUpperCase() as 'GPAY_UPI' | 'RAZORPAY' | 'GOOGLE_PLAY';
    const provider = getPaymentProvider(providerKey);
    const signature = (req.headers['x-razorpay-signature'] || req.headers['x-webhook-signature'] || '').toString();
    const rawBody = (req as unknown as { rawBody?: string }).rawBody || JSON.stringify(req.body);
    const externalEventId =
      req.headers['x-event-id']?.toString() ||
      (req.body?.eventId as string | undefined) ||
      (req.body?.id as string | undefined);

    if (!externalEventId) {
      throw new BadRequestError('Webhook event ID is required');
    }

    const signatureValid = provider.verifyWebhookSignature(rawBody, signature);

    const outcome = await withSystemRls(
      async (tx) => {
        const existingWebhook = await tx.paymentWebhook.findUnique({
          where: { externalEventId },
        });
        if (existingWebhook) {
          return { deduplicated: true, signatureValid: existingWebhook.signatureValid };
        }

        await tx.paymentWebhook.create({
          data: {
            providerName: provider.name,
            externalEventId,
            eventType: String(req.body?.event || 'UNKNOWN'),
            signatureValid,
            payload: req.body as Prisma.InputJsonValue,
            processed: false,
          },
        });

        if (!signatureValid) {
          throw new UnauthorizedError('Invalid payment webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
        }

        const orderCode = req.body?.orderCode as string | undefined;
        const eventType = String(req.body?.event || '');

        if (orderCode && (eventType === 'payment.captured' || eventType === 'order.paid')) {
          const payment = await tx.payment.findUnique({ where: { orderCode } });
          if (payment) {
            await fulfillVerifiedPaymentInTx(tx, {
              paymentId: payment.id,
              actorType: 'PAYMENT_SYSTEM',
              providerPaymentId: req.body?.providerPaymentId ? String(req.body.providerPaymentId) : undefined,
            });
          }
        }

        await tx.paymentWebhook.update({
          where: { externalEventId },
          data: { processed: true, processedAt: new Date() },
        });

        return { deduplicated: false, signatureValid: true };
      },
      { isolationLevel: 'Serializable' },
    );

    return res.json({ success: true, data: outcome });
  } catch (err) {
    return next(err);
  }
});

router.get('/orders', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const orders = await withSystemRls((tx) =>
      tx.payment.findMany({
        where: { userId },
        include: {
          package: { select: { id: true, name: true, durationDays: true, maxImpressions: true } },
          campaign: { select: { id: true, name: true, status: true, instagramAccountId: true } },
          subscriptionPlan: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    );

    return res.json({
      success: true,
      data: orders.map((o) => ({
        ...o,
        amountInr: o.amountPaise / 100,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/orders/:id', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const order = await withSystemRls(async (tx) => {
      const payment = await tx.payment.findFirst({
        where: { id: paramStr(req.params.id), userId },
        include: {
          package: true,
          campaign: { include: { instagramAccount: { select: { id: true, username: true, displayName: true } } } },
          subscriptionPlan: true,
        },
      });
      if (!payment) throw new NotFoundError('Payment order not found');

      const provider = getPaymentProvider(payment.paymentMethod as 'GPAY_UPI' | 'RAZORPAY' | 'GOOGLE_PLAY');
      const checkoutInstructions =
        payment.status === PaymentStatus.PENDING || payment.status === PaymentStatus.CREATED
          ? await provider.buildCheckoutInstructions(tx, {
              orderCode: payment.orderCode,
              amountPaise: payment.amountPaise,
              currency: payment.currency,
              description: payment.purpose,
            })
          : null;

      return { payment, checkoutInstructions };
    });

    return res.json({
      success: true,
      data: {
        ...order.payment,
        amountInr: order.payment.amountPaise / 100,
        checkoutInstructions: order.checkoutInstructions,
      },
    });
  } catch (err) {
    return next(err);
  }
});

export const paymentsRouter = router;
