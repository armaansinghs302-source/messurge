import { useCallback, useEffect, useState } from 'react';
import { Copy, Gift, RefreshCw } from 'lucide-react';
import { AnyObj, asList, fmtDate, messurgeApi, pickNum } from '../lib/messurgeApi';

export function WalletPage({ onNotify }: { onNotify: (msg: string, err?: boolean) => void }) {
  const [wallet, setWallet] = useState<AnyObj | null>(null);
  const [txns, setTxns] = useState<AnyObj[]>([]);
  const [rules, setRules] = useState<AnyObj | null>(null);
  const [referrals, setReferrals] = useState<AnyObj | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [w, t, r, ref] = await Promise.all([
        messurgeApi.getWallet().catch(() => null),
        messurgeApi.getTransactions().catch(() => []),
        messurgeApi.getRewardRules().catch(() => null),
        messurgeApi.getReferrals().catch(() => null),
      ]);
      setWallet(w?.wallet || w);
      setTxns(asList(t, 'transactions', 'ledger'));
      setRules(r);
      setReferrals(ref);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const balance = pickNum(wallet, 'balancePoints', 'pointsBalance', 'balance');
  const earned = pickNum(wallet, 'lifetimeEarnedPoints', 'totalEarned', 'earnedPoints');
  const spent = pickNum(wallet, 'lifetimeSpentPoints', 'totalSpent', 'spentPoints');
  const refCode = referrals?.referralCode || referrals?.code || '';
  const refList = asList(referrals, 'referrals', 'invites');
  const inviteLink = refCode ? `${window.location.origin}/?ref=${refCode}` : '';

  async function evaluateReferrals() {
    try {
      await messurgeApi.evaluateReferrals();
      onNotify('Referrals evaluated for rewards');
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Evaluation failed', true);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-[#0e131d] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-xs uppercase tracking-widest text-sky-400">Wallet Summary</p>
          <button onClick={load} className="text-slate-400 hover:text-white">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <p className="text-3xl font-bold text-white">{balance.toLocaleString()} pts</p>
        <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
          <div className="rounded-xl bg-[#06080d] p-3 border border-white/5">
            <p className="text-slate-400">Lifetime Earned</p>
            <p className="text-emerald-400 font-semibold text-sm mt-0.5">+{earned.toLocaleString()}</p>
          </div>
          <div className="rounded-xl bg-[#06080d] p-3 border border-white/5">
            <p className="text-slate-400">Lifetime Spent</p>
            <p className="text-amber-300 font-semibold text-sm mt-0.5">-{spent.toLocaleString()}</p>
          </div>
        </div>
      </div>

      {refCode && (
        <div className="rounded-2xl border border-sky-500/20 bg-[#0e131d] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Gift className="w-4 h-4 text-sky-400" /> Refer & Earn
            </h3>
            <button onClick={evaluateReferrals} className="text-xs text-sky-400">
              Check Rewards
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#06080d] border border-white/10 px-3 py-2.5">
            <span className="text-xs font-mono text-white truncate">{inviteLink}</span>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(inviteLink);
                onNotify('Invite link copied!');
              }}
              className="shrink-0 p-1.5 rounded-lg bg-sky-500/15 text-sky-300"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs text-slate-400">
            Code: <strong className="text-white">{refCode}</strong> · Total referrals: {refList.length}
          </p>
        </div>
      )}

      {rules && (
        <div className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-1.5 text-xs text-slate-400">
          <p className="font-semibold text-white uppercase tracking-wider text-[11px]">Active Reward Rules</p>
          <p>
            Discovery view reward: <strong className="text-slate-200">{pickNum(rules, 'discoveryRewardPoints', 'rewardPerView', 'viewRewardPoints')} pts</strong> · Daily cap: <strong className="text-slate-200">{pickNum(rules, 'dailyEarningCapPoints', 'dailyCapPoints', 'maxDailyPoints')} pts</strong>
          </p>
        </div>
      )}

      <section className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Points Ledger</h3>
        {txns.length === 0 ? (
          <p className="text-xs text-slate-500">No transactions yet.</p>
        ) : (
          <div className="space-y-2">
            {txns.slice(0, 25).map((t) => {
              const amount = pickNum(t, 'amountPoints', 'points', 'amount');
              const isDebit = String(t.type || '').includes('SPEND') || String(t.type || '').includes('DEBIT') || amount < 0;
              return (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-xl bg-[#06080d] border border-white/5 px-3 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-medium text-white">{t.type || t.reason || 'Transaction'}</p>
                    <p className="text-[11px] text-slate-500">{fmtDate(t.createdAt)}</p>
                  </div>
                  <span className={`font-semibold ${isDebit ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {isDebit ? '-' : '+'}{Math.abs(amount)} pts
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
