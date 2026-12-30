import { Download, X } from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
}

export function InstallAppModal({ open, onClose }: Props) {
  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-[#0e131d] border border-white/15 p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Download className="w-5 h-5 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">Install MESSURGE App</h2>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          Install MESSURGE directly to your phone home screen for full-screen speed and instant access:
        </p>

        <div className="space-y-2.5 text-xs text-slate-300 bg-[#06080d] border border-white/10 rounded-xl p-3.5">
          <p>
            <strong className="text-sky-300">Android (Chrome):</strong> Tap the{' '}
            <strong className="text-white">⋮</strong> menu at the top right &rarr;{' '}
            <strong className="text-white">Install app</strong> (or <strong className="text-white">Add to Home screen</strong>).
          </p>
          <p>
            <strong className="text-sky-300">iPhone (Safari):</strong> Tap the{' '}
            <strong className="text-white">Share</strong> icon &rarr;{' '}
            <strong className="text-white">Add to Home Screen</strong>.
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <a
            href="/download.html"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-sky-400 underline"
          >
            Open Download Page
          </a>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-sky-400 text-slate-950 font-semibold text-xs"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
