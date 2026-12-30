import { useEffect, useMemo, useState } from 'react';
import type { AdminTab } from '../lib/api';
import type { CommandCenterData, DailyPoint, FullOverviewUser } from '../lib/commandApi';

interface Props {
  open: boolean;
  onClose: () => void;
  data: CommandCenterData;
  refreshing: boolean;
  onRefresh: () => void;
  onQuickVerify: (igId: string, username: string) => void;
  verifyingId: string | null;
  onJump?: (tab: AdminTab) => void;
}

type UserFilter = 'ALL' | 'HIGH_TRUST' | 'LOW_TRUST' | 'HAS_IG' | 'ADMINS';

function formatRel(iso: string | null): string {
  if (!iso) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

function buildWave(pts: Array<{ x: number; y: number }>): string {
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

function computeTrend(values: number[]): { up: boolean; label: string } {
  if (values.length < 4) return { up: true, label: 'Live' };
  const prev = values.slice(0, 3).reduce((a, b) => a + b, 0);
  const recent = values.slice(-3).reduce((a, b) => a + b, 0);
  if (prev === 0 && recent === 0) return { up: true, label: '0%' };
  if (prev === 0) return { up: true, label: `+${recent}` };
  const pct = Math.round(((recent - prev) / prev) * 100);
  return { up: pct >= 0, label: `${pct >= 0 ? '+' : ''}${pct}%` };
}

function MiniLiquidChart({
  id,
  title,
  series,
  values,
  color,
  prefix = '',
  secondaryValues,
  secondaryColor,
  secondaryLabel,
}: {
  id: string;
  title: string;
  series: DailyPoint[];
  values: number[];
  color: string;
  prefix?: string;
  secondaryValues?: number[];
  secondaryColor?: string;
  secondaryLabel?: string;
}) {
  const [idx, setIdx] = useState(Math.max(0, series.length - 1));
  const width = 360;
  const height = 148;
  const padX = 18;
  const padTop = 18;
  const padBottom = 26;

  const total = values.reduce((a, b) => a + b, 0);
  const trend = computeTrend(values);
  const maxVal = Math.max(1, ...values, ...(secondaryValues || [0]));

  const coords = series.map((d, i) => {
    const x = series.length <= 1 ? width / 2 : padX + (i / (series.length - 1)) * (width - padX * 2);
    const y = padTop + (height - padTop - padBottom) * (1 - (values[i] || 0) / maxVal);
    return { x, y, label: d.label, val: values[i] || 0, sec: secondaryValues?.[i] ?? 0 };
  });

  const secCoords = secondaryValues
    ? series.map((_, i) => {
        const x =
          series.length <= 1 ? width / 2 : padX + (i / (series.length - 1)) * (width - padX * 2);
        const y = padTop + (height - padTop - padBottom) * (1 - (secondaryValues[i] || 0) / maxVal);
        return { x, y };
      })
    : [];

  const line = buildWave(coords);
  const baseY = height - padBottom;
  const area =
    coords.length > 0
      ? `${line} L ${coords[coords.length - 1].x} ${baseY} L ${coords[0].x} ${baseY} Z`
      : '';
  const secLine = secCoords.length > 0 ? buildWave(secCoords) : '';
  const active = coords[Math.min(idx, coords.length - 1)];

  return (
    <div className="glass-tile p-4 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] uppercase tracking-[0.18em] text-sky-200/70">{title}</p>
          <p className="text-xl font-bold text-white mt-0.5">
            {prefix}
            {total.toLocaleString('en-IN')}
          </p>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
            trend.up
              ? 'bg-emerald-400/15 text-emerald-200 border-emerald-400/35'
              : 'bg-rose-400/15 text-rose-200 border-rose-400/35'
          }`}
        >
          {trend.up ? '📈' : '📉'} {trend.label}
        </span>
      </div>

      <div className="rounded-xl bg-[#040915]/60 border border-sky-200/10 px-1.5 pt-1">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36 select-none">
          <defs>
            <linearGradient id={`ovFill-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.42" />
              <stop offset="100%" stopColor={color} stopOpacity="0.0" />
            </linearGradient>
          </defs>
          {area && <path d={area} fill={`url(#ovFill-${id})`} />}
          {secLine && secondaryColor && (
            <path
              d={secLine}
              fill="none"
              stroke={secondaryColor}
              strokeWidth="2"
              strokeDasharray="4 4"
              strokeLinecap="round"
            />
          )}
          {line && (
            <path d={line} fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" />
          )}
          {coords.map((pt, i) => {
            const sel = i === idx;
            return (
              <g
                key={pt.label}
                className="cursor-pointer"
                onMouseEnter={() => setIdx(i)}
                onClick={() => setIdx(i)}
              >
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={sel ? 7 : 3.5}
                  fill={color}
                  fillOpacity={sel ? 0.25 : 0.15}
                />
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={sel ? 3.8 : 2.3}
                  fill="#030712"
                  stroke={color}
                  strokeWidth="2"
                />
                <text
                  x={pt.x}
                  y={height - 7}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill={sel ? '#e0f2fe' : '#64748b'}
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {active && (
        <div className="flex items-center justify-between text-[11px] text-slate-300">
          <span>{active.label}</span>
          <span className="font-semibold" style={{ color }}>
            {prefix}
            {active.val.toLocaleString('en-IN')}
            {secondaryLabel ? ` • ${active.sec} ${secondaryLabel}` : ''}
          </span>
        </div>
      )}
    </div>
  );
}

function downloadUsersCsv(users: FullOverviewUser[]) {
  const headers = [
    'Name',
    'Email',
    'Role',
    'Status',
    'TrustScore',
    'InstagramHandles',
    'CoinBalance',
    'TotalEarned',
    'TotalSpent',
    'FollowsDone',
    'Campaigns',
    'JoinedAt',
  ];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = users.map((u) =>
    [
      u.displayName,
      u.email,
      u.role,
      u.status,
      u.trustScore,
      u.instagramHandles.map((h) => `@${h}`).join(' '),
      u.balance,
      u.totalEarned,
      u.totalSpent,
      u.completedFollows,
      u.campaignsCount,
      u.createdAt,
    ]
      .map(esc)
      .join(',')
  );
  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `messurge-full-overview-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function FullOverviewModal({
  open,
  onClose,
  data,
  refreshing,
  onRefresh,
  onQuickVerify,
  verifyingId,
  onJump,
}: Props) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<UserFilter>('ALL');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const usersList: FullOverviewUser[] = useMemo(() => {
    if (data.allUsers && data.allUsers.length > 0) return data.allUsers;
    return data.topUsers.map((u) => ({
      ...u,
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: true,
      totalSpent: 0,
      instagramHandles: [],
      campaignsCount: 0,
      lastLoginAt: null,
      createdAt: data.generatedAt,
    }));
  }, [data]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return usersList.filter((u) => {
      if (filter === 'HIGH_TRUST' && u.trustScore < 70) return false;
      if (filter === 'LOW_TRUST' && u.trustScore >= 40) return false;
      if (filter === 'HAS_IG' && u.instagramHandles.length === 0) return false;
      if (filter === 'ADMINS' && u.role === 'USER') return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.instagramHandles.some((h) => h.toLowerCase().includes(q.replace(/^@/, '')))
      );
    });
  }, [usersList, search, filter]);

  if (!open) return null;

  const k = data.kpis;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto"
      style={{
        background:
          'radial-gradient(ellipse 85% 55% at 15% 0%, rgba(56,189,248,0.22), transparent 60%), radial-gradient(ellipse 75% 50% at 85% 15%, rgba(99,102,241,0.18), transparent 60%), rgba(3,7,18,0.94)',
        backdropFilter: 'blur(28px) saturate(185%)',
        WebkitBackdropFilter: 'blur(28px) saturate(185%)',
      }}
    >
      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
        {/* Sticky Full-Overview Top Bar */}
        <header className="glass-panel sticky top-3 z-20 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-[0.2em] bg-cyan-400/20 text-cyan-200 border border-cyan-300/35">
              <span className="w-2 h-2 rounded-full bg-cyan-300 animate-pulse" />
              Full Overview
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white leading-tight">
                MESSURGE All-In-One Command Board
              </h2>
              <p className="text-[11px] text-slate-400">
                Users, charts 📉📈, UPI earnings, gifts &amp; live activity • Synced{' '}
                {formatRel(data.generatedAt)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => downloadUsersCsv(filteredUsers)}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              Export CSV ({filteredUsers.length})
            </button>
            <button
              onClick={onRefresh}
              disabled={refreshing}
              className="btn-secondary text-xs py-1.5 px-3"
            >
              {refreshing ? 'Syncing...' : 'Refresh'}
            </button>
            <button onClick={onClose} className="btn-primary text-xs py-1.5 px-3.5">
              Close Overview ✕
            </button>
          </div>
        </header>

        {/* 1. All-At-Once 6-Metric Executive Strip */}
        <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {[
            {
              label: 'Total Earnings',
              val: `₹${k.totalRevenueInr.toLocaleString('en-IN')}`,
              sub: `+₹${k.revenue7dInr.toLocaleString('en-IN')} (7d)`,
              tone: 'text-emerald-300',
            },
            {
              label: 'Pending UPI',
              val: `₹${k.pendingRevenueInr.toLocaleString('en-IN')}`,
              sub: `${k.pendingPaymentsCount} awaiting UTR`,
              tone: 'text-amber-300',
            },
            {
              label: 'Total Users',
              val: k.totalUsers.toLocaleString('en-IN'),
              sub: `+${k.newUsersToday} today • ${k.activeSessions} live`,
              tone: 'text-cyan-300',
            },
            {
              label: 'Verified Follows',
              val: k.completedFollows.toLocaleString('en-IN'),
              sub: `${k.flaggedFollows} fake flagged`,
              tone: 'text-sky-300',
            },
            {
              label: '@messco.co Gifts',
              val: k.mysteryGiftsClaimed.toLocaleString('en-IN'),
              sub: `${k.mysteryGiftCoins.toLocaleString('en-IN')} pts gifted`,
              tone: 'text-amber-200',
            },
            {
              label: 'Boosts & Coins',
              val: `${k.activeCampaigns} Active`,
              sub: `${k.coinsCirculation.toLocaleString('en-IN')} coins live`,
              tone: 'text-indigo-300',
            },
          ].map((tile) => (
            <div key={tile.label} className="glass-tile p-3.5 space-y-1">
              <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">{tile.label}</p>
              <p className="text-xl font-bold text-white tracking-tight">{tile.val}</p>
              <p className={`text-[11px] font-medium ${tile.tone}`}>{tile.sub}</p>
            </div>
          ))}
        </section>

        {/* 2. All 3 Charts Side-by-Side (Earnings, Users, Follows + Gifts) */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <MiniLiquidChart
            id="rev"
            title="7-Day UPI Earnings (₹)"
            series={data.dailySeries}
            values={data.dailySeries.map((d) => d.revenueInr)}
            color="#34d399"
            prefix="₹"
          />
          <MiniLiquidChart
            id="usr"
            title="7-Day New Users"
            series={data.dailySeries}
            values={data.dailySeries.map((d) => d.users)}
            color="#38bdf8"
          />
          <MiniLiquidChart
            id="flw"
            title="7-Day Follows & Gifts"
            series={data.dailySeries}
            values={data.dailySeries.map((d) => d.follows)}
            color="#22d3ee"
            secondaryValues={data.dailySeries.map((d) => d.gifts)}
            secondaryColor="#fbbf24"
            secondaryLabel="gifts"
          />
        </section>

        {/* 3. Full Users Directory & Detailed Info */}
        <section className="glass-tile p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white">
                All Users &amp; Full Information ({filteredUsers.length} / {usersList.length})
              </h3>
              <p className="text-[11px] text-slate-400">
                Inspect emails, linked Instagram handles, Trust Scores, wallet balances, and follows in one place
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, or @ig..."
                className="input w-full sm:w-56 py-1.5 text-xs"
              />
              <div className="flex flex-wrap gap-1 glass-subcard p-1">
                {(
                  [
                    ['ALL', 'All'],
                    ['HAS_IG', 'Linked IG'],
                    ['HIGH_TRUST', 'Trust ≥70'],
                    ['LOW_TRUST', 'Low Trust'],
                    ['ADMINS', 'Staff'],
                  ] as Array<[UserFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setFilter(key)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-semibold transition ${
                      filter === key
                        ? 'bg-sky-400/25 text-white border border-sky-300/40'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="table-shell max-h-96 overflow-y-auto rounded-xl border border-sky-200/10">
            <table className="data-table text-xs">
              <thead className="sticky top-0 z-10 backdrop-blur-md">
                <tr>
                  <th>User</th>
                  <th>Instagram</th>
                  <th>Trust Score</th>
                  <th>Wallet (Bal / Earned / Spent)</th>
                  <th>Activity</th>
                  <th>Status</th>
                  <th>Joined / Last Seen</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-6 text-slate-400">
                      No users match that filter.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <p className="font-semibold text-white">{u.displayName}</p>
                        <p className="text-[11px] text-slate-400">{u.email}</p>
                      </td>
                      <td>
                        {u.instagramHandles.length === 0 ? (
                          <span className="text-slate-500">Not linked</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {u.instagramHandles.map((h) => (
                              <a
                                key={h}
                                href={`https://instagram.com/${h}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2 py-0.5 rounded-md bg-sky-400/15 text-sky-200 border border-sky-400/25 text-[10px] hover:bg-sky-400/25"
                              >
                                @{h}
                              </a>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="min-w-[115px]">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                u.trustScore >= 70
                                  ? 'bg-emerald-400'
                                  : u.trustScore >= 40
                                  ? 'bg-sky-400'
                                  : 'bg-rose-400'
                              }`}
                              style={{ width: `${Math.min(100, u.trustScore)}%` }}
                            />
                          </div>
                          <span className="font-semibold text-white w-8 text-right">
                            {u.trustScore}
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className="font-bold text-cyan-200">{u.balance} pts</span>
                        <p className="text-[10px] text-slate-400">
                          +{u.totalEarned} / -{u.totalSpent}
                        </p>
                      </td>
                      <td>
                        <p className="text-white">{u.completedFollows} follows</p>
                        <p className="text-[10px] text-slate-400">{u.campaignsCount} boosts</p>
                      </td>
                      <td>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            u.role !== 'USER'
                              ? 'bg-indigo-400/20 text-indigo-200 border-indigo-400/35'
                              : u.status === 'ACTIVE'
                              ? 'bg-emerald-400/15 text-emerald-200 border-emerald-400/30'
                              : 'bg-rose-400/15 text-rose-200 border-rose-400/30'
                          }`}
                        >
                          {u.role !== 'USER' ? u.role : u.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-[11px] text-slate-400">
                        <p>{new Date(u.createdAt).toLocaleDateString('en-IN')}</p>
                        <p className="text-[10px] text-slate-500">Seen {formatRel(u.lastLoginAt)}</p>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* 4. Bottom 3-Panel Operations Deck: Earnings Ledger, 1-Click IG Verify, Live Activity */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-4 pb-6">
          {/* UPI Earnings Ledger */}
          <div className="glass-tile p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">UPI Earnings Ledger</h3>
              {onJump && (
                <button
                  onClick={() => {
                    onClose();
                    onJump('payments');
                  }}
                  className="text-[11px] text-sky-300 hover:text-white"
                >
                  Review UTRs &rarr;
                </button>
              )}
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {data.recentPayments.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-4">No UPI orders yet.</p>
              ) : (
                data.recentPayments.map((p) => (
                  <div key={p.id} className="glass-subcard p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white">
                        ₹{p.amountInr.toLocaleString('en-IN')}{' '}
                        <span className="font-normal text-slate-400">&bull; {p.orderCode}</span>
                      </p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {p.userName} {p.utrReference ? `• UTR ${p.utrReference}` : ''}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                        p.status === 'PAID'
                          ? 'bg-emerald-400/15 text-emerald-200 border-emerald-400/30'
                          : p.status === 'AWAITING_VERIFICATION'
                          ? 'bg-amber-400/15 text-amber-200 border-amber-400/30'
                          : 'bg-white/10 text-slate-300 border-white/15'
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* 1-Click IG Verify */}
          <div className="glass-tile p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Pending IG Verifications</h3>
              <span className="text-[10px] font-bold text-sky-300">
                {k.unverifiedIgCount} waiting
              </span>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {data.pendingVerifications.length === 0 ? (
                <p className="text-xs text-emerald-200/80 text-center py-4">
                  Every linked Instagram account is verified.
                </p>
              ) : (
                data.pendingVerifications.map((ig) => (
                  <div key={ig.id} className="glass-subcard p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">@{ig.username}</p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {ig.ownerName} &bull; {ig.category}
                      </p>
                    </div>
                    <button
                      onClick={() => onQuickVerify(ig.id, ig.username)}
                      disabled={verifyingId === ig.id}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-gradient-to-r from-sky-400 to-cyan-300 text-slate-950 font-bold text-[11px] disabled:opacity-50"
                    >
                      {verifyingId === ig.id ? '...' : 'Verify'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Live Activity Feed */}
          <div className="glass-tile p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Live Platform Activity</h3>
              <span className="text-[10px] uppercase tracking-widest text-cyan-300">Real-Time</span>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {data.activityFeed.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-4">No activity yet.</p>
              ) : (
                data.activityFeed.map((ev) => (
                  <div key={ev.id} className="glass-subcard p-2.5 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[9px] font-bold uppercase tracking-wider text-sky-300">
                        {ev.badge}
                      </span>
                      <span className="text-[10px] text-slate-400">{formatRel(ev.at)}</span>
                    </div>
                    <p className="text-xs font-medium text-white leading-snug">{ev.title}</p>
                    <p className="text-[10px] text-slate-400 truncate">{ev.subtitle}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
