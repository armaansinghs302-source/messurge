import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Coins,
  Eye,
  Instagram,
  LifeBuoy,
  Megaphone,
  RefreshCw,
  Users,
} from 'lucide-react';
import {
  ErrorBanner,
  LoadingBlock,
  StatusBadge,
  formatNumber,
} from '../components/Ui';
import {
  adminApi,
  ApiError,
  canAccessTab,
  type AdminTab,
  type DashboardData,
  type UserRole,
} from '../lib/api';

interface DashboardPageProps {
  userRole: UserRole;
  onNavigate: (tab: AdminTab) => void;
}

export function DashboardPage({ userRole, onNavigate }: DashboardPageProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const res = await adminApi.getDashboard();
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to load dashboard overview.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard(false);
  }, [loadDashboard]);

  if (loading && !data) {
    return <LoadingBlock label="Loading live platform metrics..." />;
  }

  const overview = data?.overview;
  const totalIssued = overview?.pointsEconomy.totalIssued ?? 0;
  const totalSpent = overview?.pointsEconomy.totalSpent ?? 0;
  const netCirculating = Math.max(0, totalIssued - totalSpent);
  const spendRatio =
    totalIssued > 0
      ? Math.min(100, Math.round((totalSpent / totalIssued) * 100))
      : 0;

  const canOpenPayments = canAccessTab(userRole, 'payments');
  const canOpenSupport = canAccessTab(userRole, 'support');
  const canOpenCampaigns = canAccessTab(userRole, 'campaigns');
  const canOpenUsers = canAccessTab(userRole, 'users');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold text-white">Operations Overview</h2>
            <StatusBadge value={data?.viewerRole ?? userRole} />
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Real-time snapshot of MESSURGE users, Discover delivery, and review queues
          </p>
        </div>

        <button
          type="button"
          className="btn-secondary"
          disabled={refreshing}
          onClick={() => void loadDashboard(true)}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {overview && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div
              className={`card p-5 flex items-center justify-between gap-4 ${
                overview.queues.pendingPaymentVerifications > 0
                  ? 'border-amber-500/40 bg-amber-950/15'
                  : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-amber-500/15 p-2.5 text-amber-400">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    Pending UPI Verifications
                  </p>
                  <p className="mt-1 text-2xl font-bold text-white">
                    {formatNumber(overview.queues.pendingPaymentVerifications)}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Orders awaiting independent UTR verification
                  </p>
                </div>
              </div>
              {canOpenPayments && (
                <button
                  type="button"
                  className="btn-secondary shrink-0 text-xs"
                  onClick={() => onNavigate('payments')}
                >
                  Review
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              className={`card p-5 flex items-center justify-between gap-4 ${
                overview.queues.openSupportTickets > 0
                  ? 'border-sky-500/40 bg-sky-950/15'
                  : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-sky-500/15 p-2.5 text-sky-400">
                  <LifeBuoy className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                    Open Support Tickets
                  </p>
                  <p className="mt-1 text-2xl font-bold text-white">
                    {formatNumber(overview.queues.openSupportTickets)}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Tickets in OPEN or IN PROGRESS state
                  </p>
                </div>
              </div>
              {canOpenSupport && (
                <button
                  type="button"
                  className="btn-secondary shrink-0 text-xs"
                  onClick={() => onNavigate('support')}
                >
                  Open Desk
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="card p-5">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-medium uppercase tracking-wider">
                  Registered Users
                </span>
                <Users className="h-4 w-4 text-brand-400" />
              </div>
              <p className="mt-2 text-2xl font-bold text-white">
                {formatNumber(overview.users.total)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                <span className="text-brand-400 font-medium">
                  {formatNumber(overview.users.activeLast24h)}
                </span>{' '}
                active in last 24h
              </p>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-medium uppercase tracking-wider">
                  Instagram Profiles
                </span>
                <Instagram className="h-4 w-4 text-pink-400" />
              </div>
              <p className="mt-2 text-2xl font-bold text-white">
                {formatNumber(overview.instagramProfiles.linkedActive)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                <span className="text-emerald-400 font-medium">
                  {formatNumber(overview.instagramProfiles.verified)}
                </span>{' '}
                verified &amp; eligible
              </p>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-medium uppercase tracking-wider">
                  Active Campaigns
                </span>
                <Megaphone className="h-4 w-4 text-violet-400" />
              </div>
              <p className="mt-2 text-2xl font-bold text-white">
                {formatNumber(overview.campaigns.active)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                {formatNumber(overview.campaigns.pending)} pending ·{' '}
                {formatNumber(overview.campaigns.completed)} completed
              </p>
            </div>

            <div className="card p-5">
              <div className="flex items-center justify-between text-slate-400">
                <span className="text-xs font-medium uppercase tracking-wider">
                  Discover Delivery
                </span>
                <Eye className="h-4 w-4 text-cyan-400" />
              </div>
              <p className="mt-2 text-2xl font-bold text-white">
                {formatNumber(overview.delivery.impressions)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                <span className="text-cyan-400 font-medium">
                  {formatNumber(overview.delivery.uniqueVisits)}
                </span>{' '}
                verified unique visits
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="card p-5 lg:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Coins className="h-4 w-4 text-brand-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Points Economy Ledger
                  </h3>
                </div>
                <span className="text-xs text-slate-400">
                  {spendRatio}% redemption velocity
                </span>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-800 bg-surface-950/60 p-3.5">
                  <p className="text-xs text-slate-400">Total Issued</p>
                  <p className="mt-1 text-lg font-bold text-emerald-400">
                    +{formatNumber(totalIssued)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-surface-950/60 p-3.5">
                  <p className="text-xs text-slate-400">Total Spent</p>
                  <p className="mt-1 text-lg font-bold text-amber-300">
                    -{formatNumber(totalSpent)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-surface-950/60 p-3.5">
                  <p className="text-xs text-slate-400">Net Circulating</p>
                  <p className="mt-1 text-lg font-bold text-white">
                    {formatNumber(netCirculating)}
                  </p>
                </div>
              </div>

              <div className="mt-4">
                <div className="h-2 w-full overflow-hidden rounded-full bg-surface-950">
                  <div
                    className="h-full rounded-full bg-brand-500 transition-all"
                    style={{ width: `${spendRatio}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500">
                  All credits and debits are backed by append-only WalletTransaction
                  immutability triggers in PostgreSQL.
                </p>
              </div>
            </div>

            <div className="card p-5">
              <h3 className="text-sm font-semibold text-white">Quick Access</h3>
              <p className="mt-1 text-xs text-slate-400">
                Available modules for your staff role
              </p>

              <div className="mt-4 space-y-2">
                {canOpenPayments && (
                  <button
                    type="button"
                    className="btn-secondary w-full justify-between text-xs"
                    onClick={() => onNavigate('payments')}
                  >
                    <span>Payment Verification Queue</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                {canOpenCampaigns && (
                  <button
                    type="button"
                    className="btn-secondary w-full justify-between text-xs"
                    onClick={() => onNavigate('campaigns')}
                  >
                    <span>Campaign Delivery Controls</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                {canOpenUsers && (
                  <button
                    type="button"
                    className="btn-secondary w-full justify-between text-xs"
                    onClick={() => onNavigate('users')}
                  >
                    <span>User Directory &amp; Wallets</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
                {canOpenSupport && (
                  <button
                    type="button"
                    className="btn-secondary w-full justify-between text-xs"
                    onClick={() => onNavigate('support')}
                  >
                    <span>Support Ticket Desk</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
