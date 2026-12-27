import { CampaignStatus, NotificationType, Prisma } from '@prisma/client';
import { logger } from '../config/logger.js';
import { withSystemRls } from '../config/prisma.js';
import { createUserNotification } from './notificationService.js';

export async function activateCampaignInTx(
  tx: Prisma.TransactionClient,
  params: {
    campaignId: string;
    durationDays: number;
    actorType: 'USER' | 'ADMIN' | 'PAYMENT_SYSTEM' | 'SCHEDULER';
    actorId?: string | null;
  },
) {
  const existing = await tx.campaign.findUniqueOrThrow({
    where: { id: params.campaignId },
    include: { instagramAccount: true },
  });

  if (existing.status === CampaignStatus.ACTIVE) {
    return existing;
  }

  const startsAt = new Date();
  const expiresAt = new Date(startsAt.getTime() + params.durationDays * 24 * 60 * 60 * 1000);

  const updated = await tx.campaign.update({
    where: { id: params.campaignId },
    data: {
      status: CampaignStatus.ACTIVE,
      startsAt,
      expiresAt,
    },
  });

  await tx.campaignEvent.create({
    data: {
      campaignId: updated.id,
      eventType: 'ACTIVATED',
      actorType: params.actorType,
      actorId: params.actorId ?? null,
      metadata: { startsAt: startsAt.toISOString(), expiresAt: expiresAt.toISOString() },
    },
  });

  await createUserNotification(
    {
      userId: updated.userId,
      type: NotificationType.CAMPAIGN_STARTED,
      title: 'Promotion Campaign Activated',
      body: `Your promotion "${updated.name}" for @${existing.instagramAccount.username} is now active in the discovery feed.`,
      data: { campaignId: updated.id, instagramAccountId: updated.instagramAccountId },
    },
    tx,
  );

  return updated;
}

export async function processCampaignLifecycle(): Promise<number> {
  const now = new Date();
  const completedCount = await withSystemRls(async (tx) => {
    const dueCampaigns = await tx.campaign.findMany({
      where: {
        status: CampaignStatus.ACTIVE,
        OR: [{ expiresAt: { lte: now } }, { impressionsDelivered: { gte: tx.campaign.fields.maxImpressions } }],
      },
      include: { instagramAccount: true },
    }).catch(async () => {
      // Fallback query if field comparison syntax isn't supported directly
      const actives = await tx.campaign.findMany({
        where: { status: CampaignStatus.ACTIVE },
        include: { instagramAccount: true },
      });
      return actives.filter(
        (c) => (c.expiresAt && c.expiresAt <= now) || c.impressionsDelivered >= c.maxImpressions,
      );
    });

    let count = 0;
    for (const c of dueCampaigns) {
      const reason =
        c.impressionsDelivered >= c.maxImpressions ? 'IMPRESSION_ALLOWANCE_REACHED' : 'DURATION_EXPIRED';

      const res = await tx.campaign.updateMany({
        where: { id: c.id, status: CampaignStatus.ACTIVE },
        data: { status: CampaignStatus.COMPLETED, completedAt: now },
      });
      if (res.count > 0) {
        count++;
        await tx.campaignEvent.create({
          data: {
            campaignId: c.id,
            eventType: 'COMPLETED',
            actorType: 'SCHEDULER',
            metadata: { reason, impressionsDelivered: c.impressionsDelivered },
          },
        });
        await createUserNotification(
          {
            userId: c.userId,
            type: NotificationType.CAMPAIGN_COMPLETED,
            title: 'Campaign Completed',
            body: `Promotion "${c.name}" for @${c.instagramAccount.username} has finished with ${c.impressionsDelivered} impressions and ${c.uniqueVisitsCount} unique visits.`,
            data: { campaignId: c.id, reason },
          },
          tx,
        );
      }
    }
    return count;
  });

  return completedCount;
}

let schedulerTimer: NodeJS.Timeout | null = null;

export function startCampaignScheduler(intervalMs = 30000) {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(async () => {
    try {
      const completed = await processCampaignLifecycle();
      if (completed > 0) {
        logger.info({ completed }, 'Campaign scheduler completed due campaigns');
      }
    } catch (err) {
      logger.error({ err }, 'Campaign scheduler cycle failed');
    }
  }, intervalMs);
  schedulerTimer.unref();
}

export function stopCampaignScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
