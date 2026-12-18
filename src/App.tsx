import { useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from './lib/api';
import type { AppNotification, AppView, AuthUser, SalonSettings } from './types';
import { AdminPanelModal } from './components/AdminPanelModal';
import { AuthScreen } from './components/AuthScreen';
import { Layout } from './components/Layout';
import { DashboardView } from './components/DashboardView';
import { ClientsView } from './components/ClientsView';
import { AgendaView } from './components/AgendaView';
import { FinancialView } from './components/FinancialView';
import { EvoAiView } from './components/EvoAiView';
import { ServicesAndToolsView } from './components/ServicesAndToolsView';
import { InventoryView } from './components/InventoryView';
import { EngagementView } from './components/EngagementView';
import { CalculatorView } from './components/CalculatorView';
import { SettingsView } from './components/SettingsView';
import { OfflineIndicator } from './components/PWAInstallButton';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [authStatus, setAuthStatus] = useState<{ initialized: boolean; envPasscodeConfigured: boolean }>({
    initialized: false,
    envPasscodeConfigured: false,
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<SalonSettings | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [adminModalOpen, setAdminModalOpen] = useState(false);

  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [focusId, setFocusId] = useState<string | undefined>(undefined);
  const [pendingAction, setPendingAction] = useState<string | undefined>(undefined);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const session = await apiFetch<{
          authenticated: boolean;
          user: AuthUser | null;
          token?: string;
          initialized: boolean;
          envPasscodeConfigured: boolean;
        }>('/api/auth/session');
        if (!active) return;
        setAuthStatus({
          initialized: session.initialized,
          envPasscodeConfigured: session.envPasscodeConfigured,
        });
        if (session.token) {
          setAuthToken(session.token);
        }
        if (session.authenticated && session.user) {
          setUser(session.user);
        }
      } catch {
        // fallback if server unreachable
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        if (user) {
          setAdminModalOpen(true);
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user]);

  async function refreshAppMeta() {
    try {
      const [sRes, nRes] = await Promise.all([
        apiFetch<{ settings: SalonSettings }>('/api/settings'),
        apiFetch<{ notifications: AppNotification[] }>('/api/notifications'),
      ]);
      setSettings(sRes.settings);
      setNotifications(nRes.notifications);
    } catch {
      // ignore if signed out
    }
  }

  useEffect(() => {
    if (user) {
      refreshAppMeta();
    }
  }, [user]);

  useEffect(() => {
    if (settings?.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [settings?.theme]);

  function handleNavigate(view: AppView, focusOrAction?: string) {
    setActiveView(view);
    if (focusOrAction === 'new' || focusOrAction === 'goals' || focusOrAction?.startsWith('book:')) {
      setPendingAction(focusOrAction);
      setFocusId(undefined);
    } else {
      setPendingAction(undefined);
      setFocusId(focusOrAction);
    }
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setAdminModalOpen(false);
    document.documentElement.classList.remove('dark');
    const status = await apiFetch<{ initialized: boolean; envPasscodeConfigured: boolean }>('/api/auth/status');
    setAuthStatus(status);
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-[#0B0B0D] text-white flex items-center justify-center">
        <p className="font-display text-2xl tracking-wider">CAPELLI</p>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        initialized={authStatus.initialized}
        envPasscodeConfigured={authStatus.envPasscodeConfigured}
        onAuthenticated={(u) => setUser(u)}
      />
    );
  }

  if (activeView === 'evo') {
    return (
      <>
        <EvoAiView
          salonName={settings?.salonName || 'CAPELLI'}
          onExit={() => handleNavigate('dashboard')}
          onNavigate={handleNavigate}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <>
      <Layout
        activeView={activeView}
        onNavigate={handleNavigate}
        user={user}
        salonName={settings?.salonName || 'CAPELLI'}
        onLogout={handleLogout}
        notifications={notifications}
        onOpenAdminSecret={() => setAdminModalOpen(true)}
      >
        {activeView === 'dashboard' && (
          <DashboardView
            onQuickNavigate={handleNavigate}
            showRevenue={settings?.showRevenueOnDashboard ?? true}
            onOpenAdminSecret={() => setAdminModalOpen(true)}
          />
        )}
        {activeView === 'clients' && (
          <ClientsView
            initialFocusId={focusId}
            initialAction={pendingAction}
            salonName={settings?.salonName || 'CAPELLI'}
            onDataChanged={refreshAppMeta}
          />
        )}
        {activeView === 'agenda' && (
          <AgendaView
            initialFocusDate={focusId}
            initialAction={pendingAction}
            onDataChanged={refreshAppMeta}
          />
        )}
        {activeView === 'financial' && (
          <FinancialView
            initialAction={pendingAction}
            salonName={settings?.salonName || 'CAPELLI'}
            onDataChanged={refreshAppMeta}
          />
        )}
        {activeView === 'services' && (
          <ServicesAndToolsView
            initialAction={pendingAction}
            onDataChanged={refreshAppMeta}
            onOpenCalculator={() => handleNavigate('calculator')}
          />
        )}
        {activeView === 'inventory' && (
          <InventoryView initialAction={pendingAction} onDataChanged={refreshAppMeta} />
        )}
        {activeView === 'engagement' && (
          <EngagementView onNavigateToClient={(cid) => handleNavigate('clients', cid)} />
        )}
        {activeView === 'calculator' && <CalculatorView />}
        {activeView === 'settings' && (
          <SettingsView currentUser={user} onSettingsUpdated={(s) => setSettings(s)} />
        )}
      </Layout>

      <AdminPanelModal
        open={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
        onSettingsUpdated={(updated) => setSettings(updated)}
      />
      <OfflineIndicator />
    </>
  );
}
