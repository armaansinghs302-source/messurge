import 'dotenv/config';
import { Prisma, UserRole, UserStatus } from '@prisma/client';
import { prisma } from '../src/config/db';
import { env } from '../src/config/env';
import { DEFAULT_RANKING_WEIGHTS } from '../src/utils/audit';
import { generateReferralCode, hashPassword } from '../src/utils/crypto';

const DEFAULT_PACKAGES = [
  {
    name: 'Starter Boost',
    description: '24-hour Discover visibility package for new or growing profiles.',
    priceMinor: 4900, // ₹49.00
    currency: 'INR',
    pointsCost: 100,
    durationHours: 24,
    impressionAllowance: 250,
    displayOrder: 1,
  },
  {
    name: 'Creator Growth',
    description: '72-hour priority Discover delivery with expanded impression allowance.',
    priceMinor: 14900, // ₹149.00
    currency: 'INR',
    pointsCost: 300,
    durationHours: 72,
    impressionAllowance: 1000,
    displayOrder: 2,
  },
  {
    name: 'Spotlight Pro',
    description: '7-day promotional visibility package for high-reach discovery campaigns.',
    priceMinor: 39900, // ₹399.00
    currency: 'INR',
    pointsCost: 850,
    durationHours: 168,
    impressionAllowance: 3500,
    displayOrder: 3,
  },
] as const;

async function seedSuperAdmin(): Promise<string> {
  const email = (
    process.env.SEED_SUPER_ADMIN_EMAIL || 'admin@messurge.local'
  )
    .trim()
    .toLowerCase();
  const displayName = (
    process.env.SEED_SUPER_ADMIN_NAME || 'MESSURGE Super Admin'
  ).trim();
  const rawPassword =
    process.env.SEED_SUPER_ADMIN_PASSWORD || 'ChangeMeNow!2026';

  if (!process.env.SEED_SUPER_ADMIN_PASSWORD) {
    console.warn(
      '[seed] SEED_SUPER_ADMIN_PASSWORD not set; using fallback dev password. Change it immediately in production.'
    );
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true },
  });

  if (existing) {
    if (existing.role !== UserRole.SUPER_ADMIN) {
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          role: UserRole.SUPER_ADMIN,
          status: UserStatus.ACTIVE,
          emailVerified: true,
        },
      });
    }

    await prisma.walletAccount.upsert({
      where: { userId: existing.id },
      update: {},
      create: {
        userId: existing.id,
        balance: 0,
        totalEarned: 0,
        totalSpent: 0,
      },
    });

    console.log(`[seed] Super Admin verified: ${email}`);
    return existing.id;
  }

  const passwordHash = await hashPassword(rawPassword);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email,
        passwordHash,
        displayName,
        role: UserRole.SUPER_ADMIN,
        status: UserStatus.ACTIVE,
        emailVerified: true,
        referralCode: generateReferralCode(),
      },
      select: { id: true, email: true },
    });

    await tx.walletAccount.create({
      data: {
        userId: user.id,
        balance: 0,
        totalEarned: 0,
        totalSpent: 0,
      },
    });

    return user;
  });

  console.log(`[seed] Super Admin created: ${created.email}`);
  return created.id;
}

async function seedPackages(): Promise<void> {
  for (const pkg of DEFAULT_PACKAGES) {
    const existing = await prisma.promotionalPackage.findFirst({
      where: { name: pkg.name },
      select: { id: true },
    });

    if (!existing) {
      await prisma.promotionalPackage.create({
        data: {
          name: pkg.name,
          description: pkg.description,
          priceMinor: pkg.priceMinor,
          currency: pkg.currency,
          pointsCost: pkg.pointsCost,
          durationHours: pkg.durationHours,
          impressionAllowance: pkg.impressionAllowance,
          isActive: true,
          displayOrder: pkg.displayOrder,
        },
      });
      console.log(`[seed] Package created: ${pkg.name}`);
    }
  }
}

async function seedRewardRules(): Promise<void> {
  const rules = [
    {
      key: 'DISCOVERY_VIEW',
      name: 'Discovery Profile View',
      description:
        'Earned for genuine in-app Discover viewing sessions (5s+ duration). Never rewards Instagram follows.',
      pointsAmount: env.DISCOVERY_REWARD_POINTS,
      dailyCap: env.DAILY_REWARD_CAP_POINTS,
      cooldownSeconds: 30,
      isActive: true,
    },
    {
      key: 'REFERRAL_QUALIFIED',
      name: 'Qualified Referral Bonus',
      description:
        'Awarded once when a referred user verifies their email and completes genuine initial participation.',
      pointsAmount: env.REFERRAL_REWARD_POINTS,
      dailyCap: env.REFERRAL_REWARD_POINTS * 20,
      cooldownSeconds: 0,
      isActive: true,
    },
  ];

  for (const rule of rules) {
    await prisma.rewardRule.upsert({
      where: { key: rule.key },
      update: {},
      create: rule,
    });
  }

  console.log('[seed] Reward rules ensured');
}

async function seedSystemSettings(adminUserId: string): Promise<void> {
  const settings: Array<{
    key: string;
    value: Prisma.InputJsonValue;
    description: string;
  }> = [
    {
      key: 'max_users',
      value: env.MAX_USERS,
      description: 'Maximum active registered users allowed on the platform',
    },
    {
      key: 'max_instagram_links_per_user',
      value: env.MAX_INSTAGRAM_LINKS_PER_USER,
      description: 'Maximum active Instagram profiles per MESSURGE user',
    },
    {
      key: 'ranking_weights',
      value: DEFAULT_RANKING_WEIGHTS as unknown as Prisma.InputJsonValue,
      description: 'MESSURGE Score (0-100) 6-factor weighting configuration',
    },
    {
      key: 'manual_payment_instructions',
      value: {
        method: 'MANUAL_UPI',
        payeeName: 'MESSURGE Official',
        upiId: 'replace-with-your-upi@bank',
        instructions:
          'Transfer the exact expected order amount via UPI, then submit your 12-digit UTR reference in the app. Campaigns activate only after independent Payment Admin verification.',
      },
      description: 'Manual UPI payment details displayed to users at checkout',
    },
  ];

  for (const item of settings) {
    await prisma.systemSetting.upsert({
      where: { key: item.key },
      update: {},
      create: {
        key: item.key,
        value: item.value,
        description: item.description,
        updatedByAdminId: adminUserId,
      },
    });
  }

  console.log('[seed] System settings ensured');
}

async function main(): Promise<void> {
  console.log('[seed] Starting MESSURGE database seed...');
  const adminId = await seedSuperAdmin();
  await seedPackages();
  await seedRewardRules();
  await seedSystemSettings(adminId);
  console.log('[seed] Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('[seed] Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
