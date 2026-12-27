import { Router } from 'express';
import {
  CampaignStatus,
  NotificationCategory,
  PaymentStatus,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { requireAuth } from '../../middleware/auth';
import {
  paymentSubmitLimiter,
  writeActionLimiter,
} from '../../middleware/rateLimit';
import { getSystemSetting } from '../../utils/audit';
import { asyncHandler, Errors } from '../../utils/errors';
import { createNotification } from '../notifications/notification.service';

export const paymentsRouter = Router();

paymentsRouter.use(requireAuth);

const listOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.nativeEnum(PaymentStatus).optional(),
});

const UTR_REGEX = /^[A-Z0-9]{8,32}$/;

const submitUtrSchema = z.object({
  utrReference: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, '').toUpperCase())
    .refine((v) => UTR_REGEX.test(v), {
      message: 'UTR reference must be 8-32 uppercase letters or numbers',
    }),
});

interface ManualPaymentInstructions {
  method: string;
  payeeName: string;
  upiId: string;
  instructions: string;
}

const DEFAULT_PAYMENT_INSTRUCTIONS: ManualPaymentInstructions = {
  method: 'MANUAL_UPI',
  payeeName: 'MESSURGE Merchant (Configure in Admin Settings)',
  upiId: 'configure-in-admin-settings@upi',
  instructions:
    'Transfer the exact expected order amount, then submit your UTR reference. Campaigns activate only after independent payment verification.',
};

const PAYMENT_SECURITY_NOTICE =
  'MESSURGE will never ask for your UPI PIN, OTP, bank password, or payment account login. Screenshots and UTR numbers are reviewed independently before activation.';

function serializePaymentOrder(order: {
  id: string;
  orderCode: string;
  campaignId: string;
  packageId: string;
  expectedAmountMinor: number;
  currency: string;
  paymentMethod: string;
  status: PaymentStatus;
  utrReference: string | null;
  submittedAt: Date | null;
  reviewedAt: Date | null;
  reviewReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  package?: {
    id: string;
    name: string;
    durationHours: number;
    impressionAllowance: number;
  };
  campaign?: {
    id: string;
    status: CampaignStatus;
    instagramAccount: {
      id: string;
      username: string;
    };
  };
}) {
  return {
    id: order.id,
    orderCode: order.orderCode,
    campaignId: order.campaignId,
    packageId: order.packageId,
    expectedAmountMinor: order.expectedAmountMinor,
    currency: order.currency,
    paymentMethod: order.paymentMethod,
    status: order.status,
    utrReference: order.utrReference,
    submittedAt: order.submittedAt,
    reviewedAt: order.reviewedAt,
    reviewReason: order.reviewReason,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    ...(order.package ? { package: order.package } : {}),
    ...(order.campaign
      ? {
          campaign: {
            id: order.campaign.id,
            status: order.campaign.status,
            instagramUsername: order.campaign.instagramAccount.username,
          },
        }
      : {}),
  };
}

// GET /api/v1/payments/instructions
paymentsRouter.get(
  '/instructions',
  asyncHandler(async (_req, res) => {
    const instructions = await getSystemSetting<ManualPaymentInstructions>(
      'manual_payment_instructions',
      DEFAULT_PAYMENT_INSTRUCTIONS
    );

    res.json({
      ok: true,
      data: {
        instructions,
        securityNotice: PAYMENT_SECURITY_NOTICE,
      },
    });
  })
);

// GET /api/v1/payments/orders
paymentsRouter.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const query = listOrdersQuerySchema.parse(req.query);
    const userId = req.auth!.userId;
    const skip = (query.page - 1) * query.limit;

    const whereClause = {
      userId,
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.paymentOrder.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          package: {
            select: {
              id: true,
              name: true,
              durationHours: true,
              impressionAllowance: true,
            },
          },
          campaign: {
            select: {
              id: true,
              status: true,
              instagramAccount: {
                select: {
                  id: true,
                  username: true,
                },
              },
            },
          },
        },
      }),
      prisma.paymentOrder.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items: items.map(serializePaymentOrder),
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

