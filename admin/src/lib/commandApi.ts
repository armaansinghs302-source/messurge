import { API_BASE_URL, authStorage } from './api';

export interface DailyPoint {
  date: string;
  label: string;
  revenueInr: number;
  users: number;
  follows: number;
  gifts: number;
}

export interface FullOverviewUser {
  id: string;
  displayName: string;
  email: string;
  role: string;
  status: string;
  emailVerified: boolean;
  trustScore: number;
  completedFollows: number;
  balance: number;
  totalEarned: number;
  totalSpent: number;
  instagramHandles: string[];
  campaignsCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface CommandCenterData {
  generatedAt: string;
  kpis: {
    totalUsers: number;
    newUsersToday: number;
    newUsers7d: number;
    activeSessions: number;
    avgTrustScore: number;
    totalRevenueInr: number;
    revenue7dInr: number;
    pendingRevenueInr: number;
    pendingPaymentsCount: number;
    paidOrdersCount: number;
    activeCampaigns: number;
    totalCampaigns: number;
    totalImpressions: number;
    verifiedIgCount: number;
    unverifiedIgCount: number;
    completedFollows: number;
    flaggedFollows: number;
    mysteryGiftsClaimed: number;
    mysteryGiftCoins: number;
    coinsCirculation: number;
    coinsEarnedTotal: number;
    coinsSpentTotal: number;
    openSupportTickets: number;
  };
  dailySeries: DailyPoint[];
  pendingVerifications: Array<{
    id: string;
    username: string;
    category: string;
    isVerified: boolean;
    isOptedIn: boolean;
    ownerName: string;
  }>;
  recentPayments: Array<{
    id: string;
    orderCode: string;
    status: string;
    amountInr: number;
    utrReference: string | null;
    userName: string;
    createdAt: string;
  }>;
  topUsers: Array<{
    id: string;
    displayName: string;
    email: string;
    trustScore: number;
    completedFollows: number;
    balance: number;
    totalEarned: number;
  }>;
  allUsers?: FullOverviewUser[];
  activityFeed: Array<{
    id: string;
    kind: 'SIGNUP' | 'PAYMENT' | 'FOLLOW' | 'GIFT' | 'TRANSFER' | 'FLAG';
    title: string;
    subtitle: string;
    badge: string;
    at: string;
  }>;
}

async function adminAuthedFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = authStorage.getAccessToken();
  const res = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message || json?.message || `HTTP ${res.status}`);
  }
  return (json?.data ?? json) as T;
}

export const commandApi = {
  getCommandCenter: () =>
    adminAuthedFetch<CommandCenterData>('/follow-tasks/admin/command-center'),

  verifyInstagram: (instagramId: string) =>
    adminAuthedFetch<{ id: string; username: string; isVerified: boolean }>(
      `/follow-tasks/admin/verify-instagram/${encodeURIComponent(instagramId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ isOptedIn: true, reason: 'Verified from Full Overview' }),
      }
    ),
};
