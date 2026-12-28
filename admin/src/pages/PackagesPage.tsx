import { useCallback, useEffect, useState } from 'react';
import {
  Loader2,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  StatusBadge,
  SuccessBanner,
  formatCurrency,
  formatNumber,
} from '../components/Ui';
import {
  adminApi,
  ApiError,
  type PromotionalPackageItem,
} from '../lib/api';

interface PackageFormState {
  name: string;
  description: string;
  priceMajor: string;
  currency: string;
  pointsCost: string;
  durationHours: string;
  impressionAllowance: string;
  displayOrder: string;
  isActive: boolean;
}

function createEmptyForm(nextOrder: number): PackageFormState {
  return {
    name: '',
    description: '',
    priceMajor: '49.00',
    currency: 'INR',
    pointsCost: '100',
    durationHours: '24',
    impressionAllowance: '250',
    displayOrder: String(nextOrder),
    isActive: true,
  };
}

function packageToForm(pkg: PromotionalPackageItem): PackageFormState {
  return {
    name: pkg.name,
    description: pkg.description ?? '',
    priceMajor: (pkg.priceMinor / 100).toFixed(2),
    currency: pkg.currency,
    pointsCost: pkg.pointsCost !== null ? String(pkg.pointsCost) : '',
    durationHours: String(pkg.durationHours),
    impressionAllowance: String(pkg.impressionAllowance),
    displayOrder: String(pkg.displayOrder),
    isActive: pkg.isActive,
  };
}

