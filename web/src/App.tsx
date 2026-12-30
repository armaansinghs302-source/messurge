import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Compass, Download, Flame, Home, User, Wallet, X } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SigmaIcon } from './components/BrandMark';
import { InstallAppModal } from './components/InstallAppModal';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { DiscoverPage } from './pages/DiscoverPage';
import { BoostPage } from './pages/BoostPage';
import { WalletPage } from './pages/WalletPage';
import { AccountPage } from './pages/AccountPage';
import { CoinTransferCard } from './components/CoinTransferCard';

type Tab = 'home' | 'discover' | 'boost' | 'wallet' | 'account';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function Shell() {
  const { user, loading } = useAuth();
  const [tab, setTab] = useState<Tab>('home');
  const [toast, setToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [isInstalled, setIsInstalled] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches
  );
  const [walletKey, setWalletKey] = useState(0);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => { setInstallPrompt(null); setIsInstalled(true); };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const notify = useCallback((msg: string, err = false) => {
    setToast({ msg, err });
    window.setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 4000);
  }, []);

  async function handleInstall() {
    if (!installPrompt) {
      setShowInstallGuide(true);
      return;
    }
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstallPrompt(null);
      notify('Installing MESSURGE to your home screen...');
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#06080d] text-slate-400 flex items-center justify-center text-sm">
        Loading MESSURGE...
      </div>
    );
  }

  if (!user) {
    return (
      <>
        {toast && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-sm rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 shadow-xl bg-[#0e131d] border-white/15">
            <span className={toast.err ? 'text-rose-300' : 'text-emerald-300'}>{toast.msg}</span>
            <button onClick={() => setToast(null)} className="text-slate-400">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {!isInstalled && (
          <div id="prelogin-install-bar" className="w-full bg-[#0b101b] border-b border-white/10 px-4 py-2 flex items-center justify-center">
            <div className="w-full max-w-md flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-300">Get the MESSURGE app on your home screen</span>
              <button
                onClick={handleInstall}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-sky-400 text-slate-950 text-[11px] font-semibold flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> Download App
              </button>
            </div>
          </div>
        )}
        <AuthPage onNotify={notify} />
        <InstallAppModal open={showInstallGuide} onClose={() => setShowInstallGuide(false)} />
      </>
    );
  }

  const navItems: { id: Tab; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'discover', label: 'Earn', icon: Compass },
    { id: 'boost', label: 'Boost', icon: Flame },
    { id: 'wallet', label: 'Wallet', icon: Wallet },
    { id: 'account', label: 'Account', icon: User },
  ];

  return (
    <div className="min-h-screen bg-[#06080d] text-slate-100 flex justify-center">
      <div className="w-full max-w-md min-h-screen flex flex-col border-x border-white/5 bg-[#06080d]">
        <header className="sticky top-0 z-20 px-4 py-3.5 bg-[#06080d]/90 backdrop-blur border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#0e131d] border border-white/10 flex items-center justify-center">
              <SigmaIcon className="w-6 h-6" />
            </div>
            <div className="leading-none">
              <span className="block text-[9px] tracking-[0.24em] text-slate-400 uppercase">EAKO-MESSCO</span>
              <span className="block font-semibold tracking-[0.2em] text-sm text-white mt-0.5">MESSURGE</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href="/guidelines.html"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] text-sky-300 flex items-center gap-1"
            >
              <BookOpen className="w-3 h-3" /> Rules
            </a>
            {!isInstalled && (
              <button
                onClick={handleInstall}
                className="px-2.5 py-1 rounded-lg bg-sky-400 text-slate-950 text-[11px] font-semibold flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> Install
              </button>
            )}
            <span className="text-xs text-slate-400 truncate max-w-[120px]">
              {user.displayName || user.email}
            </span>
          </div>
        </header>

        {toast && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-sm rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 shadow-xl bg-[#0e131d] border-white/15">
            <span className={toast.err ? 'text-rose-300' : 'text-emerald-300'}>{toast.msg}</span>
            <button onClick={() => setToast(null)} className="text-slate-400">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 p-4 pb-24">
          {tab === 'home' && <HomePage onJump={setTab} onNotify={notify} />}
          {tab === 'discover' && <DiscoverPage onNotify={notify} />}
          {tab === 'boost' && <BoostPage onNotify={notify} />}
          {tab === 'wallet' && (
            <div className="space-y-4">
              <CoinTransferCard onNotify={notify} onTransferred={() => setWalletKey((k) => k + 1)} />
              <WalletPage key={walletKey} onNotify={notify} />
            </div>
          )}
          {tab === 'account' && <AccountPage onNotify={notify} />}
        </main>

        <nav className="fixed bottom-0 w-full max-w-md bg-[#0b0f18]/95 backdrop-blur border-t border-white/10 px-2 py-2 grid grid-cols-5">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex flex-col items-center gap-1 py-1 rounded-xl transition ${
                  active ? 'text-sky-400' : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
      <InstallAppModal open={showInstallGuide} onClose={() => setShowInstallGuide(false)} />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
