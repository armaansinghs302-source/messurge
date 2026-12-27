import {
  CampaignStatus,
  InstagramAccountStatus,
  InstagramVerificationStatus,
  Prisma,
} from '@prisma/client';
import { prisma } from '../config/prisma.js';
import { processCampaignLifecycle } from './campaignScheduler.js';

export interface ScoreComputationInput {
  bio: string | null;
  profileImageUrl: string | null;
  category: string;
  region: string | null;
  language: string | null;
  verificationStatus: InstagramVerificationStatus;
  optedInForDiscovery: boolean;
  totalImpressions: number;
  totalUniqueVisits: number;
  totalLinkOpens: number;
  totalSaves: number;
  totalSkips: number;
  totalReports: number;
  lastActiveAt?: Date;
}

export interface ScoreBreakdown {
  [key: string]: number;
  profileCompleteness: number;
  genuineVisits: number;
  viewerRelevance: number;
  recentActivity: number;
  qualityCompliance: number;
  campaignEligibility: number;
}

export async function getActiveRankingConfig(tx?: Prisma.TransactionClient) {
  const client = tx ?? prisma;
  const config = await client.rankingConfig.findFirst({
    where: { isActive: true },
    orderBy: { updatedAt: 'desc' },
  });
  return (
    config ?? {
      id: 'fallback',
      name: 'default',
      isActive: true,
      weightProfileCompleteness: 0.2,
      weightGenuineVisits: 0.25,
      weightViewerRelevance: 0.2,
      weightRecentActivity: 0.15,
      weightQualityCompliance: 0.15,
      weightCampaignEligibility: 0.05,
      promotedSlotRatio: 0.35,
      defaultFrequencyCapHours: 24,
      minDiscoveryDurationSec: 5,
    }
  );
}

/**
 * Computes a strictly organic 0-100 MESSURGE Score.
 * Paid campaigns or money spent NEVER inflate this organic quality score.
 */
export async function computeBaseQualityScore(
  tx: Prisma.TransactionClient | undefined,
  input: ScoreComputationInput,
  viewerPrefs?: {
    preferredCategories: string[];
    preferredRegion: string | null;
    preferredLanguage: string | null;
  },
): Promise<{ score: number; breakdown: ScoreBreakdown }> {
  const cfg = await getActiveRankingConfig(tx);

  // 1. Profile completeness (0-100)
  let completeness = 0;
  if (input.bio && input.bio.trim().length >= 10) completeness += 25;
  if (input.profileImageUrl) completeness += 20;
  if (input.category) completeness += 20;
  if (input.region) completeness += 15;
  if (input.language) completeness += 10;
  if (input.verificationStatus === InstagramVerificationStatus.VERIFIED) completeness += 10;

  // 2. Genuine visits & link opens (0-100), normalized cleanly without rewarding artificial bots
  const rawEngagement =
    input.totalUniqueVisits * 5 + input.totalLinkOpens * 7 + input.totalSaves * 6 - input.totalSkips * 1.5;
  const genuineVisits = Math.max(0, Math.min(100, Math.round(25 + Math.max(0, rawEngagement))));

  // 3. Viewer relevance (0-100)
  let viewerRelevance = 50;
  if (viewerPrefs) {
    if (viewerPrefs.preferredCategories.includes(input.category)) viewerRelevance += 25;
    if (viewerPrefs.preferredRegion && input.region && viewerPrefs.preferredRegion === input.region) {
      viewerRelevance += 15;
    }
    if (viewerPrefs.preferredLanguage && input.language && viewerPrefs.preferredLanguage === input.language) {
      viewerRelevance += 10;
    }
  }
  viewerRelevance = Math.min(100, viewerRelevance);

  // 4. Recent activity (0-100)
  const hoursAgo = input.lastActiveAt
    ? (Date.now() - input.lastActiveAt.getTime()) / (1000 * 60 * 60)
    : 12;
  const recentActivity =
    hoursAgo <= 24 ? 100 : hoursAgo <= 168 ? 80 : hoursAgo <= 720 ? 55 : 30;

  // 5. Quality & policy compliance (0-100)
  const complianceBase = input.verificationStatus === InstagramVerificationStatus.VERIFIED ? 100 : 50;
  const qualityCompliance = Math.max(0, complianceBase - input.totalReports * 25);

  // 6. Campaign eligibility (0-100) — organic eligibility check only, independent of paid budget
  const campaignEligibility =
    input.optedInForDiscovery && input.verificationStatus === InstagramVerificationStatus.VERIFIED ? 100 : 40;

  const totalWeight =
    cfg.weightProfileCompleteness +
    cfg.weightGenuineVisits +
    cfg.weightViewerRelevance +
    cfg.weightRecentActivity +
    cfg.weightQualityCompliance +
    cfg.weightCampaignEligibility || 1;

  const weighted =
    (completeness * cfg.weightProfileCompleteness +
      genuineVisits * cfg.weightGenuineVisits +
      viewerRelevance * cfg.weightViewerRelevance +
      recentActivity * cfg.weightRecentActivity +
      qualityCompliance * cfg.weightQualityCompliance +
      campaignEligibility * cfg.weightCampaignEligibility) /
    totalWeight;

  const score = Math.round(Math.max(0, Math.min(100, weighted)) * 10) / 10;

  return {
    score,
    breakdown: {
      profileCompleteness: completeness,
      genuineVisits,
      viewerRelevance,
      recentActivity,
      qualityCompliance,
      campaignEligibility,
    },
  };
}

