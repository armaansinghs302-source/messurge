import { useCallback, useEffect, useState } from 'react';
import {
  Calculator,
  Coins,
  Gift,
  Loader2,
  Pencil,
  RefreshCw,
  Save,
  ScrollText,
  Sliders,
  Sparkles,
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
  type AdminReferralItem,
  type AuditLogItem,
  type PaginationMeta,
  type RankingWeights,
  type ReferralStatus,
  type RewardRuleItem,
  type SystemSettingItem,
} from '../lib/api';

type SubTab = 'ranking' | 'rewards' | 'referrals' | 'system' | 'audit';
type ReferralFilter = ReferralStatus | 'ALL';

const WEIGHT_FIELDS: Array<{
  key: keyof RankingWeights;
  label: string;
  hint: string;
}> = [
  {
    key: 'campaignActivity',
    label: 'Campaign Activity',
    hint: 'Active & recent compliant promotional campaigns',
  },
  {
    key: 'genuineVisits',
    label: 'Genuine Visits',
    hint: 'Verified unique in-app Discover viewing sessions',
  },
  {
    key: 'viewerInterest',
    label: 'Viewer Interest',
    hint: 'Dwell time & repeat organic profile opens',
  },
  {
    key: 'profileCompleteness',
    label: 'Profile Completeness',
    hint: 'Verified handle, display name, category, and metadata',
  },
  {
    key: 'recentActivity',
    label: 'Recent Activity',
    hint: 'Owner freshness & active MESSURGE participation',
  },
  {
    key: 'qualityCompliance',
    label: 'Quality & Compliance',
    hint: 'Clean moderation history with zero policy flags',
  },
];

const REFERRAL_FILTERS: Array<{ value: ReferralFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'QUALIFIED', label: 'Qualified' },
  { value: 'REWARDED', label: 'Rewarded' },
  { value: 'REJECTED', label: 'Rejected' },
];

