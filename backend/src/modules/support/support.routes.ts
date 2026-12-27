import { paramStr } from '../../utils/params.js';
import { TicketPriority } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { withSystemRls } from '../../config/prisma.js';
import { AuthenticatedRequest, requireUserAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { NotFoundError } from '../../utils/errors.js';

const router = Router();

const createTicketSchema = z.object({
  subject: z.string().min(4).max(120),
  category: z.string().min(2).max(50),
  message: z.string().min(5).max(2000),
  priority: z.nativeEnum(TicketPriority).optional().default(TicketPriority.MEDIUM),
});

const replySchema = z.object({
  message: z.string().min(2).max(2000),
});

router.get('/tickets', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const tickets = await withSystemRls((tx) =>
      tx.supportTicket.findMany({
        where: { userId },
        include: {
          messages: { orderBy: { createdAt: 'asc' } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
    );
    return res.json({ success: true, data: tickets });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/tickets',
  requireUserAuth,
  validateBody(createTicketSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.authUser!.userId;
      const ticket = await withSystemRls((tx) =>
        tx.supportTicket.create({
          data: {
            userId,
            subject: req.body.subject.trim(),
            category: req.body.category.trim(),
            priority: req.body.priority,
            messages: {
              create: {
                senderType: 'USER',
                senderId: userId,
                message: req.body.message.trim(),
              },
            },
          },
          include: { messages: true },
        }),
      );
      return res.status(201).json({ success: true, data: ticket });
    } catch (err) {
      return next(err);
    }
  },
);

router.get('/tickets/:id', requireUserAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const userId = req.authUser!.userId;
    const ticket = await withSystemRls((tx) =>
      tx.supportTicket.findFirst({
        where: { id: paramStr(req.params.id), userId },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      }),
    );
    if (!ticket) throw new NotFoundError('Support ticket not found');
    return res.json({ success: true, data: ticket });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/tickets/:id/messages',
  requireUserAuth,
  validateBody(replySchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.authUser!.userId;
      const message = await withSystemRls(async (tx) => {
        const ticket = await tx.supportTicket.findFirst({ where: { id: paramStr(req.params.id), userId } });
        if (!ticket) throw new NotFoundError('Support ticket not found');
        const msg = await tx.supportMessage.create({
          data: {
            ticketId: ticket.id,
            senderType: 'USER',
            senderId: userId,
            message: req.body.message.trim(),
          },
        });
        await tx.supportTicket.update({
          where: { id: ticket.id },
          data: { updatedAt: new Date() },
        });
        return msg;
      });
      return res.status(201).json({ success: true, data: message });
    } catch (err) {
      return next(err);
    }
  },
);

export const supportRouter = router;
