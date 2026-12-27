import { Router } from 'express';
import { NotificationCategory, SupportTicketStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../config/db';
import { requireAuth } from '../../middleware/auth';
import { writeActionLimiter } from '../../middleware/rateLimit';
import { asyncHandler, Errors } from '../../utils/errors';
import { createNotification } from '../notifications/notification.service';

export const supportRouter = Router();

supportRouter.use(requireAuth);

const SUPPORT_CATEGORIES = [
  'ACCOUNT',
  'INSTAGRAM_VERIFICATION',
  'CAMPAIGN',
  'PAYMENT',
  'WALLET_POINTS',
  'REFERRAL',
  'ABUSE_REPORT',
  'TECHNICAL',
  'OTHER',
] as const;

const MAX_ACTIVE_TICKETS_PER_USER = 5;

const listTicketsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  status: z.nativeEnum(SupportTicketStatus).optional(),
});

const createTicketSchema = z.object({
  category: z.enum(SUPPORT_CATEGORIES).default('OTHER'),
  subject: z.string().trim().min(5).max(140),
  description: z.string().trim().min(10).max(2000),
});

const replyMessageSchema = z.object({
  body: z.string().trim().min(2).max(2000),
});

const uuidParamSchema = z.string().uuid('Invalid ticket ID');

// GET /api/v1/support/tickets
supportRouter.get(
  '/tickets',
  asyncHandler(async (req, res) => {
    const query = listTicketsQuerySchema.parse(req.query);
    const userId = req.auth!.userId;
    const skip = (query.page - 1) * query.limit;

    const whereClause = {
      userId,
      ...(query.status ? { status: query.status } : {}),
    };

    const [items, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where: whereClause,
        orderBy: { updatedAt: 'desc' },
        skip,
        take: query.limit,
        select: {
          id: true,
          category: true,
          subject: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { messages: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              body: true,
              isStaffReply: true,
              createdAt: true,
            },
          },
        },
      }),
      prisma.supportTicket.count({ where: whereClause }),
    ]);

    res.json({
      ok: true,
      data: {
        items: items.map((t) => ({
          id: t.id,
          category: t.category,
          subject: t.subject,
          status: t.status,
          messageCount: t._count.messages,
          lastMessage: t.messages[0] ?? null,
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        })),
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

// POST /api/v1/support/tickets
supportRouter.post(
  '/tickets',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const body = createTicketSchema.parse(req.body);
    const userId = req.auth!.userId;

    const activeCount = await prisma.supportTicket.count({
      where: {
        userId,
        status: {
          in: [
            SupportTicketStatus.OPEN,
            SupportTicketStatus.IN_PROGRESS,
            SupportTicketStatus.WAITING_FOR_USER,
          ],
        },
      },
    });

    if (activeCount >= MAX_ACTIVE_TICKETS_PER_USER) {
      throw Errors.badRequest(
        `You already have ${MAX_ACTIVE_TICKETS_PER_USER} active support tickets. Please wait for resolution or close an existing ticket first.`,
        'TOO_MANY_ACTIVE_TICKETS'
      );
    }

    const ticket = await prisma.$transaction(async (tx) => {
      const created = await tx.supportTicket.create({
        data: {
          userId,
          category: body.category,
          subject: body.subject,
          status: SupportTicketStatus.OPEN,
          messages: {
            create: {
              senderUserId: userId,
              isStaffReply: false,
              body: body.description,
            },
          },
        },
        include: {
          messages: {
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              isStaffReply: true,
              body: true,
              createdAt: true,
            },
          },
        },
      });

      await createNotification(
        {
          userId,
          category: NotificationCategory.SUPPORT,
          title: 'Support ticket created',
          body: `Your ticket "${body.subject}" has been logged. Our support team will review it.`,
          metadata: { ticketId: created.id },
          sendPush: false,
        },
        tx
      );

      return created;
    });

    res.status(201).json({
      ok: true,
      data: {
        ticket: {
          id: ticket.id,
          category: ticket.category,
          subject: ticket.subject,
          status: ticket.status,
          createdAt: ticket.createdAt,
          updatedAt: ticket.updatedAt,
          messages: ticket.messages.map((m) => ({
            id: m.id,
            senderLabel: m.isStaffReply ? 'MESSURGE Support' : 'You',
            isStaffReply: m.isStaffReply,
            body: m.body,
            createdAt: m.createdAt,
          })),
        },
      },
    });
  })
);

