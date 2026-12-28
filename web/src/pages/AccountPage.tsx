import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Instagram, LogOut, MessageSquare, Plus, Send, ShieldCheck, Trash2 } from 'lucide-react';
import { AnyObj, asList, fmtDate, messurgeApi, pickNum } from '../lib/messurgeApi';
import { CREATOR_NICHES } from '../lib/niches';
import { useAuth } from '../context/AuthContext';

export function AccountPage({ onNotify }: { onNotify: (msg: string, err?: boolean) => void }) {
  const { user, refreshUser, logout } = useAuth();
  const [subTab, setSubTab] = useState<'instagram' | 'support' | 'settings'>('instagram');

  const [accounts, setAccounts] = useState<AnyObj[]>([]);
  const [igUsername, setIgUsername] = useState('');
  const [igDisplayName, setIgDisplayName] = useState('');
  const [igCategory, setIgCategory] = useState<string>(CREATOR_NICHES[0]);
  const [igBio, setIgBio] = useState('');
  const [bioCodes, setBioCodes] = useState<Record<string, string>>({});

  const [tickets, setTickets] = useState<AnyObj[]>([]);
  const [activeTicket, setActiveTicket] = useState<AnyObj | null>(null);
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketDesc, setTicketDesc] = useState('');
  const [replyText, setReplyText] = useState('');

  const [newName, setNewName] = useState(user?.displayName || '');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');

  const loadInstagram = useCallback(async () => {
    const data = await messurgeApi.listInstagram().catch(() => []);
    setAccounts(asList(data, 'accounts', 'instagramAccounts'));
  }, []);

  const loadTickets = useCallback(async () => {
    const data = await messurgeApi.getTickets().catch(() => []);
    setTickets(asList(data, 'tickets'));
  }, []);

  useEffect(() => {
    loadInstagram();
    loadTickets();
  }, [loadInstagram, loadTickets]);

  async function handleLinkIg(e: React.FormEvent) {
    e.preventDefault();
    try {
      await messurgeApi.linkInstagram({
        username: igUsername,
        ...(igDisplayName.trim() ? { displayName: igDisplayName.trim() } : {}),
        ...(igCategory ? { category: igCategory } : {}),
        ...(igBio.trim() ? { bio: igBio.trim() } : {}),
      });
      setIgUsername('');
      setIgDisplayName('');
      setIgBio('');
      onNotify('Instagram account linked!');
      loadInstagram();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to link account', true);
    }
  }

  async function handleChangeNiche(id: string, category: string) {
    try {
      await messurgeApi.updateInstagram(id, { category });
      onNotify(`Niche updated to ${category}`);
      loadInstagram();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update niche', true);
    }
  }

  async function handleToggleOptIn(acc: AnyObj) {
    try {
      await messurgeApi.setOptIn(acc.id, !acc.isOptedIn);
      onNotify(!acc.isOptedIn ? 'Opted in to Discover feed' : 'Removed from Discover feed');
      loadInstagram();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not toggle opt-in', true);
    }
  }

  async function handleGetCode(id: string) {
    try {
      const res = await messurgeApi.getVerificationCode(id);
      const code = res?.verificationCode || res?.code || '';
      if (code) setBioCodes((prev) => ({ ...prev, [id]: code }));
      onNotify(code ? `Bio code generated: ${code}` : 'Verification code generated');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to get code', true);
    }
  }

  async function handleVerifyBio(id: string, devConfirm = false) {
    try {
      await messurgeApi.verifyBio(id, devConfirm);
      onNotify('Instagram profile verified!');
      loadInstagram();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Verification failed', true);
    }
  }

  async function handleUnlink(id: string) {
    try {
      await messurgeApi.unlinkInstagram(id);
      onNotify('Instagram account unlinked');
      loadInstagram();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to unlink', true);
    }
  }

  async function handleCreateTicket(e: React.FormEvent) {
    e.preventDefault();
    try {
      await messurgeApi.createTicket({
        category: 'OTHER',
        subject: ticketSubject,
        description: ticketDesc,
      });
      setTicketSubject('');
      setTicketDesc('');
      onNotify('Support ticket created');
      loadTickets();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create ticket', true);
    }
  }

  async function openTicket(id: string) {
    try {
      const data = await messurgeApi.getTicket(id);
      setActiveTicket(data?.ticket || data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not load ticket', true);
    }
  }

  async function sendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTicket || !replyText.trim()) return;
    try {
      await messurgeApi.replyTicket(activeTicket.id, replyText.trim());
      setReplyText('');
      openTicket(activeTicket.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reply failed', true);
    }
  }

  async function handleUpdateName(e: React.FormEvent) {
    e.preventDefault();
    try {
      await messurgeApi.updateMe({ displayName: newName });
      await refreshUser();
      onNotify('Profile updated');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed', true);
    }
  }

  async function handleChangePw(e: React.FormEvent) {
    e.preventDefault();
    try {
      await messurgeApi.changePassword({ currentPassword: curPw, newPassword: newPw });
      setCurPw('');
      setNewPw('');
      onNotify('Password changed successfully');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Password change failed', true);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0e131d] border border-white/10">
        {(['instagram', 'support', 'settings'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setSubTab(t)}
            className={`py-2 text-xs font-medium rounded-lg capitalize ${
              subTab === t ? 'bg-sky-500 text-slate-950' : 'text-slate-400'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {subTab === 'instagram' && (
        <div className="space-y-4">
          <form onSubmit={handleLinkIg} className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Instagram className="w-4 h-4 text-sky-400" /> Link Instagram Account
            </h3>
            <input
              required
              value={igUsername}
              onChange={(e) => setIgUsername(e.target.value)}
              placeholder="@username"
              className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-sm text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={igDisplayName}
                onChange={(e) => setIgDisplayName(e.target.value)}
                placeholder="Display Name"
                className="rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white"
              />
              <select
                value={igCategory}
                onChange={(e) => setIgCategory(e.target.value)}
                className="rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white"
              >
                {CREATOR_NICHES.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </div>
            <textarea
              rows={2}
              value={igBio}
              onChange={(e) => setIgBio(e.target.value)}
              placeholder="Tell visitors what you post so the right audience follows..."
              className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-sky-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Link Profile
            </button>
          </form>

          {accounts.map((acc) => (
            <div key={acc.id} className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm font-semibold text-white flex items-center gap-1.5">
                    @{acc.username}
                    {acc.isVerified && <ShieldCheck className="w-4 h-4 text-sky-400" />}
                  </p>
                  <p className="text-xs text-slate-400">
                    Score: {pickNum(acc, 'messurgeScore', 'score')}
                  </p>
                </div>
                <button onClick={() => handleUnlink(acc.id)} className="text-slate-500 hover:text-rose-400">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#06080d] px-3 py-2 border border-white/5">
                <span className="text-xs text-slate-300">Niche</span>
                <select
                  value={CREATOR_NICHES.includes(acc.category) ? acc.category : ''}
                  onChange={(e) => e.target.value && handleChangeNiche(acc.id, e.target.value)}
                  className="rounded-lg bg-[#0e131d] border border-white/10 px-2.5 py-1 text-xs text-sky-300"
                >
                  {!CREATOR_NICHES.includes(acc.category) && (
                    <option value="">{acc.category || 'Select niche...'}</option>
                  )}
                  {CREATOR_NICHES.map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-[#06080d] px-3 py-2 border border-white/5">
                <span className="text-xs text-slate-300">Discover Feed Opt-In</span>
                <button
                  onClick={() => handleToggleOptIn(acc)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                    acc.isOptedIn
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-white/10 text-slate-400'
                  }`}
                >
                  {acc.isOptedIn ? 'ON' : 'OFF'}
                </button>
              </div>

              {!acc.isVerified && (
                <div className="space-y-2">
                  {bioCodes[acc.id] && (
                    <div className="flex items-center justify-between rounded-xl bg-sky-500/10 border border-sky-500/30 px-3 py-2 text-xs">
                      <span className="font-mono text-sky-300">{bioCodes[acc.id]}</span>
                      <button
                        onClick={() => {
                          navigator.clipboard?.writeText(bioCodes[acc.id]);
                          onNotify('Bio code copied');
                        }}
                        className="text-sky-300"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => handleGetCode(acc.id)}
                      className="flex-1 py-2 rounded-xl bg-white/10 text-xs text-white"
                    >
                      Get Bio Code
                    </button>
                    <button
                      onClick={() => handleVerifyBio(acc.id, false)}
                      className="flex-1 py-2 rounded-xl bg-sky-400 text-slate-950 font-semibold text-xs"
                    >
                      Verify Bio
                    </button>
                    <button
                      onClick={() => handleVerifyBio(acc.id, true)}
                      className="px-3 py-2 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs"
                      title="Works in development mode only"
                    >
                      Dev Verify
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {subTab === 'support' && (
        <div className="space-y-4">
          {activeTicket ? (
            <div className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <button onClick={() => setActiveTicket(null)} className="text-xs text-sky-400">
                  ← Back to Tickets
                </button>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-slate-300">
                  {activeTicket.status}
                </span>
              </div>
              <h3 className="text-sm font-semibold text-white">{activeTicket.subject}</h3>
              <p className="text-xs text-slate-400">{activeTicket.description}</p>
              <div className="space-y-2 max-h-60 overflow-y-auto pt-1">
                {asList(activeTicket, 'messages').map((m) => (
                  <div key={m.id} className="rounded-xl bg-[#06080d] border border-white/5 p-3 text-xs space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>{m.senderRole || m.senderType || 'Message'}</span>
                      <span>{fmtDate(m.createdAt)}</span>
                    </div>
                    <p className="text-slate-200">{m.body}</p>
                  </div>
                ))}
              </div>
              <form onSubmit={sendReply} className="flex gap-2">
                <input
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a reply..."
                  className="flex-1 rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white"
                />
                <button type="submit" className="px-3 py-2 rounded-xl bg-sky-400 text-slate-950">
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          ) : (
            <>
              <form onSubmit={handleCreateTicket} className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3">
                <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                  <MessageSquare className="w-4 h-4 text-sky-400" /> Open Support Ticket
                </h3>
                <input
                  required
                  minLength={5}
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Subject (min 5 chars)"
                  className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white"
                />
                <textarea
                  required
                  minLength={10}
                  rows={3}
                  value={ticketDesc}
                  onChange={(e) => setTicketDesc(e.target.value)}
                  placeholder="Describe your issue (min 10 chars)..."
                  className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white"
                />
                <button type="submit" className="w-full py-2.5 rounded-xl bg-sky-400 text-slate-950 font-semibold text-xs">
                  Submit Ticket
                </button>
              </form>

              <div className="space-y-2">
                {tickets.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => openTicket(t.id)}
                    className="w-full text-left rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-1 hover:border-sky-500/40"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-white">{t.subject}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-300">{t.status}</span>
                    </div>
                    <p className="text-xs text-slate-500">{fmtDate(t.createdAt)}</p>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'settings' && (
        <div className="space-y-4">
          <form onSubmit={handleUpdateName} className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Profile</p>
            <p className="text-xs text-slate-400">Email: <span className="text-white">{user?.email}</span></p>
            <input
              required
              minLength={2}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Display Name"
              className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-sm text-white"
            />
            <button type="submit" className="w-full py-2 rounded-xl bg-white/10 text-xs font-semibold text-white">
              Save Display Name
            </button>
          </form>

          <form onSubmit={handleChangePw} className="rounded-2xl border border-white/10 bg-[#0e131d] p-4 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Change Password</p>
            <input
              type="password"
              required
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder="Current password"
              className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white"
            />
            <button type="submit" className="w-full py-2 rounded-xl bg-sky-400 text-slate-950 font-semibold text-xs">
              Update Password
            </button>
          </form>

          <button
            onClick={logout}
            className="w-full py-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-xs font-semibold flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      )}
    </div>
  );
}
