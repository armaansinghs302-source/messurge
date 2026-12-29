import { useState } from 'react';
import { Send } from 'lucide-react';
import { followApi } from '../lib/followApi';

interface Props {
  onNotify: (msg: string, err?: boolean) => void;
  onTransferred?: () => void;
}

export function CoinTransferCard({ onNotify, onTransferred }: Props) {
  const [recipient, setRecipient] = useState('');
  const [amount, setAmount] = useState('50');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = parseInt(amount, 10);
    if (!recipient.trim()) {
      onNotify('Enter your main account email or linked Instagram @username', true);
      return;
    }
    if (!Number.isInteger(numericAmount) || numericAmount < 10) {
      onNotify('Minimum transfer is 10 coins', true);
      return;
    }

    setSending(true);
    try {
      const res = await followApi.transferCoins({
        recipient: recipient.trim(),
        amount: numericAmount,
        note: note.trim() || undefined,
      });
      onNotify(
        `Sent ${res.amount} coins to ${res.recipient.displayName}. New balance: ${res.senderBalance}`
      );
      setRecipient('');
      setNote('');
      onTransferred?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Coin transfer failed', true);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="rounded-2xl bg-[#0e131d] border border-sky-400/25 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
            <Send className="w-4 h-4 text-sky-400" />
            Transfer Coins to Main Account
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Earned coins on a secondary account? Send them straight to your main MESSURGE account via email or @username.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2.5">
        <input
          type="text"
          value={recipient}
          onChange={(e) => setRecipient(e.target.value)}
          placeholder="Main email or @instagram_username"
          className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
        />

        <div className="flex items-center gap-2">
          <input
            type="number"
            min={10}
            step={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Coins (min 10)"
            className="flex-1 rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          {[50, 100, 250].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setAmount(String(preset))}
              className="px-2.5 py-2 rounded-xl bg-white/5 border border-white/10 text-[11px] text-slate-300 hover:border-sky-400/50"
            >
              {preset}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional note (e.g. From alt account)"
          maxLength={80}
          className="w-full rounded-xl bg-[#06080d] border border-white/10 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
        />

        <button
          type="submit"
          disabled={sending}
          className="w-full py-2.5 rounded-xl bg-sky-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
        >
          {sending ? 'Sending Coins...' : `Send ${amount || 0} Coins`}
        </button>
      </form>
    </section>
  );
}
