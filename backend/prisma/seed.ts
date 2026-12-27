import {
  AdminRoleName,
  InstagramAccountStatus,
  InstagramVerificationMethod,
  InstagramVerificationStatus,
  PrismaClient,
  RewardActivityType,
  UserStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

const prisma = new PrismaClient();

const ROLE_PERMISSIONS: Record<AdminRoleName, { description: string; permissions: string[] }> = {
  SUPER_ADMIN: {
    description: 'Full platform governance, security, settings, and role administration',
    permissions: [
      'users:read',
      'users:suspend',
      'instagram:review',
      'payments:read',
      'payments:verify',
      'payments:refund',
      'campaigns:read',
      'campaigns:manage',
      'packages:manage',
      'rewards:manage',
      'ranking:manage',
      'referrals:manage',
      'support:manage',
      'notifications:send',
      'audit:read',
      'settings:manage',
      'admins:manage',
      'analytics:read',
    ],
  },
  PAYMENT_ADMIN: {
    description: 'Payment reconciliation, GPay UTR verification, and authorized refunds',
    permissions: [
      'payments:read',
      'payments:verify',
      'payments:refund',
      'analytics:read',
      'audit:read',
    ],
  },
  CAMPAIGN_ADMIN: {
    description: 'Campaign moderation, packages, reward rules, ranking weights, and IG profile review',
    permissions: [
      'users:read',
      'instagram:review',
      'campaigns:read',
      'campaigns:manage',
      'packages:manage',
      'rewards:manage',
      'ranking:manage',
      'referrals:manage',
      'analytics:read',
    ],
  },
  SUPPORT_ADMIN: {
    description: 'Customer support tickets, status review, and operational notifications',
    permissions: ['users:read', 'instagram:review', 'support:manage', 'notifications:send'],
  },
};

export async function runSeed() {
  // 1. Seed Admin Roles & Permissions
  const roleMap = new Map<AdminRoleName, string>();
  for (const [roleName, config] of Object.entries(ROLE_PERMISSIONS) as Array<
    [AdminRoleName, { description: string; permissions: string[] }]
  >) {
    const role = await prisma.adminRole.upsert({
      where: { name: roleName },
      update: { description: config.description },
      create: { name: roleName, description: config.description },
    });
    roleMap.set(roleName, role.id);

    for (const permission of config.permissions) {
      await prisma.adminPermission.upsert({
        where: { roleId_permission: { roleId: role.id, permission } },
        update: {},
        create: { roleId: role.id, permission },
      });
    }
  }

  // 2. Seed Bootstrap Super Admin (only from explicit environment variables)
  const adminEmail = process.env.SEED_SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.SEED_SUPER_ADMIN_PASSWORD;
  const adminName = process.env.SEED_SUPER_ADMIN_NAME || 'Messurge Super Admin';

  if (adminEmail && adminPassword) {
    const superRoleId = roleMap.get(AdminRoleName.SUPER_ADMIN)!;
    const passwordHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    await prisma.adminUser.upsert({
      where: { email: adminEmail },
      update: { name: adminName, roleId: superRoleId, isActive: true },
      create: {
        email: adminEmail,
        name: adminName,
        passwordHash,
        roleId: superRoleId,
        isActive: true,
      },
    });
  }

  // 3. Seed Promotion Packages (Starter ₹49, Growth ₹99, Popular ₹199, Premium ₹349)
  const packages = [
    {
      slug: 'starter',
      name: 'Starter',
      description: '1-day profile exposure boost in the MESSURGE discovery feed. Up to 500 impressions.',
      priceInrPaise: 4900,
      pointsCost: 100,
      durationDays: 1,
      maxImpressions: 500,
      priorityWeight: 1,
      isCustom: false,
      isActive: true,
    },
    {
      slug: 'growth',
      name: 'Growth',
      description: '3-day targeted visibility across relevant categories & regions. Up to 1,200 impressions.',
      priceInrPaise: 9900,
      pointsCost: 200,
      durationDays: 3,
      maxImpressions: 1200,
      priorityWeight: 2,
      isCustom: false,
      isActive: true,
    },
    {
      slug: 'popular',
      name: 'Popular',
      description: '7-day sustained profile discovery campaign with balanced rotation. Up to 3,000 impressions.',
      priceInrPaise: 19900,
      pointsCost: 400,
      durationDays: 7,
      maxImpressions: 3000,
      priorityWeight: 3,
      isCustom: false,
      isActive: true,
    },
    {
      slug: 'premium',
      name: 'Premium',
      description: '14-day extended discovery campaign for creators and brands. Up to 6,500 impressions.',
      priceInrPaise: 34900,
      pointsCost: 700,
      durationDays: 14,
      maxImpressions: 6500,
      priorityWeight: 4,
      isCustom: false,
      isActive: true,
    },
  ];

  for (const pkg of packages) {
    await prisma.campaignPackage.upsert({
      where: { slug: pkg.slug },
      update: pkg,
      create: pkg,
    });
  }

  // 4. Seed Configurable Point Reward Rules (Zero Instagram follow rewards!)
  const rewardRules = [
    {
      key: 'DISCOVERY_SESSION_COMPLETE',
      name: 'Discovery Session View',
      description: 'Earn points for genuinely viewing an eligible profile during a timed discovery session.',
      activityType: RewardActivityType.DISCOVERY_SESSION,
      pointsAmount: 15,
      dailyCap: 150,
      weeklyCap: 800,
      maxPerAccount: null,
      minDurationSeconds: Number(process.env.DISCOVERY_SESSION_MIN_SECONDS || 5),
      expirationDays: 180,
      suspiciousVelocityThreshold: 25,
      isActive: true,
    },
    {
      key: 'PROMOTED_PROFILE_VIEW',
      name: 'Promoted Profile Discovery',
      description: 'Earn points for viewing a promoted creator card for the minimum session duration.',
      activityType: RewardActivityType.PROMOTED_PROFILE_VIEW,
      pointsAmount: 10,
      dailyCap: 100,
      weeklyCap: 500,
      maxPerAccount: null,
      minDurationSeconds: Number(process.env.DISCOVERY_SESSION_MIN_SECONDS || 5),
      expirationDays: 180,
      suspiciousVelocityThreshold: 25,
      isActive: true,
    },
    {
      key: 'ONBOARDING_COMPLETE',
      name: 'Verified Onboarding Bonus',
      description: 'One-time welcome points once your email address is verified.',
      activityType: RewardActivityType.ONBOARDING,
      pointsAmount: 50,
      dailyCap: 50,
      weeklyCap: 50,
      maxPerAccount: 1,
      minDurationSeconds: 0,
      expirationDays: 365,
      suspiciousVelocityThreshold: 5,
      isActive: true,
    },
    {
      key: 'REFERRAL_VERIFIED_USER',
      name: 'Verified Referral Reward',
      description: 'Earn points when an invited friend registers and completes email verification cleanly.',
      activityType: RewardActivityType.REFERRAL_VERIFIED,
      pointsAmount: 75,
      dailyCap: 300,
      weeklyCap: 1500,
      maxPerAccount: null,
      minDurationSeconds: 0,
      expirationDays: 365,
      suspiciousVelocityThreshold: 10,
      isActive: true,
    },
  ];

  for (const rule of rewardRules) {
    await prisma.rewardRule.upsert({
      where: { key: rule.key },
      update: rule,
      create: rule,
    });
  }

  // 5. Seed Premium Membership Plans (No guaranteed followers!)
  const subscriptionPlans = [
    {
      slug: 'creator-pro',
      name: 'Creator Pro',
      description: 'Link up to 5 Instagram profiles, higher daily discovery limits, and detailed campaign analytics.',
      priceInrPaise: 14900,
      durationDays: 30,
      dailyDiscoveryLimit: 150,
      maxLinkedIgAccounts: 5,
      advancedAnalytics: true,
      prioritySupport: true,
      isActive: true,
    },
    {
      slug: 'business-boost',
      name: 'Business Boost',
      description: 'Link up to 10 Instagram profiles, extended discovery limits, and priority support.',
      priceInrPaise: 29900,
      durationDays: 30,
      dailyDiscoveryLimit: 300,
      maxLinkedIgAccounts: 10,
      advancedAnalytics: true,
      prioritySupport: true,
      isActive: true,
    },
  ];

  for (const plan of subscriptionPlans) {
    await prisma.subscriptionPlan.upsert({
      where: { slug: plan.slug },
      update: plan,
      create: plan,
    });
  }

  // 6. Seed Default Ranking Config
  await prisma.rankingConfig.upsert({
    where: { name: 'default' },
    update: {},
    create: {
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
      minDiscoveryDurationSec: Number(process.env.DISCOVERY_SESSION_MIN_SECONDS || 5),
    },
  });

  // 7. Seed System Settings (Server-side only config; sensitive keys flagged isSecret=true)
  const settings = [
    {
      key: 'max_linked_instagram_accounts',
      value: { defaultLimit: Number(process.env.MAX_LINKED_IG_ACCOUNTS_DEFAULT || 3) },
      isSecret: false,
      description: 'Default maximum Instagram accounts a standard user can link.',
    },
    {
      key: 'gpay_manual_config',
      value: {
        enabled: process.env.GPAY_ENABLED === 'true',
        upiVpa: process.env.GPAY_UPI_VPA || '',
        payeeName: process.env.GPAY_PAYEE_NAME || 'MESSURGE Promotions',
        merchantCode: process.env.GPAY_MERCHANT_CODE || '',
        instructions:
          process.env.GPAY_INSTRUCTIONS ||
          'Pay exact order amount via Google Pay UPI, then submit your 12-digit UTR reference for verification.',
      },
      isSecret: true,
      description: 'Server-side Google Pay UPI manual checkout configuration (never hardcoded in APK).',
    },
    {
      key: 'discovery_daily_limit_free',
      value: { limit: 60 },
      isSecret: false,
      description: 'Maximum discovery sessions per day on free tier.',
    },
  ];

  for (const s of settings) {
    await prisma.systemSetting.upsert({
      where: { key: s.key },
      update: {},
      create: s,
    });
  }

  // 8. Development-only sample discovery profiles (never seeded in production)
  if (process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO_PROFILES !== 'false') {
    const demoCreators = [
      {
        email: 'ananya.demo@messurge.local',
        username: 'ananya_demo',
        displayName: 'Ananya Studio',
        referralCode: 'ANANYA01',
        igUsername: 'ananya.designs',
        igDisplayName: 'Ananya • Visual & UI Design',
        bio: 'Minimal brand identity, typography, and motion systems from Bengaluru.',
        category: 'Design',
        region: 'India',
        language: 'en',
        score: 84.5,
      },
      {
        email: 'rahul.demo@messurge.local',
        username: 'rahul_demo',
        displayName: 'Rahul Frames',
        referralCode: 'RAHUL002',
        igUsername: 'rahul.frames',
        igDisplayName: 'Rahul Nair | Street Photography',
        bio: 'Monsoon light, architecture, and 35mm visual storytelling.',
        category: 'Photography',
        region: 'India',
        language: 'en',
        score: 79.0,
      },
      {
        email: 'kavya.demo@messurge.local',
        username: 'kavya_demo',
        displayName: 'Kavya Culinary',
        referralCode: 'KAVYA003',
        igUsername: 'kavya.culinary',
        igDisplayName: 'Kavya Home Kitchen',
        bio: 'Regional Indian recipes, seasonal fermentation, and quick weekday bowls.',
        category: 'Food',
        region: 'India',
        language: 'en',
        score: 81.2,
      },
      {
        email: 'dev.demo@messurge.local',
        username: 'dev_demo',
        displayName: 'ByteCraft Dev',
        referralCode: 'BYTEC004',
        igUsername: 'dev.bytecraft',
        igDisplayName: 'ByteCraft Engineering',
        bio: 'Clean Kotlin, Jetpack Compose, and backend architecture breakdowns.',
        category: 'Technology',
        region: 'Global',
        language: 'en',
        score: 87.3,
      },
      {
        email: 'meera.demo@messurge.local',
        username: 'meera_demo',
        displayName: 'Meera Wellness',
        referralCode: 'MEERA005',
        igUsername: 'meera.wellness',
        igDisplayName: 'Meera | Mobility & Breathwork',
        bio: 'Daily desk-mobility routines and sustainable strength habits.',
        category: 'Fitness',
        region: 'India',
        language: 'en',
        score: 76.4,
      },
    ];

    const demoPasswordHash = await argon2.hash('DemoCreator#2026!', { type: argon2.argon2id });

    for (const creator of demoCreators) {
      const existingUser = await prisma.user.findUnique({ where: { email: creator.email } });
      if (existingUser) continue;

      const user = await prisma.user.create({
        data: {
          email: creator.email,
          username: creator.username,
          passwordHash: demoPasswordHash,
          status: UserStatus.ACTIVE,
          emailVerified: true,
          referralCode: creator.referralCode,
          profile: {
            create: {
              displayName: creator.displayName,
              preferredCategories: [creator.category],
              preferredRegion: creator.region,
              preferredLanguage: creator.language,
            },
          },
          walletAccount: {
            create: {
              availableBalance: 250,
              totalEarned: 250,
            },
          },
        },
      });

      const ig = await prisma.instagramAccount.create({
        data: {
          userId: user.id,
          username: creator.igUsername,
          displayName: creator.igDisplayName,
          bio: creator.bio,
          category: creator.category,
          region: creator.region,
          language: creator.language,
          isPrimary: true,
          optedInForDiscovery: true,
          verificationStatus: InstagramVerificationStatus.VERIFIED,
          verificationMethod: InstagramVerificationMethod.MANUAL_BIO_CODE,
          verifiedAt: new Date(),
          followersCount: null,
          followersVerified: false,
          status: InstagramAccountStatus.ACTIVE,
          messurgeScore: creator.score,
          scoreBreakdown: {
            profileCompleteness: 95,
            genuineVisits: 72,
            viewerRelevance: 85,
            recentActivity: 80,
            qualityCompliance: 100,
            campaignEligibility: 100,
          },
          lastScoredAt: new Date(),
        },
      });

      await prisma.discoveryProfile.create({
        data: {
          instagramAccountId: ig.id,
          username: ig.username,
          displayName: ig.displayName,
          bio: ig.bio,
          category: ig.category,
          region: ig.region,
          language: ig.language,
          followersCount: null,
          followersVerified: false,
          messurgeScore: ig.messurgeScore,
          scoreBreakdown: ig.scoreBreakdown ?? {},
          isEligible: true,
          optedIn: true,
        },
      });
    }
  }
}

runSeed()
  .then(async () => {
    await prisma.$disconnect();
    console.log('MESSURGE database seed completed.');
  })
  .catch(async (err) => {
    console.error('Seed error:', err);
    await prisma.$disconnect();
    process.exit(1);
  });
