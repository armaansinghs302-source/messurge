import { AdminRoleName, PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import {
  api,
  createAdminAndLogin,
  createVerifiedUser,
  disconnectTestDb,
  linkAndVerifyInstagram,
  uniqueSuffix,
} from './helpers.js';

describe('Strict User Data Privacy, IDOR Prevention, RBAC & PostgreSQL RLS', () => {
  afterAll(async () => {
    await disconnectTestDb();
  });

  it('proves all 10 mandatory privacy, cross-user isolation, and RBAC rules', async () => {
    const userA = await createVerifiedUser();
    const userB = await createVerifiedUser();

    const igB = await linkAndVerifyInstagram(userB.accessToken, 'userb_ig');

    // User B creates a campaign and a GPay payment order
    const pkgRes = await api().get('/api/v1/packages');
    const starterPkg = pkgRes.body.data[0];

    const campBRes = await api()
      .post('/api/v1/campaigns/create-with-points')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({
        instagramAccountId: igB.id,
        packageId: starterPkg.id,
        idempotencyKey: `priv_camp_${uniqueSuffix()}`,
      });
    // User B starts with 50 onboarding points; starter costs 100 -> create paid GPay order instead
    const payBRes = await api()
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${userB.accessToken}`)
      .send({
        purpose: 'CAMPAIGN_PACKAGE',
        paymentMethod: 'GPAY_UPI',
        instagramAccountId: igB.id,
        packageId: starterPkg.id,
        idempotencyKey: `priv_pay_${uniqueSuffix()}`,
      });
    expect(payBRes.status).toBe(201);
    const payBId = payBRes.body.data.payment.id as string;
    const campBId = payBRes.body.data.campaign.id as string;
    expect(campBRes.status).toBe(400);

    // 1. User A cannot access User B's profile-management data
    const meA = await api()
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect(meA.status).toBe(200);
    expect(meA.body.data.id).toBe(userA.id);
    expect(meA.body.data.email).not.toBe(userB.email);

    // 2 & 3. User A cannot access User B's wallet or transactions (even passing User B's ID in query!)
    const walletHijack = await api()
      .get(`/api/v1/wallet?userId=${userB.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect(walletHijack.status).toBe(200);
    expect(walletHijack.body.data.linkedInstagramProfiles).toHaveLength(0);

    const txHijack = await api()
      .get(`/api/v1/wallet/transactions?userId=${userB.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect(txHijack.status).toBe(200);
    for (const tx of txHijack.body.data.items) {
      expect(tx.userId).toBe(userA.id);
    }

    // 4. User A cannot access User B's payment history or specific order
    const crossPay = await api()
      .get(`/api/v1/payments/orders/${payBId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect([403, 404]).toContain(crossPay.status);

    const crossUtr = await api()
      .post(`/api/v1/payments/orders/${payBId}/submit-utr`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ upiTransactionRef: 'HIJACKUTR1234' });
    expect([403, 404]).toContain(crossUtr.status);

    // 5. User A cannot access or modify User B's linked IG account management
    const crossIgEdit = await api()
      .patch(`/api/v1/instagram-accounts/${igB.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({ displayName: 'Hacked' });
    expect([403, 404]).toContain(crossIgEdit.status);

    const crossIgAnalytics = await api()
      .get(`/api/v1/instagram-accounts/${igB.id}/analytics`)
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect([403, 404]).toContain(crossIgAnalytics.status);

    const crossIgDelete = await api()
      .delete(`/api/v1/instagram-accounts/${igB.id}`)
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect([403, 404]).toContain(crossIgDelete.status);

    // 6. User A cannot access User B's private campaign analytics
    const crossCamp = await api()
      .get(`/api/v1/campaigns/${campBId}`)
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect([403, 404]).toContain(crossCamp.status);

    // 7. Unauthenticated visitor cannot access private APIs
    for (const endpoint of ['/api/v1/users/me', '/api/v1/wallet', '/api/v1/payments/orders', '/api/v1/campaigns']) {
      const unauth = await api().get(endpoint);
      expect(unauth.status).toBe(401);
    }

    // 8. Regular user cannot access admin APIs
    const userOnAdmin = await api()
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${userA.accessToken}`);
    expect(userOnAdmin.status).toBe(401);

    const userOnAdminApprove = await api()
      .post(`/api/v1/admin/payments/${payBId}/approve`)
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({});
    expect(userOnAdminApprove.status).toBe(401);

    // 9. Unauthorized admin role cannot access restricted records (least-privilege RBAC)
    const supportAdmin = await createAdminAndLogin(AdminRoleName.SUPPORT_ADMIN);
    const supportApprovePayment = await api()
      .post(`/api/v1/admin/payments/${payBId}/approve`)
      .set('Authorization', `Bearer ${supportAdmin.accessToken}`)
      .send({});
    expect(supportApprovePayment.status).toBe(403);

    const campaignAdmin = await createAdminAndLogin(AdminRoleName.CAMPAIGN_ADMIN);
    const campaignAdminRefund = await api()
      .post(`/api/v1/admin/payments/${payBId}/refund`)
      .set('Authorization', `Bearer ${campaignAdmin.accessToken}`)
      .send({ reason: 'Unauthorized attempt' });
    expect(campaignAdminRefund.status).toBe(403);

    const paymentAdmin = await createAdminAndLogin(AdminRoleName.PAYMENT_ADMIN);
    const paymentAdminSuspendUser = await api()
      .post(`/api/v1/admin/users/${userB.id}/suspend`)
      .set('Authorization', `Bearer ${paymentAdmin.accessToken}`)
      .send({ reason: 'Payment admin has no user suspension permission' });
    expect(paymentAdminSuspendUser.status).toBe(403);

    // 10. Manipulating userId in body when creating a payment order never acts on User B
    const tamperedOrder = await api()
      .post('/api/v1/payments/orders')
      .set('Authorization', `Bearer ${userA.accessToken}`)
      .send({
        userId: userB.id,
        purpose: 'POINTS_PACK',
        paymentMethod: 'GPAY_UPI',
        pointsPackSlug: 'points-250',
        idempotencyKey: `tamper_${uniqueSuffix()}`,
      });
    expect(tamperedOrder.status).toBe(201);
    expect(tamperedOrder.body.data.payment.userId).toBe(userA.id);
    expect(tamperedOrder.body.data.payment.userId).not.toBe(userB.id);
  });

  it('enforces PostgreSQL Row-Level Security (RLS) when connected as non-superuser messurge_app role', async () => {
    const userA = await createVerifiedUser();
    const userB = await createVerifiedUser();

    const appUrl =
      process.env.APP_DATABASE_URL ||
      'postgresql://messurge_app:messurge_local_app_pw_2026@localhost:5432/messurge_dev?schema=public';
    const appPrisma = new PrismaClient({ datasources: { db: { url: appUrl } } });

    try {
      const visibleToA = await appPrisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_user_id', ${userA.id}, true), set_config('app.bypass_rls', 'false', true)`;
        return tx.walletAccount.findMany();
      });

      expect(visibleToA).toHaveLength(1);
      expect(visibleToA[0].userId).toBe(userA.id);
      expect(visibleToA.some((w) => w.userId === userB.id)).toBe(false);
    } finally {
      await appPrisma.$disconnect();
    }
  });
});
