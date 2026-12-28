import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Search,
  XCircle,
} from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PaginationBar,
  ReasonModal,
  StatusBadge,
  SuccessBanner,
  formatCurrency,
  formatDate,
  formatNumber,
} from '../components/Ui';
import {
  adminApi,
  ApiError,
  type AdminPaymentItem,
  type PaginationMeta,
  type PaymentStatus,
} from '../lib/api';

type FilterStatus = PaymentStatus | 'ALL';
type ReviewActionType = 'APPROVE' | 'REJECT' | 'REFUND';

const STATUS_FILTERS: Array<{ value: FilterStatus; label: string }> = [
  { value: 'AWAITING_VERIFICATION', label: 'Awaiting Verification' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'PAID', label: 'Paid' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'REFUNDED', label: 'Refunded' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'ALL', label: 'All Orders' },
];

function isSafeHttpUrl(url: string | null): url is string {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

export function PaymentsPage() {
  const [items, setItems] = useState<AdminPaymentItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [statusFilter, setStatusFilter] = useState<FilterStatus>(
    'AWAITING_VERIFICATION'
  );
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<{
    order: AdminPaymentItem;
    type: ReviewActionType;
  } | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  const loadPayments = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const res = await adminApi.listPayments({
          page,
          limit: 20,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          search: appliedSearch || undefined,
        });
        setItems(res.items);
        setPagination(res.pagination);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : 'Failed to load payment verification queue.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page, statusFilter, appliedSearch]
  );

  useEffect(() => {
    void loadPayments(false);
  }, [loadPayments]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchInput.trim());
  }

  function handleStatusChange(next: FilterStatus) {
    setStatusFilter(next);
    setPage(1);
  }

  async function handleConfirmAction(reason: string) {
    if (!pendingAction) return;
    setSubmittingAction(true);
    setError(null);
    setSuccess(null);

    const { order, type } = pendingAction;
    try {
      if (type === 'APPROVE') {
        await adminApi.approvePayment(order.id, reason);
        setSuccess(
          `Order ${order.orderCode} approved — campaign for @${order.campaign.instagramAccount.username} is now ACTIVE.`
        );
      } else if (type === 'REJECT') {
        await adminApi.rejectPayment(order.id, reason);
        setSuccess(`Order ${order.orderCode} rejected and user notified.`);
      } else {
        await adminApi.refundPayment(order.id, reason);
        setSuccess(
          `Order ${order.orderCode} recorded as REFUNDED and active campaign cancelled.`
        );
      }
      setPendingAction(null);
      await loadPayments(true);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to process payment action.'
      );
    } finally {
      setSubmittingAction(false);
    }
  }

  function getModalCopy(action: {
    order: AdminPaymentItem;
    type: ReviewActionType;
  }) {
    const amount = formatCurrency(
      action.order.expectedAmountMinor,
      action.order.currency
    );
    const utr = action.order.utrReference || 'No UTR provided';

    if (action.type === 'APPROVE') {
      return {
        title: `Approve Order ${action.order.orderCode}`,
        description: `Confirm you independently verified ${amount} (UTR: ${utr}) in the receiving bank/UPI statement. Approving atomically marks this order PAID and launches the campaign for @${action.order.campaign.instagramAccount.username}.`,
        confirmLabel: 'Verify & Activate Campaign',
        danger: false,
        placeholder:
          'e.g. Verified UTR on bank statement matching exact amount...',
      };
    }

    if (action.type === 'REJECT') {
      return {
        title: `Reject Order ${action.order.orderCode}`,
        description: `Reject payment verification for ${amount} (UTR: ${utr}). The linked campaign will be marked REJECTED and the reason will be sent to ${action.order.user.email}.`,
        confirmLabel: 'Reject Payment',
        danger: true,
        placeholder:
          'e.g. UTR not found in statement or amount mismatch...',
      };
    }

    return {
      title: `Mark Order ${action.order.orderCode} Refunded`,
      description: `Record ${amount} as REFUNDED. If the linked campaign for @${action.order.campaign.instagramAccount.username} is still active or paused, it will be cancelled immediately.`,
      confirmLabel: 'Confirm Refund',
      danger: true,
      placeholder:
        'e.g. Refund processed via UPI reference #... per user request',
    };
  }

  const modalCopy = pendingAction ? getModalCopy(pendingAction) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">
            Payment Verification Queue
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Verify manual UPI UTR references independently before activating
            campaigns
          </p>
        </div>

        <button
          type="button"
          className="btn-secondary"
          disabled={refreshing}
          onClick={() => void loadPayments(true)}
        >
          <RefreshCw
            className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
          />
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="card p-4 space-y-3">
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

        <form onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              className="input pl-9"
              placeholder="Search by Order Code (e.g. ORD-...) or 12-digit UTR..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <button type="submit" className="btn-primary">
            Search
          </button>
          {appliedSearch && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setSearchInput('');
                setAppliedSearch('');
                setPage(1);
              }}
            >
              Clear
            </button>
          )}
        </form>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingBlock label="Loading payment orders..." />
        ) : items.length === 0 ? (
          <EmptyState
            title="No payment orders match this view"
            description={
              statusFilter === 'AWAITING_VERIFICATION'
                ? 'All submitted UPI payments have been reviewed.'
                : 'Try switching the status filter or clearing your search.'
            }
          />
        ) : (
          <>
            <div className="table-shell">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order &amp; Status</th>
                    <th>User &amp; Target IG</th>
                    <th>Package &amp; Expected</th>
                    <th>UTR / Proof</th>
                    <th>Submitted / Review</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((order) => {
                    const canApprove =
                      order.status === 'AWAITING_VERIFICATION';
                    const canReject =
                      order.status === 'PENDING' ||
                      order.status === 'AWAITING_VERIFICATION';
                    const canRefund = order.status === 'PAID';

                    return (
                      <tr key={order.id}>
                        <td>
                          <div className="font-mono text-xs font-semibold text-white">
                            {order.orderCode}
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <StatusBadge value={order.status} />
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500">
                            {order.paymentMethod}
                          </div>
                        </td>

                        <td>
                          <div className="font-medium text-white">
                            {order.user.displayName}
                          </div>
                          <div className="text-xs text-slate-400">
                            {order.user.email}
                          </div>
                          <div className="mt-1 font-mono text-xs text-brand-400">
                            @{order.campaign.instagramAccount.username}
                          </div>
                        </td>

                        <td>
                          <div className="font-semibold text-emerald-300">
                            {formatCurrency(
                              order.expectedAmountMinor,
                              order.currency
                            )}
                          </div>
                          <div className="text-xs text-slate-300">
                            {order.package.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {order.package.durationHours}h ·{' '}
                            {formatNumber(order.package.impressionAllowance)}{' '}
                            impr.
                          </div>
                        </td>

                        <td>
                          {order.utrReference ? (
                            <div className="font-mono text-xs text-amber-200 select-all">
                              {order.utrReference}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-500">
                              Not submitted
                            </span>
                          )}
                          {order.payerNote && (
                            <div className="mt-1 max-w-[200px] truncate text-xs text-slate-400">
                              Note: {order.payerNote}
                            </div>
                          )}
                          {isSafeHttpUrl(order.proofImageUrl) && (
                            <a
                              href={order.proofImageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 inline-flex items-center gap-1 text-xs text-brand-400 hover:text-brand-300"
                            >
                              View proof
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </td>

                        <td>
                          <div className="text-xs text-slate-300">
                            {formatDate(order.submittedAt ?? order.createdAt)}
                          </div>
                          {order.reviewedByAdmin && (
                            <div className="mt-1 text-[11px] text-slate-400">
                              By {order.reviewedByAdmin.displayName}
                            </div>
                          )}
                          {order.reviewReason && (
                            <div
                              className="mt-0.5 max-w-[200px] truncate text-[11px] text-slate-500"
                              title={order.reviewReason}
                            >
                              “{order.reviewReason}”
                            </div>
                          )}
                        </td>

                        <td className="text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canApprove && (
                              <button
                                type="button"
                                className="btn-primary px-2.5 py-1.5 text-xs"
                                onClick={() =>
                                  setPendingAction({ order, type: 'APPROVE' })
                                }
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Approve
                              </button>
                            )}
                            {canReject && (
                              <button
                                type="button"
                                className="btn-danger px-2.5 py-1.5 text-xs"
                                onClick={() =>
                                  setPendingAction({ order, type: 'REJECT' })
                                }
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Reject
                              </button>
                            )}
                            {canRefund && (
                              <button
                                type="button"
                                className="btn-secondary px-2.5 py-1.5 text-xs"
                                onClick={() =>
                                  setPendingAction({ order, type: 'REFUND' })
                                }
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Refund
                              </button>
                            )}
                            {!canApprove && !canReject && !canRefund && (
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
