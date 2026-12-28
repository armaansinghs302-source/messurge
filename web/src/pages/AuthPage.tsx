import React, { useState } from 'react';
import { SigmaIcon } from '../components/BrandMark';
import { messurgeApi } from '../lib/messurgeApi';
import { useAuth } from '../context/AuthContext';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthPage({ onNotify }: { onNotify: (msg: string, err?: boolean) => void }) {
  const { refreshUser } = useAuth();
  const initialRef = new URLSearchParams(window.location.search).get('ref') || '';

  const [mode, setMode] = useState<Mode>(initialRef ? 'register' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [referralCode, setReferralCode] = useState(initialRef.toUpperCase());
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === 'login') {
        await messurgeApi.login({ email, password });
        await refreshUser();
        onNotify('Welcome back to MESSURGE');
      } else if (mode === 'register') {
        await messurgeApi.register({
          email,
          password,
          displayName,
          ...(referralCode.trim() ? { referralCode: referralCode.trim().toUpperCase() } : {}),
        });
        await refreshUser();
        onNotify('Account created! Link your Instagram profile to start.');
      } else if (mode === 'forgot') {
        await messurgeApi.forgotPassword(email);
        onNotify('If that email exists, a reset token was issued.');
        setMode('reset');
      } else {
        await messurgeApi.resetPassword({ token, newPassword: password });
        onNotify('Password updated. Sign in with your new password.');
        setMode('login');
        setPassword('');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Authentication failed', true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#06080d] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-[#0e131d] p-6 shadow-2xl space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-[#06080d] border border-white/15 shadow-[0_0_24px_rgba(255,255,255,0.06)] flex items-center justify-center">
            <SigmaIcon className="w-10 h-10" />
          </div>
          <p className="text-[10px] font-medium tracking-[0.28em] text-slate-400 uppercase">EAKO-MESSCO</p>
          <h1 className="text-xl font-bold tracking-[0.2em] text-white">MESSURGE</h1>
          <p className="text-xs text-slate-400">
            Discover creators, earn points, and launch verified boosts.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#06080d] border border-white/10">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`py-2 text-xs font-medium rounded-lg transition ${
              mode === 'login' ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`py-2 text-xs font-medium rounded-lg transition ${
              mode === 'register' ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Display Name</label>
              <input
                required
                minLength={2}
                maxLength={60}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your creator name"
                className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
          )}

          {mode !== 'reset' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
          )}

          {mode === 'reset' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Reset Token</label>
              <input
                required
                minLength={16}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste reset token"
                className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                {mode === 'reset' ? 'New Password (min 8 chars)' : 'Password'}
              </label>
              <input
                type="password"
                required
                minLength={mode === 'login' ? 1 : 8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Referral Code (Optional)</label>
              <input
                maxLength={20}
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                placeholder="E.g. MSG12345"
                className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3.5 py-2.5 text-sm text-white uppercase focus:border-sky-400 focus:outline-none"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-50 text-slate-950 font-semibold py-2.5 text-sm transition"
          >
            {busy
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : mode === 'forgot'
                    ? 'Request Reset Token'
                    : 'Reset Password'}
          </button>
        </form>

        <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
          {mode !== 'forgot' ? (
            <button type="button" onClick={() => setMode('forgot')} className="hover:text-sky-400">
              Forgot password?
            </button>
          ) : (
            <button type="button" onClick={() => setMode('login')} className="hover:text-sky-400">
              Back to Sign In
            </button>
          )}
          {mode === 'forgot' && (
            <button type="button" onClick={() => setMode('reset')} className="hover:text-sky-400">
              Have a token?
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