// GET /api/v1/payments/orders/:id
paymentsRouter.get(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const idOrCode = String(req.params.id).trim();
    const userId = req.auth!.userId;

    const order = await prisma.paymentOrder.findFirst({
      where: {
        userId,
        OR: [{ id: idOrCode }, { orderCode: idOrCode }],
      },
      include: {
        package: {
          select: {
            id: true,
            name: true,
            durationHours: true,
            impressionAllowance: true,
          },
        },
        campaign: {
          select: {
            id: true,
            status: true,
            instagramAccount: {
              select: {
                id: true,
                username: true,
              },
            },
          },
        },
      },
    });

    if (!order) {
      throw Errors.notFound('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
    }

    const showInstructions =
      order.status === PaymentStatus.CREATED ||
      order.status === PaymentStatus.PENDING;

    const instructions = showInstructions
      ? await getSystemSetting<ManualPaymentInstructions>(
          'manual_payment_instructions',
          DEFAULT_PAYMENT_INSTRUCTIONS
        )
      : null;

    res.json({
      ok: true,
      data: {
        order: serializePaymentOrder(order),
        ...(instructions ? { paymentInstructions: instructions } : {}),
        securityNotice: PAYMENT_SECURITY_NOTICE,
      },
    });
  })
);

// POST /api/v1/payments/orders/:id/initiate
// Marks CREATED -> PENDING when user starts payment; never activates a campaign.
paymentsRouter.post(
  '/orders/:id/initiate',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const userId = req.auth!.userId;

    const order = await prisma.paymentOrder.findFirst({
      where: { id, userId },
      select: { id: true, status: true },
    });

    if (!order) {
      throw Errors.notFound('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
    }

    if (order.status === PaymentStatus.PENDING) {
      res.json({ ok: true, data: { id: order.id, status: order.status } });
      return;
    }

    if (order.status !== PaymentStatus.CREATED) {
      throw Errors.conflict(
        `Cannot initiate payment order in ${order.status} state`,
        'INVALID_PAYMENT_STATE'
      );
    }

    const updated = await prisma.paymentOrder.update({
      where: { id: order.id },
      data: { status: PaymentStatus.PENDING },
      select: { id: true, orderCode: true, status: true },
    });

    res.json({ ok: true, data: { order: updated } });
  })
);

// POST /api/v1/payments/orders/:id/submit-utr
paymentsRouter.post(
  '/orders/:id/submit-utr',
  paymentSubmitLimiter,
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const userId = req.auth!.userId;
    const { utrReference } = submitUtrSchema.parse(req.body);

    const order = await prisma.paymentOrder.findFirst({
      where: { id, userId },
      include: {
        campaign: {
          select: {
            id: true,
            status: true,
          },
        },
      },
    });

    if (!order) {
      throw Errors.notFound('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
    }

    if (
      order.status !== PaymentStatus.CREATED &&
      order.status !== PaymentStatus.PENDING
    ) {
      throw Errors.conflict(
        `Payment reference cannot be submitted when order status is ${order.status}`,
        'INVALID_PAYMENT_STATE'
      );
    }

    if (
      order.campaign.status === CampaignStatus.CANCELLED ||
      order.campaign.status === CampaignStatus.REJECTED
    ) {
      throw Errors.conflict(
        'Associated campaign is no longer active for payment',
        'CAMPAIGN_CLOSED'
      );
    }

    // Prevent reusing the same UTR across different orders
    const duplicateUtr = await prisma.paymentOrder.findFirst({
      where: {
        utrReference,
        id: { not: order.id },
      },
      select: { id: true },
    });

    if (duplicateUtr) {
      throw Errors.conflict(
        'This UTR reference has already been submitted for another order',
        'DUPLICATE_UTR_REFERENCE'
      );
    }

    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const savedOrder = await tx.paymentOrder.update({
        where: { id: order.id },
        data: {
          utrReference,
          submittedAt: now,
          status: PaymentStatus.AWAITING_VERIFICATION,
        },
        include: {
          package: {
            select: {
              id: true,
              name: true,
              durationHours: true,
              impressionAllowance: true,
            },
          },
          campaign: {
            select: {
              id: true,
              status: true,
              instagramAccount: {
                select: {
                  id: true,
                  username: true,
                },
              },
            },
          },
        },
      });

      await tx.campaign.update({
        where: { id: order.campaignId },
        data: { status: CampaignStatus.AWAITING_VERIFICATION },
      });

      await createNotification(
        {
          userId,
          category: NotificationCategory.PAYMENT,
          title: 'Payment reference received',
          body: `Order ${order.orderCode} is awaiting independent payment verification. Your campaign will activate once approved.`,
          metadata: {
            orderId: order.id,
            orderCode: order.orderCode,
          },
        },
        tx
      );

      savedOrder.campaign.status = CampaignStatus.AWAITING_VERIFICATION;
      return savedOrder;
    });

    res.json({
      ok: true,
      data: {
        order: serializePaymentOrder(updated),
        message:
          'UTR reference submitted. An authorized Payment Admin will independently verify incoming funds before activating your campaign.',
      },
    });
  })
);
