import { API_PREFIX, tokenStore } from './api';

export interface FollowFeedItem {
  instagramAccountId: string;
  username: string;
  displayName: string;
  bio: string | null;
  category: string;
  profileUrl: string;
  profileImageUrl: string | null;
  isBoosted: boolean;
  campaignId: string | null;
  rewardPoints: number;
  minWaitSeconds: number;
  activeTask: {
    taskId: string;
    startedAt: string;
    requiresScreenshot: boolean;
  } | null;
}

export interface FollowFeedResponse {
  trustScore: number;
  completedFollowsCount: number;
  earningSuspended: boolean;
  linkedAccounts: {
    id: string;
    username: string;
    isVerified: boolean;
    isOptedIn: boolean;
  }[];
  items: FollowFeedItem[];
}

export interface StartFollowResponse {
  taskId: string;
  targetUsername: string;
  profileUrl: string;
  minWaitSeconds: number;
  rewardPoints: number;
  requiresScreenshot: boolean;
  startedAt: string;
}

export interface CompleteFollowResponse {
  taskId: string;
  pointsAwarded: number;
  balance: number;
  trustScore: number;
}

export interface FollowerClaimItem {
  id: string;
  status: string;
  followerIgUsername: string | null;
  screenshotUrl: string | null;
  pointsAwarded: number;
  completedAt: string | null;
  flaggedAt: string | null;
  flagReason: string | null;
  targetInstagram: { username: string };
  user: { displayName: string; trustScore: number };
}

export interface OfficialGiftStatus {
  handle: string;
  profileUrl: string;
  minCoins: number;
  maxCoins: number;
  minWaitSeconds: number;
  claimed: boolean;
  amountAwarded: number | null;
  claimedAt: string | null;
}

export interface StartOfficialGiftResponse {
  giftToken: string;
  handle: string;
  profileUrl: string;
  minWaitSeconds: number;
  startedAt: string;
}

export interface ClaimOfficialGiftResponse {
  pointsAwarded: number;
  tier: 'STANDARD' | 'RARE' | 'JACKPOT';
  balance: number;
}

export interface TransferCoinsResponse {
  amount: number;
  senderBalance: number;
  recipient: { id: string; displayName: string };
  creditTransactionId: string;
}

async function followRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = tokenStore.getAccess();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const res = await fetch(`${API_PREFIX}/follow-tasks${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      json?.error?.message ||
      json?.message ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return (json?.data ?? json) as T;
}

export const followApi = {
  getFeed: (category?: string) =>
    followRequest<FollowFeedResponse>(
      category ? `/feed?category=${encodeURIComponent(category)}` : '/feed'
    ),

  startTask: (payload: {
    targetInstagramId: string;
    campaignId?: string | null;
    followerIgUsername?: string;
  }) =>
    followRequest<StartFollowResponse>('/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  completeTask: (
    taskId: string,
    payload: { screenshotUrl?: string; followerIgUsername?: string }
  ) =>
    followRequest<CompleteFollowResponse>(`/${encodeURIComponent(taskId)}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMyFollowers: () =>
    followRequest<{ items: FollowerClaimItem[] }>('/my-followers'),

  flagFollower: (taskId: string, reason?: string) =>
    followRequest<{
      taskId: string;
      workerNewTrustScore: number;
      coinsDeducted: number;
    }>(`/${encodeURIComponent(taskId)}/flag`, {
      method: 'POST',
      body: JSON.stringify({
        reason: reason || 'Not found in followers list / unfollowed',
      }),
    }),

  transferCoins: (payload: { recipient: string; amount: number; note?: string }) =>
    followRequest<TransferCoinsResponse>('/transfer-coins', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getOfficialGift: () => followRequest<OfficialGiftStatus>('/official-gift'),

  startOfficialGift: () =>
    followRequest<StartOfficialGiftResponse>('/official-gift/start', {
      method: 'POST',
    }),

  claimOfficialGift: (giftToken: string) =>
    followRequest<ClaimOfficialGiftResponse>('/official-gift/claim', {
      method: 'POST',
      body: JSON.stringify({ giftToken }),
    }),
};

export function compressImageToDataUrl(file: File, maxWidth = 720): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxWidth / img.width);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Could not process screenshot'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Invalid image file'));
    };
    img.src = url;
  });
}
