const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1';

export interface AdminUserSession {
  id: string;
  email: string;
  name: string;
  role: string;
  permissions: string[];
}

export class AdminApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

let accessToken: string | null = localStorage.getItem('messurge_admin_token');

export function setAdminToken(token: string | null) {
  accessToken = token;
  if (token) {
    localStorage.setItem('messurge_admin_token', token);
  } else {
    localStorage.removeItem('messurge_admin_token');
  }
}

export function getAdminToken(): string | null {
  return accessToken;
}

export async function adminRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok || payload.success === false) {
    throw new AdminApiError(
      res.status,
      payload?.error?.code || 'REQUEST_FAILED',
      payload?.error?.message || `HTTP ${res.status}`,
    );
  }
  return payload.data as T;
}
