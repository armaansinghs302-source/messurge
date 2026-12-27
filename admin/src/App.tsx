import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  CheckCircle2,
  CreditCard,
  FileText,
  Instagram,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  Package,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Sliders,
  Ticket,
  Users,
  XCircle,
} from 'lucide-react';
import { adminRequest, AdminUserSession, getAdminToken, setAdminToken } from './api';

type TabKey =
  | 'overview'
  | 'payments'
  | 'users'
  | 'instagram'
  | 'campaigns'
  | 'packages'
  | 'rewards'
  | 'ranking'
  | 'referrals'
  | 'support'
  | 'settings'
  | 'audit';

interface DashboardKpis {
  totalUsers: number;
  activeUsers: number;
  linkedIgAccounts: number;
  totalCampaigns: number;
  activeCampaigns: number;
  pendingPayments: number;
  verifiedPayments: number;
  failedPayments: number;
  totalRevenueInr: number;
  pointsIssued: number;
  pointsSpent: number;
  pointsOutstanding: number;
  campaignImpressions: number;
  profileVisits: number;
  instagramLinkOpens: number;
  suspiciousActivities: number;
  openSupportTickets: number;
  openReports: number;
}

export default function App() {
  const [admin, setAdmin] = useState<AdminUserSession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [loginError, setLoginError] = useState('');

  // Data states
  const [kpis, setKpis] = useState<DashboardKpis | null>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [igAccounts, setIgAccounts] = useState<any[]>([]);
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [packages, setPackages] = useState<any[]>([]);
  const [rewardRules, setRewardRules] = useState<any[]>([]);
  const [rankingCfg, setRankingCfg] = useState<any | null>(null);
  const [referrals, setReferrals] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [gpayForm, setGpayForm] = useState({
    enabled: false,
    upiVpa: '',
    payeeName: 'MESSURGE Promotions',
    merchantCode: '',
    instructions: 'Pay exact order amount via Google Pay UPI, then submit your 12-digit UTR reference for admin verification.',
  });
  const [gpayMasked, setGpayMasked] = useState('');
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});
  const [gpayRefs, setGpayRefs] = useState<Record<string, string>>({});

  const showToast = (type: 'ok' | 'err', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 4000);
  };

  const hasPerm = useCallback(
    (perm: string) => Boolean(admin?.permissions.includes(perm)),
    [admin],
  );

  const loadSession = useCallback(async () => {
    if (!getAdminToken()) {
      setAuthLoading(false);
      return;
    }
    try {
      const me = await adminRequest<AdminUserSession>('/admin/auth/me');
      setAdmin(me);
    } catch {
      setAdminToken(null);
      setAdmin(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const loadTabData = useCallback(
    async (tab: TabKey) => {
      if (!admin) return;
      try {
        if (tab === 'overview' && hasPerm('analytics:read')) {
          setKpis(await adminRequest<DashboardKpis>('/admin/dashboard'));
        } else if (tab === 'payments' && hasPerm('payments:read')) {
          setPayments(await adminRequest<any[]>('/admin/payments'));
        } else if (tab === 'users' && hasPerm('users:read')) {
          setUsers(
            await adminRequest<any[]>(`/admin/users${userSearch ? `?q=${encodeURIComponent(userSearch)}` : ''}`),
          );
        } else if (tab === 'instagram' && hasPerm('instagram:review')) {
          setIgAccounts(await adminRequest<any[]>('/admin/instagram-accounts'));
        } else if (tab === 'campaigns' && hasPerm('campaigns:read')) {
          setCampaigns(await adminRequest<any[]>('/admin/campaigns'));
        } else if (tab === 'packages' && hasPerm('packages:manage')) {
          setPackages(await adminRequest<any[]>('/admin/packages'));
        } else if (tab === 'rewards' && hasPerm('rewards:manage')) {
          setRewardRules(await adminRequest<any[]>('/admin/reward-rules'));
        } else if (tab === 'ranking' && hasPerm('ranking:manage')) {
          setRankingCfg(await adminRequest<any>('/admin/ranking-config'));
        } else if (tab === 'referrals' && hasPerm('referrals:manage')) {
          setReferrals(await adminRequest<any[]>('/admin/referrals'));
        } else if (tab === 'support' && hasPerm('support:manage')) {
          setTickets(await adminRequest<any[]>('/admin/support/tickets'));
        } else if (tab === 'settings' && hasPerm('settings:manage')) {
          const res = await adminRequest<any>('/admin/settings');
          setGpayMasked(res.gpayConfig?.upiVpaMasked || '');
          setGpayForm((prev) => ({
            ...prev,
            enabled: Boolean(res.gpayConfig?.enabled),
            payeeName: res.gpayConfig?.payeeName || 'MESSURGE Promotions',
            merchantCode: res.gpayConfig?.merchantCode || '',
            instructions: res.gpayConfig?.instructions || prev.instructions,
          }));
        } else if (tab === 'audit' && hasPerm('audit:read')) {
          setAuditLogs(await adminRequest<any[]>('/admin/audit-logs'));
        }
      } catch (e: any) {
        showToast('err', e.message || 'Failed to load data');
      }
    },
    [admin, hasPerm, userSearch],
  );

  useEffect(() => {
    if (admin) {
      loadTabData(activeTab);
    }
  }, [admin, activeTab, loadTabData]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError('');
    try {
      const data = await adminRequest<{
        admin: AdminUserSession;
        tokens: { accessToken: string };
      }>('/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          ...(mfaCode.trim() ? { mfaCode: mfaCode.trim() } : {}),
        }),
      });
      setAdminToken(data.tokens.accessToken);
      setAdmin(data.admin);
      setPassword('');
    } catch (err: any) {
      setLoginError(err.message || 'Invalid credentials');
    }
  }

  async function handleLogout() {
    try {
      await adminRequest('/admin/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAdminToken(null);
    setAdmin(null);
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-obsidian text-slate-300">
        Loading MESSURGE Console...
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-obsidian p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-charcoal p-8 shadow-2xl">
          <div className="flex items-center gap-3 mb-6">
            <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-accentPurple to-accentBlue flex items-center justify-center">
              <Shield className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white tracking-tight">MESSURGE Admin</h1>
              <p className="text-xs text-slate-400">RBAC Protected Governance Console</p>
            </div>
          </div>

          {loginError && (
            <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
              {loginError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Admin Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@messurge.local"
                className="w-full rounded-xl border border-slate-700 bg-panel px-4 py-2.5 text-sm text-white focus:border-accentPurple focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-panel px-4 py-2.5 text-sm text-white focus:border-accentPurple focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">MFA Code (if enabled)</label>
              <input
                type="text"
                maxLength={6}
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder="6-digit TOTP (optional)"
                className="w-full rounded-xl border border-slate-700 bg-panel px-4 py-2.5 text-sm text-white focus:border-accentPurple focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-gradient-to-r from-accentPurple to-accentBlue py-2.5 text-sm font-semibold text-white hover:opacity-95 transition"
            >
              Sign In to Admin Console
            </button>
          </form>
        </div>
      </div>
    );
  }

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode; perm?: string }> = (
    [
      { key: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" />, perm: 'analytics:read' },
      { key: 'payments', label: 'GPay & Payments', icon: <CreditCard className="h-4 w-4" />, perm: 'payments:read' },
      { key: 'users', label: 'Users', icon: <Users className="h-4 w-4" />, perm: 'users:read' },
      { key: 'instagram', label: 'IG Profiles', icon: <Instagram className="h-4 w-4" />, perm: 'instagram:review' },
      { key: 'campaigns', label: 'Campaigns', icon: <Megaphone className="h-4 w-4" />, perm: 'campaigns:read' },
      { key: 'packages', label: 'Packages', icon: <Package className="h-4 w-4" />, perm: 'packages:manage' },
      { key: 'rewards', label: 'Point Rules', icon: <Award className="h-4 w-4" />, perm: 'rewards:manage' },
      { key: 'ranking', label: 'Ranking Engine', icon: <Sliders className="h-4 w-4" />, perm: 'ranking:manage' },
      { key: 'referrals', label: 'Referrals', icon: <Activity className="h-4 w-4" />, perm: 'referrals:manage' },
      { key: 'support', label: 'Support', icon: <Ticket className="h-4 w-4" />, perm: 'support:manage' },
      { key: 'settings', label: 'GPay Settings', icon: <Settings className="h-4 w-4" />, perm: 'settings:manage' },
      { key: 'audit', label: 'Audit Logs', icon: <FileText className="h-4 w-4" />, perm: 'audit:read' },
    ] as Array<{ key: TabKey; label: string; icon: React.ReactNode; perm?: string }>
  ).filter((item) => !item.perm || hasPerm(item.perm));

  return (
    <div className="min-h-screen flex bg-obsidian text-slate-100">
      {/* Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-800/80 bg-charcoal flex flex-col">
        <div className="p-5 border-b border-slate-800/80">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-accentPurple to-accentBlue flex items-center justify-center">
              <Shield className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="font-bold text-white">MESSURGE</div>
              <div className="text-[11px] text-accentBlue font-medium">{admin.role}</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => (
            <button
              key={item.key}
              onClick={() => setActiveTab(item.key)}
              className={`w-full flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                activeTab === item.key
                  ? 'bg-gradient-to-r from-accentPurple/20 to-accentBlue/20 text-white border border-accentPurple/40'
                  : 'text-slate-400 hover:bg-panel hover:text-slate-200'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-2">
          <div className="text-xs text-slate-400 truncate">{admin.email}</div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-panel py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-6 md:p-8">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-2xl font-bold text-white capitalize">{activeTab.replace('-', ' ')}</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Strict RBAC & Audit Logging Active • No follower guarantees or automated Instagram actions
            </p>
          </div>
          <button
            onClick={() => loadTabData(activeTab)}
            className="flex items-center gap-2 rounded-xl border border-slate-700 bg-panel px-4 py-2 text-xs font-medium text-slate-200 hover:border-accentBlue"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        {toast && (
          <div
            className={`mb-5 rounded-xl border px-4 py-3 text-sm ${
              toast.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-red-500/40 bg-red-500/10 text-red-300'
            }`}
          >
            {toast.msg}
          </div>
        )}

        {/* OVERVIEW */}
        {activeTab === 'overview' && kpis && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard title="Total Users" value={kpis.totalUsers} sub={`${kpis.activeUsers} active`} />
            <KpiCard title="Linked IG Profiles" value={kpis.linkedIgAccounts} sub="Max 3 default/user" />
            <KpiCard title="Active Campaigns" value={kpis.activeCampaigns} sub={`${kpis.totalCampaigns} total`} />
            <KpiCard
              title="Pending GPay / Orders"
              value={kpis.pendingPayments}
              sub={`${kpis.verifiedPayments} verified • ${kpis.failedPayments} failed`}
              highlight={kpis.pendingPayments > 0}
            />
            <KpiCard title="Verified Revenue" value={`₹${kpis.totalRevenueInr.toFixed(2)}`} sub="Paid & verified only" />
            <KpiCard
              title="Shared Points Issued"
              value={kpis.pointsIssued}
              sub={`${kpis.pointsSpent} spent • ${kpis.pointsOutstanding} available`}
            />
            <KpiCard
              title="Discovery Exposure"
              value={kpis.campaignImpressions}
              sub={`${kpis.profileVisits} visits • ${kpis.instagramLinkOpens} IG opens`}
            />
            <KpiCard
              title="Risk & Support"
              value={kpis.suspiciousActivities}
              sub={`${kpis.openSupportTickets} open tickets • ${kpis.openReports} reports`}
              highlight={kpis.suspiciousActivities > 0}
            />
          </div>
        )}

        {/* PAYMENTS & GPAY QUEUE */}
        {activeTab === 'payments' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs text-amber-200 flex items-start gap-3">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
              <div>
                <strong>Manual GPay Reconciliation Rule:</strong> Verify incoming funds inside your actual Google Pay / bank
                records before approving. Approving a pending order atomically marks it PAID and activates the customer&apos;s
                campaign or points pack automatically.
              </div>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-charcoal">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Purpose / IG</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">UTR Reference</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-panel/40">
                      <td className="px-4 py-3 font-mono text-xs text-white">{p.orderCode}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">@{p.user?.username}</div>
                        <div className="text-xs text-slate-400">{p.user?.email}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-300">
                        <div>{p.purpose}</div>
                        {p.campaign?.instagramAccount?.username && (
                          <div className="text-accentBlue">@{p.campaign.instagramAccount.username}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold text-white">₹{p.amountInr}</td>
                      <td className="px-4 py-3 font-mono text-xs text-purple-300">
                        {p.upiTransactionRef || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill status={p.status} />
                      </td>
                      <td className="px-4 py-3">
                        {(p.status === 'AWAITING_VERIFICATION' || p.status === 'PENDING') && hasPerm('payments:verify') && (
                          <div className="flex flex-col gap-2">
                            <input
                              type="text"
                              placeholder="GPay Record Ref"
                              value={gpayRefs[p.id] || ''}
                              onChange={(e) => setGpayRefs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                              className="rounded-lg border border-slate-700 bg-panel px-2.5 py-1 text-xs text-white"
                            />
                            <div className="flex gap-2">
                              <button
                                onClick={async () => {
                                  try {
                                    await adminRequest(`/admin/payments/${p.id}/approve`, {
                                      method: 'POST',
                                      body: JSON.stringify({ gpayRecordRef: gpayRefs[p.id] || p.upiTransactionRef }),
                                    });
                                    showToast('ok', `Order ${p.orderCode} verified and activated.`);
                                    loadTabData('payments');
                                  } catch (e: any) {
                                    showToast('err', e.message);
                                  }
                                }}
                                className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                              </button>
                              <button
                                onClick={async () => {
                                  try {
                                    await adminRequest(`/admin/payments/${p.id}/reject`, {
                                      method: 'POST',
                                      body: JSON.stringify({ reason: 'GPay record not matched by payment admin' }),
                                    });
                                    showToast('ok', `Order ${p.orderCode} rejected.`);
                                    loadTabData('payments');
                                  } catch (e: any) {
                                    showToast('err', e.message);
                                  }
                                }}
                                className="flex items-center gap-1 rounded-lg bg-red-600/80 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-500"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Reject
                              </button>
                            </div>
                          </div>
                        )}
                        {p.status === 'PAID' && hasPerm('payments:refund') && (
                          <button
                            onClick={async () => {
                              try {
                                await adminRequest(`/admin/payments/${p.id}/refund`, {
                                  method: 'POST',
                                  body: JSON.stringify({ reason: 'Authorized admin refund' }),
                                });
                                showToast('ok', `Order ${p.orderCode} refunded.`);
                                loadTabData('payments');
                              } catch (e: any) {
                                showToast('err', e.message);
                              }
                            }}
                            className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-500/20"
                          >
                            Issue Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* USERS */}
        {activeTab === 'users' && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <div className="relative flex-1 max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search by username or email..."
                  className="w-full rounded-xl border border-slate-700 bg-panel pl-10 pr-4 py-2 text-sm text-white focus:border-accentPurple focus:outline-none"
                />
              </div>
              <button
                onClick={() => loadTabData('users')}
                className="rounded-xl bg-accentPurple px-4 py-2 text-sm font-medium text-white"
              >
                Search
              </button>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-charcoal">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Shared Wallet</th>
                    <th className="px-4 py-3">IG / Campaigns</th>
                    <th className="px-4 py-3">Risk</th>
                    <th className="px-4 py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">@{u.username}</div>
                        <div className="text-xs text-slate-400">{u.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill status={u.status} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-300">
                        {u.walletAccount?.availableBalance ?? 0} pts
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-300">
                        {u._count?.instagramAccounts ?? 0} IG • {u._count?.campaigns ?? 0} campaigns
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {u.suspiciousFlag ? (
                          <span className="text-red-400 font-semibold">Flagged ({u.fraudFlagsCount})</span>
                        ) : (
                          <span className="text-emerald-400">Clean</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {hasPerm('users:suspend') &&
                          (u.status === 'SUSPENDED' ? (
                            <button
                              onClick={async () => {
                                await adminRequest(`/admin/users/${u.id}/reactivate`, { method: 'POST' });
                                showToast('ok', `Reactivated @${u.username}`);
                                loadTabData('users');
                              }}
                              className="rounded-lg bg-emerald-600/80 px-3 py-1 text-xs text-white"
                            >
                              Reactivate
                            </button>
                          ) : (
                            <button
                              onClick={async () => {
                                await adminRequest(`/admin/users/${u.id}/suspend`, {
                                  method: 'POST',
                                  body: JSON.stringify({ reason: 'Admin moderation suspension' }),
                                });
                                showToast('ok', `Suspended @${u.username}`);
                                loadTabData('users');
                              }}
                              className="rounded-lg bg-red-600/80 px-3 py-1 text-xs text-white"
                            >
                              Suspend
                            </button>
                          ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* INSTAGRAM ACCOUNTS */}
        {activeTab === 'instagram' && (
          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-charcoal">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">IG Handle</th>
                  <th className="px-4 py-3">Owner</th>
                  <th className="px-4 py-3">Category / Score</th>
                  <th className="px-4 py-3">Followers Sync</th>
                  <th className="px-4 py-3">Verification</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {igAccounts.map((ig) => (
                  <tr key={ig.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">@{ig.username}</div>
                      <div className="text-xs text-slate-400">{ig.displayName}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">@{ig.user?.username}</td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {ig.category} • Score: <strong className="text-accentBlue">{ig.messurgeScore}</strong>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400">
                      {ig.followersVerified ? `${ig.followersCount} (Verified)` : 'Not verified'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={ig.verificationStatus} />
                    </td>
                    <td className="px-4 py-3 flex gap-2">
                      <button
                        onClick={async () => {
                          await adminRequest(`/admin/instagram-accounts/${ig.id}/review`, {
                            method: 'PATCH',
                            body: JSON.stringify({ verificationStatus: 'VERIFIED', status: 'ACTIVE' }),
                          });
                          showToast('ok', `Verified @${ig.username}`);
                          loadTabData('instagram');
                        }}
                        className="rounded-lg bg-emerald-600/80 px-2.5 py-1 text-xs text-white"
                      >
                        Verify
                      </button>
                      <button
                        onClick={async () => {
                          await adminRequest(`/admin/instagram-accounts/${ig.id}/review`, {
                            method: 'PATCH',
                            body: JSON.stringify({
                              verificationStatus: 'REJECTED',
                              status: 'SUSPENDED',
                              rejectionReason: 'Policy compliance review',
                            }),
                          });
                          showToast('ok', `Suspended @${ig.username}`);
                          loadTabData('instagram');
                        }}
                        className="rounded-lg bg-red-600/80 px-2.5 py-1 text-xs text-white"
                      >
                        Suspend
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* CAMPAIGNS */}
        {activeTab === 'campaigns' && (
          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-charcoal">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Campaign</th>
                  <th className="px-4 py-3">Profile</th>
                  <th className="px-4 py-3">Funding</th>
                  <th className="px-4 py-3">Delivery</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {campaigns.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-white">{c.name}</div>
                      <div className="text-xs text-slate-400">{c.package?.name}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-accentBlue">@{c.instagramAccount?.username}</td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {c.fundingSource} ({c.pointsSpent > 0 ? `${c.pointsSpent} pts` : `₹${c.amountPaidPaise / 100}`})
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">
                      {c.impressionsDelivered}/{c.maxImpressions} impr • {c.uniqueVisitsCount} visits
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={c.status} />
                    </td>
                    <td className="px-4 py-3 flex gap-2">
                      {c.status === 'ACTIVE' && hasPerm('campaigns:manage') && (
                        <button
                          onClick={async () => {
                            await adminRequest(`/admin/campaigns/${c.id}/pause`, { method: 'POST' });
                            showToast('ok', `Paused ${c.name}`);
                            loadTabData('campaigns');
                          }}
                          className="rounded-lg bg-amber-600/80 px-2.5 py-1 text-xs text-white"
                        >
                          Pause
                        </button>
                      )}
                      {hasPerm('campaigns:manage') && (
                        <button
                          onClick={async () => {
                            await adminRequest(`/admin/campaigns/${c.id}/extend`, {
                              method: 'POST',
                              body: JSON.stringify({ extraHours: 24, extraImpressions: 250 }),
                            });
                            showToast('ok', `Extended ${c.name} by 24h`);
                            loadTabData('campaigns');
                          }}
                          className="rounded-lg bg-accentBlue/80 px-2.5 py-1 text-xs text-white"
                        >
                          +24h Extend
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* PACKAGES */}
        {activeTab === 'packages' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {packages.map((pkg) => (
              <div key={pkg.id} className="rounded-2xl border border-slate-800 bg-charcoal p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-lg font-bold text-white">{pkg.name}</h3>
                    <p className="text-xs text-slate-400">{pkg.description}</p>
                  </div>
                  <StatusPill status={pkg.isActive ? 'ACTIVE' : 'PAUSED'} />
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs bg-panel rounded-xl p-3">
                  <div>
                    <div className="text-slate-400">Price</div>
                    <div className="font-semibold text-white">₹{pkg.priceInrPaise / 100}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Duration</div>
                    <div className="font-semibold text-white">{pkg.durationDays} days</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Max Impr / Pts</div>
                    <div className="font-semibold text-white">
                      {pkg.maxImpressions} / {pkg.pointsCost ?? '—'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await adminRequest(`/admin/packages/${pkg.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ isActive: !pkg.isActive }),
                    });
                    showToast('ok', `Updated ${pkg.name}`);
                    loadTabData('packages');
                  }}
                  className="rounded-xl border border-slate-700 bg-panel px-4 py-1.5 text-xs text-slate-200 hover:border-accentPurple"
                >
                  {pkg.isActive ? 'Disable Package' : 'Enable Package'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* REWARD RULES */}
        {activeTab === 'rewards' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rewardRules.map((rule) => (
              <div key={rule.id} className="rounded-2xl border border-slate-800 bg-charcoal p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-white">{rule.name}</h3>
                    <div className="text-xs font-mono text-accentPurple">{rule.key}</div>
                  </div>
                  <StatusPill status={rule.isActive ? 'ACTIVE' : 'PAUSED'} />
                </div>
                <p className="text-xs text-slate-400">{rule.description}</p>
                <div className="text-xs text-slate-300 flex gap-4">
                  <span>Points: <strong>{rule.pointsAmount}</strong></span>
                  <span>Daily Cap: <strong>{rule.dailyCap}</strong></span>
                  <span>Min Duration: <strong>{rule.minDurationSeconds}s</strong></span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* RANKING ENGINE */}
        {activeTab === 'ranking' && rankingCfg && (
          <div className="max-w-2xl rounded-2xl border border-slate-800 bg-charcoal p-6 space-y-4">
            <p className="text-xs text-slate-400">
              Configure organic 0–100 MESSURGE Score weights and fair paid delivery rotation. Payments NEVER directly
              inflate organic quality scores.
            </p>
            <div className="grid grid-cols-2 gap-4 text-sm">
              {[
                ['weightProfileCompleteness', 'Profile Completeness Weight'],
                ['weightGenuineVisits', 'Genuine Visits Weight'],
                ['weightViewerRelevance', 'Viewer Relevance Weight'],
                ['weightRecentActivity', 'Recent Activity Weight'],
                ['weightQualityCompliance', 'Compliance Weight'],
                ['weightCampaignEligibility', 'Eligibility Weight'],
                ['promotedSlotRatio', 'Promoted Slot Ratio (0-1)'],
                ['defaultFrequencyCapHours', 'Frequency Cap (Hours)'],
              ].map(([field, label]) => (
                <div key={field}>
                  <label className="block text-xs text-slate-400 mb-1">{label}</label>
                  <input
                    type="number"
                    step={field === 'defaultFrequencyCapHours' ? '1' : '0.05'}
                    value={rankingCfg[field]}
                    onChange={(e) =>
                      setRankingCfg((prev: any) => ({ ...prev, [field]: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-700 bg-panel px-3 py-2 text-white"
                  />
                </div>
              ))}
            </div>
            <button
              onClick={async () => {
                await adminRequest('/admin/ranking-config', {
                  method: 'PATCH',
                  body: JSON.stringify({
                    weightProfileCompleteness: rankingCfg.weightProfileCompleteness,
                    weightGenuineVisits: rankingCfg.weightGenuineVisits,
                    weightViewerRelevance: rankingCfg.weightViewerRelevance,
                    weightRecentActivity: rankingCfg.weightRecentActivity,
                    weightQualityCompliance: rankingCfg.weightQualityCompliance,
                    weightCampaignEligibility: rankingCfg.weightCampaignEligibility,
                    promotedSlotRatio: rankingCfg.promotedSlotRatio,
                    defaultFrequencyCapHours: rankingCfg.defaultFrequencyCapHours,
                  }),
                });
                showToast('ok', 'Ranking weights saved.');
              }}
              className="rounded-xl bg-gradient-to-r from-accentPurple to-accentBlue px-5 py-2.5 text-sm font-semibold text-white"
            >
              Save Ranking Weights
            </button>
          </div>
        )}

        {/* REFERRALS */}
        {activeTab === 'referrals' && (
          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-charcoal">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Referrer</th>
                  <th className="px-4 py-3">Referred User</th>
                  <th className="px-4 py-3">Reward</th>
                  <th className="px-4 py-3">Status / Flag</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {referrals.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 text-xs text-white">@{r.referrer?.username}</td>
                    <td className="px-4 py-3 text-xs text-slate-300">@{r.referred?.username}</td>
                    <td className="px-4 py-3 text-xs">{r.rewardPoints} pts</td>
                    <td className="px-4 py-3 text-xs">
                      <StatusPill status={r.status} />
                      {r.fraudReason && <div className="text-red-400 mt-1">{r.fraudReason}</div>}
                    </td>
                    <td className="px-4 py-3">
                      {r.status !== 'REVERSED' && (
                        <button
                          onClick={async () => {
                            await adminRequest(`/admin/referrals/${r.id}/reverse`, {
                              method: 'POST',
                              body: JSON.stringify({ reason: 'Admin fraud review reversal' }),
                            });
                            showToast('ok', 'Referral reward reversed.');
                            loadTabData('referrals');
                          }}
                          className="rounded-lg bg-red-600/80 px-2.5 py-1 text-xs text-white"
                        >
                          Reverse Reward
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* SUPPORT */}
        {activeTab === 'support' && (
          <div className="space-y-4">
            {tickets.map((t) => (
              <div key={t.id} className="rounded-2xl border border-slate-800 bg-charcoal p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-semibold text-white">{t.subject}</h3>
                    <div className="text-xs text-slate-400">
                      @{t.user?.username} • {t.category}
                    </div>
                  </div>
                  <StatusPill status={t.status} />
                </div>
                <div className="space-y-2 rounded-xl bg-panel p-3 text-xs">
                  {t.messages?.map((m: any) => (
                    <div key={m.id} className="text-slate-300">
                      <strong className={m.senderType === 'ADMIN' ? 'text-accentBlue' : 'text-accentPurple'}>
                        {m.senderType}:
                      </strong>{' '}
                      {m.message}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    value={ticketReplies[t.id] || ''}
                    onChange={(e) => setTicketReplies((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    placeholder="Write support reply..."
                    className="flex-1 rounded-xl border border-slate-700 bg-panel px-3 py-2 text-xs text-white"
                  />
                  <button
                    onClick={async () => {
                      if (!ticketReplies[t.id]) return;
                      await adminRequest(`/admin/support/tickets/${t.id}/reply`, {
                        method: 'POST',
                        body: JSON.stringify({ message: ticketReplies[t.id], status: 'RESOLVED' }),
                      });
                      setTicketReplies((prev) => ({ ...prev, [t.id]: '' }));
                      showToast('ok', 'Support reply sent.');
                      loadTabData('support');
                    }}
                    className="rounded-xl bg-accentPurple px-4 py-2 text-xs font-medium text-white"
                  >
                    Reply & Resolve
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* GPAY SETTINGS */}
        {activeTab === 'settings' && (
          <div className="max-w-xl rounded-2xl border border-slate-800 bg-charcoal p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Lock className="h-4 w-4 text-accentPurple" />
              Server-Side GPay / UPI Manual Reconciliation Settings
            </div>
            <p className="text-xs text-slate-400">
              Never hardcoded in the Android APK. Stored securely on the backend and served per checkout order only.
              Personal GPay accounts may reveal payee name/UPI details in customers&apos; UPI apps.
            </p>
            {gpayMasked && (
              <div className="text-xs text-emerald-400">Current configured UPI VPA (masked): {gpayMasked}</div>
            )}
            <label className="flex items-center gap-2 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={gpayForm.enabled}
                onChange={(e) => setGpayForm((p) => ({ ...p, enabled: e.target.checked }))}
              />
              Enable GPay Manual UPI Checkout
            </label>
            <input
              value={gpayForm.upiVpa}
              onChange={(e) => setGpayForm((p) => ({ ...p, upiVpa: e.target.value }))}
              placeholder="Enter UPI VPA (e.g. yourname@okaxis)"
              className="w-full rounded-xl border border-slate-700 bg-panel px-3 py-2 text-sm text-white"
            />
            <input
              value={gpayForm.payeeName}
              onChange={(e) => setGpayForm((p) => ({ ...p, payeeName: e.target.value }))}
              placeholder="Payee Display Name"
              className="w-full rounded-xl border border-slate-700 bg-panel px-3 py-2 text-sm text-white"
            />
            <textarea
              rows={3}
              value={gpayForm.instructions}
              onChange={(e) => setGpayForm((p) => ({ ...p, instructions: e.target.value }))}
              className="w-full rounded-xl border border-slate-700 bg-panel px-3 py-2 text-sm text-white"
            />
            <button
              onClick={async () => {
                await adminRequest('/admin/settings/gpay', {
                  method: 'PUT',
                  body: JSON.stringify(gpayForm),
                });
                showToast('ok', 'GPay manual checkout settings saved.');
                loadTabData('settings');
              }}
              className="rounded-xl bg-gradient-to-r from-accentPurple to-accentBlue px-5 py-2.5 text-sm font-semibold text-white"
            >
              Save Server Configuration
            </button>
          </div>
        )}

        {/* AUDIT LOGS */}
        {activeTab === 'audit' && (
          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-charcoal">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Resource</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 text-slate-400">{new Date(l.createdAt).toLocaleString()}</td>
                    <td className="px-4 py-2.5 text-white">
                      {l.actorType} {l.adminUser ? `(${l.adminUser.email})` : ''}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-accentBlue">{l.action}</td>
                    <td className="px-4 py-2.5 text-slate-300">
                      {l.resourceType} • {l.resourceId}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}

function KpiCard({
  title,
  value,
  sub,
  highlight = false,
}: {
  title: string;
  value: string | number;
  sub: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border p-5 bg-charcoal ${
        highlight ? 'border-accentPurple/60' : 'border-slate-800'
      }`}
    >
      <div className="text-xs font-medium text-slate-400">{title}</div>
      <div className="mt-2 text-2xl font-bold text-white">{value}</div>
      <div className="mt-1 text-xs text-slate-400">{sub}</div>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const color =
    status === 'ACTIVE' || status === 'PAID' || status === 'VERIFIED' || status === 'REWARDED' || status === 'RESOLVED'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : status === 'AWAITING_VERIFICATION' || status === 'PENDING' || status === 'PENDING_VERIFICATION'
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
        : 'bg-red-500/15 text-red-300 border-red-500/30';

  return (
    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${color}`}>
      {status}
    </span>
  );
}
