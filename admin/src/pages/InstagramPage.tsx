import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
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
  type AdminInstagramItem,
  type InstagramAccountStatus,
  type PaginationMeta,
} from '../lib/api';

type StatusFilter = InstagramAccountStatus | 'ALL';
type VerifiedFilter = 'ALL' | 'VERIFIED' | 'UNVERIFIED';

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'UNLINKED', label: 'Unlinked' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'REMOVED', label: 'Removed' },
];

const EDITABLE_STATUSES: InstagramAccountStatus[] = [
  'ACTIVE',
  'SUSPENDED',
  'REMOVED',
  'UNLINKED',
];

export function InstagramPage() {
  const [items, setItems] = useState<AdminInstagramItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [verifiedFilter, setVerifiedFilter] = useState<VerifiedFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [selected, setSelected] = useState<AdminInstagramItem | null>(null);
  const [nextStatus, setNextStatus] = useState<InstagramAccountStatus>('ACTIVE');
  const [isVerified, setIsVerified] = useState(false);
  const [isOptedIn, setIsOptedIn] = useState(true);
  const [followerInput, setFollowerInput] = useState('');
  const [reason, setReason] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadAccounts = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await adminApi.listInstagramAccounts({
          page,
          limit: 20,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          verified:
            verifiedFilter === 'ALL'
              ? undefined
              : verifiedFilter === 'VERIFIED',
          search: appliedSearch || undefined,
        });
        setItems(res.items);
        setPagination(res.pagination);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : 'Failed to load linked Instagram profiles.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, statusFilter, verifiedFilter, appliedSearch]
  );

  useEffect(() => {
    void loadAccounts(false);
  }, [loadAccounts]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  }

  function openManageModal(item: AdminInstagramItem) {
    setSelected(item);
    setNextStatus(item.status);
    setIsVerified(item.isVerified);
    setIsOptedIn(item.isOptedIn);
    setFollowerInput(
      item.verifiedFollowerCount !== null
        ? String(item.verifiedFollowerCount)
        : ''
    );
    setReason('');
    setModalError(null);
  }

  function closeModal() {
    if (saving) return;
    setSelected(null);
    setModalError(null);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;

    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      setModalError('Audit reason must be at least 5 characters.');
      return;
    }

    let verifiedFollowerCount: number | null = null;
    if (followerInput.trim() !== '') {
      const parsed = Number(followerInput);
      if (!Number.isInteger(parsed) || parsed < 0) {
        setModalError(
          'Verified follower count must be a non-negative whole number, or leave blank.'
        );
        return;
      }
      verifiedFollowerCount = parsed;
    }

    setSaving(true);
    setModalError(null);
    setError(null);
    setSuccess(null);

    try {
      await adminApi.updateInstagramAccount(selected.id, {
        status: nextStatus,
        isVerified,
        isOptedIn,
        verifiedFollowerCount,
        reason: trimmedReason,
      });
      setSuccess(`Updated Instagram profile @${selected.username}.`);
      setSelected(null);
      await loadAccounts(true);
    } catch (err) {
      setModalError(
        err instanceof ApiError
          ? err.message
          : 'Failed to update Instagram profile.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Instagram Profiles</h2>
          <p className="mt-1 text-sm text-slate-400">
            Verify creator handles, record verified follower counts, and
            moderate Discover eligibility
          </p>
        </div>

        <button
          type="button"
          className="btn-secondary"
          disabled={refreshing}
          onClick={() => void loadAccounts(true)}
        >
          <RefreshCw
            className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
          />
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
              placeholder="Search by @username, display name, or owner email..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <div className="md:col-span-3">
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

          <div className="md:col-span-2">
            <select
              className="input"
              aria-label="Filter by verification"
              value={verifiedFilter}
              onChange={(e) => {
                setVerifiedFilter(e.target.value as VerifiedFilter);
                setPage(1);
              }}
            >
              <option value="ALL">All Verification</option>
              <option value="VERIFIED">Verified Only</option>
              <option value="UNVERIFIED">Unverified Only</option>
            </select>
          </div>

          <div className="flex items-center gap-2 md:col-span-2">
            <button type="submit" className="btn-primary flex-1">
              Search
            </button>
            {(appliedSearch ||
              statusFilter !== 'ALL' ||
              verifiedFilter !== 'ALL') && (
              <button
                type="button"
                className="btn-secondary px-2.5"
                onClick={() => {
                  setSearchInput('');
                  setAppliedSearch('');
                  setStatusFilter('ALL');
                  setVerifiedFilter('ALL');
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
          <LoadingBlock label="Loading linked Instagram profiles..." />
        ) : items.length === 0 ? (
          <EmptyState
            title="No Instagram profiles match your filters"
            description="Try adjusting the search query, status, or verification filter."
          />
        ) : (
          <>
            <div className="table-shell">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Profile</th>
                    <th>Owner</th>
                    <th>Status &amp; Discover</th>
                    <th>MESSURGE Score</th>
                    <th>Verified Followers</th>
                    <th>Linked</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((acct) => {
                    const clampedScore = Math.max(
                      0,
                      Math.min(100, acct.messurgeScore)
                    );
                    const igUrl = `https://www.instagram.com/${encodeURIComponent(acct.username)}/`;

                    return (
                      <tr key={acct.id}>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <a
                              href={igUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-sm font-semibold text-brand-400 hover:text-brand-300"
                            >
                              @{acct.username}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            {acct.isVerified && (
                              <span title="Verified by MESSURGE staff">
                                <BadgeCheck className="h-4 w-4 text-sky-400" />
                              </span>
                            )}
                          </div>
                          {acct.displayName && (
                            <div className="text-xs text-slate-300">
                              {acct.displayName}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-500">
                            {acct.category || 'Uncategorized'}
                          </div>
                        </td>

                        <td>
                          <div className="font-medium text-white">
                            {acct.user.displayName}
                          </div>
                          <div className="text-xs text-slate-400">
                            {acct.user.email}
                          </div>
                        </td>

                        <td>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadge value={acct.status} />
                            <span
                              className={`badge ${
                                acct.isOptedIn
                                  ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/25'
                                  : 'bg-slate-700/30 text-slate-400 border border-slate-700/50'
                              }`}
                            >
                              {acct.isOptedIn ? 'Opted In' : 'Opted Out'}
                            </span>
                          </div>
                        </td>

                        <td className="min-w-[140px]">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-semibold text-white">
                              {acct.messurgeScore.toFixed(1)}
                            </span>
                            <span className="text-slate-500">/ 100</span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-950">
                            <div
                              className="h-full rounded-full bg-brand-500"
                              style={{ width: `${clampedScore}%` }}
                            />
                          </div>
                        </td>

                        <td className="whitespace-nowrap font-mono text-xs">
                          {acct.verifiedFollowerCount !== null ? (
                            <span className="text-slate-200">
                              {formatNumber(acct.verifiedFollowerCount)}
                            </span>
                          ) : (
                            <span className="text-slate-500">Not recorded</span>
                          )}
                        </td>

                        <td className="whitespace-nowrap text-xs text-slate-400">
                          {formatDate(acct.createdAt)}
                        </td>

                        <td className="text-right whitespace-nowrap">
                          <button
                            type="button"
                            className="btn-secondary px-2.5 py-1.5 text-xs"
                            onClick={() => openManageModal(acct)}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            Moderate
                          </button>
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

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="card-header">
              <h3 className="text-base font-semibold text-white">
                Moderate @{selected.username}
              </h3>
              <button
                type="button"
                onClick={closeModal}
                disabled={saving}
                className="text-slate-400 hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form className="space-y-4 p-5" onSubmit={handleSave}>
              <ErrorBanner
                message={modalError}
                onDismiss={() => setModalError(null)}
              />

              <div className="rounded-lg border border-slate-800 bg-surface-950/70 p-3 text-xs">
                <div className="text-slate-400">Owner</div>
                <div className="font-medium text-white">
                  {selected.user.displayName} ({selected.user.email})
                </div>
              </div>

              <div>
                <label className="label" htmlFor="ig-status-select">
                  Profile Status
                </label>
                <select
                  id="ig-status-select"
                  className="input"
                  value={nextStatus}
                  onChange={(e) =>
                    setNextStatus(e.target.value as InstagramAccountStatus)
                  }
                  disabled={saving}
                >
                  {EDITABLE_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label" htmlFor="ig-followers-input">
                  Verified Follower Count (optional)
                </label>
                <input
                  id="ig-followers-input"
                  type="number"
                  min={0}
                  step={1}
                  className="input font-mono"
                  placeholder="Leave blank if unverified"
                  value={followerInput}
                  onChange={(e) => setFollowerInput(e.target.value)}
                  disabled={saving}
                />
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-700 bg-surface-950 text-brand-500 focus:ring-brand-500"
                    checked={isVerified}
                    onChange={(e) => setIsVerified(e.target.checked)}
                    disabled={saving}
                  />
                  <span>Mark profile as Verified (eligible for badge)</span>
                </label>

                <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-700 bg-surface-950 text-brand-500 focus:ring-brand-500"
                    checked={isOptedIn}
                    onChange={(e) => setIsOptedIn(e.target.checked)}
                    disabled={saving}
                  />
                  <span>Allow profile in Discover feed (Opt-In)</span>
                </label>
              </div>

              <div>
                <label className="label" htmlFor="ig-reason-input">
                  Audit Reason (min 5 characters)
                </label>
                <textarea
                  id="ig-reason-input"
                  rows={3}
                  className="input resize-none"
                  placeholder="e.g. Verified public creator handle and recorded follower count..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={saving}
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={closeModal}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={
                    nextStatus === 'SUSPENDED' || nextStatus === 'REMOVED'
                      ? 'btn-danger'
                      : 'btn-primary'
                  }
                  disabled={saving}
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save Moderation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
