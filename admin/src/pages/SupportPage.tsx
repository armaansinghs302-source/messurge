import { useCallback, useEffect, useState } from 'react';
import {
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PaginationBar,
  StatusBadge,
  SuccessBanner,
  formatDate,
} from '../components/Ui';
import {
  adminApi,
  ApiError,
  type AdminSupportTicketDetail,
  type AdminSupportTicketItem,
  type PaginationMeta,
  type SupportTicketStatus,
} from '../lib/api';

type FilterStatus = SupportTicketStatus | 'ALL';

const STATUS_FILTERS: Array<{ value: FilterStatus; label: string }> = [
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'WAITING_FOR_USER', label: 'Waiting for User' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'ALL', label: 'All Tickets' },
];

const REPLY_STATUS_OPTIONS: Array<{
  value: SupportTicketStatus;
  label: string;
}> = [
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'WAITING_FOR_USER', label: 'Waiting for User' },
  { value: 'RESOLVED', label: 'Resolved' },
  { value: 'CLOSED', label: 'Closed' },
  { value: 'OPEN', label: 'Keep Open' },
];

export function SupportPage() {
  const [tickets, setTickets] = useState<AdminSupportTicketItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('OPEN');
  const [page, setPage] = useState(1);

  const [loadingList, setLoadingList] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminSupportTicketDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [replyBody, setReplyBody] = useState('');
  const [replyStatus, setReplyStatus] =
    useState<SupportTicketStatus>('WAITING_FOR_USER');
  const [sendingReply, setSendingReply] = useState(false);

  const loadTickets = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoadingList(true);
      }
      setError(null);

      try {
        const res = await adminApi.listSupportTickets({
          page,
          limit: 20,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
        });
        setTickets(res.items);
        setPagination(res.pagination);

        setSelectedId((prev) => {
          if (prev && res.items.some((t) => t.id === prev)) {
            return prev;
          }
          return res.items[0]?.id ?? null;
        });
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : 'Failed to load support tickets.'
        );
      } finally {
        setLoadingList(false);
        setRefreshing(false);
      }
    },
    [page, statusFilter]
  );

  const loadTicketDetail = useCallback(async (ticketId: string) => {
    setLoadingDetail(true);
    setDetailError(null);

    try {
      const res = await adminApi.getSupportTicket(ticketId);
      setDetail(res.ticket);
      setReplyStatus(
        res.ticket.status === 'OPEN' ? 'WAITING_FOR_USER' : res.ticket.status
      );
    } catch (err) {
      setDetailError(
        err instanceof ApiError
          ? err.message
          : 'Failed to load ticket conversation.'
      );
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadTickets(false);
  }, [loadTickets]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    void loadTicketDetail(selectedId);
  }, [selectedId, loadTicketDetail]);

  function handleStatusChange(next: FilterStatus) {
    setStatusFilter(next);
    setPage(1);
    setSelectedId(null);
  }

  async function handleRefreshAll() {
    await loadTickets(true);
    if (selectedId) {
      await loadTicketDetail(selectedId);
    }
  }

  async function handleReplySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;

    const trimmed = replyBody.trim();
    if (trimmed.length < 2) {
      setDetailError('Reply message must be at least 2 characters.');
      return;
    }

    setSendingReply(true);
    setDetailError(null);
    setSuccess(null);

    try {
      const res = await adminApi.replySupportTicket(
        detail.id,
        trimmed,
        replyStatus
      );
      setReplyBody('');
      setSuccess(
        `Reply sent and ticket marked ${res.status.replace(/_/g, ' ')}.`
      );
      await Promise.all([loadTicketDetail(detail.id), loadTickets(true)]);
    } catch (err) {
      setDetailError(
        err instanceof ApiError ? err.message : 'Failed to send staff reply.'
      );
    } finally {
      setSendingReply(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Support Ticket Desk</h2>
          <p className="mt-1 text-sm text-slate-400">
            Respond to user inquiries, payment disputes, and account support
            requests
          </p>
        </div>

        <button
          type="button"
          className="btn-secondary"
          disabled={refreshing}
          onClick={() => void handleRefreshAll()}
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

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="card overflow-hidden lg:col-span-5 flex flex-col">
          <div className="card-header">
            <h3 className="text-sm font-semibold text-white">Ticket Queue</h3>
            <span className="text-xs text-slate-400">
              {pagination.total} total
            </span>
          </div>

          {loadingList ? (
            <LoadingBlock label="Loading tickets..." />
          ) : tickets.length === 0 ? (
            <EmptyState
              title="No tickets in this queue"
              description="Switch the status filter above to inspect other tickets."
            />
          ) : (
            <>
              <div className="divide-y divide-slate-800/70 max-h-[580px] overflow-y-auto">
                {tickets.map((t) => {
                  const isSelected = t.id === selectedId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedId(t.id)}
                      className={`w-full text-left px-4 py-3.5 transition-colors ${
                        isSelected
                          ? 'bg-brand-500/10 border-l-2 border-brand-500'
                          : 'hover:bg-surface-850/70 border-l-2 border-transparent'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold text-white line-clamp-1">
                          {t.subject}
                        </span>
                        <StatusBadge value={t.status} />
                      </div>

                      <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
                        <span className="truncate">
                          {t.user.displayName} · {t.user.email}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="uppercase tracking-wider">
                          {t.category.replace(/_/g, ' ')}
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <MessageSquare className="h-3 w-3" />
                          {t._count.messages} · {formatDate(t.updatedAt)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="mt-auto">
                <PaginationBar pagination={pagination} onPageChange={setPage} />
              </div>
            </>
          )}
        </div>

        <div className="card overflow-hidden lg:col-span-7 flex flex-col">
          {!selectedId ? (
            <EmptyState
              title="Select a ticket to view"
              description="Choose a ticket from the queue on the left to inspect messages and reply."
            />
          ) : loadingDetail ? (
            <LoadingBlock label="Loading ticket thread..." />
          ) : !detail ? (
            <div className="p-5">
              <ErrorBanner
                message={detailError ?? 'Unable to load ticket details.'}
              />
            </div>
          ) : (
            <>
              <div className="border-b border-slate-800/80 px-5 py-4 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-surface-800 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                        {detail.category.replace(/_/g, ' ')}
                      </span>
                      <StatusBadge value={detail.status} />
                    </div>
                    <h3 className="mt-2 text-base font-bold text-white">
                      {detail.subject}
                    </h3>
                  </div>

                  <div className="text-right text-xs text-slate-400">
                    <div>Opened {formatDate(detail.createdAt)}</div>
                    {detail.assignedAdmin && (
                      <div className="mt-0.5 text-brand-400">
                        Assigned: {detail.assignedAdmin.displayName}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 pt-1">
                  <span className="font-medium text-white">
                    {detail.user.displayName}
                  </span>
                  <span className="text-slate-400">({detail.user.email})</span>
                  <StatusBadge value={detail.user.status} />
                </div>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto bg-surface-950/40 p-5 max-h-[420px]">
                {detail.messages.length === 0 ? (
                  <p className="text-center text-xs text-slate-500 py-8">
                    No messages recorded on this ticket yet.
                  </p>
                ) : (
                  detail.messages.map((msg) => {
                    const isStaff = msg.isStaffReply;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          isStaff ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div
                          className={`max-w-[88%] rounded-xl px-4 py-3 text-sm ${
                            isStaff
                              ? 'bg-brand-600/20 border border-brand-500/35 text-slate-100'
                              : 'bg-surface-900 border border-slate-800 text-slate-200'
                          }`}
                        >
                          <div className="mb-1.5 flex items-center gap-2 text-[11px]">
                            {isStaff ? (
                              <ShieldCheck className="h-3.5 w-3.5 text-brand-400" />
                            ) : (
                              <User className="h-3.5 w-3.5 text-slate-400" />
                            )}
                            <span className="font-semibold text-white">
                              {msg.sender.displayName}
                            </span>
                            {isStaff && (
                              <span className="text-brand-300 uppercase tracking-wider">
                                Staff
                              </span>
                            )}
                            <span className="text-slate-500">
                              · {formatDate(msg.createdAt)}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap break-words leading-relaxed">
                            {msg.body}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form
                onSubmit={handleReplySubmit}
                className="border-t border-slate-800/80 p-5 space-y-3 bg-surface-900"
              >
                <ErrorBanner
                  message={detailError}
                  onDismiss={() => setDetailError(null)}
                />

                <div>
                  <label className="label" htmlFor="support-reply-body">
                    Staff Reply
                  </label>
                  <textarea
                    id="support-reply-body"
                    rows={3}
                    className="input resize-none"
                    placeholder="Write a clear response for the user..."
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    disabled={sendingReply}
                    required
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="support-reply-status"
                      className="text-xs font-medium text-slate-400"
                    >
                      Set status to:
                    </label>
                    <select
                      id="support-reply-status"
                      className="input w-auto py-1.5 text-xs"
                      value={replyStatus}
                      onChange={(e) =>
                        setReplyStatus(e.target.value as SupportTicketStatus)
                      }
                      disabled={sendingReply}
                    >
                      {REPLY_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={sendingReply || replyBody.trim().length < 2}
                  >
                    {sendingReply ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    {sendingReply ? 'Sending...' : 'Send Reply'}
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
