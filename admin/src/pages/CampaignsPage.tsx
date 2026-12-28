import { useCallback, useEffect, useState } from 'react';
import { Ban, Pause, Play, RefreshCw, XCircle } from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PaginationBar,
  ReasonModal,
  StatusBadge,
  SuccessBanner,
  formatDate,
  formatNumber,
} from '../components/Ui';
import {
  adminApi,
  ApiError,
  type AdminCampaignItem,
  type CampaignStatus,
  type PaginationMeta,
} from '../lib/api';

type FilterStatus = CampaignStatus | 'ALL';
type CampaignActionType = 'PAUSE' | 'RESUME' | 'REJECT' | 'CANCEL';

const STATUS_FILTERS: Array<{ value: FilterStatus; label: string }> = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'AWAITING_VERIFICATION', label: 'Awaiting Verification' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'PAUSED', label: 'Paused' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'ALL', label: 'All Campaigns' },
];

export function CampaignsPage() {
  const [items, setItems] = useState<AdminCampaignItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('ACTIVE');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<{
    campaign: AdminCampaignItem;
    action: CampaignActionType;
  } | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  const loadCampaigns = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await adminApi.listCampaigns({
          page,
          limit: 20,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
        });
        setItems(res.items);
        setPagination(res.pagination);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : 'Failed to load campaigns list.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, statusFilter]
  );

  useEffect(() => {
    void loadCampaigns(false);
  }, [loadCampaigns]);

  function handleStatusChange(next: FilterStatus) {
    setStatusFilter(next);
    setPage(1);
  }

  async function handleConfirmAction(reason: string) {
    if (!pendingAction) return;
    setSubmittingAction(true);
    setError(null);
    setSuccess(null);

    const { campaign, action } = pendingAction;
    try {
      await adminApi.campaignAction(campaign.id, action, reason);
      setSuccess(
        `Campaign for @${campaign.instagramAccount.username} updated (${action}) and user notified.`
      );
      setPendingAction(null);
      await loadCampaigns(true);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to apply campaign action.'
      );
    } finally {
      setSubmittingAction(false);
    }
  }

  function getModalCopy(target: {
    campaign: AdminCampaignItem;
    action: CampaignActionType;
  }) {
    const handle = `@${target.campaign.instagramAccount.username}`;

    switch (target.action) {
      case 'PAUSE':
        return {
          title: `Pause Campaign for ${handle}`,
          description: `Temporarily stop Discover delivery for ${handle} (${target.campaign.package.name}). You can resume it later.`,
          confirmLabel: 'Pause Campaign',
          danger: false,
          placeholder: 'e.g. Pausing temporarily during profile compliance review...',
        };
      case 'RESUME':
        return {
          title: `Resume Campaign for ${handle}`,
          description: `Return ${handle} to ACTIVE status and re-enable Discover delivery.`,
          confirmLabel: 'Resume Campaign',
          danger: false,
          placeholder: 'e.g. Compliance check passed; resuming delivery...',
        };
      case 'REJECT':
        return {
          title: `Reject Campaign for ${handle}`,
          description: `Permanently reject this campaign for ${handle}. The owner (${target.campaign.user.email}) will receive your reason.`,
          confirmLabel: 'Reject Campaign',
          danger: true,
          placeholder: 'e.g. Target Instagram profile violates Discover policy...',
        };
      case 'CANCEL':
        return {
          title: `Cancel Campaign for ${handle}`,
          description: `Stop and close this campaign immediately. Cancelled campaigns cannot be resumed.`,
          confirmLabel: 'Cancel Campaign',
          danger: true,
          placeholder: 'e.g. Cancelled per owner support request #...',
        };
    }
  }

  const modalCopy = pendingAction ? getModalCopy(pendingAction) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Campaign Moderation</h2>
          <p className="mt-1 text-sm text-slate-400">
            Monitor Discover delivery progress and moderate promotional campaigns
          </p>
        </div>

        <button
          type="button"
          className="btn-secondary"
          disabled={refreshing}
          onClick={() => void loadCampaigns(true)}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="card p-4">
        <div className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.value;
            return (
              <button
                key={f.value}
                type="button"
                onClick={() => handleStatusChange(f.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-brand-600 text-white'
                    : 'bg-surface-950 text-slate-300 border border-slate-800 hover:bg-surface-800'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingBlock label="Loading campaigns..." />
        ) : items.length === 0 ? (
          <EmptyState
            title="No campaigns in this state"
            description="Switch the status filter above to inspect other campaigns."
          />
        ) : (
          <>
            <div className="table-shell">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Profile &amp; Owner</th>
                    <th>Package &amp; Funding</th>
                    <th>Status</th>
                    <th>Delivery Progress</th>
                    <th>Schedule</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => {
                    const pct =
                      c.impressionAllowance > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (c.impressionsDelivered / c.impressionAllowance) *
                                100
                            )
                          )
                        : 0;

                    const canPause = c.status === 'ACTIVE';
                    const canResume = c.status === 'PAUSED';
                    const isTerminal =
                      c.status === 'COMPLETED' ||
                      c.status === 'EXPIRED' ||
                      c.status === 'REJECTED' ||
                      c.status === 'CANCELLED';

                    return (
                      <tr key={c.id}>
                        <td>
                          <div className="font-mono text-sm font-semibold text-brand-400">
                            @{c.instagramAccount.username}
                          </div>
                          <div className="text-xs font-medium text-white">
                            {c.user.displayName}
                          </div>
                          <div className="text-xs text-slate-400">
                            {c.user.email}
                          </div>
                        </td>

                        <td>
                          <div className="font-medium text-slate-100">
                            {c.package.name}
                          </div>
                          <div className="text-xs text-slate-400">
                            {c.fundingSource.replace(/_/g, ' ')} ·{' '}
                            {c.durationHours}h
                          </div>
                          {c.paymentOrder && (
                            <div className="mt-1 font-mono text-[11px] text-slate-400">
                              {c.paymentOrder.orderCode} ({c.paymentOrder.status})
                            </div>
                          )}
                        </td>

                        <td>
                          <StatusBadge value={c.status} />
                          {c.rejectionReason && (
                            <div
                              className="mt-1 max-w-[180px] truncate text-[11px] text-rose-300/80"
                              title={c.rejectionReason}
                            >
                              {c.rejectionReason}
                            </div>
                          )}
                        </td>

                        <td className="min-w-[190px]">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-white">
                              {formatNumber(c.impressionsDelivered)} /{' '}
                              {formatNumber(c.impressionAllowance)}
                            </span>
                            <span className="text-slate-400">{pct}%</span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-950">
                            <div
                              className="h-full rounded-full bg-brand-500 transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="mt-1 text-[11px] text-slate-400">
                            {formatNumber(c.uniqueVisitsDelivered)} unique visits
                          </div>
                        </td>

                        <td>
                          <div className="text-xs text-slate-300">
                            Start: {formatDate(c.startsAt)}
                          </div>
                          <div className="text-xs text-slate-400">
                            End: {formatDate(c.endsAt)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            Created {formatDate(c.createdAt)}
                          </div>
                        </td>

                        <td className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canPause && (
                              <button
                                type="button"
                                className="btn-secondary px-2.5 py-1.5 text-xs"
                                onClick={() =>
                                  setPendingAction({
                                    campaign: c,
                                    action: 'PAUSE',
                                  })
                                }
                              >
                                <Pause className="h-3.5 w-3.5" />
                                Pause
                              </button>
                            )}
                            {canResume && (
                              <button
                                type="button"
                                className="btn-primary px-2.5 py-1.5 text-xs"
                                onClick={() =>
                                  setPendingAction({
                                    campaign: c,
                                    action: 'RESUME',
                                  })
                                }
                              >
                                <Play className="h-3.5 w-3.5" />
                                Resume
                              </button>
                            )}
                            {!isTerminal && (
                              <>
                                <button
                                  type="button"
                                  className="btn-danger px-2.5 py-1.5 text-xs"
                                  onClick={() =>
                                    setPendingAction({
                                      campaign: c,
                                      action: 'REJECT',
                                    })
                                  }
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Reject
                                </button>
                                <button
                                  type="button"
                                  className="btn-secondary px-2.5 py-1.5 text-xs"
                                  onClick={() =>
                                    setPendingAction({
                                      campaign: c,
                                      action: 'CANCEL',
                                    })
                                  }
                                >
                                  <Ban className="h-3.5 w-3.5" />
                                  Cancel
                                </button>
                              </>
                            )}
                            {isTerminal && (
                              <span className="text-xs text-slate-500">—</span>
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

      <ReasonModal
        open={Boolean(pendingAction && modalCopy)}
        title={modalCopy?.title ?? ''}
        description={modalCopy?.description}
        confirmLabel={modalCopy?.confirmLabel}
        danger={modalCopy?.danger}
        placeholder={modalCopy?.placeholder}
        submitting={submittingAction}
        onClose={() => !submittingAction && setPendingAction(null)}
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
