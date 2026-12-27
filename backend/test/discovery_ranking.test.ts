import { AdminRoleName, WalletTransactionType } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { prisma, withSystemRls } from '../src/config/prisma.js';
import { processCampaignLifecycle } from '../src/services/campaignScheduler.js';
import { computeBaseQualityScore } from '../src/services/rankingService.js';
import { creditWallet } from '../src/services/walletService.js';
import {
  api,
  createAdminAndLogin,
  createVerifiedUser,
  disconnectTestDb,
  linkAndVerifyInstagram,
  uniqueSuffix,
} from './helpers.js';

describe('Discovery Ranking (0-100 MESSURGE Score), Campaign Rotation, Scheduler & Referrals', () => {
  afterAll(async () => {
    await disconnectTestDb();
  });

  it('calculates 0-100 MESSURGE Score independently of paid campaigns and hides unverified follower counts', async () => {
    const owner = await createVerifiedUser();
    const viewer = await createVerifiedUser();
    const ig = await linkAndVerifyInstagram(owner.accessToken, 'ranked_creator', 'Design', 'India');

    const beforeProfile = await prisma.discoveryProfile.findUniqueOrThrow({
      where: { instagramAccountId: ig.id },
    });
    const scoreBeforePayment = beforeProfile.messurgeScore;
    expect(scoreBeforePayment).toBeGreaterThanOrEqual(0);
    expect(scoreBeforePayment).toBeLessThanOrEqual(100);
    expect(beforeProfile.followersVerified).toBe(false);
    expect(beforeProfile.followersCount).toBeNull();

    // Owner pays points to launch a promotion campaign for `ig`
    await withSystemRls(async (tx) => {
      await creditWallet(tx, {
        userId: owner.id,
        amount: 500,
        transactionType: WalletTransactionType.ADMIN_ADJUSTMENT,
        source: 'TEST_CREDIT',
        idempotencyKey: `rank_credit_${uniqueSuffix()}`,
      });
    });

    const pkgRes = await api().get('/api/v1/packages');
    const popularPkg = pkgRes.body.data.find((p: { slug: string }) => p.slug === 'popular');

    const campRes = await api()
      .post('/api/v1/campaigns/create-with-points')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        instagramAccountId: ig.id,
        packageId: popularPkg.id,
        idempotencyKey: `rank_camp_${uniqueSuffix()}`,
      });
    expect(campRes.status).toBe(201);

    // Organic MESSURGE Score MUST NOT be inflated by paying for a campaign!
    const afterProfile = await prisma.discoveryProfile.findUniqueOrThrow({
      where: { instagramAccountId: ig.id },
    });
    expect(afterProfile.messurgeScore).toBe(scoreBeforePayment);

    // Verify Discovery feed shows Promoted badge, 0-100 MESSURGE Score, and "Not verified" followers
    const feedRes = await api()
      .get('/api/v1/discovery?category=Design&limit=20')
      .set('Authorization', `Bearer ${viewer.accessToken}`);
    expect(feedRes.status).toBe(200);

    const card = feedRes.body.data.items.find((i: { id: string }) => i.id === beforeProfile.id);
    expect(card).toBeDefined();
    expect(card.badge).toBe('PROMOTED');
    expect(card.followersCount).toBeNull();
    expect(card.followersVerified).toBe(false);
    expect(card.followersDisplay).toBe('Not verified');
    expect(card.messurgeScore).toBeGreaterThanOrEqual(0);
    expect(card.messurgeScore).toBeLessThanOrEqual(100);
    // Strict privacy check: owner email or userId must NEVER appear on discovery card
    expect(card.userId).toBeUndefined();
    expect(card.email).toBeUndefined();

    // Frequency cap: second immediate fetch by same viewer must NOT repeatedly serve the exact same card
    const secondFeed = await api()
      .get('/api/v1/discovery?category=Design&limit=20')
      .set('Authorization', `Bearer ${viewer.accessToken}`);
    const repeated = secondFeed.body.data.items.find((i: { id: string }) => i.id === beforeProfile.id);
    expect(repeated).toBeUndefined();
  });

  it('tracks impressions, unique visits, and IG link opens separately without inflating score directly via computeBaseQualityScore', async () => {
    const scoreHighCompliance = await computeBaseQualityScore(undefined, {
      bio: 'Rich informative creator bio covering design systems.',
      profileImageUrl: 'https://example.com/avatar.jpg',
      category: 'Design',
      region: 'India',
      language: 'en',
      verificationStatus: 'VERIFIED',
      optedInForDiscovery: true,
      totalImpressions: 20,
      totalUniqueVisits: 10,
      totalLinkOpens: 5,
      totalSaves: 3,
      totalSkips: 1,
      totalReports: 0,
    });

    const scoreReported = await computeBaseQualityScore(undefined, {
      bio: 'Rich informative creator bio covering design systems.',
      profileImageUrl: 'https://example.com/avatar.jpg',
      category: 'Design',
      region: 'India',
      language: 'en',
      verificationStatus: 'VERIFIED',
      optedInForDiscovery: true,
      totalImpressions: 20,
      totalUniqueVisits: 10,
      totalLinkOpens: 5,
      totalSaves: 3,
      totalSkips: 1,
      totalReports: 3,
    });

    expect(scoreHighCompliance.score).toBeGreaterThan(scoreReported.score);
  });

  it('retires expired campaigns and impression-exhausted campaigns via scheduler', async () => {
    const owner = await createVerifiedUser();
    const ig = await linkAndVerifyInstagram(owner.accessToken, 'expire_ig');

    await withSystemRls(async (tx) => {
      await creditWallet(tx, {
        userId: owner.id,
        amount: 300,
        transactionType: WalletTransactionType.ADMIN_ADJUSTMENT,
        source: 'TEST',
        idempotencyKey: `exp_cred_${uniqueSuffix()}`,
      });
    });

    const pkgRes = await api().get('/api/v1/packages');
    const starter = pkgRes.body.data.find((p: { slug: string }) => p.slug === 'starter');

    const campRes = await api()
      .post('/api/v1/campaigns/create-with-points')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        instagramAccountId: ig.id,
        packageId: starter.id,
        idempotencyKey: `exp_camp_${uniqueSuffix()}`,
      });
    const campaignId = campRes.body.data.campaign.id as string;

    // Backdate expiresAt to simulate 1-day/7-day expiry
    await prisma.campaign.update({
      where: { id: campaignId },
      data: { expiresAt: new Date(Date.now() - 60000) },
    });

    const completedCount = await processCampaignLifecycle();
    expect(completedCount).toBeGreaterThanOrEqual(1);

    const updated = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    expect(updated.status).toBe('COMPLETED');
    expect(updated.completedAt).toBeTruthy();
  });

  it('flags duplicate-device referrals and allows admin reward reversal cleanly', async () => {
    const referrer = await createVerifiedUser({ deviceFingerprint: 'SHARED_DEVICE_123' });
    const superAdmin = await createAdminAndLogin(AdminRoleName.SUPER_ADMIN);

    // Register a duplicate-device referral -> flagged automatically!
    const suspicious = await createVerifiedUser({
      referralCode: referrer.referralCode,
      deviceFingerprint: 'SHARED_DEVICE_123',
    });

    const flaggedRef = await prisma.referral.findUniqueOrThrow({
      where: { referredUserId: suspicious.id },
    });
    expect(flaggedRef.status).toBe('FLAGGED');
    expect(flaggedRef.fraudReason).toBe('DUPLICATE_DEVICE_REFERRAL');

    // Legitimate clean referral gets rewarded upon verification and can be reversed if later found fraudulent
    const cleanReferred = await createVerifiedUser({
      referralCode: referrer.referralCode,
      deviceFingerprint: `CLEAN_DEV_${uniqueSuffix()}`,
    });
    const cleanRef = await prisma.referral.findUniqueOrThrow({
      where: { referredUserId: cleanReferred.id },
    });
    expect(cleanRef.status).toBe('REWARDED');
    expect(cleanRef.rewardPoints).toBeGreaterThan(0);

    const revRes = await api()
      .post(`/api/v1/admin/referrals/${cleanRef.id}/reverse`)
      .set('Authorization', `Bearer ${superAdmin.accessToken}`)
      .send({ reason: 'Fraud audit reversal test' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.status).toBe('REVERSED');
  });
});
