import { useEffect, useState } from 'react';
import { Clock, ExternalLink, Gift, Sparkles } from 'lucide-react';
import { followApi, type OfficialGiftStatus } from '../lib/followApi';

interface Props {
  onNotify: (msg: string, err?: boolean) => void;
}

interface PendingGiftSession {
  giftToken: string;
  startedAtMs: number;
  minWaitSeconds: number;
}

const STORAGE_KEY = 'messurge_official_gift_session_v1';

function readStoredSession(): PendingGiftSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingGiftSession;
    if (parsed?.giftToken && typeof parsed.startedAtMs === 'number') {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function OfficialGiftCard({ onNotify }: Props) {
  const [status, setStatus] = useState<OfficialGiftStatus | null>(null);
  const [session, setSession] = useState<PendingGiftSession | null>(() => readStoredSession());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [justWon, setJustWon] = useState<{ amount: number; tier: string } | null>(null);

  useEffect(() => {
    let active = true;
    followApi
      .getOfficialGift()
      .then((data) => {
        if (!active) return;
        setStatus(data);
        if (data.claimed) {
          sessionStorage.removeItem(STORAGE_KEY);
          setSession(null);
        }
      })
      .catch(() => {
        // Fail silently if offline
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [session]);

  if (!status) return null;

  const elapsedSec = session
    ? Math.max(0, Math.floor((nowMs - session.startedAtMs) / 1000))
    : 0;
  const remainingSec = session
    ? Math.max(0, session.minWaitSeconds - elapsedSec)
    : status.minWaitSeconds;

  async function handleStart() {
    if (!status) return;
    setBusy(true);
    try {
      const started = await followApi.startOfficialGift();
      const nextSession: PendingGiftSession = {
        giftToken: started.giftToken,
        startedAtMs: new Date(started.startedAt).getTime(),
        minWaitSeconds: started.minWaitSeconds,
      };
      setSession(nextSession);
      setNowMs(Date.now());
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));
      } catch {
        // ignore
      }
      window.open(started.profileUrl, '_blank', 'noopener,noreferrer');
      onNotify(
        `Follow @${started.handle} on Instagram and return after ${started.minWaitSeconds}s to open your Mystery Gift!`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not start gift task', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleClaim() {
    if (!session) return;
    setBusy(true);
    try {
      const res = await followApi.claimOfficialGift(session.giftToken);
      sessionStorage.removeItem(STORAGE_KEY);
      setSession(null);
      setJustWon({ amount: res.pointsAwarded, tier: res.tier });
      setStatus((prev) =>
        prev ? { ...prev, claimed: true, amountAwarded: res.pointsAwarded } : prev
      );
      onNotify(
        `Mystery Gift unlocked! +${res.pointsAwarded} coins (${res.tier}) added. Balance: ${res.balance}`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not unlock Mystery Gift', true);
    } finally {
      setBusy(false);
    }
  }

  if (status.claimed) {
    return (
      <section className="rounded-2xl bg-gradient-to-r from-amber-500/10 via-[#0e131d] to-sky-500/10 border border-amber-400/30 p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/35 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-amber-300" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-amber-200">
              {justWon
                ? `Mystery Gift Unlocked (${justWon.tier})!`
                : `@${status.handle} Gift Claimed`}
            </p>
            <p className="text-[11px] text-slate-300 truncate">
              You received <strong className="text-white">+{status.amountAwarded} coins</strong> as your official MESSCO gift.
            </p>
          </div>
        </div>
        <span className="shrink-0 px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/35 text-amber-300 text-xs font-bold">
          +{status.amountAwarded}
        </span>
      </section>
    );
  }

  return (
    <section className="rounded-2xl bg-gradient-to-br from-amber-500/15 via-[#101624] to-sky-500/15 border border-amber-400/40 p-4 space-y-3 shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-400/40 flex items-center justify-center shrink-0">
            <Gift className="w-5 h-5 text-amber-300" />
          </div>
          <div>
            <span className="inline-block text-[10px] font-bold uppercase tracking-widest text-amber-300">
              Official MESSCO Gift
            </span>
            <h2 className="text-sm font-bold text-white leading-snug">
              Follow @{status.handle} &amp; Win {status.minCoins}&ndash;{status.maxCoins} Coins
            </h2>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Instant random mystery points to kickstart your first boost.
            </p>
          </div>
        </div>
        <span className="shrink-0 px-2 py-1 rounded-lg bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold">
          ? COINS
        </span>
      </div>

      {!session ? (
        <button
          onClick={handleStart}
          disabled={busy}
          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-sky-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          {busy ? 'Opening @messco.co...' : `Follow @${status.handle} & Unlock Mystery Gift`}
        </button>
      ) : (
        <div className="space-y-2 pt-1 border-t border-white/10">
          <div className="flex items-center justify-between text-xs">
            <span className="text-amber-200 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              {remainingSec > 0
                ? `Follow @${status.handle}: ${remainingSec}s left`
                : 'Gift box ready to open!'}
            </span>
            <a
              href={status.profileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sky-300 underline text-[11px]"
            >
              Re-open IG
            </a>
          </div>
          <button
            onClick={handleClaim}
            disabled={remainingSec > 0 || busy}
            className="w-full py-2.5 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {busy
              ? 'Opening Gift Box...'
              : remainingSec > 0
              ? `Wait ${remainingSec}s to Open Gift`
              : 'Open Mystery Gift Box'}
          </button>
        </div>
      )}
    </section>
  );
}