export interface DiscoveryCardDto {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  profileImageUrl: string | null;
  category: string;
  region: string | null;
  language: string | null;
  followersCount: number | null;
  followersVerified: boolean;
  followersLastSyncedAt: Date | null;
  followersDisplay: string;
  messurgeScore: number;
  scoreBreakdown: unknown;
  badge: 'PROMOTED' | 'RECOMMENDED';
  campaignId: string | null;
  isSaved: boolean;
}

export async function generateDiscoveryFeed(params: {
  viewerUserId: string;
  category?: string;
  region?: string;
  limit: number;
  ipHash: string | null;
  deviceHash: string | null;
}): Promise<{ items: DiscoveryCardDto[]; rankingConfigSummary: { minDiscoveryDurationSec: number } }> {
  // Ensure expired/exhausted campaigns are retired before building the pool
  await processCampaignLifecycle();

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'true', true)`;

    const cfg = await getActiveRankingConfig(tx);
    const viewerProfile = await tx.userProfile.findUnique({ where: { userId: params.viewerUserId } });
    const viewerPrefs = {
      preferredCategories: viewerProfile?.preferredCategories ?? [],
      preferredRegion: viewerProfile?.preferredRegion ?? null,
      preferredLanguage: viewerProfile?.preferredLanguage ?? null,
    };

    const frequencyCapCutoff = new Date(Date.now() - cfg.defaultFrequencyCapHours * 60 * 60 * 1000);

    // Exclude profiles already seen within frequency cap window or reported by this viewer
    const [recentImpressions, reportedProfiles, savedProfiles] = await Promise.all([
      tx.discoveryImpression.findMany({
        where: { viewerUserId: params.viewerUserId, createdAt: { gte: frequencyCapCutoff } },
        select: { discoveryProfileId: true },
      }),
      tx.report.findMany({
        where: { reporterUserId: params.viewerUserId },
        select: { discoveryProfileId: true },
      }),
      tx.savedProfile.findMany({
        where: { userId: params.viewerUserId },
        select: { discoveryProfileId: true },
      }),
    ]);

    const excludedIds = new Set<string>([
      ...recentImpressions.map((i) => i.discoveryProfileId),
      ...reportedProfiles.map((r) => r.discoveryProfileId),
    ]);
    const savedSet = new Set(savedProfiles.map((s) => s.discoveryProfileId));

    const now = new Date();

    // 1. Fetch eligible ACTIVE promoted campaigns
    const activeCampaigns = await tx.campaign.findMany({
      where: {
        status: CampaignStatus.ACTIVE,
        userId: { not: params.viewerUserId },
        expiresAt: { gt: now },
        instagramAccount: {
          status: InstagramAccountStatus.ACTIVE,
          verificationStatus: InstagramVerificationStatus.VERIFIED,
          optedInForDiscovery: true,
          deletedAt: null,
          discoveryProfile: {
            isEligible: true,
            optedIn: true,
            ...(params.category ? { category: params.category } : {}),
            ...(params.region ? { region: params.region } : {}),
          },
        },
      },
      include: {
        instagramAccount: {
          include: { discoveryProfile: true },
        },
      },
    });

    const promotedCandidates = activeCampaigns
      .filter((c) => {
        const dp = c.instagramAccount.discoveryProfile;
        return (
          dp &&
          c.impressionsDelivered < c.maxImpressions &&
          !excludedIds.has(dp.id) &&
          (c.targetCategories.length === 0 || c.targetCategories.includes(dp.category))
        );
      })
      .map((c) => {
        const remainingRatio = Math.max(0, (c.maxImpressions - c.impressionsDelivered) / c.maxImpressions);
        const minutesSinceLast = c.lastDeliveredAt
          ? (now.getTime() - c.lastDeliveredAt.getTime()) / 60000
          : 120;
        // Fair rotation: balances priority, remaining ratio, and anti-starvation wait time
        const rotationScore = c.priorityWeight * 20 + remainingRatio * 30 + Math.min(120, minutesSinceLast) * 0.5;
        return { campaign: c, profile: c.instagramAccount.discoveryProfile!, rotationScore };
      })
      .sort((a, b) => b.rotationScore - a.rotationScore);

    // 2. Fetch eligible organic discovery profiles
    const organicRaw = await tx.discoveryProfile.findMany({
      where: {
        isEligible: true,
        optedIn: true,
        id: { notIn: Array.from(excludedIds) },
        ...(params.category ? { category: params.category } : {}),
        ...(params.region ? { region: params.region } : {}),
        instagramAccount: {
          userId: { not: params.viewerUserId },
          status: InstagramAccountStatus.ACTIVE,
          verificationStatus: InstagramVerificationStatus.VERIFIED,
          deletedAt: null,
        },
      },
      include: {
        instagramAccount: {
          select: { verificationStatus: true, optedInForDiscovery: true },
        },
      },
      take: params.limit * 3,
      orderBy: { messurgeScore: 'desc' },
    });

    const promotedProfileIds = new Set(promotedCandidates.map((p) => p.profile.id));

    const organicRanked = await Promise.all(
      organicRaw
        .filter((p) => !promotedProfileIds.has(p.id))
        .map(async (p) => {
          const computed = await computeBaseQualityScore(
            tx,
            {
              bio: p.bio,
              profileImageUrl: p.profileImageUrl,
              category: p.category,
              region: p.region,
              language: p.language,
              verificationStatus: p.instagramAccount.verificationStatus,
              optedInForDiscovery: p.instagramAccount.optedInForDiscovery,
              totalImpressions: p.totalImpressions,
              totalUniqueVisits: p.totalUniqueVisits,
              totalLinkOpens: p.totalLinkOpens,
              totalSaves: p.totalSaves,
              totalSkips: p.totalSkips,
              totalReports: p.totalReports,
              lastActiveAt: p.lastActiveAt,
            },
            viewerPrefs,
          );
          return { profile: p, personalizedScore: computed.score, breakdown: computed.breakdown };
        }),
    );
    organicRanked.sort((a, b) => b.personalizedScore - a.personalizedScore);

    // 3. Interleave Promoted & Recommended items according to promotedSlotRatio
    const maxPromotedSlots = Math.min(
      promotedCandidates.length,
      Math.max(1, Math.round(params.limit * cfg.promotedSlotRatio)),
    );
    const selected: Array<{
      profile: (typeof organicRaw)[number] | (typeof promotedCandidates)[number]['profile'];
      badge: 'PROMOTED' | 'RECOMMENDED';
      campaignId: string | null;
      displayScore: number;
      breakdown: unknown;
    }> = [];

    let pIdx = 0;
    let oIdx = 0;
    const totalTarget = Math.min(params.limit, promotedCandidates.length + organicRanked.length);

    while (selected.length < totalTarget) {
      const shouldPickPromoted =
        pIdx < maxPromotedSlots &&
        (oIdx >= organicRanked.length || selected.length % 3 === 0);

      if (shouldPickPromoted) {
        const item = promotedCandidates[pIdx++];
        const organicCalc = await computeBaseQualityScore(
          tx,
          {
            bio: item.profile.bio,
            profileImageUrl: item.profile.profileImageUrl,
            category: item.profile.category,
            region: item.profile.region,
            language: item.profile.language,
            verificationStatus: InstagramVerificationStatus.VERIFIED,
            optedInForDiscovery: true,
            totalImpressions: item.profile.totalImpressions,
            totalUniqueVisits: item.profile.totalUniqueVisits,
            totalLinkOpens: item.profile.totalLinkOpens,
            totalSaves: item.profile.totalSaves,
            totalSkips: item.profile.totalSkips,
            totalReports: item.profile.totalReports,
            lastActiveAt: item.profile.lastActiveAt,
          },
          viewerPrefs,
        );
        selected.push({
          profile: item.profile,
          badge: 'PROMOTED',
          campaignId: item.campaign.id,
          displayScore: organicCalc.score,
          breakdown: organicCalc.breakdown,
        });
      } else if (oIdx < organicRanked.length) {
        const item = organicRanked[oIdx++];
        selected.push({
          profile: item.profile,
          badge: 'RECOMMENDED',
          campaignId: null,
          displayScore: item.personalizedScore,
          breakdown: item.breakdown,
        });
      } else if (pIdx < promotedCandidates.length) {
        const item = promotedCandidates[pIdx++];
        selected.push({
          profile: item.profile,
          badge: 'PROMOTED',
          campaignId: item.campaign.id,
          displayScore: item.profile.messurgeScore,
          breakdown: item.profile.scoreBreakdown,
        });
      } else {
        break;
      }
    }

    // 4. Record impressions & update campaign exposure safely
    for (let pos = 0; pos < selected.length; pos++) {
      const entry = selected[pos];
      await tx.discoveryImpression.create({
        data: {
          viewerUserId: params.viewerUserId,
          discoveryProfileId: entry.profile.id,
          campaignId: entry.campaignId,
          isPromoted: entry.badge === 'PROMOTED',
          rankingScore: entry.displayScore,
          position: pos,
          ipHash: params.ipHash,
          deviceHash: params.deviceHash,
        },
      });

      await tx.discoveryProfile.update({
        where: { id: entry.profile.id },
        data: { totalImpressions: { increment: 1 } },
      });

      if (entry.campaignId) {
        const updatedCampaign = await tx.campaign.update({
          where: { id: entry.campaignId },
          data: {
            impressionsDelivered: { increment: 1 },
            lastDeliveredAt: now,
          },
        });

        await tx.campaignEvent.create({
          data: {
            campaignId: entry.campaignId,
            eventType: 'IMPRESSION',
            actorType: 'SYSTEM',
            metadata: { viewerHash: params.ipHash, position: pos },
          },
        });

        if (updatedCampaign.impressionsDelivered >= updatedCampaign.maxImpressions) {
          await tx.campaign.update({
            where: { id: entry.campaignId },
            data: { status: CampaignStatus.COMPLETED, completedAt: now },
          });
          await tx.campaignEvent.create({
            data: {
              campaignId: entry.campaignId,
              eventType: 'COMPLETED',
              actorType: 'SCHEDULER',
              metadata: { reason: 'IMPRESSION_ALLOWANCE_REACHED' },
            },
          });
        }
      }
    }

    const items: DiscoveryCardDto[] = selected.map((entry) => {
      const verifiedCount = entry.profile.followersVerified ? entry.profile.followersCount : null;
      return {
        id: entry.profile.id,
        username: entry.profile.username,
        displayName: entry.profile.displayName,
        bio: entry.profile.bio,
        profileImageUrl: entry.profile.profileImageUrl,
        category: entry.profile.category,
        region: entry.profile.region,
        language: entry.profile.language,
        followersCount: verifiedCount,
        followersVerified: entry.profile.followersVerified,
        followersLastSyncedAt: entry.profile.followersLastSyncedAt,
        followersDisplay:
          entry.profile.followersVerified && verifiedCount !== null
            ? `${verifiedCount}`
            : 'Not verified',
        messurgeScore: entry.displayScore,
        scoreBreakdown: entry.breakdown,
        badge: entry.badge,
        campaignId: entry.campaignId,
        isSaved: savedSet.has(entry.profile.id),
      };
    });

    return {
      items,
      rankingConfigSummary: { minDiscoveryDurationSec: cfg.minDiscoveryDurationSec },
    };
  });
}
