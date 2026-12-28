import { useCallback, useEffect, useState } from 'react';
import { Award, Clock, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { AnyObj, asList, messurgeApi, pickNum } from '../lib/messurgeApi';
import { CREATOR_NICHES } from '../lib/niches';

const NICHE_KEY = 'messurge_preferred_niche';

export function DiscoverPage({ onNotify }: { onNotify: (msg: string, err?: boolean) => void }) {
  const [items, setItems] = useState<AnyObj[]>([]);
  const [search, setSearch] = useState('');
  const [niche, setNiche] = useState<string>(() => localStorage.getItem(NICHE_KEY) || 'All');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [visiting, setVisiting] = useState<Record<string, number>>({});
  const [claimed, setClaimed] = useState<Record<string, boolean>>({});
  const [tick, setTick] = useState(0);

  const load = useCallback(
    async (opts: { q?: string; cat?: string; nextPage?: number; append?: boolean } = {}) => {
      const q = opts.q !== undefined ? opts.q : search;
      const cat = opts.cat !== undefined ? opts.cat : niche;
      const nextPage = opts.nextPage ?? 1;
      setLoading(true);
      try {
        const data = await messurgeApi.getDiscoverFeed({
          page: nextPage,
          limit: 15,
          search: q,
          category: cat === 'All' ? undefined : cat,
        });
        const list = asList(data, 'profiles', 'feed', 'accounts');
        setItems((prev) => (opts.append ? [...prev, ...list] : list));
        setPage(nextPage);
        setHasMore(list.length >= 15);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not load Discover feed', true);
      } finally {
        setLoading(false);
      }
    },
    [niche, onNotify, search]
  );

  useEffect(() => {
    load({ q: '', cat: niche, nextPage: 1, append: false });
  }, []);

  useEffect(() => {
    if (Object.keys(visiting).length === 0) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [visiting]);

  function selectNiche(next: string) {
    setNiche(next);
    localStorage.setItem(NICHE_KEY, next);
    load({ q: search, cat: next, nextPage: 1, append: false });
  }

  async function handleOpenProfile(item: AnyObj) {
    const accountId = item.instagramAccountId || item.id;
    const campaignId = item.campaignId || item.activeCampaign?.id || undefined;
    const username = item.username || item.instagramAccount?.username || '';
    setVisiting((prev) => ({ ...prev, [accountId]: Date.now() }));

    try {
      await messurgeApi.trackDiscoverEvent({
        instagramAccountId: accountId,
        ...(campaignId ? { campaignId } : {}),
        eventType: 'UNIQUE_VISIT',
      });
      await messurgeApi.trackDiscoverEvent({
        instagramAccountId: accountId,
        ...(campaignId ? { campaignId } : {}),
        eventType: 'LINK_OPEN',
      });
    } catch {
      // Non-blocking telemetry
    }

    if (username) {
      window.open(`https://www.instagram.com/${encodeURIComponent(username)}/`, '_blank', 'noopener,noreferrer');
    }
    onNotify(`Opened @${username}. Return after 5s to claim discovery points.`);
  }

  async function handleClaimReward(item: AnyObj) {
    const accountId = item.instagramAccountId || item.id;
    const campaignId = item.campaignId || item.activeCampaign?.id || undefined;
    const started = visiting[accountId] || Date.now() - 6000;
    const elapsed = Math.max(5, Math.round((Date.now() - started) / 1000));

    try {
      const res = await messurgeApi.trackDiscoverEvent({
        instagramAccountId: accountId,
        ...(campaignId ? { campaignId } : {}),
        eventType: 'ELIGIBLE_VIEW_REWARD',
        viewDurationSeconds: elapsed,
      });
      setClaimed((prev) => ({ ...prev, [accountId]: true }));
      const pts = pickNum(res, 'pointsAwarded', 'rewardPoints', 'points');
      onNotify(pts > 0 ? `Earned +${pts} points!` : 'Visit recorded & reward evaluated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reward not eligible right now', true);
    }
  }

  void tick;

  return (
    <div className="space-y-3.5">
      <div className="flex gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && load({ q: search, cat: niche, nextPage: 1 })}
          placeholder="Search @username or keyword..."
          className="flex-1 rounded-xl bg-[#0e131d] border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
        />
        <button
          onClick={() => load({ q: search, cat: niche, nextPage: 1 })}
          className="px-3.5 rounded-xl border border-white/10 bg-[#0e131d] text-slate-200 hover:border-sky-400"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {['All', ...CREATOR_NICHES].map((cat) => {
          const active = niche === cat;
          return (
            <button
              key={cat}
              onClick={() => selectNiche(cat)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                active
                  ? 'border-sky-400 bg-sky-400 text-slate-950'
                  : 'border-white/10 bg-[#0e131d] text-slate-400 hover:text-white'
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {items.length === 0 && !loading ? (
        <div className="rounded-2xl border border-white/10 bg-[#0e131d] p-6 text-center space-y-2">
          <p className="text-sm font-medium text-white">
            {niche === 'All' ? 'No opted-in creators yet' : `No creators in ${niche} yet`}
          </p>
          <p className="text-xs text-slate-400">
            {niche === 'All'
              ? 'Link an Instagram account in Account → Instagram and toggle Discover Opt-In ON.'
              : 'Switch back to All niches or assign your linked profile to this niche in Account.'}
          </p>
          {niche !== 'All' && (
            <button
              onClick={() => selectNiche('All')}
              className="mt-1 px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 text-xs font-medium"
            >
              Show All Niches
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const accountId = item.instagramAccountId || item.id;
            const username = item.username || item.instagramAccount?.username || 'creator';
            const displayName = item.displayName || item.instagramAccount?.displayName || username;
            const bio = item.bio || item.instagramAccount?.bio || '';
            const category = item.category || item.instagramAccount?.category || 'Creator';
            const score = pickNum(item, 'messurgeScore', 'score', 'rankScore');
            const isBoosted = Boolean(item.isBoosted || item.campaignId || item.activeCampaign);
            const startedAt = visiting[accountId];
            const elapsed = startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0;
            const ready = startedAt && elapsed >= 5;
            const done = claimed[accountId];

            return (
              <div
                key={accountId}
                className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-white text-sm">@{username}</span>
                      {item.isVerified && <ShieldCheck className="w-4 h-4 text-sky-400" />}
                      {isBoosted && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Boosted
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400">
                      {displayName} · <span className="text-sky-300/90">{category}</span>
                    </p>
                  </div>
                  <span className="text-xs font-medium text-sky-400 bg-sky-500/10 px-2.5 py-1 rounded-lg">
                    Score {score}
                  </span>
                </div>

                {bio && <p className="text-xs text-slate-300 leading-relaxed">{bio}</p>}

                <div className="flex gap-2">
                  <button
                    onClick={() => handleOpenProfile(item)}
                    className="flex-1 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center justify-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open IG
                  </button>
                  {startedAt && !done && (
                    <button
                      disabled={!ready}
                      onClick={() => handleClaimReward(item)}
                      className="flex-1 py-2 px-3 rounded-xl bg-sky-400 disabled:bg-slate-800 disabled:text-slate-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      {ready ? (
                        <>
                          <Award className="w-3.5 h-3.5" /> Claim Points
                        </>
                      ) : (
                        <>
                          <Clock className="w-3.5 h-3.5" /> Wait {5 - elapsed}s
                        </>
                      )}
                    </button>
                  )}
                  {done && (
                    <span className="flex-1 py-2 px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium text-center">
                      Reward Claimed
                    </span>
                  )}
                </div>
              </div>
            );
          })}

          {hasMore && (
            <button
              disabled={loading}
              onClick={() => load({ q: search, cat: niche, nextPage: page + 1, append: true })}
              className="w-full py-2.5 rounded-xl border border-white/10 bg-[#0e131d] text-xs font-medium text-slate-300 hover:border-sky-400"
            >
              {loading ? 'Loading...' : 'Load More Creators'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
