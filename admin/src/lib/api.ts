export type UserRole =
  | 'USER'
  | 'SUPER_ADMIN'
  | 'PAYMENT_ADMIN'
  | 'CAMPAIGN_ADMIN'
  | 'SUPPORT_ADMIN';

export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'BANNED' | 'DELETED';

export type InstagramAccountStatus =
  | 'ACTIVE'
  | 'UNLINKED'
  | 'SUSPENDED'
  | 'REMOVED';

export type PaymentStatus =
  | 'PENDING'
  | 'AWAITING_VERIFICATION'
  | 'PAID'
  | 'REJECTED'
  | 'EXPIRED'
  | 'REFUNDED';

export type CampaignStatus =
  | 'PENDING'
  | 'AWAITING_VERIFICATION'
  | 'ACTIVE'
  | 'PAUSED'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'REJECTED'
  | 'CANCELLED';

export type SupportTicketStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'WAITING_FOR_USER'
  | 'RESOLVED'
  | 'CLOSED';

export type ReferralStatus = 'PENDING' | 'QUALIFIED' | 'REWARDED' | 'REJECTED';

export type AdminTab =
  | 'dashboard'
  | 'payments'
  | 'campaigns'
  | 'packages'
  | 'users'
  | 'instagram'
  | 'support'
  | 'settings';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  emailVerified?: boolean;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface DashboardData {
  viewerRole: UserRole;
  overview: {
    users: { total: number; activeLast24h: number };
    instagramProfiles: { linkedActive: number; verified: number };
    campaigns: { active: number; pending: number; completed: number };
    delivery: { impressions: number; uniqueVisits: number };
    queues: {
      pendingPaymentVerifications: number;
      openSupportTickets: number;
    };
    pointsEconomy: { totalIssued: number; totalSpent: number };
  };
}

export interface AdminUserItem {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  emailVerified: boolean;
  referralCode: string;
  lastLoginAt: string | null;
  createdAt: string;
  wallet: {
    balance: number;
    totalEarned: number;
    totalSpent: number;
  } | null;
  _count: {
    instagramAccounts: number;
    campaigns: number;
  };
}

export interface AdminInstagramItem {
  id: string;
  username: string;
  displayName: string | null;
  category: string | null;
  isVerified: boolean;
  isOptedIn: boolean;
  status: InstagramAccountStatus;
  verifiedFollowerCount: number | null;
  messurgeScore: number;
  createdAt: string;
  user: {
    id: string;
    email: string;
    displayName: string;
  };
}

export interface AdminPaymentItem {
  id: string;
  orderCode: string;
  status: PaymentStatus;
  paymentMethod: string;
  expectedAmountMinor: number;
  currency: string;
  utrReference: string | null;
  payerNote: string | null;
  proofImageUrl: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewReason: string | null;
  createdAt: string;
  user: { id: string; email: string; displayName: string };
  package: {
    id: string;
    name: string;
    priceMinor: number;
    currency: string;
    durationHours: number;
    impressionAllowance: number;
  };
  campaign: {
    id: string;
    status: CampaignStatus;
    instagramAccount: { id: string; username: string };
  };
  reviewedByAdmin: { id: string; email: string; displayName: string } | null;
}

export interface AdminCampaignItem {
  id: string;
  status: CampaignStatus;
  fundingSource: string;
  durationHours: number;
  impressionAllowance: number;
  impressionsDelivered: number;
  uniqueVisitsDelivered: number;
  startsAt: string | null;
  endsAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  user: { id: string; email: string; displayName: string };
  instagramAccount: { id: string; username: string };
  package: { id: string; name: string };
  paymentOrder: {
    id: string;
    orderCode: string;
    status: PaymentStatus;
  } | null;
}

export interface PromotionalPackageItem {
  id: string;
  name: string;
  description: string | null;
  priceMinor: number;
  currency: string;
  pointsCost: number | null;
  durationHours: number;
  impressionAllowance: number;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
}

