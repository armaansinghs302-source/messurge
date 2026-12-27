import {
  CampaignStatus,
  DiscoveryEventType,
  InstagramAccountStatus,
  UserStatus,
} from '@prisma/client';
import { prisma } from '../../config/db';
import { getRankingWeights, type RankingWeights } from '../../utils/audit';

export interface ScoreBreakdown {
  instagramAccountId: string;
  messurgeScore: number;
  organicQualityScore: number;
  hasActiveEligibleCampaign: boolean;
  factors: {
    campaignActivity: number;
    genuineVisits: number;
    viewerInterest: number;
    profileCompleteness: number;
    recentActivity: number;
    qualityCompliance: number;
  };
  weights: RankingWeights;
  computedAt: string;
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Logarithmic scaling prevents burst traffic from linearly gaming a 0-100 factor.
 * At `targetCount`, the factor reaches ~100.
 */
function logScale(count: number, targetCount: number): number {
  if (count <= 0) return 0;
  return clamp((Math.log1p(count) / Math.log1p(targetCount)) * 100);
}

function normalizeWeights(raw: RankingWeights): RankingWeights {
  const sum =
    raw.campaignActivity +
    raw.genuineVisits +
    raw.viewerInterest +
    raw.profileCompleteness +
    raw.recentActivity +
    raw.qualityCompliance;

  if (sum <= 0) {
    return {
      campaignActivity: 0.3,
      genuineVisits: 0.2,
      viewerInterest: 0.2,
      profileCompleteness: 0.1,
      recentActivity: 0.1,
      qualityCompliance: 0.1,
    };
  }

  return {
    campaignActivity: raw.campaignActivity / sum,
    genuineVisits: raw.genuineVisits / sum,
    viewerInterest: raw.viewerInterest / sum,
    profileCompleteness: raw.profileCompleteness / sum,
    recentActivity: raw.recentActivity / sum,
    qualityCompliance: raw.qualityCompliance / sum,
  };
}

export async function calculateInstagramScore(
  instagramAccountId: string,
  persist = true
): Promise<ScoreBreakdown | null> {
  const account = await prisma.instagramAccount.findUnique({
    where: { id: instagramAccountId },
    include: {
      user: {
        select: {
          id: true,
          status: true,
          emailVerified: true,
        },
      },
    },
  });

  if (!account) return null;

  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [
    rawWeights,
    activeCampaigns,
    genuineVisits30d,
    impressions30d,
    linkOpens30d,
    recentEvents7d,
    rejectedCampaignsCount,
  ] = await Promise.all([
    getRankingWeights(),
    prisma.campaign.findMany({
      where: {
        instagramAccountId,
        status: CampaignStatus.ACTIVE,
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
      },
      select: {
        id: true,
        impressionAllowance: true,
        impressionsDelivered: true,
      },
    }),
    // Exclude owner self-visits from ranking signals
    prisma.discoveryEvent.count({
      where: {
        instagramAccountId,
        eventType: DiscoveryEventType.UNIQUE_VISIT,
        isUnique: true,
        viewerUserId: { not: account.userId },
        createdAt: { gte: thirtyDaysAgo },
      },
    }),
    prisma.discoveryEvent.count({
      where: {
        instagramAccountId,
        eventType: DiscoveryEventType.IMPRESSION,
        viewerUserId: { not: account.userId },
        createdAt: { gte: thirtyDaysAgo },
      },
    }),
    prisma.discoveryEvent.count({
      where: {
        instagramAccountId,
        eventType: DiscoveryEventType.LINK_OPEN,
        viewerUserId: { not: account.userId },
        createdAt: { gte: thirtyDaysAgo },
      },
    }),
    prisma.discoveryEvent.count({
      where: {
        instagramAccountId,
        viewerUserId: { not: account.userId },
        createdAt: { gte: sevenDaysAgo },
      },
    }),
    prisma.campaign.count({
      where: {
        instagramAccountId,
        status: CampaignStatus.REJECTED,
      },
    }),
  ]);

  const weights = normalizeWeights(rawWeights);
  const eligibleCampaign = activeCampaigns.find(
    (c) => c.impressionsDelivered < c.impressionAllowance
  );
  const hasActiveEligibleCampaign = Boolean(eligibleCampaign);

  // 1. Campaign activity & eligibility (0-100) — kept out of organicQualityScore
  const isDiscoveryEligible =
    account.status === InstagramAccountStatus.ACTIVE &&
    account.isVerified &&
    account.isOptedIn &&
    account.user.status === UserStatus.ACTIVE;

  const campaignActivity = !isDiscoveryEligible
    ? 0
    : hasActiveEligibleCampaign
      ? 100
      : 35;

  // 2. Genuine profile visits (0-100, log-scaled to ~150 unique visits/30d)
  const genuineVisits = logScale(genuineVisits30d, 150);

  // 3. Viewer interest & relevance (0-100, bounded CTR + engagement volume)
  // Smooth denominator (+20) avoids 100% score from 1 lucky click
  const interestRate =
    (linkOpens30d * 2 + genuineVisits30d) / Math.max(20, impressions30d + 20);
  const viewerInterest = clamp((interestRate / 0.35) * 100);

  // 4. Profile completeness (0-100)
  let profileCompleteness = 0;
  if (account.isVerified) profileCompleteness += 30;
  if (account.displayName && account.displayName.trim().length > 0) {
    profileCompleteness += 20;
  }
  if (account.bio && account.bio.trim().length >= 15) {
    profileCompleteness += 20;
  }
  if (account.category && account.category.trim().length > 0) {
    profileCompleteness += 15;
  }
  if (account.profileImageUrl && account.profileImageUrl.trim().length > 0) {
    profileCompleteness += 15;
  }

  // 5. Recent activity (0-100, dampened to avoid short-term volatility)
  const profileTouchedRecently =
    now.getTime() - account.updatedAt.getTime() <= 7 * 24 * 60 * 60 * 1000
      ? 25
      : 0;
  const recentActivity = clamp(
    profileTouchedRecently + logScale(recentEvents7d, 40) * 0.75
  );

  // 6. Quality & policy compliance (0-100)
  let qualityCompliance = 100;
  if (!account.user.emailVerified) qualityCompliance -= 15;
  if (!account.isVerified) qualityCompliance -= 25;
  if (account.status !== InstagramAccountStatus.ACTIVE) qualityCompliance -= 60;
  if (account.user.status !== UserStatus.ACTIVE) qualityCompliance -= 60;
  qualityCompliance -= Math.min(40, rejectedCampaignsCount * 15);
  qualityCompliance = clamp(qualityCompliance);

  // Organic quality score strictly excludes paid/campaign activity
  const organicWeightSum =
    weights.genuineVisits +
    weights.viewerInterest +
    weights.profileCompleteness +
    weights.recentActivity +
    weights.qualityCompliance;

  const organicQualityScore =
    organicWeightSum > 0
      ? clamp(
          (genuineVisits * weights.genuineVisits +
            viewerInterest * weights.viewerInterest +
            profileCompleteness * weights.profileCompleteness +
            recentActivity * weights.recentActivity +
            qualityCompliance * weights.qualityCompliance) /
            organicWeightSum
        )
      : 0;

  // Overall MESSURGE Score (0-100)
  const messurgeScore = clamp(
    campaignActivity * weights.campaignActivity +
      genuineVisits * weights.genuineVisits +
      viewerInterest * weights.viewerInterest +
      profileCompleteness * weights.profileCompleteness +
      recentActivity * weights.recentActivity +
      qualityCompliance * weights.qualityCompliance
  );

  const finalScore = round1(messurgeScore);

  if (persist) {
    await prisma.instagramAccount.update({
      where: { id: account.id },
      data: { messurgeScore: finalScore },
    });
  }

  return {
    instagramAccountId: account.id,
    messurgeScore: finalScore,
    organicQualityScore: round1(organicQualityScore),
    hasActiveEligibleCampaign,
    factors: {
      campaignActivity: round1(campaignActivity),
      genuineVisits: round1(genuineVisits),
      viewerInterest: round1(viewerInterest),
      profileCompleteness: round1(profileCompleteness),
      recentActivity: round1(recentActivity),
      qualityCompliance: round1(qualityCompliance),
    },
    weights,
    computedAt: now.toISOString(),
  };
}

export async function recalculateEligibleScores(limit = 200): Promise<number> {
  const accounts = await prisma.instagramAccount.findMany({
    where: {
      status: InstagramAccountStatus.ACTIVE,
      isOptedIn: true,
    },
    select: { id: true },
    take: limit,
    orderBy: { updatedAt: 'desc' },
  });

  let updated = 0;
  for (const acc of accounts) {
    const res = await calculateInstagramScore(acc.id, true);
    if (res) updated += 1;
  }
  return updated;
}
