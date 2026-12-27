import { afterAll, describe, expect, it } from 'vitest';
import { api, createVerifiedUser, disconnectTestDb } from './helpers.js';

describe('Authentication Lifecycle, Refresh Token Reuse Detection & Support Tickets', () => {
  afterAll(async () => {
    await disconnectTestDb();
  });

  it('rotates refresh tokens and revokes entire session family on token reuse attack', async () => {
    const user = await createVerifiedUser();
    const firstRefresh = user.refreshToken;

    // 1. Rotate refresh token cleanly
    const rot1 = await api().post('/api/v1/auth/refresh').send({ refreshToken: firstRefresh });
    expect(rot1.status).toBe(200);
    const secondRefresh = rot1.body.data.tokens.refreshToken as string;
    const secondAccess = rot1.body.data.tokens.accessToken as string;
    expect(secondRefresh).not.toBe(firstRefresh);

    // 2. Replay the OLD refresh token -> MUST detect reuse and revoke entire session family!
    const replay = await api().post('/api/v1/auth/refresh').send({ refreshToken: firstRefresh });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('TOKEN_REUSE_DETECTED');

    // 3. Even the rotated child refresh token in the compromised family MUST now be revoked
    const childAttempt = await api().post('/api/v1/auth/refresh').send({ refreshToken: secondRefresh });
    expect(childAttempt.status).toBe(401);

    // 4. And its access token is rejected because the session was revoked
    const meAttempt = await api()
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${secondAccess}`);
    expect(meAttempt.status).toBe(401);
  });

  it('supports password reset, support tickets with strict user isolation, and account deletion', async () => {
    const user = await createVerifiedUser();
    const otherUser = await createVerifiedUser();

    // Forgot & reset password
    const forgotRes = await api().post('/api/v1/auth/forgot-password').send({ email: user.email });
    expect(forgotRes.status).toBe(200);
    const resetToken = forgotRes.body.data.devResetToken as string;

    const resetRes = await api().post('/api/v1/auth/reset-password').send({
      token: resetToken,
      newPassword: 'BrandNewPassword#2026!',
    });
    expect(resetRes.status).toBe(200);

    // Login with new password
    const loginRes = await api().post('/api/v1/auth/login').send({
      email: user.email,
      password: 'BrandNewPassword#2026!',
    });
    expect(loginRes.status).toBe(200);
    const freshToken = loginRes.body.data.tokens.accessToken as string;

    // Support ticket creation & privacy isolation
    const ticketRes = await api()
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({
        subject: 'GPay verification query',
        category: 'Billing',
        message: 'Checking status of my promotion order.',
      });
    expect(ticketRes.status).toBe(201);
    const ticketId = ticketRes.body.data.id as string;

    const crossTicket = await api()
      .get(`/api/v1/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${otherUser.accessToken}`);
    expect([403, 404]).toContain(crossTicket.status);

    // Account deletion
    const delRes = await api()
      .delete('/api/v1/users/me')
      .set('Authorization', `Bearer ${freshToken}`)
      .send({
        password: 'BrandNewPassword#2026!',
        confirmation: 'DELETE_MY_ACCOUNT',
      });
    expect(delRes.status).toBe(200);

    // Deleted user token can no longer access APIs
    const afterDel = await api()
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${freshToken}`);
    expect(afterDel.status).toBe(401);
  });
});
