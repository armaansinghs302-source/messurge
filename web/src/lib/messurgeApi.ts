import { apiRequest, tokenStore } from './api';

export type AnyObj = Record<string, any>;

export function asList(data: any, ...keys: string[]): AnyObj[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    for (const k of [...keys, 'items', 'data', 'rows', 'results']) {
      if (Array.isArray(data[k])) return data[k];
    }
  }
  return [];
}

export function pickNum(obj: any, ...keys: string[]): number {
  if (!obj || typeof obj !== 'object') return 0;
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'number' && !Number.isNaN(val)) return val;
    if (typeof val === 'string' && val.trim() !== '' && !Number.isNaN(Number(val))) {
      return Number(val);
    }
  }
  return 0;
}

export function fmtDate(val?: string | null): string {
  if (!val) return '—';
  const d = new Date(val);
  return Number.isNaN(d.getTime())
    ? String(val)
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function makeIdempotencyKey(prefix = 'cmp'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function storeAuthTokens(data: any) {
  const accessToken = data?.accessToken || data?.tokens?.accessToken;
  const refreshToken = data?.refreshToken || data?.tokens?.refreshToken;
  if (accessToken || refreshToken) {
    tokenStore.setTokens(accessToken, refreshToken);
  }
}

export const messurgeApi = {
  // Auth
  async register(body: { email: string; password: string; displayName: string; referralCode?: string }) {
    const data = await apiRequest<AnyObj>('/auth/register', {
      method: 'POST',
      auth: false,
      body: JSON.stringify(body),
    });
    storeAuthTokens(data);
    return data;
  },
  async login(body: { email: string; password: string }) {
    const data = await apiRequest<AnyObj>('/auth/login', {
      method: 'POST',
      auth: false,
      body: JSON.stringify(body),
    });
    storeAuthTokens(data);
    return data;
  },
  async logout() {
    const refreshToken = tokenStore.getRefresh();
    try {
      await apiRequest('/auth/logout', {
        method: 'POST',
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      });
    } finally {
      tokenStore.clear();
    }
  },
  async logoutAll() {
    try {
      await apiRequest('/auth/logout-all', { method: 'POST', body: JSON.stringify({}) });
    } finally {
      tokenStore.clear();
    }
  },
  getMe: () => apiRequest<AnyObj>('/auth/me'),
  updateMe: (body: { displayName?: string }) =>
    apiRequest<AnyObj>('/auth/me', { method: 'PATCH', body: JSON.stringify(body) }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    apiRequest<AnyObj>('/auth/change-password', { method: 'POST', body: JSON.stringify(body) }),
  verifyEmail: (token: string) =>
    apiRequest<AnyObj>('/auth/verify-email', { method: 'POST', auth: false, body: JSON.stringify({ token }) }),
  resendVerification: (email: string) =>
    apiRequest<AnyObj>('/auth/verify-email/resend', { method: 'POST', auth: false, body: JSON.stringify({ email }) }),
  forgotPassword: (email: string) =>
    apiRequest<AnyObj>('/auth/forgot-password', { method: 'POST', auth: false, body: JSON.stringify({ email }) }),
  resetPassword: (body: { token: string; newPassword: string }) =>
    apiRequest<AnyObj>('/auth/reset-password', { method: 'POST', auth: false, body: JSON.stringify(body) }),
  getSessions: () => apiRequest<AnyObj>('/auth/sessions'),
  revokeSession: (sessionId: string) =>
    apiRequest<AnyObj>(`/auth/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),

  // Instagram
  listInstagram: () => apiRequest<AnyObj>('/instagram'),
  linkInstagram: (body: { username: string; displayName?: string; bio?: string; category?: string }) =>
    apiRequest<AnyObj>('/instagram', { method: 'POST', body: JSON.stringify(body) }),
  updateInstagram: (id: string, body: { displayName?: string; bio?: string; category?: string }) =>
    apiRequest<AnyObj>(`/instagram/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  getVerificationCode: (id: string) =>
    apiRequest<AnyObj>(`/instagram/${id}/verification-code`, { method: 'POST', body: JSON.stringify({}) }),
  verifyBio: (id: string, devConfirm = false) =>
    apiRequest<AnyObj>(`/instagram/${id}/verify-bio`, {
      method: 'POST',
      body: JSON.stringify(devConfirm ? { devConfirm: true } : {}),
    }),
  setOptIn: (id: string, isOptedIn: boolean) =>
    apiRequest<AnyObj>(`/instagram/${id}/opt-in`, { method: 'PATCH', body: JSON.stringify({ isOptedIn }) }),
  unlinkInstagram: (id: string) => apiRequest<AnyObj>(`/instagram/${id}`, { method: 'DELETE' }),

  // Discover
  getDiscoverFeed: (params: { page?: number; limit?: number; search?: string; category?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.search?.trim()) qs.set('search', params.search.trim());
    if (params.category?.trim()) qs.set('category', params.category.trim());
    const q = qs.toString();
    return apiRequest<AnyObj>(`/discover/feed${q ? `?${q}` : ''}`);
  },
  trackDiscoverEvent: (body: {
    instagramAccountId: string;
    campaignId?: string;
    eventType: 'IMPRESSION' | 'UNIQUE_VISIT' | 'LINK_OPEN' | 'ELIGIBLE_VIEW_REWARD';
    viewDurationSeconds?: number;
  }) => apiRequest<AnyObj>('/discover/events', { method: 'POST', body: JSON.stringify(body) }),

  // Wallet
  getWallet: () => apiRequest<AnyObj>('/wallet'),
  getTransactions: () => apiRequest<AnyObj>('/wallet/transactions'),
  getRewardRules: () => apiRequest<AnyObj>('/wallet/reward-rules'),

  // Campaigns
  getPackages: () => apiRequest<AnyObj>('/campaigns/packages'),
  getCampaigns: () => apiRequest<AnyObj>('/campaigns'),
  createCampaign: (body: {
    instagramAccountId: string;
    packageId: string;
    fundingSource: 'POINTS' | 'PAYMENT';
    paymentMethod?: string;
    idempotencyKey?: string;
  }) =>
    apiRequest<AnyObj>('/campaigns', {
      method: 'POST',
      body: JSON.stringify({
        paymentMethod: 'MANUAL_UPI',
        idempotencyKey: makeIdempotencyKey(),
        ...body,
      }),
    }),
  cancelCampaign: (id: string) =>
    apiRequest<AnyObj>(`/campaigns/${id}/cancel`, { method: 'POST', body: JSON.stringify({}) }),

  // Payments
  getPaymentInstructions: () => apiRequest<AnyObj>('/payments/instructions'),
  getOrders: () => apiRequest<AnyObj>('/payments/orders'),
  initiateOrder: (id: string) =>
    apiRequest<AnyObj>(`/payments/orders/${id}/initiate`, { method: 'POST', body: JSON.stringify({}) }),
  submitUtr: (id: string, utrReference: string) =>
    apiRequest<AnyObj>(`/payments/orders/${id}/submit-utr`, {
      method: 'POST',
      body: JSON.stringify({ utrReference }),
    }),

  // Referrals
  getReferrals: () => apiRequest<AnyObj>('/referrals'),
  evaluateReferrals: () =>
    apiRequest<AnyObj>('/referrals/evaluate', { method: 'POST', body: JSON.stringify({}) }),

  // Notifications
  getNotifications: () => apiRequest<AnyObj>('/notifications'),
  readAllNotifications: () =>
    apiRequest<AnyObj>('/notifications/read-all', { method: 'POST', body: JSON.stringify({}) }),
  readNotification: (id: string) =>
    apiRequest<AnyObj>(`/notifications/${id}/read`, { method: 'PATCH', body: JSON.stringify({}) }),

  // Support
  getTickets: () => apiRequest<AnyObj>('/support/tickets'),
  getTicket: (id: string) => apiRequest<AnyObj>(`/support/tickets/${id}`),
  createTicket: (body: { category: string; subject: string; description: string }) =>
    apiRequest<AnyObj>('/support/tickets', { method: 'POST', body: JSON.stringify(body) }),
  replyTicket: (id: string, body: string) =>
    apiRequest<AnyObj>(`/support/tickets/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }),
  closeTicket: (id: string) =>
    apiRequest<AnyObj>(`/support/tickets/${id}/close`, { method: 'POST', body: JSON.stringify({}) }),
};