// GET /api/v1/support/tickets/:id
supportRouter.get(
  '/tickets/:id',
  asyncHandler(async (req, res) => {
    const id = uuidParamSchema.parse(String(req.params.id));
    const userId = req.auth!.userId;

    const ticket = await prisma.supportTicket.findFirst({
      where: { id, userId },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            isStaffReply: true,
            body: true,
            createdAt: true,
          },
        },
      },
    });

    if (!ticket) {
      throw Errors.notFound('Support ticket not found', 'TICKET_NOT_FOUND');
    }

    res.json({
      ok: true,
      data: {
        ticket: {
          id: ticket.id,
          category: ticket.category,
          subject: ticket.subject,
          status: ticket.status,
          createdAt: ticket.createdAt,
          updatedAt: ticket.updatedAt,
          messages: ticket.messages.map((m) => ({
            id: m.id,
            senderLabel: m.isStaffReply ? 'MESSURGE Support' : 'You',
            isStaffReply: m.isStaffReply,
            body: m.body,
            createdAt: m.createdAt,
          })),
        },
      },
    });
  })
);

// POST /api/v1/support/tickets/:id/messages
supportRouter.post(
  '/tickets/:id/messages',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = uuidParamSchema.parse(String(req.params.id));
    const { body } = replyMessageSchema.parse(req.body);
    const userId = req.auth!.userId;

    const ticket = await prisma.supportTicket.findFirst({
      where: { id, userId },
      select: { id: true, status: true },
    });

    if (!ticket) {
      throw Errors.notFound('Support ticket not found', 'TICKET_NOT_FOUND');
    }

    if (ticket.status === SupportTicketStatus.CLOSED) {
      throw Errors.conflict(
        'This support ticket is closed. Open a new ticket if you need further help.',
        'TICKET_CLOSED'
      );
    }

    const nextStatus =
      ticket.status === SupportTicketStatus.WAITING_FOR_USER ||
      ticket.status === SupportTicketStatus.RESOLVED
        ? SupportTicketStatus.OPEN
        : ticket.status;

    const message = await prisma.$transaction(async (tx) => {
      const created = await tx.supportMessage.create({
        data: {
          ticketId: ticket.id,
          senderUserId: userId,
          isStaffReply: false,
          body,
        },
        select: {
          id: true,
          isStaffReply: true,
          body: true,
          createdAt: true,
        },
      });

      await tx.supportTicket.update({
        where: { id: ticket.id },
        data: { status: nextStatus },
      });

      return created;
    });

    res.status(201).json({
      ok: true,
      data: {
        ticketStatus: nextStatus,
        message: {
          id: message.id,
          senderLabel: 'You',
          isStaffReply: false,
          body: message.body,
          createdAt: message.createdAt,
        },
      },
    });
  })
);

// POST /api/v1/support/tickets/:id/close
supportRouter.post(
  '/tickets/:id/close',
  writeActionLimiter,
  asyncHandler(async (req, res) => {
    const id = uuidParamSchema.parse(String(req.params.id));
    const userId = req.auth!.userId;

    const ticket = await prisma.supportTicket.findFirst({
      where: { id, userId },
      select: { id: true, status: true },
    });

    if (!ticket) {
      throw Errors.notFound('Support ticket not found', 'TICKET_NOT_FOUND');
    }

    if (ticket.status === SupportTicketStatus.CLOSED) {
      res.json({ ok: true, data: { id: ticket.id, status: ticket.status } });
      return;
    }

    const updated = await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: { status: SupportTicketStatus.CLOSED },
      select: { id: true, status: true },
    });

    res.json({ ok: true, data: updated });
  })
);
