import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminTab, AuthUser, UserRole } from '../lib/api';
import { commandApi, type CommandCenterData, type DailyPoint } from '../lib/commandApi';
import { FullOverviewModal } from '../components/FullOverviewModal';

type ChartMetric = 'revenueInr' | 'users' | 'follows' | 'gifts';

export interface DashboardPageProps {
  onNavigate?: (tab: AdminTab) => void;
  onSelectTab?: (tab: AdminTab) => void;
  onTabChange?: (tab: AdminTab) => void;
  viewerRole?: UserRole;
  user?: AuthUser;
  [key: string]: unknown;
}

const METRIC_META: Record<
  ChartMetric,
  { label: string; unitPrefix: string; color: string; glow: string }
> = {
  revenueInr: {
    label: 'Earnings (₹)',
    unitPrefix: '₹',
    color: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.45)',
  },
  users: {
    label: 'Users',
    unitPrefix: '',
    color: '#22d3ee',
    glow: 'rgba(34, 211, 238, 0.45)',
  },
  follows: {
    label: 'Follows',
    unitPrefix: '',
    color: '#34d399',
    glow: 'rgba(52, 211, 153, 0.45)',
  },
  gifts: {
    label: '@messco.co Gifts',
    unitPrefix: '',
    color: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.45)',
  },
};

function formatRelative(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

function buildSmoothPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = (p0.x + p1.x) / 2;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }
  return d;
}