export function SettingsPage() {
  const [subTab, setSubTab] = useState<SubTab>('ranking');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [weights, setWeights] = useState<RankingWeights | null>(null);
  const [weightReason, setWeightReason] = useState('');
  const [loadingWeights, setLoadingWeights] = useState(false);
  const [savingWeights, setSavingWeights] = useState(false);
  const [recalculating, setRecalculating] = useState(false);

  const [rules, setRules] = useState<RewardRuleItem[]>([]);
  const [loadingRules, setLoadingRules] = useState(false);
  const [editingRule, setEditingRule] = useState<RewardRuleItem | null>(null);
  const [savingRule, setSavingRule] = useState(false);

  const [referrals, setReferrals] = useState<AdminReferralItem[]>([]);
  const [refPagination, setRefPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [refStatus, setRefStatus] = useState<ReferralFilter>('PENDING');
  const [refPage, setRefPage] = useState(1);
  const [loadingRefs, setLoadingRefs] = useState(false);
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);

  const [settings, setSettings] = useState<SystemSettingItem[]>([]);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [editingSetting, setEditingSetting] =
    useState<SystemSettingItem | null>(null);
  const [settingJsonText, setSettingJsonText] = useState('');
  const [settingDescription, setSettingDescription] = useState('');
  const [settingReason, setSettingReason] = useState('');
  const [savingSetting, setSavingSetting] = useState(false);
  const [settingModalError, setSettingModalError] = useState<string | null>(
    null
  );

  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditPagination, setAuditPagination] = useState<PaginationMeta>({
    page: 1,
    limit: 25,
    total: 0,
    totalPages: 1,
  });
  const [auditPage, setAuditPage] = useState(1);
  const [loadingAudit, setLoadingAudit] = useState(false);

  const loadWeights = useCallback(async () => {
    setLoadingWeights(true);
    setError(null);
    try {
      const res = await adminApi.getRankingWeights();
      setWeights(res.weights);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to load MESSURGE Score weights.'
      );
    } finally {
      setLoadingWeights(false);
    }
  }, []);

  const loadRules = useCallback(async () => {
    setLoadingRules(true);
    setError(null);
    try {
      const res = await adminApi.getRewardRules();
      setRules(res.rules);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to load reward rules.'
      );
    } finally {
      setLoadingRules(false);
    }
  }, []);

  const loadReferrals = useCallback(async () => {
    setLoadingRefs(true);
    setError(null);
    try {
      const res = await adminApi.listReferrals({
        page: refPage,
        limit: 20,
        status: refStatus === 'ALL' ? undefined : refStatus,
      });
      setReferrals(res.items);
      setRefPagination(res.pagination);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to load referrals.'
      );
    } finally {
      setLoadingRefs(false);
    }
  }, [refPage, refStatus]);

  const loadSettings = useCallback(async () => {
    setLoadingSettings(true);
    setError(null);
    try {
      const res = await adminApi.listSettings();
      setSettings(res.settings);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to load system settings.'
      );
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    setLoadingAudit(true);
    setError(null);
    try {
      const res = await adminApi.listAuditLogs({
        page: auditPage,
        limit: 25,
      });
      setAuditLogs(res.items);
      setAuditPagination(res.pagination);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to load audit logs.'
      );
    } finally {
      setLoadingAudit(false);
    }
  }, [auditPage]);

  useEffect(() => {
    setError(null);
    if (subTab === 'ranking') void loadWeights();
    if (subTab === 'rewards') void loadRules();
    if (subTab === 'referrals') void loadReferrals();
    if (subTab === 'system') void loadSettings();
    if (subTab === 'audit') void loadAuditLogs();
  }, [
    subTab,
    loadWeights,
    loadRules,
    loadReferrals,
    loadSettings,
    loadAuditLogs,
  ]);

  const weightSum = weights
    ? Object.values(weights).reduce((acc, v) => acc + (Number(v) || 0), 0)
    : 0;
  const weightSumValid = Math.abs(weightSum - 100) < 0.01;

  async function handleSaveWeights(e: React.FormEvent) {
    e.preventDefault();
    if (!weights) return;
    setError(null);
    setSuccess(null);

    if (!weightSumValid) {
      setError(
        `Ranking weights must sum to exactly 100 (currently ${weightSum}).`
      );
      return;
    }

    const reason = weightReason.trim();
    if (reason.length < 5) {
      setError(
        'Provide an audit reason (at least 5 characters) before saving weights.'
      );
      return;
    }

    setSavingWeights(true);
    try {
      const res = await adminApi.updateRankingWeights({ ...weights, reason });
      setWeights(res.weights);
      setWeightReason('');
      setSuccess('Saved 6-factor MESSURGE Score weights.');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to update ranking weights.'
      );
    } finally {
      setSavingWeights(false);
    }
  }

  async function handleRecalculateScores() {
    setRecalculating(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await adminApi.recalculateRanking();
      setSuccess(
        `Recalculated MESSURGE Scores across ${formatNumber(res.updatedCount)} profiles.`
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to trigger score recalculation.'
      );
    } finally {
      setRecalculating(false);
    }
  }

  async function handleSaveRule(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRule) return;
    setSavingRule(true);
    setError(null);
    setSuccess(null);

    try {
      await adminApi.upsertRewardRule(editingRule);
      setSuccess(`Saved reward rule "${editingRule.key}".`);
      setEditingRule(null);
      await loadRules();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to save reward rule.'
      );
    } finally {
      setSavingRule(false);
    }
  }

  async function handleEvaluateReferral(referralId: string) {
    setEvaluatingId(referralId);
    setError(null);
    setSuccess(null);
    try {
      const res = await adminApi.evaluateReferral(referralId);
      setSuccess(
        `Referral evaluated → ${res.status}${res.rewarded ? ' (points credited)' : ''}: ${res.note}`
      );
      await loadReferrals();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to evaluate referral.'
      );
    } finally {
      setEvaluatingId(null);
    }
  }

  function openSettingModal(item: SystemSettingItem) {
    setEditingSetting(item);
    setSettingJsonText(JSON.stringify(item.value, null, 2));
    setSettingDescription(item.description ?? '');
    setSettingReason('');
    setSettingModalError(null);
  }

  async function handleSaveSetting(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSetting) return;
    setSettingModalError(null);

    let parsedValue: unknown;
    try {
      parsedValue = JSON.parse(settingJsonText);
    } catch {
      setSettingModalError(
        'Value must be valid JSON (e.g. a number, quoted string, boolean, or JSON object).'
      );
      return;
    }

    const reason = settingReason.trim();
    if (reason.length < 5) {
      setSettingModalError('Audit reason must be at least 5 characters.');
      return;
    }

    setSavingSetting(true);
    setError(null);
    setSuccess(null);
    try {
      await adminApi.upsertSetting({
        key: editingSetting.key,
        value: parsedValue,
        description: settingDescription.trim() || undefined,
        reason,
      });
      setSuccess(`Updated system setting "${editingSetting.key}".`);
      setEditingSetting(null);
      await loadSettings();
    } catch (err) {
      setSettingModalError(
        err instanceof ApiError ? err.message : 'Failed to update setting.'
      );
    } finally {
      setSavingSetting(false);
    }
  }

  const subTabs: Array<{ id: SubTab; label: string; icon: typeof Sliders }> = [
    { id: 'ranking', label: 'Ranking Weights', icon: Calculator },
    { id: 'rewards', label: 'Reward Rules', icon: Coins },
    { id: 'referrals', label: 'Referrals', icon: Gift },
    { id: 'system', label: 'System Settings', icon: Sliders },
    { id: 'audit', label: 'Audit Logs', icon: ScrollText },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-white">
          System Configuration &amp; Audit
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Super Admin controls for MESSURGE Score weights, points rules,
          referrals, UPI payment config, and immutable audit logs
        </p>
      </div>

      <div className="card p-2">
        <div className="flex flex-wrap gap-1.5">
          {subTabs.map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSubTab(tab.id);
                  setSuccess(null);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-300 hover:bg-surface-800 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {subTab === 'ranking' && (
        <div className="card overflow-hidden">
          <div className="card-header">
            <div>
              <h3 className="text-sm font-semibold text-white">
                MESSURGE Score (0–100) 6-Factor Weights
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                All six factor weights must sum to exactly 100
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary text-xs"
              disabled={recalculating}
              onClick={() => void handleRecalculateScores()}
            >
              {recalculating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-brand-400" />
              )}
              {recalculating ? 'Recalculating...' : 'Recalculate All Scores'}
            </button>
          </div>

          {loadingWeights || !weights ? (
            <LoadingBlock label="Loading ranking weights..." />
          ) : (
            <form className="p-5 space-y-5" onSubmit={handleSaveWeights}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {WEIGHT_FIELDS.map((field) => (
                  <div
                    key={field.key}
                    className="rounded-lg border border-slate-800 bg-surface-950/60 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`weight-${field.key}`}
                        className="text-sm font-medium text-white"
                      >
                        {field.label}
                      </label>
                      <input
                        id={`weight-${field.key}`}
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        className="input w-24 text-right font-mono"
                        value={weights[field.key]}
                        onChange={(e) =>
                          setWeights((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  [field.key]: Number(e.target.value) || 0,
                                }
                              : prev
                          )
                        }
                        disabled={savingWeights}
                      />
                    </div>
                    <p className="mt-1.5 text-xs text-slate-400">
                      {field.hint}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-surface-950/70 px-4 py-3 text-sm">
                <span className="text-slate-300">Total Weight Sum</span>
                <span
                  className={`font-mono font-bold ${
                    weightSumValid ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {weightSum} / 100
                </span>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label className="label" htmlFor="weight-reason">
                    Audit Reason (min 5 characters)
                  </label>
                  <input
                    id="weight-reason"
                    type="text"
                    className="input"
                    placeholder="e.g. Increased genuineVisits weight for Discover freshness"
                    value={weightReason}
                    onChange={(e) => setWeightReason(e.target.value)}
                    disabled={savingWeights}
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="btn-primary shrink-0"
                  disabled={savingWeights || !weightSumValid}
                >
                  {savingWeights ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Save Weights
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {subTab === 'rewards' && (
        <div className="card overflow-hidden">
          <div className="card-header">
            <h3 className="text-sm font-semibold text-white">
              Points Reward Rules
            </h3>
            <button
              type="button"
              className="btn-secondary text-xs"
              disabled={loadingRules}
              onClick={() => void loadRules()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingRules ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>

          {loadingRules ? (
            <LoadingBlock label="Loading reward rules..." />
          ) : rules.length === 0 ? (
            <EmptyState title="No reward rules configured" />
          ) : (
            <div className="table-shell">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Rule Key &amp; Name</th>
                    <th>Points</th>
                    <th>Daily Cap</th>
                    <th>Cooldown</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((r) => (
                    <tr key={r.key}>
                      <td>
                        <div className="font-mono text-xs font-semibold text-brand-400">
                          {r.key}
                        </div>
                        <div className="font-medium text-white">{r.name}</div>
                        {r.description && (
                          <div className="mt-0.5 max-w-md text-xs text-slate-400">
                            {r.description}
                          </div>
                        )}
                      </td>
                      <td className="font-mono font-semibold text-emerald-300">
                        +{formatNumber(r.pointsAmount)}
                      </td>
                      <td className="font-mono text-xs text-slate-300">
                        {formatNumber(r.dailyCap)} / day
                      </td>
                      <td className="font-mono text-xs text-slate-300">
                        {r.cooldownSeconds}s
                      </td>
                      <td>
                        <StatusBadge value={r.isActive ? 'ACTIVE' : 'PAUSED'} />
                      </td>
                      <td className="text-right">
                        <button
                          type="button"
                          className="btn-secondary px-2.5 py-1.5 text-xs"
                          onClick={() => setEditingRule({ ...r })}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'referrals' && (
        <div className="space-y-4">
          <div className="card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {REFERRAL_FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => {
                    setRefStatus(f.value);
                    setRefPage(1);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    refStatus === f.value
                      ? 'bg-brand-600 text-white'
                      : 'bg-surface-950 text-slate-300 border border-slate-800 hover:bg-surface-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn-secondary text-xs"
              disabled={loadingRefs}
              onClick={() => void loadReferrals()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingRefs ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>

          <div className="card overflow-hidden">
            {loadingRefs ? (
              <LoadingBlock label="Loading referrals..." />
            ) : referrals.length === 0 ? (
              <EmptyState title="No referrals match this status" />
            ) : (
              <>
                <div className="table-shell">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Referrer</th>
                        <th>Referred User</th>
                        <th>Status</th>
                        <th>Note</th>
                        <th>Created / Rewarded</th>
                        <th className="text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {referrals.map((item) => {
                        const busy = evaluatingId === item.id;
                        const canEval =
                          item.status === 'PENDING' ||
                          item.status === 'QUALIFIED';
                        return (
                          <tr key={item.id}>
                            <td>
                              <div className="font-medium text-white">
                                {item.referrer.displayName}
                              </div>
                              <div className="text-xs text-slate-400">
                                {item.referrer.email}
                              </div>
                            </td>
                            <td>
                              <div className="font-medium text-white">
                                {item.referred.displayName}
                              </div>
                              <div className="text-xs text-slate-400">
                                {item.referred.email}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                Email:{' '}
                                {item.referred.emailVerified
                                  ? 'Verified'
                                  : 'Unverified'}
                              </div>
                            </td>
                            <td>
                              <StatusBadge value={item.status} />
                            </td>
                            <td className="max-w-[220px] text-xs text-slate-400">
                              {item.qualificationNote || '—'}
                            </td>
                            <td className="whitespace-nowrap text-xs text-slate-400">
                              <div>{formatDate(item.createdAt)}</div>
                              {item.rewardedAt && (
                                <div className="text-[11px] text-emerald-400">
                                  Paid {formatDate(item.rewardedAt)}
                                </div>
                              )}
                            </td>
                            <td className="text-right whitespace-nowrap">
                              {canEval ? (
                                <button
                                  type="button"
                                  className="btn-primary px-2.5 py-1.5 text-xs"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleEvaluateReferral(item.id)
                                  }
                                >
                                  {busy && (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  )}
                                  Evaluate
                                </button>
                              ) : (
                                <span className="text-xs text-slate-500">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <PaginationBar
                  pagination={refPagination}
                  onPageChange={setRefPage}
                />
              </>
            )}
          </div>
        </div>
      )}

      {subTab === 'system' && (
        <div className="card overflow-hidden">
          <div className="card-header">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Runtime System Settings
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Edit manual UPI payee details, user caps, and feature thresholds
                live
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary text-xs"
              disabled={loadingSettings}
              onClick={() => void loadSettings()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingSettings ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>

          {loadingSettings ? (
            <LoadingBlock label="Loading system settings..." />
          ) : settings.length === 0 ? (
            <EmptyState title="No system settings found" />
          ) : (
            <div className="divide-y divide-slate-800/70">
              {settings.map((s) => (
                <div
                  key={s.key}
                  className="p-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-brand-400">
                        {s.key}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        Updated {formatDate(s.updatedAt)}
                      </span>
                    </div>
                    {s.description && (
                      <p className="mt-1 text-xs text-slate-400">
                        {s.description}
                      </p>
                    )}
                    <pre className="mt-2.5 overflow-x-auto rounded-lg border border-slate-800 bg-surface-950 p-3 font-mono text-xs text-slate-200">
                      {JSON.stringify(s.value, null, 2)}
                    </pre>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
                    onClick={() => openSettingModal(s)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit JSON
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'audit' && (
        <div className="card overflow-hidden">
          <div className="card-header">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Immutable Admin Audit Trail
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Append-only PostgreSQL log of every privileged admin mutation
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary text-xs"
              disabled={loadingAudit}
              onClick={() => void loadAuditLogs()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingAudit ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>

          {loadingAudit ? (
            <LoadingBlock label="Loading audit trail..." />
          ) : auditLogs.length === 0 ? (
            <EmptyState title="No audit log entries recorded yet" />
          ) : (
            <>
              <div className="table-shell">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Actor</th>
                      <th>Action &amp; Target</th>
                      <th>Reason &amp; Metadata</th>
                      <th>IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="whitespace-nowrap text-xs text-slate-300">
                          {formatDate(log.createdAt)}
                        </td>
                        <td>
                          <div className="text-xs font-medium text-white">
                            {log.actor?.displayName ?? 'System'}
                          </div>
                          {log.actor?.email && (
                            <div className="text-[11px] text-slate-400">
                              {log.actor.email}
                            </div>
                          )}
                          <div className="mt-1">
                            <StatusBadge value={log.actorRole} />
                          </div>
                        </td>
                        <td>
                          <div className="font-mono text-xs font-semibold text-brand-400">
                            {log.action}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                            {log.targetType}: {log.targetId}
                          </div>
                        </td>
                        <td className="max-w-sm">
                          {log.reason && (
                            <div className="text-xs text-slate-200">
                              {log.reason}
                            </div>
                          )}
                          {log.metadata !== null &&
                            log.metadata !== undefined && (
                              <details className="mt-1">
                                <summary className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200">
                                  View metadata
                                </summary>
                                <pre className="mt-1 max-h-36 overflow-auto rounded bg-surface-950 p-2 font-mono text-[11px] text-slate-300">
                                  {JSON.stringify(log.metadata, null, 2)}
                                </pre>
                              </details>
                            )}
                        </td>
                        <td className="whitespace-nowrap font-mono text-xs text-slate-400">
                          {log.ipAddress || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                pagination={auditPagination}
                onPageChange={setAuditPage}
              />
            </>
          )}
        </div>
      )}

      {editingRule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-md overflow-hidden">
            <div className="card-header">
              <h3 className="text-base font-semibold text-white">
                Edit Reward Rule — {editingRule.key}
              </h3>
              <button
                type="button"
                onClick={() => !savingRule && setEditingRule(null)}
                className="text-slate-400 hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form className="space-y-4 p-5" onSubmit={handleSaveRule}>
              <div>
                <label className="label" htmlFor="rule-name">
                  Display Name
                </label>
                <input
                  id="rule-name"
                  type="text"
                  className="input"
                  value={editingRule.name}
                  onChange={(e) =>
                    setEditingRule((prev) =>
                      prev ? { ...prev, name: e.target.value } : prev
                    )
                  }
                  disabled={savingRule}
                  required
                />
              </div>

              <div>
                <label className="label" htmlFor="rule-desc">
                  Description
                </label>
                <textarea
                  id="rule-desc"
                  rows={2}
                  className="input resize-none"
                  value={editingRule.description ?? ''}
                  onChange={(e) =>
                    setEditingRule((prev) =>
                      prev
                        ? { ...prev, description: e.target.value || null }
                        : prev
                    )
                  }
                  disabled={savingRule}
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="label" htmlFor="rule-points">
                    Points
                  </label>
                  <input
                    id="rule-points"
                    type="number"
                    min={0}
                    step={1}
                    className="input font-mono"
                    value={editingRule.pointsAmount}
                    onChange={(e) =>
                      setEditingRule((prev) =>
                        prev
                          ? { ...prev, pointsAmount: Number(e.target.value) || 0 }
                          : prev
                      )
                    }
                    disabled={savingRule}
                    required
                  />
                </div>
                <div>
                  <label className="label" htmlFor="rule-cap">
                    Daily Cap
                  </label>
                  <input
                    id="rule-cap"
                    type="number"
                    min={0}
                    step={1}
                    className="input font-mono"
                    value={editingRule.dailyCap}
                    onChange={(e) =>
                      setEditingRule((prev) =>
                        prev
                          ? { ...prev, dailyCap: Number(e.target.value) || 0 }
                          : prev
                      )
                    }
                    disabled={savingRule}
                    required
                  />
                </div>
                <div>
                  <label className="label" htmlFor="rule-cooldown">
                    Cooldown (s)
                  </label>
                  <input
                    id="rule-cooldown"
                    type="number"
                    min={0}
                    step={1}
                    className="input font-mono"
                    value={editingRule.cooldownSeconds}
                    onChange={(e) =>
                      setEditingRule((prev) =>
                        prev
                          ? {
                              ...prev,
                              cooldownSeconds: Number(e.target.value) || 0,
                            }
                          : prev
                      )
                    }
                    disabled={savingRule}
                    required
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-700 bg-surface-950 text-brand-500 focus:ring-brand-500"
                  checked={editingRule.isActive}
                  onChange={(e) =>
                    setEditingRule((prev) =>
                      prev ? { ...prev, isActive: e.target.checked } : prev
                    )
                  }
                  disabled={savingRule}
                />
                <span>Rule active</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setEditingRule(null)}
                  disabled={savingRule}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={savingRule}
                >
                  {savingRule && <Loader2 className="h-4 w-4 animate-spin" />}
                  Save Rule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingSetting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="card w-full max-w-lg overflow-hidden">
            <div className="card-header">
              <h3 className="text-base font-semibold text-white">
                Edit Setting — {editingSetting.key}
              </h3>
              <button
                type="button"
                onClick={() => !savingSetting && setEditingSetting(null)}
                className="text-slate-400 hover:text-white"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form className="space-y-4 p-5" onSubmit={handleSaveSetting}>
              <ErrorBanner
                message={settingModalError}
                onDismiss={() => setSettingModalError(null)}
              />

              <div>
                <label className="label" htmlFor="setting-json">
                  JSON Value
                </label>
                <textarea
                  id="setting-json"
                  rows={8}
                  className="input font-mono text-xs"
                  value={settingJsonText}
                  onChange={(e) => setSettingJsonText(e.target.value)}
                  disabled={savingSetting}
                  required
                />
              </div>

              <div>
                <label className="label" htmlFor="setting-desc">
                  Description
                </label>
                <input
                  id="setting-desc"
                  type="text"
                  className="input"
                  value={settingDescription}
                  onChange={(e) => setSettingDescription(e.target.value)}
                  disabled={savingSetting}
                />
              </div>

              <div>
                <label className="label" htmlFor="setting-reason">
                  Audit Reason (min 5 characters)
                </label>
                <input
                  id="setting-reason"
                  type="text"
                  className="input"
                  placeholder="e.g. Configured production UPI ID for manual checkout"
                  value={settingReason}
                  onChange={(e) => setSettingReason(e.target.value)}
                  disabled={savingSetting}
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setEditingSetting(null)}
                  disabled={savingSetting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={savingSetting}
                >
                  {savingSetting && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Save Setting
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
