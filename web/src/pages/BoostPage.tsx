import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Flame, RefreshCw } from 'lucide-react';
import { AnyObj, asList, fmtDate, messurgeApi, pickNum } from '../lib/messurgeApi';

export function BoostPage({ onNotify }: { onNotify: (msg: string, err?: boolean) => void }) {
  const [subTab, setSubTab] = useState<'campaigns' | 'orders'>('campaigns');
  const [accounts, setAccounts] = useState<AnyObj[]>([]);
  const [packages, setPackages] = useState<AnyObj[]>([]);
  const [campaigns, setCampaigns] = useState<AnyObj[]>([]);
  const [orders, setOrders] = useState<AnyObj[]>([]);
  const [instructions, setInstructions] = useState<AnyObj | null>(null);
  const [loading, setLoading] = useState(true);

  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [selectedPackageId, setSelectedPackageId] = useState('');
  const [fundingSource, setFundingSource] = useState<'POINTS' | 'PAYMENT'>('POINTS');
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ig, pkg, cmp, ord, instr] = await Promise.all([
        messurgeApi.listInstagram().catch(() => []),
        messurgeApi.getPackages().catch(() => []),
        messurgeApi.getCampaigns().catch(() => []),
        messurgeApi.getOrders().catch(() => []),
        messurgeApi.getPaymentInstructions().catch(() => null),
      ]);
      const accList = asList(ig, 'accounts', 'instagramAccounts');
      const pkgList = asList(pkg, 'packages');
      setAccounts(accList);
      setPackages(pkgList);
      setCampaigns(asList(cmp, 'campaigns'));
      setOrders(asList(ord, 'orders', 'payments'));
      setInstructions(instr);
      if (accList.length > 0 && !selectedAccountId) setSelectedAccountId(accList[0].id);
      if (pkgList.length > 0 && !selectedPackageId) setSelectedPackageId(pkgList[0].id);
    } finally {
      setLoading(false);
    }
  }, [selectedAccountId, selectedPackageId]);

  useEffect(() => {
    load();
  }, []);

  async function handleLaunch(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAccountId || !selectedPackageId) {
      onNotify('Select an Instagram profile and a package first', true);
      return;
    }
    setBusy(true);
    try {
      await messurgeApi.createCampaign({
        instagramAccountId: selectedAccountId,
        packageId: selectedPackageId,
        fundingSource,
      });
      await load();
      if (fundingSource === 'PAYMENT') {
        setSubTab('orders');
        onNotify('Campaign created! Complete Manual UPI payment & submit your UTR below.');
      } else {
        onNotify('Campaign launched with Wallet Points!');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create campaign', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(id: string) {
    try {
      await messurgeApi.cancelCampaign(id);
      onNotify('Campaign cancelled');
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not cancel campaign', true);
    }
  }

  async function handleInitiate(orderId: string) {
    try {
      await messurgeApi.initiateOrder(orderId);
      onNotify('Order marked as initiated. Enter your 12-digit UTR after paying.');
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not initiate order', true);
    }
  }

  async function handleSubmitUtr(orderId: string) {
    const utr = (utrInputs[orderId] || '').trim().toUpperCase();
    if (utr.length < 8) {
      onNotify('Enter a valid 8–32 character UTR reference', true);
      return;
    }
    try {
      await messurgeApi.submitUtr(orderId, utr);
      onNotify('UTR submitted! Staff will verify and activate your campaign.');
      setUtrInputs((prev) => ({ ...prev, [orderId]: '' }));
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'UTR submission failed', true);
    }
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text);
    onNotify('Copied to clipboard');
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="flex-1 grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0e131d] border border-white/10">
          <button
            onClick={() => setSubTab('campaigns')}
            className={`py-2 text-xs font-medium rounded-lg ${
              subTab === 'campaigns' ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
            }`}
          >
            Campaigns ({campaigns.length})
          </button>
          <button
            onClick={() => setSubTab('orders')}
            className={`py-2 text-xs font-medium rounded-lg ${
              subTab === 'orders' ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
            }`}
          >
            UPI Orders ({orders.length})
          </button>
        </div>
        <button
          onClick={load}
          className="p-2.5 rounded-xl bg-[#0e131d] border border-white/10 text-slate-300"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {subTab === 'campaigns' ? (
        <>
          <form onSubmit={handleLaunch} className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3.5">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-amber-400" /> Launch New Boost
            </h3>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Instagram Profile</label>
              <select
                value={selectedAccountId}
                onChange={(e) => setSelectedAccountId(e.target.value)}
                className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2.5 text-sm text-white"
              >
                {accounts.length === 0 && <option value="">No linked accounts — link one in Account tab</option>}
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    @{a.username} {a.isVerified ? '(Verified)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Boost Package</label>
              <select
                value={selectedPackageId}
                onChange={(e) => setSelectedPackageId(e.target.value)}
                className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2.5 text-sm text-white"
              >
                {packages.length === 0 && <option value="">No active packages available</option>}
                {packages.map((p) => {
                  const pts = pickNum(p, 'pointsCost', 'costPoints');
                  const inr = pickNum(p, 'priceInr', 'amountInr', 'priceRupees') || Math.round(pickNum(p, 'pricePaise', 'amountPaise') / 100);
                  return (
                    <option key={p.id} value={p.id}>
                      {p.name || p.title} — {pts} pts / ₹{inr}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['POINTS', 'PAYMENT'] as const).map((src) => (
                <button
                  type="button"
                  key={src}
                  onClick={() => setFundingSource(src)}
                  className={`py-2.5 rounded-xl border text-xs font-semibold transition ${
                    fundingSource === src
                      ? 'border-sky-400 bg-sky-500/15 text-sky-300'
                      : 'border-white/10 bg-[#06080d] text-slate-400'
                  }`}
                >
                  {src === 'POINTS' ? 'Wallet Points' : 'Manual UPI (INR)'}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={busy || accounts.length === 0 || packages.length === 0}
              className="w-full py-2.5 rounded-xl bg-sky-400 disabled:opacity-50 text-slate-950 font-semibold text-sm"
            >
              {busy ? 'Creating...' : fundingSource === 'POINTS' ? 'Start Boost with Points' : 'Create UPI Boost Order'}
            </button>
          </form>

          <div className="space-y-2.5">
            {campaigns.map((c) => (
              <div key={c.id} className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">
                    {c.package?.name || c.packageName || 'Boost Campaign'}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300">
                    {c.status}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  @{c.instagramAccount?.username || 'profile'} · {c.fundingSource} · {fmtDate(c.createdAt)}
                </p>
                <div className="flex items-center justify-between text-xs text-slate-300 pt-1">
                  <span>Impressions: {pickNum(c, 'deliveredImpressions', 'impressionsCount', 'impressions')}</span>
                  <span>Visits: {pickNum(c, 'deliveredVisits', 'uniqueVisitsCount', 'visits')}</span>
                </div>
                {['ACTIVE', 'PENDING', 'PENDING_PAYMENT', 'PAUSED'].includes(String(c.status)) && (
                  <button
                    onClick={() => handleCancel(c.id)}
                    className="text-xs text-rose-400 hover:text-rose-300 pt-1"
                  >
                    Cancel Campaign
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="space-y-3">
          {instructions && (
            <div className="rounded-2xl border border-sky-500/30 bg-sky-500/5 p-4 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">Manual UPI Payment Details</p>
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="text-slate-300">
                  UPI ID: <strong className="text-white">{instructions.upiId || instructions.upiVpa || 'Check Admin Settings'}</strong>
                </span>
                {(instructions.upiId || instructions.upiVpa) && (
                  <button
                    onClick={() => copyText(instructions.upiId || instructions.upiVpa)}
                    className="p-1.5 rounded-lg bg-white/10 text-sky-300"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {instructions.payeeName && (
                <p className="text-xs text-slate-400">Payee: {instructions.payeeName}</p>
              )}
              {instructions.instructions && (
                <p className="text-xs text-slate-400">{instructions.instructions}</p>
              )}
            </div>
          )}

          {orders.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">No UPI payment orders yet.</p>
          ) : (
            orders.map((o) => {
              const inr =
                pickNum(o, 'amountInr', 'amountRupees') ||
                Math.round(pickNum(o, 'amountPaise') / 100);
              const needsUtr = ['CREATED', 'INITIATED', 'PENDING', 'AWAITING_PAYMENT'].includes(String(o.status));
              return (
                <div key={o.id} className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">₹{inr}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300">
                      {o.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Order {String(o.orderCode || o.id).slice(0, 14)} · {fmtDate(o.createdAt)}
                  </p>
                  {o.utrReference && (
                    <p className="text-xs text-emerald-300">Submitted UTR: {o.utrReference}</p>
                  )}
                  {needsUtr && (
                    <div className="space-y-2 pt-1">
                      {o.status === 'CREATED' && (
                        <button
                          onClick={() => handleInitiate(o.id)}
                          className="w-full py-2 rounded-xl bg-white/10 text-xs font-medium text-white"
                        >
                          1. Mark UPI Payment Initiated
                        </button>
                      )}
                      <div className="flex gap-2">
                        <input
                          value={utrInputs[o.id] || ''}
                          onChange={(e) => setUtrInputs((p) => ({ ...p, [o.id]: e.target.value.toUpperCase() }))}
                          placeholder="Enter 12-digit UTR"
                          className="flex-1 rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white uppercase"
                        />
                        <button
                          onClick={() => handleSubmitUtr(o.id)}
                          className="px-3.5 py-2 rounded-xl bg-sky-400 text-slate-950 text-xs font-semibold"
                        >
                          Submit UTR
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
