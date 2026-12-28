import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  UserCog,
  X,
} from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PaginationBar,
  StatusBadge,
  SuccessBanner,
  formatDate,
  formatNumber,
} from '../components/Ui';
import {
  adminApi,
  ApiError,
  type AdminUserItem,
  type AuthUser,
  type PaginationMeta,
  type UserRole,
  type UserStatus,
} from '../lib/api';

type StatusFilter = UserStatus | 'ALL';
type RoleFilter = UserRole | 'ALL';

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'BANNED', label: 'Banned' },
  { value: 'DELETED', label: 'Deleted' },
];

const ROLE_OPTIONS: Array<{ value: RoleFilter; label: string }> = [
  { value: 'ALL', label: 'All Roles' },
  { value: 'USER', label: 'User' },
  { value: 'SUPPORT_ADMIN', label: 'Support Admin' },
  { value: 'CAMPAIGN_ADMIN', label: 'Campaign Admin' },
  { value: 'PAYMENT_ADMIN', label: 'Payment Admin' },
  { value: 'SUPER_ADMIN', label: 'Super Admin' },
];

const EDITABLE_STATUSES: UserStatus[] = ['ACTIVE', 'SUSPENDED', 'BANNED'];
const ASSIGNABLE_ROLES: UserRole[] = [
  'USER',
  'SUPPORT_ADMIN',
  'CAMPAIGN_ADMIN',
  'PAYMENT_ADMIN',
  'SUPER_ADMIN',
];