function LiquidChart({
  series,
  metric,
}: {
  series: DailyPoint[];
  metric: ChartMetric;
}) {
  const [activeIdx, setActiveIdx] = useState<number>(Math.max(0, series.length - 1));
  const meta = METRIC_META[metric];

  const width = 640;
  const height = 220;
  const padX = 28;
  const padTop = 24;
  const padBottom = 34;

  const values = series.map((d) => d[metric]);
  const maxVal = Math.max(1, ...values);
  const total7d = values.reduce((a, b) => a + b, 0);

  const coords = useMemo(() => {
    const usableW = width - padX * 2;
    const usableH = height - padTop - padBottom;
    return series.map((d, idx) => {
      const x =
        series.length <= 1 ? width / 2 : padX + (idx / (series.length - 1)) * usableW;
      const ratio = d[metric] / maxVal;
      const y = padTop + usableH - ratio * usableH;
      return { x, y, item: d, value: d[metric] };
    });
  }, [series, metric, maxVal]);

  const linePath = buildSmoothPath(coords);
  const baselineY = height - padBottom;
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x} ${baselineY} L ${coords[0].x} ${baselineY} Z`
      : '';

  const activePoint = coords[Math.min(activeIdx, coords.length - 1)];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-sky-200/70">
            7-Day {meta.label}
          </p>
          <p className="text-2xl font-bold text-white tracking-tight mt-0.5">
            {meta.unitPrefix}
            {total7d.toLocaleString('en-IN')}
          </p>
        </div>
        {activePoint && (
          <div className="glass-pill rounded-xl px-3 py-1.5 text-right">
            <p className="text-[10px] uppercase tracking-wider text-slate-400">
              {activePoint.item.label}
            </p>
            <p className="text-sm font-bold" style={{ color: meta.color }}>
              {meta.unitPrefix}
              {activePoint.value.toLocaleString('en-IN')}
            </p>
          </div>
        )}
      </div>

      <div className="relative rounded-2xl bg-[#040915]/55 border border-sky-200/10 p-2 overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-52 select-none"
          role="img"
          aria-label={`7-day ${meta.label} chart`}
        >
          <defs>
            <linearGradient id={`liqFill-${metric}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={meta.color} stopOpacity="0.42" />
              <stop offset="65%" stopColor={meta.color} stopOpacity="0.09" />
              <stop offset="100%" stopColor={meta.color} stopOpacity="0.0" />
            </linearGradient>
            <filter id="liqGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle frosted horizontal guide lines */}
          {[0.25, 0.5, 0.75, 1].map((step) => {
            const gy = padTop + (height - padTop - padBottom) * step;
            return (
              <line
                key={step}
                x1={padX}
                x2={width - padX}
                y1={gy}
                y2={gy}
                stroke="rgba(186, 230, 253, 0.08)"
                strokeDasharray="4 6"
              />
            );
          })}

          {/* Liquid area fill */}
          {areaPath && <path d={areaPath} fill={`url(#liqFill-${metric})`} />}

          {/* Glowing liquid wave stroke */}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke={meta.color}
              strokeWidth="3"
              strokeLinecap="round"
              filter="url(#liqGlow)"
            />
          )}

          {/* Interactive water-droplet nodes */}
          {coords.map((pt, idx) => {
            const isSelected = idx === activeIdx;
            return (
              <g
                key={pt.item.date}
                className="cursor-pointer"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => setActiveIdx(idx)}
              >
                {isSelected && (
                  <line
                    x1={pt.x}
                    x2={pt.x}
                    y1={pt.y}
                    y2={baselineY}
                    stroke={meta.color}
                    strokeOpacity="0.35"
                    strokeDasharray="3 4"
                  />
                )}
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 10 : 5}
                  fill={meta.color}
                  fillOpacity={isSelected ? 0.22 : 0.14}
                />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 5 : 3.2}
                  fill="#030712"
                  stroke={meta.color}
                  strokeWidth={isSelected ? 2.8 : 2}
                />
                <text
                  x={pt.x}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fill={isSelected ? '#e0f2fe' : '#64748b'}
                  fontWeight={isSelected ? '600' : '400'}
                >
                  {pt.item.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function kindStyle(kind: CommandCenterData['activityFeed'][number]['kind']) {
  switch (kind) {
    case 'PAYMENT':
      return 'bg-emerald-400/15 text-emerald-200 border-emerald-400/30';
    case 'GIFT':
      return 'bg-amber-400/15 text-amber-200 border-amber-400/30';
    case 'FOLLOW':
      return 'bg-sky-400/15 text-sky-200 border-sky-400/30';
    case 'TRANSFER':
      return 'bg-cyan-400/15 text-cyan-200 border-cyan-400/30';
    case 'FLAG':
      return 'bg-rose-400/15 text-rose-200 border-rose-400/30';
    default:
      return 'bg-indigo-400/15 text-indigo-200 border-indigo-400/30';
  }
}

function paymentStatusBadge(status: string) {
  if (status === 'PAID') return 'bg-emerald-400/15 text-emerald-200 border border-emerald-400/30';
  if (status === 'AWAITING_VERIFICATION')
    return 'bg-amber-400/15 text-amber-200 border border-amber-400/30';
  if (status === 'REJECTED') return 'bg-rose-400/15 text-rose-200 border border-rose-400/30';
  return 'bg-white/10 text-slate-300 border border-white/15';
}

export function DashboardPage(props: DashboardPageProps) {
  const jump = props.onNavigate || props.onSelectTab || props.onTabChange;

  const [data, setData] = useState<CommandCenterData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metric, setMetric] = useState<ChartMetric>('revenueInr');
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fullOverviewOpen, setFullOverviewOpen] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await commandApi.getCommandCenter();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load command grid');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(false);
    const id = window.setInterval(() => load(true), 30000);
    return () => window.clearInterval(id);
  }, [load]);

  async function handleQuickVerify(igId: string, username: string) {
    setVerifyingId(igId);
    setNotice(null);
    try {
      await commandApi.verifyInstagram(igId);
      setNotice(`Verified & opted-in @${username} into the live Earn feed.`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setVerifyingId(null);
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="glass-tile h-32 animate-pulse p-5" />
          ))}
        </div>
        <div className="glass-tile h-72 animate-pulse" />
      </div>
    );
  }

  const k = data?.kpis;

  return (
    <div className="space-y-5">
      {/* Liquid Glass Command Header */}
      <section className="glass-tile p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-[0.2em] bg-cyan-400/15 text-cyan-200 border border-cyan-300/30">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 animate-pulse" />
              MESSCO Live Grid
            </span>
            {data?.generatedAt && (
              <span className="text-[11px] text-slate-400">
                Synced {formatRelative(data.generatedAt)}
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            MESSURGE Command Center
          </h1>
          <p className="text-xs text-slate-300/80">
            Real-time users, UPI revenue, Follow-to-Earn velocity, and 1-click verification controls.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setFullOverviewOpen(true)}
            disabled={!data}
            className="btn text-xs py-1.5 px-4 font-bold text-slate-950 bg-gradient-to-r from-cyan-300 via-sky-400 to-emerald-300 shadow-lg shadow-cyan-400/30 hover:brightness-110"
          >
            ⚡ Full Overview
          </button>
          {jump && (
            <>
              <button onClick={() => jump('payments')} className="btn-secondary text-xs py-1.5 px-3">
                UPI Queue ({k?.pendingPaymentsCount ?? 0})
              </button>
              <button onClick={() => jump('users')} className="btn-secondary text-xs py-1.5 px-3">
                Users
              </button>
              <button onClick={() => jump('packages')} className="btn-secondary text-xs py-1.5 px-3">
                Packages
              </button>
            </>
          )}
          <button
            onClick={() => load(true)}
            disabled={refreshing}
            className="btn-primary text-xs py-1.5 px-3.5"
          >
            {refreshing ? 'Syncing...' : 'Refresh Live'}
          </button>
        </div>
      </section>

      {error && (
        <div className="glass-panel border-rose-400/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {notice && (
        <div className="glass-panel border-emerald-400/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          {notice}
        </div>
      )}

      {/* Primary 4-Tile Bento KPI Row */}
      {k && (
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* 1. UPI Earnings */}
          <div className="glass-tile p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-200/80">
                UPI Earnings
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-400/15 text-emerald-200 border border-emerald-400/30">
                {k.paidOrdersCount} PAID
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold text-white tracking-tight">
                ₹{k.totalRevenueInr.toLocaleString('en-IN')}
              </span>
              <span className="text-xs text-emerald-300 font-medium">
                +₹{k.revenue7dInr.toLocaleString('en-IN')} (7d)
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-300/80 pt-2 border-t border-white/10">
              <span>Pending review</span>
              <span className="text-amber-300 font-semibold">
                ₹{k.pendingRevenueInr.toLocaleString('en-IN')} ({k.pendingPaymentsCount})
              </span>
            </div>
          </div>

          {/* 2. Users & Active Sessions */}
          <div className="glass-tile p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-200/80">
                Total Users
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-400/15 text-cyan-200 border border-cyan-400/30">
                {k.activeSessions} LIVE
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold text-white tracking-tight">
                {k.totalUsers.toLocaleString('en-IN')}
              </span>
              <span className="text-xs text-cyan-300 font-medium">
                +{k.newUsersToday} today
              </span>
            </div>
            <div className="space-y-1 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between text-[11px] text-slate-300/80">
                <span>Avg Trust Score</span>
                <span className="text-white font-semibold">{k.avgTrustScore} / 100</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300"
                  style={{ width: `${Math.min(100, k.avgTrustScore)}%` }}
                />
              </div>
            </div>
          </div>

          {/* 3. Follow-to-Earn & @messco.co Gifts */}
          <div className="glass-tile p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-200/80">
                Follow Engine
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400/15 text-amber-200 border border-amber-400/30">
                {k.mysteryGiftsClaimed} GIFTS
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold text-white tracking-tight">
                {k.completedFollows.toLocaleString('en-IN')}
              </span>
              <span className="text-xs text-slate-300">verified follows</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-300/80 pt-2 border-t border-white/10">
              <span>@messco.co gifts: {k.mysteryGiftCoins} pts</span>
              <span className={k.flaggedFollows > 0 ? 'text-rose-300 font-semibold' : 'text-emerald-300'}>
                {k.flaggedFollows} flagged
              </span>
            </div>
          </div>

          {/* 4. Coin Economy & Boosts */}
          <div className="glass-tile p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-200/80">
                Boosts &amp; Coins
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-400/20 text-indigo-200 border border-indigo-400/30">
                {k.activeCampaigns} ACTIVE
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold text-white tracking-tight">
                {k.coinsCirculation.toLocaleString('en-IN')}
              </span>
              <span className="text-xs text-sky-300 font-medium">coins live</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-300/80 pt-2 border-t border-white/10">
              <span>IG Verified: {k.verifiedIgCount}</span>
              <span>{k.totalImpressions.toLocaleString('en-IN')} views</span>
            </div>
          </div>
        </section>
      )}

      {/* Middle Bento Row: 7-Day Interactive Liquid Chart + 1-Click Action Dock */}
      {data && (
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Interactive Liquid Wave Chart */}
          <div className="glass-tile p-5 xl:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">Growth &amp; Revenue Wave</h2>
                <p className="text-[11px] text-slate-400">
                  Tap or hover any droplet to inspect daily IST metrics
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 glass-subcard p-1">
                {(Object.keys(METRIC_META) as ChartMetric[]).map((m) => {
                  const active = metric === m;
                  return (
                    <button
                      key={m}
                      onClick={() => setMetric(m)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                        active
                          ? 'bg-sky-400/25 text-white border border-sky-300/40 shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {METRIC_META[m].label}
                    </button>
                  );
                })}
              </div>
            </div>

            <LiquidChart series={data.dailySeries} metric={metric} />
          </div>

          {/* 1-Click Verification & Action Dock */}
          <div className="glass-tile p-5 xl:col-span-4 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-white">1-Click IG Verify</h2>
                  <p className="text-[11px] text-slate-400">
                    Unlock profiles straight into the Earn feed
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-400/15 text-sky-200 border border-sky-400/30">
                  {data.kpis.unverifiedIgCount} waiting
                </span>
              </div>

              {data.pendingVerifications.length === 0 ? (
                <div className="glass-subcard p-4 text-center text-xs text-emerald-200/90">
                  All linked Instagram profiles are verified and opted-in.
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {data.pendingVerifications.map((ig) => (
                    <div
                      key={ig.id}
                      className="glass-subcard p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">@{ig.username}</p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {ig.ownerName} &bull; {ig.category}
                        </p>
                      </div>
                      <button
                        onClick={() => handleQuickVerify(ig.id, ig.username)}
                        disabled={verifyingId === ig.id}
                        className="shrink-0 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-sky-400 to-cyan-300 text-slate-950 font-bold text-[11px] disabled:opacity-50"
                      >
                        {verifyingId === ig.id ? '...' : 'Verify'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="glass-subcard p-3.5 flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">
                  Support &amp; Disputes
                </p>
                <p className="text-sm font-bold text-white">
                  {data.kpis.openSupportTickets} open tickets
                </p>
              </div>
              {jump && (
                <button
                  onClick={() => jump('support')}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  Open Desk
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Bottom 3-Column Bento Row: Activity Stream, Recent UPI Orders, Top Creators */}
      {data && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* 1. Live Activity Stream */}
          <div className="glass-tile p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Live Activity</h2>
              <span className="text-[10px] uppercase tracking-widest text-cyan-300">Stream</span>
            </div>

            {data.activityFeed.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No activity recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {data.activityFeed.map((ev) => (
                  <div key={ev.id} className="glass-subcard p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-bold border ${kindStyle(ev.kind)}`}
                      >
                        {ev.badge}
                      </span>
                      <span className="text-[10px] text-slate-400">{formatRelative(ev.at)}</span>
                    </div>
                    <p className="text-xs font-medium text-white leading-snug">{ev.title}</p>
                    <p className="text-[11px] text-slate-400 truncate">{ev.subtitle}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. Recent UPI Orders */}
          <div className="glass-tile p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Recent UPI Orders</h2>
              {jump && (
                <button
                  onClick={() => jump('payments')}
                  className="text-[11px] text-sky-300 hover:text-white"
                >
                  View all &rarr;
                </button>
              )}
            </div>

            {data.recentPayments.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No UPI orders yet.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {data.recentPayments.map((p) => (
                  <div key={p.id} className="glass-subcard p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">
                        ₹{p.amountInr.toLocaleString('en-IN')}{' '}
                        <span className="font-normal text-slate-400">&bull; {p.orderCode}</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${paymentStatusBadge(p.status)}`}
                      >
                        {p.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 gap-2">
                      <span className="truncate">{p.userName}</span>
                      <span className="shrink-0 font-mono text-[10px] text-sky-200/80">
                        {p.utrReference ? `UTR ${p.utrReference.slice(-6)}` : formatRelative(p.createdAt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Top Creators & Trust Leaderboard */}
          <div className="glass-tile p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Top Users &amp; Trust</h2>
              {jump && (
                <button
                  onClick={() => jump('users')}
                  className="text-[11px] text-sky-300 hover:text-white"
                >
                  Manage &rarr;
                </button>
              )}
            </div>

            {data.topUsers.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No users registered yet.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {data.topUsers.map((u, idx) => (
                  <div key={u.id} className="glass-subcard p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          <span className="text-sky-300 mr-1.5">#{idx + 1}</span>
                          {u.displayName}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">{u.email}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-bold text-cyan-200">{u.balance} pts</p>
                        <p className="text-[10px] text-slate-400">{u.completedFollows} follows</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-300"
                          style={{ width: `${Math.min(100, u.trustScore)}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-slate-300 font-semibold w-10 text-right">
                        {u.trustScore}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
      {data && (
        <FullOverviewModal
          open={fullOverviewOpen}
          onClose={() => setFullOverviewOpen(false)}
          data={data}
          refreshing={refreshing}
          onRefresh={() => load(true)}
          onQuickVerify={handleQuickVerify}
          verifyingId={verifyingId}
          onJump={jump}
        />
      )}
    </div>
  );
}

export default DashboardPage;
