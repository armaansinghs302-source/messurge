import { WalletTransactionType } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { prisma, withSystemRls } from '../src/config/prisma.js';
import { creditWallet } from '../src/services/walletService.js';
import {
  api,
  createVerifiedUser,
  disconnectTestDb,
  linkAndVerifyInstagram,
  uniqueSuffix,
} from './helpers.js';

describe('Shared Wallet, Multiple Instagram Accounts & Concurrency Safety', () => {
  afterAll(async () => {
    await disconnectTestDb();
  });

  it('enforces max 3 IG profiles by default and blocks duplicate verified IG handles across users', async () => {
    const userA = await createVerifiedUser();
    const ig1 = await linkAndVerifyInstagram(userA.accessToken, 'acc1');
    await linkAndVerifyInstagram(userA.accessToken, 'acc2');
    await linkAndVerifyInstagram(userA.accessToken, 'acc3');

    // 4th Instagram profile must fail with 403 limit reached
    const fourthRes = await api()
      .post('/api/v1/instagram-accounts')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        username: `acc4_${uniqueSuffix()}`,
        displayName: 'Fourth Profile',
        category: 'Tech',
      });
    expect(fourthRes.status).toBe(403);

    // User B cannot link User A's verified IG handle
    const userB = await createVerifiedUser();
    const dupRes = await api()
      .post('/api/v1/instagram-accounts')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({
        username: ig1.username,
        displayName: 'Hijack Attempt',
        category: 'Tech',
      });
    expect(dupRes.status).toBe(409);
  });

  it('shares ONE wallet across 3 IG profiles (100+150+50=300, spend 200 on Account 2 => 100) and prevents concurrent double spending', async () => {
    const user = await createVerifiedUser();
    const ig1 = await linkAndVerifyInstagram(user.accessToken, 'ig_one');
    const ig2 = await linkAndVerifyInstagram(user.accessToken, 'ig_two');
    const ig3 = await linkAndVerifyInstagram(user.accessToken, 'ig_three');

    // Reset onboarding bonus to 0 so the exact 100 + 150 + 50 = 300 scenario is crisp
    await withSystemRls(async (tx) => {
      await tx.walletAccount.update({
        where: { userId: user.id },
        data: { availableBalance: 0, totalEarned: 0, totalSpent: 0 },
      });
      await tx.walletTransaction.deleteMany({ where: { userId: user.id } });

      // Account 1 earns 100 points
      await creditWallet(tx, {
        userId: user.id,
        amount: 100,
        transactionType: WalletTransactionType.REWARD_EARN,
        source: 'DISCOVERY_SESSION_COMPLETE',
        idempotencyKey: `earn1_${uniqueSuffix()}`,
        instagramAccountId: ig1.id,
      });
      // Account 2 earns 150 points
      await creditWallet(tx, {
        userId: user.id,
        amount: 150,
        transactionType: WalletTransactionType.REWARD_EARN,
        source: 'DISCOVERY_SESSION_COMPLETE',
        idempotencyKey: `earn2_${uniqueSuffix()}`,
        instagramAccountId: ig2.id,
      });
      // Account 3 earns 50 points
      await creditWallet(tx, {
        userId: user.id,
        amount: 50,
        transactionType: WalletTransactionType.REWARD_EARN,
        source: 'DISCOVERY_SESSION_COMPLETE',
        idempotencyKey: `earn3_${uniqueSuffix()}`,
        instagramAccountId: ig3.id,
      });
    });

    const walletRes = await api()
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(walletRes.status).toBe(200);
    expect(walletRes.body.data.sharedAcrossAccounts).toBe(true);
    expect(walletRes.body.data.availableBalance).toBe(300);
    expect(walletRes.body.data.totalEarned).toBe(300);

    // Fetch the Growth package costing 200 points
    const pkgRes = await api().get('/api/v1/packages');
    const growthPkg = pkgRes.body.data.find((p: { slug: string }) => p.slug === 'growth');
    expect(growthPkg.pointsCost).toBe(200);

    // Fire 5 CONCURRENT campaign creations costing 200 points each with DIFFERENT idempotency keys
    // against a 300-point balance. Only ONE may succeed; 4 MUST fail cleanly without negative balance!
    const attempts = Array.from({ length: 5 }, (_, idx) =>
      api()
        .post('/api/v1/campaigns/create-with-points')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({
          instagramAccountId: ig2.id,
          packageId: growthPkg.id,
          idempotencyKey: `concurrent_spend_${idx}_${uniqueSuffix()}`,
        }),
    );

    const results = await Promise.all(attempts);
    const successes = results.filter((r) => r.status === 201);
    const failures = results.filter((r) => r.status !== 201);

    expect(successes).toHaveLength(1);
    expect(failures).toHaveLength(4);
    expect(successes[0].body.data.campaign.instagramAccountId).toBe(ig2.id);
    expect(successes[0].body.data.campaign.userId).toBe(user.id);
    expect(successes[0].body.data.campaign.status).toBe('ACTIVE');

    // Verify shared wallet balance is strictly 100
    const afterWallet = await api()
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(afterWallet.status).toBe(200);
    expect(afterWallet.body.data.availableBalance).toBe(100);
    expect(afterWallet.body.data.totalSpent).toBe(200);
  });

  it('prevents duplicate reward claims and enforces server-side minimum viewing duration', async () => {
    const creator = await createVerifiedUser();
    const viewer = await createVerifiedUser();
    const uniqueCat = `Cat_${uniqueSuffix()}`;
    await linkAndVerifyInstagram(creator.accessToken, 'target_creator', uniqueCat, 'India');

    const feedRes = await api()
      .get(`/api/v1/discovery?category=${encodeURIComponent(uniqueCat)}&limit=20`)
      .set('Authorization', `Bearer ${viewer.accessToken}`);
    expect(feedRes.status).toBe(200);
    const targetCard = feedRes.body.data.items.find((i: { username: string }) =>
      i.username.startsWith('target_creator_'),
    );
    expect(targetCard).toBeDefined();

    // Start timed session
    const sessionRes = await api()
      .post('/api/v1/discovery/sessions/start')
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ discoveryProfileId: targetCard.id });
    expect(sessionRes.status).toBe(201);
    const sessionToken = sessionRes.body.data.sessionToken as string;

    // Immediate claim before minDurationSeconds (5s) must fail!
    const earlyClaim = await api()
      .post('/api/v1/rewards/claim')
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ sessionToken, idempotencyKey: `early_${uniqueSuffix()}` });
    expect(earlyClaim.status).toBe(400);
    expect(earlyClaim.body.error.code).toBe('MIN_DURATION_NOT_MET');

    // Backdate startedAt by 10 seconds to test genuine duration validation without sleeping 5s
    await prisma.discoverySession.update({
      where: { sessionToken },
      data: { startedAt: new Date(Date.now() - 10000) },
    });

    const idemKey = `claim_${uniqueSuffix()}`;
    const validClaim = await api()
      .post('/api/v1/rewards/claim')
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ sessionToken, idempotencyKey: idemKey });
    expect(validClaim.status).toBe(200);
    expect(validClaim.body.data.deduplicated).toBe(false);

    // Same idempotencyKey returns deduplicated without double-crediting
    const dupIdem = await api()
      .post('/api/v1/rewards/claim')
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ sessionToken, idempotencyKey: idemKey });
    expect(dupIdem.status).toBe(200);
    expect(dupIdem.body.data.deduplicated).toBe(true);

    // Different idempotencyKey on same session MUST be rejected (409)
    const replayClaim = await api()
      .post('/api/v1/rewards/claim')
      .set('Authorization', `Bearer ${viewer.accessToken}`)
      .send({ sessionToken, idempotencyKey: `replay_${uniqueSuffix()}` });
    expect(replayClaim.status).toBe(409);
  });
});