export interface RewardRuleItem {
  key: string;
  name: string;
  description: string | null;
  pointsAmount: number;
  dailyCap: number;
  cooldownSeconds: number;
  isActive: boolean;
}

export interface RankingWeights {
  campaignActivity: number;
  genuineVisits: number;
  viewerInterest: number;
  profileCompleteness: number;
  recentActivity: number;
  qualityCompliance: number;
}

export interface AdminReferralItem {
  id: string;
  status: ReferralStatus;
  qualificationNote: string | null;
  rewardedAt: string | null;
  createdAt: string;
  referrer: { id: string; email: string; displayName: string };
  referred: {
    id: string;
    email: string;
    displayName: string;
    emailVerified: boolean;
  };
}

export interface AdminSupportTicketItem {
  id: string;
  category: string;
  subject: string;
  status: SupportTicketStatus;
  createdAt: string;
  updatedAt: string;
  user: { id: string; email: string; displayName: string };
  assignedAdmin: { id: string; displayName: string } | null;
  _count: { messages: number };
}

export interface AdminSupportTicketDetail {
  id: string;
  category: string;
  subject: string;
  status: SupportTicketStatus;
  createdAt: string;
  updatedAt: string;
  user: { id: string; email: string; displayName: string; status: UserStatus };
  assignedAdmin: { id: string; displayName: string } | null;
  messages: Array<{
    id: string;
    isStaffReply: boolean;
    body: string;
    createdAt: string;
    sender: { id: string; displayName: string; role: UserRole };
  }>;
}

export interface AuditLogItem {
  id: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  metadata: unknown;
  ipAddress: string | null;
  createdAt: string;
  actor: { id: string; email: string; displayName: string } | null;
}

export interface SystemSettingItem {
  key: string;
  value: unknown;
  description: string | null;
  updatedAt: string;
}

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(message: string, status: number, code = 'API_ERROR', details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const ACCESS_TOKEN_KEY = 'messurge_admin_access_token';
const REFRESH_TOKEN_KEY = 'messurge_admin_refresh_token';
const USER_STORAGE_KEY = 'messurge_admin_user';

const ADMIN_ROLES: ReadonlySet<UserRole> = new Set([
  'SUPER_ADMIN',
  'PAYMENT_ADMIN',
  'CAMPAIGN_ADMIN',
  'SUPPORT_ADMIN',
]);

export function isAdminRole(role?: string | null): role is UserRole {
  return Boolean(role && ADMIN_ROLES.has(role as UserRole));
}

export function canAccessTab(role: UserRole, tab: AdminTab): boolean {
  if (role === 'SUPER_ADMIN') return true;
  switch (tab) {
    case 'dashboard':
      return isAdminRole(role);
    case 'payments':
      return role === 'PAYMENT_ADMIN';
    case 'campaigns':
    case 'packages':
    case 'instagram':
      return role === 'CAMPAIGN_ADMIN';
    case 'users':
    case 'support':
      return role === 'SUPPORT_ADMIN';
    case 'settings':
      return false;
    default:
      return false;
  }
}

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export const authStorage = {
  getAccessToken(): string | null {
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  },
  getRefreshToken(): string | null {
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  },
  getUser(): AuthUser | null {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as AuthUser;
    } catch {
      return null;
    }
  },
  saveSession(accessToken: string, refreshToken: string, user?: AuthUser) {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    if (user) {
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    }
  },
  saveUser(user: AuthUser) {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem(USER_STORAGE_KEY);
  },
};

type AuthListener = () => void;
const authExpiredListeners = new Set<AuthListener>();

export function onSessionExpired(listener: AuthListener): () => void {
  authExpiredListeners.add(listener);
  return () => {
    authExpiredListeners.delete(listener);
  };
}

function notifySessionExpired() {
  authStorage.clear();
  for (const listener of authExpiredListeners) {
    listener();
  }
}