function createIdempotencyKey(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return `admin-wallet-${crypto.randomUUID()}`;
  }
  return `admin-wallet-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function UsersPage({ currentUser }: { currentUser: AuthUser }) {
  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';

  const [items, setItems] = useState<AdminUserItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [statusTarget, setStatusTarget] = useState<AdminUserItem | null>(null);
  const [nextStatus, setNextStatus] = useState<UserStatus>('SUSPENDED');
  const [statusReason, setStatusReason] = useState('');

  const [roleTarget, setRoleTarget] = useState<AdminUserItem | null>(null);
  const [nextRole, setNextRole] = useState<UserRole>('USER');
  const [roleReason, setRoleReason] = useState('');

  const [walletTarget, setWalletTarget] = useState<AdminUserItem | null>(null);
  const [deltaInput, setDeltaInput] = useState('');
  const [walletReason, setWalletReason] = useState('');
  const [walletIdempotencyKey, setWalletIdempotencyKey] = useState('');

  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadUsers = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await adminApi.listUsers({
          page,
          limit: 20,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          role: roleFilter === 'ALL' ? undefined : roleFilter,
          search: appliedSearch || undefined,
        });
        setItems(res.items);
        setPagination(res.pagination);
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : 'Failed to load user directory.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, statusFilter, roleFilter, appliedSearch]
  );

  useEffect(() => {
    void loadUsers(false);
  }, [loadUsers]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  }

  function openStatusModal(user: AdminUserItem) {
    setModalError(null);
    setStatusTarget(user);
    setNextStatus(user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE');
    setStatusReason('');
  }

  function openRoleModal(user: AdminUserItem) {
    setModalError(null);
    setRoleTarget(user);
    setNextRole(user.role);
    setRoleReason('');
  }

  function openWalletModal(user: AdminUserItem) {
    setModalError(null);
    setWalletTarget(user);
    setDeltaInput('');
    setWalletReason('');
    setWalletIdempotencyKey(createIdempotencyKey());
  }

  async function handleStatusSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!statusTarget) return;
    const reason = statusReason.trim();
    if (reason.length < 5) {
      setModalError('Audit reason must be at least 5 characters.');
      return;
    }

    setSubmitting(true);
    setModalError(null);
    setError(null);
    setSuccess(null);

    try {
      await adminApi.updateUserStatus(statusTarget.id, nextStatus, reason);
      setSuccess(`Updated ${statusTarget.email} status to ${nextStatus}.`);
      setStatusTarget(null);
      await loadUsers(true);
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.message : 'Failed to update user status.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRoleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!roleTarget) return;
    const reason = roleReason.trim();
    if (reason.length < 5) {
      setModalError('Audit reason must be at least 5 characters.');
      return;
    }

    setSubmitting(true);
    setModalError(null);
    setError(null);
    setSuccess(null);

    try {
      await adminApi.updateUserRole(roleTarget.id, nextRole, reason);
      setSuccess(
        `Updated ${roleTarget.email} role to ${nextRole.replace(/_/g, ' ')}.`
      );
      setRoleTarget(null);
      await loadUsers(true);
    } catch (err) {
      setModalError(
        err instanceof ApiError ? err.message : 'Failed to update user role.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleWalletSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!walletTarget) return;

    const deltaPoints = Number(deltaInput);
    if (!Number.isInteger(deltaPoints) || deltaPoints === 0) {
      setModalError(
        'Enter a non-zero whole number of points (positive to credit, negative to debit).'
      );
      return;
    }

    const reason = walletReason.trim();
    if (reason.length < 5) {
      setModalError('Audit reason must be at least 5 characters.');
      return;
    }

    setSubmitting(true);
    setModalError(null);
    setError(null);
    setSuccess(null);

    try {
      const res = await adminApi.adjustWallet({
        userId: walletTarget.id,
        deltaPoints,
        reason,
        idempotencyKey: walletIdempotencyKey,
      });
      const sign = deltaPoints > 0 ? `+${deltaPoints}` : String(deltaPoints);
      setSuccess(
        res.duplicate
          ? `Adjustment already recorded for ${walletTarget.email}. Current balance: ${formatNumber(res.balance)} pts.`
          : `Adjusted ${walletTarget.email} wallet by ${sign} pts. New balance: ${formatNumber(res.balance)} pts.`
      );
      setWalletTarget(null);
      await loadUsers(true);
    } catch (err) {
      setModalError(
        err instanceof ApiError
          ? err.message
          : 'Failed to apply wallet adjustment.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Users &amp; Wallets</h2>
          <p className="mt-1 text-sm text-slate-400">
            Search user accounts, manage access status, assign staff roles, and
            issue audited wallet adjustments
          </p>
        </div>

        <button
          type="button"
          className="btn-secondary"
          disabled={refreshing}
          onClick={() => void loadUsers(true)}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="card p-4">
        <form
          onSubmit={handleSearchSubmit}
          className="grid grid-cols-1 gap-3 md:grid-cols-12"
        >
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              className="input pl-9"
              placeholder="Search by email, display name, or referral code..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <div className="md:col-span-2">
            <select
              className="input"
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setPage(1);
              }}
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              className="input"
              aria-label="Filter by role"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value as RoleFilter);
                setPage(1);
              }}
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 md:col-span-2">
            <button type="submit" className="btn-primary flex-1">
              Search
            </button>
            {(appliedSearch || statusFilter !== 'ALL' || roleFilter !== 'ALL') && (
              <button
                type="button"
                className="btn-secondary px-2.5"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setStatusFilter('ALL');
                  setRoleFilter('ALL');
                  setPage(1);
                }}
              >
                Clear
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingBlock label="Loading user directory..." />
        ) : items.length === 0 ? (
          <EmptyState
            title="No users match your filters"
            description="Try adjusting the search term, status, or role filter."
          />
        ) : (
          <>
            <div className="table-shell">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Role &amp; Status</th>
                    <th>Wallet</th>
                    <th>Activity</th>
                    <th>Last Login</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    return (
                      <tr key={u.id}>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-white">
                              {u.displayName}
                            </span>
                            {u.emailVerified && (
                              <span title="Email verified">
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                              </span>
                            )}
                            {isSelf && (
                              <span className="rounded bg-brand-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-brand-300">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-400">{u.email}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                            Ref: {u.referralCode}
                          </div>
                        </td>

                        <td>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge value={u.role} />
                            <StatusBadge value={u.status} />
                          </div>
                        </td>

                        <td className="whitespace-nowrap">
                          {u.wallet ? (
                            <>
                              <div className="font-mono text-sm font-semibold text-white">
                                {formatNumber(u.wallet.balance)} pts
                              </div>
                              <div className="text-[11px] text-slate-400">
                                +{formatNumber(u.wallet.totalEarned)} / -
                                {formatNumber(u.wallet.totalSpent)}
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-slate-500">No wallet</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap text-xs text-slate-300">
                          <div>{u._count.instagramAccounts} IG profiles</div>
                          <div className="text-slate-400">
                            {u._count.campaigns} campaigns
                          </div>
                        </td>

                        <td className="whitespace-nowrap">
                          <div className="text-xs text-slate-300">
                            {formatDate(u.lastLoginAt)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Joined {formatDate(u.createdAt)}
                          </div>
                        </td>

                        <td className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              className="btn-secondary px-2.5 py-1.5 text-xs"
                              disabled={isSelf}
                              title={
                                isSelf
                                  ? 'Cannot change your own account status'
                                  : 'Change account status'
                              }
                              onClick={() => openStatusModal(u)}
                            >
                              <UserCog className="h-3.5 w-3.5" />
                              Status
                            </button>

                            {isSuperAdmin && (
                              <>
                                <button
                                  type="button"
                                  className="btn-secondary px-2.5 py-1.5 text-xs"
                                  disabled={isSelf}
                                  title={
                                    isSelf
                                      ? 'Cannot modify your own staff role'
                                      : 'Assign staff role'
                                  }
                                  onClick={() => openRoleModal(u)}
                                >
                                  <Shield className="h-3.5 w-3.5" />
                                  Role
                                </button>
                                <button
                                  type="button"
                                  className="btn-primary px-2.5 py-1.5 text-xs"
                                  onClick={() => openWalletModal(u)}
                                >
                                  <Coins className="h-3.5 w-3.5" />
                                  Wallet
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <PaginationBar pagination={pagination} onPageChange={setPage} />
          </>
        )}
      </div>

      {statusTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="card-header">
              <h3 className="text-base font-semibold text-white">
                Update Account Status
              </h3>
              <button
                type="button"
                onClick={() => !submitting && setStatusTarget(null)}
                className="text-slate-400 hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form className="space-y-4 p-5" onSubmit={handleStatusSubmit}>
              <ErrorBanner
                message={modalError}
                onDismiss={() => setModalError(null)}
              />

              <p className="text-sm text-slate-300">
                User: <strong className="text-white">{statusTarget.email}</strong>
              </p>

              <div>
                <label className="label" htmlFor="user-status-select">
                  New Status
                </label>
                <select
                  id="user-status-select"
                  className="input"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as UserStatus)}
                  disabled={submitting}
                >
                  {EDITABLE_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label" htmlFor="user-status-reason">
                  Audit Reason (min 5 characters)
                </label>
                <textarea
                  id="user-status-reason"
                  rows={3}
                  className="input resize-none"
                  placeholder="e.g. Suspended due to fraudulent UTR submissions..."
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setStatusTarget(null)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={
                    nextStatus === 'ACTIVE' ? 'btn-primary' : 'btn-danger'
                  }
                  disabled={submitting}
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save Status
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {roleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="card-header">
              <h3 className="text-base font-semibold text-white">
                Assign Staff Role
              </h3>
              <button
                type="button"
                onClick={() => !submitting && setRoleTarget(null)}
                className="text-slate-400 hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form className="space-y-4 p-5" onSubmit={handleRoleSubmit}>
              <ErrorBanner
                message={modalError}
                onDismiss={() => setModalError(null)}
              />

              <p className="text-sm text-slate-300">
                Grant or revoke role-scoped Admin Console permissions for{' '}
                <strong className="text-white">{roleTarget.email}</strong>.
              </p>

              <div>
                <label className="label" htmlFor="user-role-select">
                  Role
                </label>
                <select
                  id="user-role-select"
                  className="input"
                  value={nextRole}
                  onChange={(e) => setNextRole(e.target.value as UserRole)}
                  disabled={submitting}
                >
                  {ASSIGNABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label" htmlFor="user-role-reason">
                  Audit Reason (min 5 characters)
                </label>
                <textarea
                  id="user-role-reason"
                  rows={3}
                  className="input resize-none"
                  placeholder="e.g. Onboarding staff member for UPI payment reviews..."
                  value={roleReason}
                  onChange={(e) => setRoleReason(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setRoleTarget(null)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submitting}
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Update Role
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {walletTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="card-header">
              <h3 className="text-base font-semibold text-white">
                Manual Wallet Adjustment
              </h3>
              <button
                type="button"
                onClick={() => !submitting && setWalletTarget(null)}
                className="text-slate-400 hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form className="space-y-4 p-5" onSubmit={handleWalletSubmit}>
              <ErrorBanner
                message={modalError}
                onDismiss={() => setModalError(null)}
              />

              <div className="rounded-lg border border-slate-800 bg-surface-950/70 p-3 text-xs">
                <div className="text-slate-400">Account</div>
                <div className="font-medium text-white">
                  {walletTarget.email}
                </div>
                <div className="mt-1 text-slate-400">
                  Current balance:{' '}
                  <strong className="font-mono text-brand-400">
                    {formatNumber(walletTarget.wallet?.balance ?? 0)} pts
                  </strong>
                </div>
              </div>

              <div>
                <label className="label" htmlFor="wallet-delta-input">
                  Delta Points (+ to credit, - to debit)
                </label>
                <input
                  id="wallet-delta-input"
                  type="number"
                  step={1}
                  className="input font-mono"
                  placeholder="e.g. 100 or -50"
                  value={deltaInput}
                  onChange={(e) => setDeltaInput(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div>
                <label className="label" htmlFor="wallet-reason-input">
                  Audit Reason (recorded on immutable ledger)
                </label>
                <textarea
                  id="wallet-reason-input"
                  rows={3}
                  className="input resize-none"
                  placeholder="e.g. Goodwill credit for resolved ticket #..."
                  value={walletReason}
                  onChange={(e) => setWalletReason(e.target.value)}
                  disabled={submitting}
                  required
                />
              </div>

              <div className="text-[11px] font-mono text-slate-500 truncate">
                Idempotency key: {walletIdempotencyKey}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setWalletTarget(null)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submitting}
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  Apply Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
