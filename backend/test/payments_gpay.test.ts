import { AdminRoleName } from '@prisma/client';
import crypto from 'crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { prisma } from '../src/config/prisma.js';
import {
  api,
  createAdminAndLogin,
  createVerifiedUser,
  disconnectTestDb,
  linkAndVerifyInstagram,
  uniqueSuffix,
} from './helpers.js';

describe('GPay Manual Reconciliation, Payment Idempotency, Webhooks & Refunds', () => {
  afterAll(async () => {
    await disconnectTestDb();
  });

  it('completes critical GPay payment verification flow and prevents duplicate approval/campaign activation', async () => {
    const user = await createVerifiedUser();
    const ig = await linkAndVerifyInstagram(user.accessToken, 'gpay_creator');
    const paymentAdmin = await createAdminAndLogin(AdminRoleName.PAYMENT_ADMIN);

    const pkgRes = await api().get('/api/v1/packages');
    const popularPkg = pkgRes.body.data.find((p: { slug: string }) => p.slug === 'popular');
    expect(popularPkg.priceInrPaise).toBe(19900);

    // 1. Create pending GPay payment order
    const orderRes = await api()
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        purpose: 'CAMPAIGN_PACKAGE',
        paymentMethod: 'GPAY_UPI',
        instagramAccountId: ig.id,
        packageId: popularPkg.id,
        idempotencyKey: `gpay_order_${uniqueSuffix()}`,
      });

    expect(orderRes.status).toBe(201);
    const paymentId = orderRes.body.data.payment.id as string;
    const campaignId = orderRes.body.data.campaign.id as string;
    expect(orderRes.body.data.payment.status).toBe('PENDING');
    expect(orderRes.body.data.campaign.status).toBe('PENDING');
    expect(orderRes.body.data.checkoutInstructions.requiresManualVerification).toBe(true);

    // 2. Reject invalid UTR format
    const badUtrRes = await api()
      .post(`/api/v1/payments/orders/${paymentId}/submit-utr`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ upiTransactionRef: 'bad!' });
    expect(badUtrRes.status).toBe(400);

    // 3. Submit valid customer UPI UTR -> payment AWAITING_VERIFICATION, campaign MUST REMAIN PENDING!
    const validUtr = `UTR${Date.now()}99`;
    const submitRes = await api()
      .post(`/api/v1/payments/orders/${paymentId}/submit-utr`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ upiTransactionRef: validUtr, customerNote: 'Paid via GPay' });

    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.payment.status).toBe('AWAITING_VERIFICATION');
    expect(submitRes.body.data.payment.campaign.status).toBe('PENDING');

    // Verify in DB directly that campaign is STILL pending before admin approval
    const campaignBeforeApproval = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    expect(campaignBeforeApproval.status).toBe('PENDING');

    // 4 & 5. Approve through authorized PAYMENT_ADMIN workflow -> campaign activates automatically!
    const approveRes = await api()
      .post(`/api/v1/admin/payments/${paymentId}/approve`)
      .set('Authorization', `Bearer ${paymentAdmin.accessToken}`)
      .send({ gpayRecordRef: `GPAY_REC_${validUtr}`, adminNotes: 'Matched bank statement' });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.payment.status).toBe('PAID');
    expect(approveRes.body.data.campaign.status).toBe('ACTIVE');
    expect(approveRes.body.data.campaign.startsAt).toBeTruthy();
    expect(approveRes.body.data.campaign.expiresAt).toBeTruthy();

    // 6. Submit the SAME approval twice -> must fail with 409 Conflict and NEVER duplicate activation
    const secondApprove = await api()
      .post(`/api/v1/admin/payments/${paymentId}/approve`)
      .set('Authorization', `Bearer ${paymentAdmin.accessToken}`)
      .send({ gpayRecordRef: `GPAY_REC_${validUtr}` });
    expect(secondApprove.status).toBe(409);

    // 7. Reusing the exact same UTR on a second order must be rejected
    const secondOrder = await api()
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        purpose: 'POINTS_PACK',
        paymentMethod: 'GPAY_UPI',
        pointsPackSlug: 'points-250',
        idempotencyKey: `gpay_order2_${uniqueSuffix()}`,
      });
    expect(secondOrder.status).toBe(201);
    const secondOrderId = secondOrder.body.data.payment.id as string;

    const dupUtrAttempt = await api()
      .post(`/api/v1/payments/orders/${secondOrderId}/submit-utr`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ upiTransactionRef: validUtr });
    expect(dupUtrAttempt.status).toBe(409);
  });

  it('handles rejected GPay payments and authorized refunds with wallet reversal cleanly', async () => {
    const user = await createVerifiedUser();
    const ig = await linkAndVerifyInstagram(user.accessToken, 'refund_ig');
    const paymentAdmin = await createAdminAndLogin(AdminRoleName.PAYMENT_ADMIN);

    const pkgRes = await api().get('/api/v1/packages');
    const starterPkg = pkgRes.body.data.find((p: { slug: string }) => p.slug === 'starter');

    // Rejection flow
    const order1 = await api()
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        purpose: 'CAMPAIGN_PACKAGE',
        paymentMethod: 'GPAY_UPI',
        instagramAccountId: ig.id,
        packageId: starterPkg.id,
        idempotencyKey: `rej_${uniqueSuffix()}`,
      });
    const pay1Id = order1.body.data.payment.id as string;
    const camp1Id = order1.body.data.campaign.id as string;

    await api()
      .post(`/api/v1/payments/orders/${pay1Id}/submit-utr`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ upiTransactionRef: `FAKEUTR${Date.now()}` });

    const rejectRes = await api()
      .post(`/api/v1/admin/payments/${pay1Id}/reject`)
      .set('Authorization', `Bearer ${paymentAdmin.accessToken}`)
      .send({ reason: 'No matching incoming GPay credit found' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.status).toBe('REJECTED');

    const camp1After = await prisma.campaign.findUniqueOrThrow({ where: { id: camp1Id } });
    expect(camp1After.status).toBe('CANCELLED');

    // Points Pack approval + Refund reversal flow
    const walletBefore = await api()
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${user.accessToken}`);
    const initialBal = walletBefore.body.data.availableBalance as number;

    const order2 = await api()
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({
        purpose: 'POINTS_PACK',
        paymentMethod: 'GPAY_UPI',
        pointsPackSlug: 'points-250',
        idempotencyKey: `pts_${uniqueSuffix()}`,
      });
    const pay2Id = order2.body.data.payment.id as string;

    await api()
      .post(`/api/v1/payments/orders/${pay2Id}/submit-utr`)
      .set('Authorization', `Bearer ${user.accessToken}`)
      .send({ upiTransactionRef: `PTSUTR${Date.now()}` });

    await api()
      .post(`/api/v1/admin/payments/${pay2Id}/approve`)
      .set('Authorization', `Bearer ${paymentAdmin.accessToken}`)
      .send({ gpayRecordRef: 'GPAY_PTS_OK' });

    const walletAfterCredit = await api()
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(walletAfterCredit.body.data.availableBalance).toBe(initialBal + 250);

    const refundRes = await api()
      .post(`/api/v1/admin/payments/${pay2Id}/refund`)
      .set('Authorization', `Bearer ${paymentAdmin.accessToken}`)
      .send({ reason: 'Customer requested refund within 24h' });
    expect(refundRes.status).toBe(200);
    expect(refundRes.body.data.status).toBe('REFUNDED');

    const walletAfterRefund = await api()
      .get('/api/v1/wallet')
      .set('Authorization', `Bearer ${user.accessToken}`);
    expect(walletAfterRefund.body.data.availableBalance).toBe(initialBal);
  });

  it('rejects invalid payment webhook signatures and deduplicates repeated webhooks without double-crediting', async () => {
    const user = await createVerifiedUser();

    // Configure temporary Razorpay secrets in runtime env for verification test
    const prevId = env.RAZORPAY_KEY_ID;
    const prevSecret = env.RAZORPAY_KEY_SECRET;
    const prevWebhook = env.RAZORPAY_WEBHOOK_SECRET;
    env.RAZORPAY_KEY_ID = 'rzp_test_key';
    env.RAZORPAY_KEY_SECRET = 'rzp_test_secret';
    env.RAZORPAY_WEBHOOK_SECRET = 'test_webhook_hmac_secret';

    try {
      const walletStart = await api()
        .get('/api/v1/wallet')
        .set('Authorization', `Bearer ${user.accessToken}`);
      const startBalance = walletStart.body.data.availableBalance as number;

      const orderRes = await api()
        .post('/api/v1/payments/orders')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({
          purpose: 'POINTS_PACK',
          paymentMethod: 'RAZORPAY',
          pointsPackSlug: 'points-250',
          idempotencyKey: `rzp_ord_${uniqueSuffix()}`,
        });
      expect(orderRes.status).toBe(201);
      const orderCode = orderRes.body.data.payment.orderCode as string;

      const payload = {
        eventId: `evt_${uniqueSuffix()}`,
        event: 'payment.captured',
        orderCode,
        providerPaymentId: `pay_${uniqueSuffix()}`,
      };
      const rawBody = JSON.stringify(payload);
      const validSig = crypto
        .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
        .update(rawBody)
        .digest('hex');

      // Invalid signature must fail with 401
      const badSigRes = await api()
        .post('/api/v1/payments/webhooks/razorpay')
        .set('x-razorpay-signature', 'deadbeefinvalid')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ ...payload, eventId: `evt_bad_${uniqueSuffix()}` }));
      expect(badSigRes.status).toBe(401);

      // Valid webhook credits 250 points once
      const okWebhook = await api()
        .post('/api/v1/payments/webhooks/razorpay')
        .set('x-razorpay-signature', validSig)
        .set('Content-Type', 'application/json')
        .send(rawBody);
      expect(okWebhook.status).toBe(200);
      expect(okWebhook.body.data.deduplicated).toBe(false);

      // Duplicate webhook with same eventId must deduplicate without double crediting
      const dupWebhook = await api()
        .post('/api/v1/payments/webhooks/razorpay')
        .set('x-razorpay-signature', validSig)
        .set('Content-Type', 'application/json')
        .send(rawBody);
      expect(dupWebhook.status).toBe(200);
      expect(dupWebhook.body.data.deduplicated).toBe(true);

      const walletEnd = await api()
        .get('/api/v1/wallet')
        .set('Authorization', `Bearer ${user.accessToken}`);
      expect(walletEnd.body.data.availableBalance).toBe(startBalance + 250);
    } finally {
      env.RAZORPAY_KEY_ID = prevId;
      env.RAZORPAY_KEY_SECRET = prevSecret;
      env.RAZORPAY_WEBHOOK_SECRET = prevWebhook;
    }
  });
});