function extractTokens(payload: unknown): {
  accessToken?: string;
  refreshToken?: string;
  user?: AuthUser;
} {
  if (!payload || typeof payload !== 'object') return {};
  const obj = payload as Record<string, unknown>;
  const nested =
    obj.tokens && typeof obj.tokens === 'object'
      ? (obj.tokens as Record<string, unknown>)
      : null;

  const accessToken =
    typeof obj.accessToken === 'string'
      ? obj.accessToken
      : typeof nested?.accessToken === 'string'
        ? nested.accessToken
        : undefined;

  const refreshToken =
    typeof obj.refreshToken === 'string'
      ? obj.refreshToken
      : typeof nested?.refreshToken === 'string'
        ? nested.refreshToken
        : undefined;

  const user =
    obj.user && typeof obj.user === 'object' ? (obj.user as AuthUser) : undefined;

  return { accessToken, refreshToken, user };
}

let refreshInFlight: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const refreshToken = authStorage.getRefreshToken();
    if (!refreshToken) return false;

    try {
      const response = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });

      if (!response.ok) return false;

      const json = (await response.json()) as ApiEnvelope<unknown>;
      const parsed = extractTokens(json.data);
      if (!parsed.accessToken || !parsed.refreshToken) return false;

      authStorage.saveSession(parsed.accessToken, parsed.refreshToken, parsed.user);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

function buildQuery(params?: Record<string, string | number | boolean | undefined>): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  retryOnAuthFail?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    headers = {},
    skipAuth = false,
    retryOnAuthFail = true,
  } = options;

  const reqHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  };

  if (body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  if (!skipAuth) {
    const token = authStorage.getAccessToken();
    if (token) {
      reqHeaders.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 401 && !skipAuth && retryOnAuthFail) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return request<T>(path, { ...options, retryOnAuthFail: false });
    }
    notifySessionExpired();
    throw new ApiError('Your admin session has expired. Please sign in again.', 401, 'SESSION_EXPIRED');
  }

  let parsed: ApiEnvelope<T> | null = null;
  try {
    parsed = (await response.json()) as ApiEnvelope<T>;
  } catch {
    parsed = null;
  }

  if (!response.ok || !parsed?.ok) {
    const message =
      parsed?.error?.message ||
      `Request failed with status ${response.status}`;
    const code = parsed?.error?.code || 'REQUEST_FAILED';
    throw new ApiError(message, response.status, code, parsed?.error?.details);
  }

  return parsed.data as T;
}

