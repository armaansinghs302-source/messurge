import { useEffect, useMemo, useState } from 'react';
import {
  CreditCard,
  Instagram,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Megaphone,
  Menu,
  Package,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { LoadingBlock, StatusBadge } from './components/Ui';
import {
  adminApi,
  authStorage,
  canAccessTab,
  onSessionExpired,
  type AdminTab,
  type AuthUser,
} from './lib/api';
import { CampaignsPage } from './pages/CampaignsPage';
import { DashboardPage } from './pages/DashboardPage';
import { InstagramPage } from './pages/InstagramPage';
import { LoginPage } from './pages/LoginPage';
import { PackagesPage } from './pages/PackagesPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { SettingsPage } from './pages/SettingsPage';
import { SupportPage } from './pages/SupportPage';
import { UsersPage } from './pages/UsersPage';

interface NavItem {
  id: AdminTab;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'campaigns', label: 'Campaigns', icon: Megaphone },
  { id: 'packages', label: 'Packages', icon: Package },
  { id: 'users', label: 'Users & Wallets', icon: Users },
  { id: 'instagram', label: 'Instagram', icon: Instagram },
  { id: 'support', label: 'Support Desk', icon: LifeBuoy },
  { id: 'settings', label: 'Settings & Audit', icon: Settings },
];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Hydrate existing admin session on boot
  useEffect(() => {
    let active = true;

    async function hydrateSession() {
      const token = authStorage.getAccessToken();
      if (!token) {
        if (active) setBooting(false);
        return;
      }

      try {
        const verifiedUser = await adminApi.getMe();
        if (active) {
          setUser(verifiedUser);
        }
      } catch {
        authStorage.clear();
        if (active) {
          setUser(null);
        }
      } finally {
        if (active) setBooting(false);
      }
    }

    void hydrateSession();

    const unsubscribe = onSessionExpired(() => {
      if (!active) return;
      setUser(null);
      setActiveTab('dashboard');
      setMobileNavOpen(false);
      setAuthNotice('Your admin session expired. Please sign in again.');
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const allowedNavItems = useMemo(() => {
    if (!user) return [];
    return NAV_ITEMS.filter((item) => canAccessTab(user.role, item.id));
  }, [user]);

  const effectiveTab: AdminTab =
    user && canAccessTab(user.role, activeTab) ? activeTab : 'dashboard';

  function handleNavigate(tab: AdminTab) {
    if (user && canAccessTab(user.role, tab)) {
      setActiveTab(tab);
      setMobileNavOpen(false);
    }
  }

  function handleLoginSuccess(loggedInUser: AuthUser) {
    setAuthNotice(null);
    setUser(loggedInUser);
    setActiveTab('dashboard');
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await adminApi.logout();
    } finally {
      setLoggingOut(false);
      setUser(null);
      setActiveTab('dashboard');
      setMobileNavOpen(false);
    }
  }

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-950">
        <LoadingBlock label="Restoring admin session..." />
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onLoginSuccess={handleLoginSuccess}
        initialNotice={authNotice}
      />
    );
  }

  const activeNavMeta =
    allowedNavItems.find((item) => item.id === effectiveTab) ??
    allowedNavItems[0];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-surface-900 border-r border-slate-800/80">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-brand-500/30 bg-brand-500/10 text-brand-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white">
              MESSURGE
            </div>
            <div className="text-[11px] font-medium text-slate-400">
              Admin Console
            </div>
          </div>
        </div>

        <button
          type="button"
          className="text-slate-400 hover:text-white lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Role-Scoped Navigation */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {allowedNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = effectiveTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-brand-600/15 text-brand-300 border border-brand-500/30'
                  : 'text-slate-300 hover:bg-surface-800 hover:text-white border border-transparent'
              }`}
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  isActive ? 'text-brand-400' : 'text-slate-400'
                }`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Staff Identity & Sign Out */}
      <div className="border-t border-slate-800/80 p-4 space-y-3">
        <div className="rounded-lg border border-slate-800 bg-surface-950/60 p-3">
          <div className="truncate text-sm font-semibold text-white">
            {user.displayName}
          </div>
          <div className="truncate text-xs text-slate-400">{user.email}</div>
          <div className="mt-2">
            <StatusBadge value={user.role} />
          </div>
        </div>

        <button
          type="button"
          className="btn-secondary w-full justify-center text-xs"
          disabled={loggingOut}
          onClick={() => void handleLogout()}
        >
          <LogOut className="h-3.5 w-3.5" />
          {loggingOut ? 'Signing out...' : 'Sign Out'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface-950 text-slate-100 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-64">
        {/* Mobile Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-800/80 bg-surface-900/95 px-4 py-3 backdrop-blur lg:hidden">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn-ghost p-2"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="text-sm font-bold text-white">
                {activeNavMeta?.label ?? 'MESSURGE Admin'}
              </div>
              <div className="text-[11px] text-slate-400">MESSURGE Console</div>
            </div>
          </div>
          <StatusBadge value={user.role} />
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {effectiveTab === 'dashboard' && (
            <DashboardPage userRole={user.role} onNavigate={handleNavigate} />
          )}
          {effectiveTab === 'payments' && <PaymentsPage />}
          {effectiveTab === 'campaigns' && <CampaignsPage />}
          {effectiveTab === 'packages' && <PackagesPage />}
          {effectiveTab === 'users' && <UsersPage currentUser={user} />}
          {effectiveTab === 'instagram' && <InstagramPage />}
          {effectiveTab === 'support' && <SupportPage />}
          {effectiveTab === 'settings' && <SettingsPage />}
        </main>
      </div>
    </div>
  );
}
