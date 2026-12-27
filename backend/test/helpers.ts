import { AdminRoleName } from '@prisma/client';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma, withSystemRls } from '../src/config/prisma.js';
import { hashPassword } from '../src/utils/crypto.js';

export const app = createApp();
export const api = () => request(app);

let counter = 0;
export function uniqueSuffix(): string {
  counter += 1;
  return `${Date.now().toString(36)}_${counter}_${Math.random().toString(36).slice(2, 6)}`;
}

export async function createVerifiedUser(overrides?: { referralCode?: string; deviceFingerprint?: string }) {
  const s = uniqueSuffix();
  const email = `user_${s}@test.messurge.local`;
  const username = `user_${s}`.slice(0, 28);
  const password = 'TestPassword#2026!';

  const regRes = await api()
    .post('/api/v1/auth/register')
    .send({
      email,
      username,
      password,
      displayName: `Creator ${s}`,
      ...(overrides?.referralCode ? { referralCode: overrides.referralCode } : {}),
      ...(overrides?.deviceFingerprint ? { deviceFingerprint: overrides.deviceFingerprint } : {}),
    });

  if (regRes.status !== 201) {
    throw new Error(`Failed to register test user: ${JSON.stringify(regRes.body)}`);
  }

  const devToken = regRes.body.data.devVerificationToken as string;
  const verifyRes = await api().post('/api/v1/auth/verify-email').send({ token: devToken });
  if (verifyRes.status !== 200) {
    throw new Error(`Failed to verify test user email: ${JSON.stringify(verifyRes.body)}`);
  }

  return {
    id: regRes.body.data.user.id as string,
    email,
    username,
    password,
    referralCode: regRes.body.data.user.referralCode as string,
    accessToken: regRes.body.data.tokens.accessToken as string,
    refreshToken: regRes.body.data.tokens.refreshToken as string,
  };
}

export async function linkAndVerifyInstagram(
  accessToken: string,
  handlePrefix: string,
  category = 'Technology',
  region = 'India',
) {
  const s = uniqueSuffix();
  const igUsername = `${handlePrefix}_${s}`.toLowerCase().slice(0, 28);

  const addRes = await api()
    .post('/api/v1/instagram-accounts')
    .set('Authorization', `Bearer ${accessToken}`)
    .send({
      username: igUsername,
      displayName: `IG ${handlePrefix}`,
      bio: 'Creator sharing authentic design and coding insights.',
      category,
      region,
      language: 'en',
      optedInForDiscovery: true,
    });

  if (addRes.status !== 201) {
    throw new Error(`Failed to add IG account: ${JSON.stringify(addRes.body)}`);
  }

  const igId = addRes.body.data.id as string;
  const verifyRes = await api()
    .post(`/api/v1/instagram-accounts/${igId}/verify-manual`)
    .set('Authorization', `Bearer ${accessToken}`)
    .send({});

  if (verifyRes.status !== 200) {
    throw new Error(`Failed to verify IG account: ${JSON.stringify(verifyRes.body)}`);
  }

  return {
    id: igId,
    username: igUsername,
    verificationCode: addRes.body.data.verificationCode as string,
  };
}

export async function createAdminAndLogin(roleName: AdminRoleName) {
  const s = uniqueSuffix();
  const email = `${roleName.toLowerCase()}_${s}@admin.messurge.local`;
  const password = 'AdminTestPassword#2026!';
  const passwordHash = await hashPassword(password);

  await withSystemRls(async (tx) => {
    const role = await tx.adminRole.findUniqueOrThrow({ where: { name: roleName } });
    await tx.adminUser.create({
      data: {
        email,
        name: `Test ${roleName}`,
        passwordHash,
        roleId: role.id,
        isActive: true,
      },
    });
  });

  const loginRes = await api()
    .post('/api/v1/admin/auth/login')
    .send({ email, password });

  if (loginRes.status !== 200) {
    throw new Error(`Admin login failed: ${JSON.stringify(loginRes.body)}`);
  }

  return {
    id: loginRes.body.data.admin.id as string,
    email,
    role: roleName,
    accessToken: loginRes.body.data.tokens.accessToken as string,
  };
}

export async function disconnectTestDb() {
  await prisma.$disconnect();
}