export function PackagesPage() {
  const [packages, setPackages] = useState<PromotionalPackageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<PromotionalPackageItem | null>(
    null
  );
  const [form, setForm] = useState<PackageFormState>(() => createEmptyForm(1));
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadPackages = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const res = await adminApi.listPackages();
      const sorted = [...res.packages].sort(
        (a, b) => a.displayOrder - b.displayOrder
      );
      setPackages(sorted);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to load promotional packages.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadPackages(false);
  }, [loadPackages]);

  function openCreateModal() {
    const maxOrder = packages.reduce(
      (acc, p) => Math.max(acc, p.displayOrder),
      0
    );
    setEditingPkg(null);
    setForm(createEmptyForm(maxOrder + 1));
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(pkg: PromotionalPackageItem) {
    setEditingPkg(pkg);
    setForm(packageToForm(pkg));
    setFormError(null);
    setModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
    setEditingPkg(null);
    setFormError(null);
  }

  async function handleToggleActive(pkg: PromotionalPackageItem) {
    setTogglingId(pkg.id);
    setError(null);
    setSuccess(null);

    try {
      await adminApi.updatePackage(pkg.id, { isActive: !pkg.isActive });
      setSuccess(
        `Package "${pkg.name}" is now ${!pkg.isActive ? 'ACTIVE' : 'INACTIVE'}.`
      );
      await loadPackages(true);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to toggle package availability.'
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const name = form.name.trim();
    if (name.length < 2) {
      setFormError('Package name must be at least 2 characters.');
      return;
    }

    const priceMajor = Number(form.priceMajor);
    if (!Number.isFinite(priceMajor) || priceMajor < 0) {
      setFormError('Enter a valid non-negative price (e.g. 49.00).');
      return;
    }
    const priceMinor = Math.round(priceMajor * 100);

    const currency = form.currency.trim().toUpperCase() || 'INR';
    if (currency.length !== 3) {
      setFormError('Currency must be a 3-letter ISO code (e.g. INR).');
      return;
    }

    let pointsCost: number | null = null;
    if (form.pointsCost.trim() !== '') {
      const parsedPoints = Number(form.pointsCost);
      if (!Number.isInteger(parsedPoints) || parsedPoints < 1) {
        setFormError(
          'Points cost must be a positive whole number, or leave blank for UPI-only.'
        );
        return;
      }
      pointsCost = parsedPoints;
    }

    const durationHours = Number(form.durationHours);
    if (!Number.isInteger(durationHours) || durationHours < 1) {
      setFormError('Duration must be a whole number of hours (at least 1).');
      return;
    }

    const impressionAllowance = Number(form.impressionAllowance);
    if (!Number.isInteger(impressionAllowance) || impressionAllowance < 1) {
      setFormError('Impression allowance must be a positive whole number.');
      return;
    }

    const displayOrder = Number(form.displayOrder);
    if (!Number.isInteger(displayOrder) || displayOrder < 0) {
      setFormError('Display order must be 0 or a positive integer.');
      return;
    }

    const description = form.description.trim() || null;

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const payload = {
        name,
        description,
        priceMinor,
        currency,
        pointsCost,
        durationHours,
        impressionAllowance,
        displayOrder,
        isActive: form.isActive,
      };

      if (editingPkg) {
        await adminApi.updatePackage(editingPkg.id, payload);
        setSuccess(`Updated package "${name}".`);
      } else {
        await adminApi.createPackage(payload);
        setSuccess(`Created package "${name}".`);
      }

      setModalOpen(false);
      setEditingPkg(null);
      await loadPackages(true);
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : 'Failed to save package.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Promotional Packages</h2>
          <p className="mt-1 text-sm text-slate-400">
            Configure Discover boost pricing (manual UPI &amp; points), duration,
            and impression allowances
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={refreshing}
            onClick={() => void loadPackages(true)}
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
            />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={openCreateModal}
          >
            <Plus className="h-4 w-4" />
            New Package
          </button>
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingBlock label="Loading promotional packages..." />
        ) : packages.length === 0 ? (
          <EmptyState
            title="No promotional packages yet"
            description="Create your first package to enable Discover boost campaigns."
          />
        ) : (
          <div className="table-shell">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Package</th>
                  <th>UPI Price</th>
                  <th>Points Cost</th>
                  <th>Delivery Allowance</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {packages.map((pkg) => {
                  const isToggling = togglingId === pkg.id;
                  return (
                    <tr key={pkg.id}>
                      <td className="font-mono text-xs text-slate-400">
                        #{pkg.displayOrder}
                      </td>
                      <td>
                        <div className="font-semibold text-white">
                          {pkg.name}
                        </div>
                        {pkg.description && (
                          <div className="mt-0.5 max-w-md text-xs text-slate-400">
                            {pkg.description}
                          </div>
                        )}
                      </td>
                      <td className="font-semibold text-emerald-300 whitespace-nowrap">
                        {formatCurrency(pkg.priceMinor, pkg.currency)}
                      </td>
                      <td className="whitespace-nowrap">
                        {pkg.pointsCost !== null ? (
                          <span className="font-mono text-xs font-medium text-amber-300">
                            {formatNumber(pkg.pointsCost)} pts
                          </span>
                        ) : (
                          <span className="text-xs text-slate-500">
                            UPI only
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="text-xs font-medium text-slate-200">
                          {formatNumber(pkg.impressionAllowance)} impressions
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {pkg.durationHours} hours (
                          {(pkg.durationHours / 24).toFixed(
                            pkg.durationHours % 24 === 0 ? 0 : 1
                          )}
                          d)
                        </div>
                      </td>
                      <td>
                        <StatusBadge
                          value={pkg.isActive ? 'ACTIVE' : 'PAUSED'}
                        />
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            className="btn-secondary px-2.5 py-1.5 text-xs"
                            onClick={() => openEditModal(pkg)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            className={
                              pkg.isActive
                                ? 'btn-secondary px-2.5 py-1.5 text-xs'
                                : 'btn-primary px-2.5 py-1.5 text-xs'
                            }
                            disabled={isToggling}
                            onClick={() => void handleToggleActive(pkg)}
                          >
                            {isToggling ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Power className="h-3.5 w-3.5" />
                            )}
                            {pkg.isActive ? 'Disable' : 'Enable'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-lg overflow-hidden">
            <div className="card-header">
              <h3 className="text-base font-semibold text-white">
                {editingPkg
                  ? `Edit Package — ${editingPkg.name}`
                  : 'Create Promotional Package'}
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
                message={formError}
                onDismiss={() => setFormError(null)}
              />

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="label" htmlFor="pkg-name">
                    Package Name
                  </label>
                  <input
                    id="pkg-name"
                    type="text"
                    className="input"
                    placeholder="e.g. Starter Boost"
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    disabled={saving}
                    required
                  />
                </div>
                <div>
                  <label className="label" htmlFor="pkg-order">
                    Display Order
                  </label>
                  <input
                    id="pkg-order"
                    type="number"
                    min={0}
                    step={1}
                    className="input"
                    value={form.displayOrder}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        displayOrder: e.target.value,
                      }))
                    }
                    disabled={saving}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="label" htmlFor="pkg-desc">
                  Description
                </label>
                <textarea
                  id="pkg-desc"
                  rows={2}
                  className="input resize-none"
                  placeholder="Short description displayed in the Android app..."
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  disabled={saving}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="label" htmlFor="pkg-price">
                    Price (Major Units)
                  </label>
                  <input
                    id="pkg-price"
                    type="number"
                    min={0}
                    step="0.01"
                    className="input"
                    value={form.priceMajor}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        priceMajor: e.target.value,
                      }))
                    }
                    disabled={saving}
                    required
                  />
                </div>

                <div>
                  <label className="label" htmlFor="pkg-currency">
                    Currency
                  </label>
                  <input
                    id="pkg-currency"
                    type="text"
                    maxLength={3}
                    className="input uppercase"
                    value={form.currency}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        currency: e.target.value.toUpperCase(),
                      }))
                    }
                    disabled={saving}
                    required
                  />
                </div>

                <div>
                  <label className="label" htmlFor="pkg-points">
                    Points Cost (optional)
                  </label>
                  <input
                    id="pkg-points"
                    type="number"
                    min={1}
                    step={1}
                    className="input"
                    placeholder="Blank = UPI only"
                    value={form.pointsCost}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        pointsCost: e.target.value,
                      }))
                    }
                    disabled={saving}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="pkg-duration">
                    Duration (Hours)
                  </label>
                  <input
                    id="pkg-duration"
                    type="number"
                    min={1}
                    step={1}
                    className="input"
                    value={form.durationHours}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        durationHours: e.target.value,
                      }))
                    }
                    disabled={saving}
                    required
                  />
                </div>

                <div>
                  <label className="label" htmlFor="pkg-impressions">
                    Impression Allowance
                  </label>
                  <input
                    id="pkg-impressions"
                    type="number"
                    min={1}
                    step={1}
                    className="input"
                    value={form.impressionAllowance}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        impressionAllowance: e.target.value,
                      }))
                    }
                    disabled={saving}
                    required
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-700 bg-surface-950 text-brand-500 focus:ring-brand-500"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                  disabled={saving}
                />
                <span>Package is active and visible to users</span>
              </label>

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
                  className="btn-primary"
                  disabled={saving}
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {editingPkg ? 'Save Changes' : 'Create Package'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
