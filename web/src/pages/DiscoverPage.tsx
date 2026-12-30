import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flag,
  Flame,
  RefreshCw,
  Shield,
  Upload,
} from 'lucide-react';
import {
  compressImageToDataUrl,
  followApi,
  type FollowerClaimItem,
  type FollowFeedItem,
} from '../lib/followApi';
import { OfficialGiftCard } from '../components/OfficialGiftCard';

interface Props {
  onNotify: (msg: string, err?: boolean) => void;
}

interface ActiveTaskState {
  taskId: string;
  startedAtMs: number;
  minWaitSeconds: number;
  requiresScreenshot: boolean;
  screenshotDataUrl?: string;
}

function getTrustBadge(score: number) {
  if (score >= 85) return { label: 'Trusted', cls: 'text-emerald-300 border-emerald-400/40 bg-emerald-400/10' };
  if (score >= 40) return { label: 'Standard', cls: 'text-sky-300 border-sky-400/40 bg-sky-400/10' };
  if (score >= 20) return { label: 'Probation', cls: 'text-amber-300 border-amber-400/40 bg-amber-400/10' };
  return { label: 'Suspended', cls: 'text-rose-300 border-rose-400/40 bg-rose-400/10' };
}

export function DiscoverPage({ onNotify }: Props) {
  const [subTab, setSubTab] = useState<'earn' | 'audit'>('earn');
  const [loading, setLoading] = useState(true);
  const [trustScore, setTrustScore] = useState(50);
  const [completedCount, setCompletedCount] = useState(0);
  const [suspended, setSuspended] = useState(false);
  const [earningHandle, setEarningHandle] = useState('');
  const [items, setItems] = useState<FollowFeedItem[]>([]);
  const [activeTasks, setActiveTasks] = useState<Record<string, ActiveTaskState>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);

  const [claims, setClaims] = useState<FollowerClaimItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    try {
      const data = await followApi.getFeed();
      setTrustScore(data.trustScore);
      setCompletedCount(data.completedFollowsCount);
      setSuspended(data.earningSuspended);
      setItems(data.items);
      if (data.linkedAccounts.length > 0) {
        setEarningHandle((prev) => prev || data.linkedAccounts[0].username);
      }

      const restored: Record<string, ActiveTaskState> = {};
      for (const item of data.items) {
        if (item.activeTask) {
          restored[item.instagramAccountId] = {
            taskId: item.activeTask.taskId,
            startedAtMs: new Date(item.activeTask.startedAt).getTime(),
            minWaitSeconds: item.minWaitSeconds,
            requiresScreenshot: item.activeTask.requiresScreenshot,
          };
        }
      }
      setActiveTasks(restored);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load Follow-to-Earn feed', true);
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const data = await followApi.getMyFollowers();
      setClaims(data.items);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load follower audit log', true);
    } finally {
      setAuditLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadFeed();
  }, [loadFeed]);

  useEffect(() => {
    if (subTab === 'audit') loadAudit();
  }, [subTab, loadAudit]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  async function handleStartFollow(item: FollowFeedItem) {
    if (suspended) {
      onNotify('Earning is locked while Trust Score is below 20', true);
      return;
    }

    setBusyId(item.instagramAccountId);
    try {
      const started = await followApi.startTask({
        targetInstagramId: item.instagramAccountId,
        campaignId: item.campaignId,
        followerIgUsername: earningHandle.trim() || undefined,
      });

      setActiveTasks((prev) => ({
        ...prev,
        [item.instagramAccountId]: {
          taskId: started.taskId,
          startedAtMs: new Date(started.startedAt).getTime(),
          minWaitSeconds: started.minWaitSeconds,
          requiresScreenshot: started.requiresScreenshot,
        },
      }));

      window.open(started.profileUrl, '_blank', 'noopener,noreferrer');
      onNotify(
        `Follow @${item.username} on Instagram and return after ${started.minWaitSeconds}s to claim +${started.rewardPoints} coins.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not start follow task', true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleScreenshotSelect(instagramAccountId: string, file?: File | null) {
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setActiveTasks((prev) => {
        const cur = prev[instagramAccountId];
        if (!cur) return prev;
        return {
          ...prev,
          [instagramAccountId]: { ...cur, screenshotDataUrl: compressed },
        };
      });
      onNotify('Audit screenshot attached');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to process screenshot', true);
    }
  }

  async function handleClaim(item: FollowFeedItem) {
    const active = activeTasks[item.instagramAccountId];
    if (!active) return;

    if (active.requiresScreenshot && !active.screenshotDataUrl) {
      onNotify('Spot-check required: attach a screenshot showing Following first', true);
      return;
    }

    setBusyId(item.instagramAccountId);
    try {
      const res = await followApi.completeTask(active.taskId, {
        screenshotUrl: active.screenshotDataUrl,
        followerIgUsername: earningHandle.trim() || undefined,
      });
      setTrustScore(res.trustScore);
      setCompletedCount((c) => c + 1);
      setItems((prev) => prev.filter((x) => x.instagramAccountId !== item.instagramAccountId));
      setActiveTasks((prev) => {
        const next = { ...prev };
        delete next[item.instagramAccountId];
        return next;
      });
      onNotify(`+${res.pointsAwarded} coins credited! Balance: ${res.balance} | Trust: ${res.trustScore}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Claim failed', true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleFlag(claim: FollowerClaimItem) {
    const ok = window.confirm(
      `Flag @${claim.followerIgUsername || claim.user.displayName} for not following @${claim.targetInstagram.username}? This applies a -20 Trust Score and 2x coin penalty.`
    );
    if (!ok) return;

    setBusyId(claim.id);
    try {
      const res = await followApi.flagFollower(claim.id);
      onNotify(`Flagged fake claim (-${res.coinsDeducted} coins, worker trust now ${res.workerNewTrustScore})`);
      loadAudit();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to flag claim', true);
    } finally {
      setBusyId(null);
    }
  }

  const badge = getTrustBadge(trustScore);

  return (
    <div className="space-y-4">
      {/* Trust Score & Playbook Banner */}
      <section className="rounded-2xl bg-[#0e131d] border border-white/10 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-sky-400" />
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Trust Score</p>
              <p className="text-base font-bold text-white leading-tight">
                {trustScore} <span className="text-xs font-normal text-slate-400">/ 100</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${badge.cls}`}>
              {badge.label}
            </span>
            <a
              href="/guidelines.html"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] text-sky-300 flex items-center gap-1"
            >
              <BookOpen className="w-3 h-3" /> Rules
            </a>
          </div>
        </div>

        <div className="text-[11px] text-slate-300 bg-sky-400/10 border border-sky-400/20 rounded-xl px-3 py-2">
          <strong className="text-sky-300">Pro Tip:</strong> Follow creators using a{' '}
          <strong>secondary (alt) Instagram account</strong> (with a DP + 2–3 posts), then transfer your earned coins to your main account in the <strong>Wallet</strong> tab.
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-slate-400 shrink-0">Following as @</span>
          <input
            type="text"
            value={earningHandle}
            onChange={(e) => setEarningHandle(e.target.value.replace(/^@+/, ''))}
            placeholder="your_alt_instagram_handle"
            className="flex-1 rounded-lg bg-[#06080d] border border-white/10 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          <span className="text-[10px] text-slate-500 shrink-0">{completedCount} done</span>
        </div>

        {suspended && (
          <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Earning is suspended because your Trust Score dropped below 20.</span>
          </div>
        )}
      </section>

      {/* Official @messco.co Mystery Gift */}
      <OfficialGiftCard onNotify={onNotify} />

      {/* Sub-tabs */}
      <div className="grid grid-cols-2 gap-2 bg-[#0e131d] p-1 rounded-xl border border-white/10">
        <button
          onClick={() => setSubTab('earn')}
          className={`py-2 rounded-lg text-xs font-semibold transition ${
            subTab === 'earn' ? 'bg-sky-400 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          Follow &amp; Earn ({items.length})
        </button>
        <button
          onClick={() => setSubTab('audit')}
          className={`py-2 rounded-lg text-xs font-semibold transition ${
            subTab === 'audit' ? 'bg-sky-400 text-slate-950' : 'text-slate-400 hover:text-white'
          }`}
        >
          Who Followed Me
        </button>
      </div>

      {/* Follow & Earn List */}
      {subTab === 'earn' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Creators to Follow
            </h2>
            <button
              onClick={loadFeed}
              className="text-xs text-sky-400 flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-[#0e131d] border border-white/10 p-6 text-center text-xs text-slate-400">
              Loading Follow-to-Earn feed...
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl bg-[#0e131d] border border-white/10 p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-white">All caught up!</p>
              <p className="text-xs text-slate-400">
                No more verified creators available right now. Check back soon or invite friends to boost the feed.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const active = activeTasks[item.instagramAccountId];
              const elapsedSec = active
                ? Math.max(0, Math.floor((nowMs - active.startedAtMs) / 1000))
                : 0;
              const remainingSec = active
                ? Math.max(0, active.minWaitSeconds - elapsedSec)
                : item.minWaitSeconds;
              const readyToClaim = Boolean(active && remainingSec === 0);
              const isBusy = busyId === item.instagramAccountId;

              return (
                <article
                  key={item.instagramAccountId}
                  className={`rounded-2xl bg-[#0e131d] border p-4 space-y-3 ${
                    item.isBoosted ? 'border-sky-400/40' : 'border-white/10'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-sm font-semibold text-white truncate">
                          @{item.username}
                        </h3>
                        {item.isBoosted && (
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-400/15 text-sky-300 border border-sky-400/30">
                            <Flame className="w-2.5 h-2.5" /> BOOSTED
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 truncate">
                        {item.displayName} &bull; {item.category}
                      </p>
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-400/10 border border-emerald-400/30 text-emerald-300 text-xs font-bold">
                      +{item.rewardPoints}
                    </span>
                  </div>

                  {item.bio && (
                    <p className="text-xs text-slate-300 line-clamp-2">{item.bio}</p>
                  )}

                  {!active ? (
                    <button
                      onClick={() => handleStartFollow(item)}
                      disabled={isBusy || suspended}
                      className="w-full py-2.5 rounded-xl bg-sky-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {isBusy ? 'Opening Instagram...' : `Follow & Earn (+${item.rewardPoints} Coins)`}
                    </button>
                  ) : (
                    <div className="space-y-2.5 pt-1 border-t border-white/10">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-300 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-sky-400" />
                          {remainingSec > 0
                            ? `Stay on Instagram: ${remainingSec}s left`
                            : 'Timer complete — ready to claim!'}
                        </span>
                        <a
                          href={item.profileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sky-400 underline text-[11px]"
                        >
                          Re-open IG
                        </a>
                      </div>

                      {active.requiresScreenshot && (
                        <label className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-amber-400/50 bg-amber-400/5 px-3 py-2.5 cursor-pointer">
                          <span className="text-[11px] text-amber-200 flex items-center gap-1.5">
                            <Upload className="w-3.5 h-3.5 shrink-0" />
                            {active.screenshotDataUrl
                              ? 'Audit screenshot attached (tap to change)'
                              : 'Spot-check: upload screenshot showing "Following"'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) =>
                              handleScreenshotSelect(item.instagramAccountId, e.target.files?.[0])
                            }
                          />
                        </label>
                      )}

                      <button
                        onClick={() => handleClaim(item)}
                        disabled={!readyToClaim || isBusy || (active.requiresScreenshot && !active.screenshotDataUrl)}
                        className="w-full py-2.5 rounded-xl bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isBusy
                          ? 'Verifying...'
                          : remainingSec > 0
                          ? `Wait ${remainingSec}s to Claim`
                          : `Claim +${item.rewardPoints} Coins`}
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* Creator Fake-Claim Audit Log */}
      {subTab === 'audit' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Recent Follow Claims on Your Profile
            </h2>
            <button onClick={loadAudit} className="text-xs text-sky-400 flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          {auditLoading ? (
            <div className="rounded-2xl bg-[#0e131d] border border-white/10 p-6 text-center text-xs text-slate-400">
              Loading claims...
            </div>
          ) : claims.length === 0 ? (
            <div className="rounded-2xl bg-[#0e131d] border border-white/10 p-6 text-center text-xs text-slate-400">
              No follow claims on your linked Instagram accounts yet.
            </div>
          ) : (
            claims.map((c) => (
              <div
                key={c.id}
                className="rounded-2xl bg-[#0e131d] border border-white/10 p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {c.followerIgUsername ? (
                        <a
                          href={`https://instagram.com/${c.followerIgUsername}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sky-300 underline"
                        >
                          @{c.followerIgUsername}
                        </a>
                      ) : (
                        c.user.displayName
                      )}{' '}
                      <span className="text-slate-400 font-normal">
                        &rarr; @{c.targetInstagram.username}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Trust: {c.user.trustScore} &bull;{' '}
                      {c.completedAt ? new Date(c.completedAt).toLocaleString() : ''}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      c.status === 'FLAGGED'
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-emerald-500/15 text-emerald-300'
                    }`}
                  >
                    {c.status}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {c.screenshotUrl && (
                    <button
                      onClick={() => setPreviewImg(c.screenshotUrl)}
                      className="px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[11px] text-sky-300"
                    >
                      View Proof
                    </button>
                  )}
                  {c.status === 'COMPLETED' && (
                    <button
                      onClick={() => handleFlag(c)}
                      disabled={busyId === c.id}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-300 flex items-center gap-1 disabled:opacity-50"
                    >
                      <Flag className="w-3 h-3" />
                      {busyId === c.id ? 'Flagging...' : 'Flag Fake (-20 / 2x)'}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Screenshot Proof Modal */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <img
            src={previewImg}
            alt="Follow verification proof"
            className="max-h-[82vh] max-w-full rounded-xl border border-white/20"
          />
        </div>
      )}
    </div>
  );
}
