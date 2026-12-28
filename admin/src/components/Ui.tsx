import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  X,
} from 'lucide-react';
import type { PaginationMeta } from '../lib/api';

export function formatCurrency(minor: number, currency = 'INR'): string {
  const major = minor / 100;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${currency.toUpperCase()} ${major.toFixed(2)}`;
  }
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-IN').format(value);
}

export function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const BADGE_STYLES: Record<string, string> = {
  ACTIVE: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
  PAID: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
  REWARDED: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
  COMPLETED: 'bg-sky-500/15 text-sky-300 border border-sky-500/30',
  RESOLVED: 'bg-sky-500/15 text-sky-300 border border-sky-500/30',
  QUALIFIED: 'bg-teal-500/15 text-teal-300 border border-teal-500/30',

  PENDING: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
  AWAITING_VERIFICATION:
    'bg-amber-500/15 text-amber-300 border border-amber-500/30',
  OPEN: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
  IN_PROGRESS: 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30',
  WAITING_FOR_USER: 'bg-purple-500/15 text-purple-300 border border-purple-500/30',
  PAUSED: 'bg-yellow-500/15 text-yellow-300 border border-yellow-500/30',

  REJECTED: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
  SUSPENDED: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
  BANNED: 'bg-rose-600/20 text-rose-300 border border-rose-500/40',
  REMOVED: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
  CANCELLED: 'bg-slate-600/25 text-slate-300 border border-slate-600/40',
  CLOSED: 'bg-slate-600/25 text-slate-300 border border-slate-600/40',
  EXPIRED: 'bg-slate-600/25 text-slate-400 border border-slate-600/40',
  UNLINKED: 'bg-slate-600/25 text-slate-400 border border-slate-600/40',
  DELETED: 'bg-slate-700/30 text-slate-400 border border-slate-700/50',
  REFUNDED: 'bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/30',

  SUPER_ADMIN: 'bg-brand-500/20 text-brand-300 border border-brand-500/40',
  PAYMENT_ADMIN: 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30',
  CAMPAIGN_ADMIN: 'bg-violet-500/15 text-violet-300 border border-violet-500/30',
  SUPPORT_ADMIN: 'bg-blue-500/15 text-blue-300 border border-blue-500/30',
  USER: 'bg-slate-700/30 text-slate-300 border border-slate-700/50',
};

export function StatusBadge({ value }: { value: string }) {
  const style =
    BADGE_STYLES[value] ??
    'bg-slate-700/30 text-slate-300 border border-slate-700/50';
  return <span className={`badge ${style}`}>{value.replace(/_/g, ' ')}</span>;
}

export function ErrorBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-sm text-rose-200">
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-rose-300 hover:text-white"
          aria-label="Dismiss error"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function SuccessBanner({
  message,
  onDismiss,
}: {
  message: string | null;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-4 py-3 text-sm text-emerald-200">
      <div className="flex items-start gap-2.5">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-emerald-300 hover:text-white"
          aria-label="Dismiss message"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function LoadingBlock({ label = 'Loading data...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 py-14 text-sm text-slate-400">
      <Loader2 className="h-5 w-5 animate-spin text-brand-400" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="py-12 text-center">
      <p className="text-sm font-medium text-slate-300">{title}</p>
      {description && (
        <p className="mt-1 text-xs text-slate-500">{description}</p>
      )}
    </div>
  );
}

export function PaginationBar({
  pagination,
  onPageChange,
}: {
  pagination: PaginationMeta;
  onPageChange: (nextPage: number) => void;
}) {
  if (pagination.totalPages <= 1) {
    return (
      <div className="flex items-center justify-between border-t border-slate-800/80 px-4 py-3 text-xs text-slate-400">
        <span>Total: {formatNumber(pagination.total)}</span>
        <span>Page 1 of 1</span>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between border-t border-slate-800/80 px-4 py-3 text-xs text-slate-400">
      <span>
        Total: <strong className="text-slate-200">{formatNumber(pagination.total)}</strong>
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-secondary px-2.5 py-1 text-xs"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </button>
        <span className="px-2 text-slate-300">
          {pagination.page} / {pagination.totalPages}
        </span>
        <button
          type="button"
          className="btn-secondary px-2.5 py-1 text-xs"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ReasonModal({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  danger = false,
  placeholder = 'Provide an audit reason (min 5 characters)...',
  submitting = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  danger?: boolean;
  placeholder?: string;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  if (!open) return null;

  const trimmed = reason.trim();
  const canSubmit = trimmed.length >= 5 && !submitting;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="card w-full max-w-md overflow-hidden">
        <div className="card-header">
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="text-slate-400 hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) {
              void onConfirm(trimmed);
            }
          }}
        >
          {description && (
            <p className="text-sm text-slate-300 leading-relaxed">{description}</p>
          )}

          <div>
            <label className="label" htmlFor="audit-reason-input">
              Audit Reason (recorded in immutable log)
            </label>
            <textarea
              id="audit-reason-input"
              rows={3}
              className="input resize-none"
              placeholder={placeholder}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
              autoFocus
            />
            <p className="mt-1 text-xs text-slate-500">
              {trimmed.length}/300 characters (minimum 5 required)
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={danger ? 'btn-danger' : 'btn-primary'}
              disabled={!canSubmit}
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
