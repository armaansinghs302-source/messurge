import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, Compass, Flame, Instagram, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import { AnyObj, asList, fmtDate, messurgeApi, pickNum } from '../lib/messurgeApi';
import { useAuth } from '../context/AuthContext';

export function HomePage({
  onJump,
  onNotify,
}: {
  onJump: (tab: 'home' | 'discover' | 'boost' | 'wallet' | 'account') => void;
  onNotify: (msg: string, err?: boolean) => void;
}) {
  const { user } = useAuth();
  const [wallet, setWallet] = useState<AnyObj | null>(null);
  const [accounts, setAccounts] = useState<AnyObj[]>([]);
  const [campaigns, setCampaigns] = useState<AnyObj[]>([]);
  const [notifications, setNotifications] = useState<AnyObj[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [w, ig, c, n] = await Promise.all([
        messurgeApi.getWallet().catch(() => null),
        messurgeApi.listInstagram().catch(() => []),
        messurgeApi.getCampaigns().catch(() => []),
        messurgeApi.getNotifications().catch(() => []),
      ]);
      setWallet(w?.wallet || w);
      setAccounts(asList(ig, 'accounts', 'instagramAccounts'));
      setCampaigns(asList(c, 'campaigns'));
      setNotifications(asList(n, 'notifications'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const balance = pickNum(wallet, 'balancePoints', 'pointsBalance', 'balance', 'availablePoints');
  const activeCampaigns = campaigns.filter((c) => ['ACTIVE', 'RUNNING', 'PENDING_PAYMENT'].includes(String(c.status)));
  const unreadCount = notifications.filter((n) => !n.isRead && !n.readAt).length;

  async function markAllRead() {
    try {
      await messurgeApi.readAllNotifications();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      onNotify('All notifications marked read');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to mark read', true);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-sky-500/20 bg-gradient-to-br from-[#0f172a] via-[#0e131d] to-[#080c14] p-5 space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs text-slate-400">Welcome back,</p>
            <h2 className="text-lg font-semibold text-white">
              {user?.displayName || user?.name || user?.email || 'Creator'}
            </h2>
          </div>
          <button
            onClick={load}
            className="p-2 rounded-xl border border-white/10 bg-white/5 text-slate-300 hover:text-white"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex items-end justify-between pt-1">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-sky-400">Points Wallet</p>
            <p className="text-3xl font-bold text-white mt-0.5">
              {balance.toLocaleString()} <span className="text-sm font-normal text-slate-400">pts</span>
            </p>
          </div>
          <button
            onClick={() => onJump('discover')}
            className="px-3.5 py-2 rounded-xl bg-sky-400 text-slate-950 text-xs font-semibold flex items-center gap-1.5"
          >
            <Compass className="w-4 h-4" /> Earn Points
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <button
          onClick={() => onJump('account')}
          className="rounded-2xl border border-white/10 bg-[#0e131d] p-3.5 text-left space-y-1 hover:border-sky-500/40"
        >
          <Instagram className="w-4 h-4 text-sky-400" />
          <p className="text-lg font-bold text-white">{accounts.length}</p>
          <p className="text-[11px] text-slate-400">IG Profiles</p>
        </button>
        <button
          onClick={() => onJump('boost')}
          className="rounded-2xl border border-white/10 bg-[#0e131d] p-3.5 text-left space-y-1 hover:border-sky-500/40"
        >
          <Flame className="w-4 h-4 text-amber-400" />
          <p className="text-lg font-bold text-white">{activeCampaigns.length}</p>
          <p className="text-[11px] text-slate-400">Campaigns</p>
        </button>
        <button
          onClick={() => onJump('wallet')}
          className="rounded-2xl border border-white/10 bg-[#0e131d] p-3.5 text-left space-y-1 hover:border-sky-500/40"
        >
          <Wallet className="w-4 h-4 text-emerald-400" />
          <p className="text-lg font-bold text-white">{unreadCount}</p>
          <p className="text-[11px] text-slate-400">New Alerts</p>
        </button>
      </div>

      {accounts.length === 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-amber-200">Link your Instagram profile</p>
            <p className="text-xs text-amber-200/70">Required to appear in Discover or launch boost campaigns.</p>
          </div>
          <button
            onClick={() => onJump('account')}
            className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 text-xs font-semibold"
          >
            Link Now
          </button>
        </div>
      )}

      {accounts.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Linked Profiles</h3>
            <button onClick={() => onJump('account')} className="text-xs text-sky-400">
              Manage
            </button>
          </div>
          <div className="space-y-2">
            {accounts.slice(0, 3).map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between rounded-xl bg-[#06080d] border border-white/5 px-3 py-2.5"
              >
                <div>
                  <p className="text-sm font-medium text-white flex items-center gap-1.5">
                    @{acc.username}
                    {acc.isVerified && <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {acc.isOptedIn ? 'Visible in Discover' : 'Opted out'} · Score {pickNum(acc, 'messurgeScore', 'score')}
                  </p>
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/5 text-slate-300">
                  {acc.category || 'Creator'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Bell className="w-3.5 h-3.5 text-sky-400" /> Recent Notifications
          </h3>
          {unreadCount > 0 && (
            <button onClick={markAllRead} className="text-xs text-sky-400 flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> Read all
            </button>
          )}
        </div>
        {notifications.length === 0 ? (
          <p className="text-xs text-slate-500">No notifications yet.</p>
        ) : (
          <div className="space-y-2">
            {notifications.slice(0, 5).map((n) => {
              const unread = !n.isRead && !n.readAt;
              return (
                <div
                  key={n.id}
                  className={`rounded-xl border p-3 text-xs space-y-1 ${
                    unread
                      ? 'border-sky-500/30 bg-sky-500/5'
                      : 'border-white/5 bg-[#06080d]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-white">{n.title || n.type}</span>
                    <span className="text-[10px] text-slate-500">{fmtDate(n.createdAt)}</span>
                  </div>
                  <p className="text-slate-400">{n.body || n.message}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