export const adminApi = {
  // ---------------- Auth ----------------
  async login(
    email: string,
    password: string,
    turnstileToken?: string
  ): Promise<AuthUser> {
    const headers: Record<string, string> = {};
    if (turnstileToken) {
      headers['X-Turnstile-Token'] = turnstileToken;
    }

    const data = await request<unknown>('/api/v1/auth/login', {
      method: 'POST',
      body: { email: email.trim().toLowerCase(), password },
      headers,
      skipAuth: true,
    });

    const parsed = extractTokens(data);
    if (!parsed.accessToken || !parsed.refreshToken) {
      throw new ApiError('Authentication response missing tokens', 500, 'AUTH_PAYLOAD_INVALID');
    }

    authStorage.saveSession(parsed.accessToken, parsed.refreshToken, parsed.user);

    const user = parsed.user ?? (await this.getMe());
    if (!isAdminRole(user.role)) {
      authStorage.clear();
      throw new ApiError(
        'This account does not have Admin Console privileges.',
        403,
        'ADMIN_ROLE_REQUIRED'
      );
    }

    authStorage.saveUser(user);
    return user;
  },

  async getMe(): Promise<AuthUser> {
    const data = await request<{ user?: AuthUser } | AuthUser>('/api/v1/auth/me');
    const user = 'user' in data && data.user ? data.user : (data as AuthUser);
    if (!isAdminRole(user.role)) {
      authStorage.clear();
      throw new ApiError('Admin privileges revoked', 403, 'ADMIN_ROLE_REQUIRED');
    }
    authStorage.saveUser(user);
    return user;
  },

  async logout(): Promise<void> {
    const refreshToken = authStorage.getRefreshToken();
    try {
      if (refreshToken) {
        await request('/api/v1/auth/logout', {
          method: 'POST',
          body: { refreshToken },
          retryOnAuthFail: false,
        });
      }
    } catch {
      // Clear local session regardless of server response
    } finally {
      authStorage.clear();
    }
  },

  // ---------------- Dashboard ----------------
  getDashboard() {
    return request<DashboardData>('/api/v1/admin/dashboard');
  },

  // ---------------- Users ----------------
  listUsers(params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: UserStatus;
    role?: UserRole;
  }) {
    return request<PaginatedResult<AdminUserItem>>(
      `/api/v1/admin/users${buildQuery(params)}`
    );
  },

  updateUserStatus(userId: string, status: UserStatus, reason: string) {
    return request<{ user: { id: string; status: UserStatus } }>(
      `/api/v1/admin/users/${userId}/status`,
      { method: 'PATCH', body: { status, reason } }
    );
  },

  updateUserRole(userId: string, role: UserRole, reason: string) {
    return request<{ user: { id: string; role: UserRole } }>(
      `/api/v1/admin/users/${userId}/role`,
      { method: 'PATCH', body: { role, reason } }
    );
  },

  adjustWallet(payload: {
    userId: string;
    deltaPoints: number;
    reason: string;
    idempotencyKey: string;
  }) {
    return request<{ balance: number; duplicate?: boolean }>(
      '/api/v1/admin/wallet/adjust',
      { method: 'POST', body: payload }
    );
  },

  // ---------------- Instagram Accounts ----------------
  listInstagramAccounts(params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: InstagramAccountStatus;
    verified?: boolean;
  }) {
    return request<PaginatedResult<AdminInstagramItem>>(
      `/api/v1/admin/instagram-accounts${buildQuery(params)}`
    );
  },

  updateInstagramAccount(
    accountId: string,
    payload: {
      isVerified?: boolean;
      isOptedIn?: boolean;
      status?: InstagramAccountStatus;
      verifiedFollowerCount?: number | null;
      reason: string;
    }
  ) {
    return request<{ account: AdminInstagramItem }>(
      `/api/v1/admin/instagram-accounts/${accountId}`,
      { method: 'PATCH', body: payload }
    );
  },

  // ---------------- Payments ----------------
  listPayments(params?: {
    page?: number;
    limit?: number;
    status?: PaymentStatus;
    search?: string;
  }) {
    return request<PaginatedResult<AdminPaymentItem>>(
      `/api/v1/admin/payments${buildQuery(params)}`
    );
  },

  approvePayment(orderId: string, reason: string) {
    return request<{ orderId: string; orderCode: string; paymentStatus: PaymentStatus }>(
      `/api/v1/admin/payments/${orderId}/approve`,
      { method: 'POST', body: { reason } }
    );
  },

  rejectPayment(orderId: string, reason: string) {
    return request<{ orderId: string; orderCode: string; paymentStatus: PaymentStatus }>(
      `/api/v1/admin/payments/${orderId}/reject`,
      { method: 'POST', body: { reason } }
    );
  },

  refundPayment(orderId: string, reason: string) {
    return request<{ orderId: string; status: PaymentStatus }>(
      `/api/v1/admin/payments/${orderId}/refund`,
      { method: 'POST', body: { reason } }
    );
  },

  // ---------------- Campaigns & Packages ----------------
  listCampaigns(params?: {
    page?: number;
    limit?: number;
    status?: CampaignStatus;
  }) {
    return request<PaginatedResult<AdminCampaignItem>>(
      `/api/v1/admin/campaigns${buildQuery(params)}`
    );
  },

  campaignAction(
    campaignId: string,
    action: 'PAUSE' | 'RESUME' | 'REJECT' | 'CANCEL',
    reason: string
  ) {
    return request<{ campaign: AdminCampaignItem }>(
      `/api/v1/admin/campaigns/${campaignId}/action`,
      { method: 'POST', body: { action, reason } }
    );
  },

  listPackages() {
    return request<{ packages: PromotionalPackageItem[] }>('/api/v1/admin/packages');
  },

  createPackage(payload: {
    name: string;
    description?: string | null;
    priceMinor: number;
    currency?: string;
    pointsCost?: number | null;
    durationHours: number;
    impressionAllowance: number;
    isActive?: boolean;
    displayOrder?: number;
  }) {
    return request<{ package: PromotionalPackageItem }>('/api/v1/admin/packages', {
      method: 'POST',
      body: payload,
    });
  },

  updatePackage(
    packageId: string,
    payload: Partial<{
      name: string;
      description: string | null;
      priceMinor: number;
      currency: string;
      pointsCost: number | null;
      durationHours: number;
      impressionAllowance: number;
      isActive: boolean;
      displayOrder: number;
    }>
  ) {
    return request<{ package: PromotionalPackageItem }>(
      `/api/v1/admin/packages/${packageId}`,
      { method: 'PATCH', body: payload }
    );
  },

  // ---------------- Support ----------------
  listSupportTickets(params?: {
    page?: number;
    limit?: number;
    status?: SupportTicketStatus;
  }) {
    return request<PaginatedResult<AdminSupportTicketItem>>(
      `/api/v1/admin/support/tickets${buildQuery(params)}`
    );
  },

  getSupportTicket(ticketId: string) {
    return request<{ ticket: AdminSupportTicketDetail }>(
      `/api/v1/admin/support/tickets/${ticketId}`
    );
  },

  replySupportTicket(ticketId: string, body: string, status?: SupportTicketStatus) {
    return request<{ status: SupportTicketStatus }>(
      `/api/v1/admin/support/tickets/${ticketId}/reply`,
      { method: 'POST', body: { body, status } }
    );
  },

  // ---------------- Settings, Ranking, Rewards, Referrals & Audit ----------------
  getRewardRules() {
    return request<{ rules: RewardRuleItem[] }>('/api/v1/admin/reward-rules');
  },

  upsertRewardRule(payload: RewardRuleItem) {
    return request<{ rule: RewardRuleItem }>('/api/v1/admin/reward-rules', {
      method: 'PUT',
      body: payload,
    });
  },

  getRankingWeights() {
    return request<{ weights: RankingWeights }>('/api/v1/admin/ranking/weights');
  },

  updateRankingWeights(payload: RankingWeights & { reason: string }) {
    return request<{ weights: RankingWeights }>('/api/v1/admin/ranking/weights', {
      method: 'PUT',
      body: payload,
    });
  },

  recalculateRanking() {
    return request<{ updatedCount: number }>('/api/v1/admin/ranking/recalculate', {
      method: 'POST',
    });
  },

  listReferrals(params?: { page?: number; limit?: number; status?: ReferralStatus }) {
    return request<PaginatedResult<AdminReferralItem>>(
      `/api/v1/admin/referrals${buildQuery(params)}`
    );
  },

  evaluateReferral(referralId: string) {
    return request<{ status: ReferralStatus; rewarded: boolean; note: string }>(
      `/api/v1/admin/referrals/${referralId}/evaluate`,
      { method: 'POST' }
    );
  },

  listAuditLogs(params?: { page?: number; limit?: number }) {
    return request<PaginatedResult<AuditLogItem>>(
      `/api/v1/admin/audit-logs${buildQuery(params)}`
    );
  },

  listSettings() {
    return request<{ settings: SystemSettingItem[] }>('/api/v1/admin/settings');
  },

  upsertSetting(payload: {
    key: string;
    value: unknown;
    description?: string;
    reason: string;
  }) {
    return request<{ key: string; updated: boolean }>('/api/v1/admin/settings', {
      method: 'PUT',
      body: payload,
    });
  },
};
