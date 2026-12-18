import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Award,
  Bell,
  Calculator,
  Calendar,
  DollarSign,
  Home,
  Menu,
  Package,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrency, formatDateBr } from '../lib/format';
import type { AppNotification, AppView, AuthUser } from '../types';
import { CapelliLogo } from './CapelliLogo';
import { PWAInstallButton } from './PWAInstallButton';

interface LayoutProps {
  activeView: AppView;
  onNavigate: (view: AppView, focusId?: string) => void;
  user: AuthUser;
  salonName: string;
  onLogout: () => void;
  notifications: AppNotification[];
  onOpenAdminSecret?: () => void;
  children: ReactNode;
}

interface SearchResults {
  clients: Array<{ id: string; full_name: string; phone: string }>;
  services: Array<{ id: string; name: string; price: number; duration_minutes: number }>;
  products: Array<{ id: string; name: string; brand: string; quantity: number; unit: string }>;
  appointments: Array<{ id: string; date: string; start_time: string; service_name: string; client_name: string }>;
  financial: Array<{ id: string; description: string; category: string; amount: number; date: string; type: string }>;
}

const MOBILE_TABS: Array<{ id: AppView; label: string; icon: typeof Home }> = [
  { id: 'dashboard', label: 'Início', icon: Home },
  { id: 'clients', label: 'Clientes', icon: Users },
  { id: 'agenda', label: 'Agenda', icon: Calendar },
  { id: 'financial', label: 'Financeiro', icon: DollarSign },
  { id: 'evo', label: 'EVO AI', icon: Sparkles },
];

const SIDEBAR_GROUPS: Array<{
  title: string;
  items: Array<{ id: AppView; label: string; icon: typeof Home }>;
}> = [
  {
    title: 'Principal',
    items: [
      { id: 'dashboard', label: 'Início', icon: Home },
      { id: 'clients', label: 'Clientes', icon: Users },
      { id: 'agenda', label: 'Agenda', icon: Calendar },
      { id: 'financial', label: 'Financeiro', icon: DollarSign },
      { id: 'evo', label: 'EVO AI', icon: Sparkles },
    ],
  },
  {
    title: 'Gestão & Ferramentas',
    items: [
      { id: 'services', label: 'Serviços e Cálculos', icon: Scissors },
      { id: 'calculator', label: 'Calculadora', icon: Calculator },
      { id: 'inventory', label: 'Produtos e Estoque', icon: Package },
      { id: 'engagement', label: 'Relatórios e Fidelidade', icon: Award },
      { id: 'settings', label: 'Configurações', icon: Settings },
    ],
  },
];

const VIEW_TITLES: Record<AppView, string> = {
  dashboard: 'Início',
  clients: 'Clientes',
  agenda: 'Agenda Inteligente',
  financial: 'Financeiro',
  evo: 'EVO AI',
  services: 'Serviços e Calculadoras',
  calculator: 'Calculadora',
  inventory: 'Produtos, Estoque e Fornecedores',
  engagement: 'Relatórios, Fidelidade e Galeria',
  settings: 'Configurações e Segurança',
};

export function Layout({
  activeView,
  onNavigate,
  user,
  salonName,
  onLogout,
  notifications,
  onOpenAdminSecret,
  children,
}: LayoutProps) {
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchOpenMobile, setSearchOpenMobile] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searching, setSearching] = useState(false);
  const secretTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });

  function handleSecretBrandTap() {
    if (!onOpenAdminSecret) return;
    const now = Date.now();
    if (now - secretTapRef.current.lastAt > 2500) {
      secretTapRef.current.count = 0;
    }
    secretTapRef.current.count += 1;
    secretTapRef.current.lastAt = now;
    if (secretTapRef.current.count >= 5) {
      secretTapRef.current.count = 0;
      onOpenAdminSecret();
    }
  }

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await apiFetch<SearchResults>(`/api/search?q=${encodeURIComponent(trimmed)}`);
        setSearchResults(res);
      } catch {
        setSearchResults(null);
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const hasSearchResults =
    searchResults &&
    (searchResults.clients.length > 0 ||
      searchResults.services.length > 0 ||
      searchResults.products.length > 0 ||
      searchResults.appointments.length > 0 ||
      searchResults.financial.length > 0);

  function jumpTo(view: AppView, focusId?: string) {
    setSearchQuery('');
    setSearchResults(null);
    setSearchOpenMobile(false);
    setNotifOpen(false);
    setMobileDrawerOpen(false);
    onNavigate(view, focusId);
  }

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-[#0B0B0D] text-neutral-950 dark:text-neutral-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0B0B0D] text-white border-r border-neutral-800 z-30">
        <button
          type="button"
          onClick={handleSecretBrandTap}
          className="px-5 py-5 border-b border-neutral-800/90 flex items-center gap-3 text-left w-full select-none cursor-default"
        >
          <CapelliLogo size={34} />
          <div className="min-w-0">
            <span className="font-display text-xl font-semibold tracking-wide text-white block truncate">
              {salonName || 'CAPELLI'}
            </span>
          </div>
        </button>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6" aria-label="Navegação principal">
          {SIDEBAR_GROUPS.map((group) => (
            <div key={group.title}>
              <p className="px-3 mb-2 text-xs font-medium text-neutral-400">{group.title}</p>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => jumpTo(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-neutral-900 text-[#D6B87A] border border-[#C5A059]/40'
                          : 'text-neutral-300 hover:text-white hover:bg-neutral-900/60'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#C5A059]' : 'text-neutral-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-neutral-800/90 space-y-3">
          <PWAInstallButton />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">{user.name}</p>
              <p className="text-xs text-neutral-400 truncate">
                {user.role === 'owner' ? 'Proprietária · Acesso livre' : 'Equipe'}
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-13 lg:h-16 bg-white/95 dark:bg-[#111114]/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleSecretBrandTap}
              aria-label="CAPELLI"
              className="lg:hidden flex items-center gap-2 select-none"
            >
              <CapelliLogo size={28} />
            </button>
            <h1 className="font-display text-xl lg:text-2xl font-semibold text-neutral-950 dark:text-white truncate">
              {VIEW_TITLES[activeView]}
            </h1>
          </div>

          {/* Desktop Global Search */}
          <div className="hidden md:block relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar clientes, serviços, produtos, agenda..."
              aria-label="Pesquisa global"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-sm text-neutral-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
            />

            {searchQuery.trim() && (
              <div className="absolute left-0 right-0 top-12 bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-xl p-3 max-h-96 overflow-y-auto z-50">
                {searching && <p className="text-xs text-neutral-500 py-2">Pesquisando...</p>}
                {!searching && !hasSearchResults && (
                  <p className="text-xs text-neutral-500 py-2">Nenhum resultado encontrado.</p>
                )}
                {searchResults && (
                  <div className="space-y-3 text-sm">
                    {searchResults.clients.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-neutral-500 mb-1">Clientes</p>
                        {searchResults.clients.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => jumpTo('clients', c.id)}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-between cursor-pointer"
                          >
                            <span className="font-medium truncate">{c.full_name}</span>
                            <span className="text-xs text-neutral-500 font-mono-tabular">{c.phone}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.appointments.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-neutral-500 mb-1">Agendamentos</p>
                        {searchResults.appointments.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => jumpTo('agenda', a.date)}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-between cursor-pointer"
                          >
                            <span className="truncate">
                              {a.client_name} · {a.service_name}
                            </span>
                            <span className="text-xs text-neutral-500 font-mono-tabular">
                              {formatDateBr(a.date)} {a.start_time}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.services.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-neutral-500 mb-1">Serviços</p>
                        {searchResults.services.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => jumpTo('services')}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-between cursor-pointer"
                          >
                            <span className="truncate">{s.name}</span>
                            <span className="text-xs text-neutral-500 font-mono-tabular">
                              {formatCurrency(s.price)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.products.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-neutral-500 mb-1">Produtos</p>
                        {searchResults.products.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => jumpTo('inventory')}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-between cursor-pointer"
                          >
                            <span className="truncate">{p.name}</span>
                            <span className="text-xs text-neutral-500 font-mono-tabular">
                              {p.quantity} {p.unit}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.financial.length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-neutral-500 mb-1">Financeiro</p>
                        {searchResults.financial.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => jumpTo('financial')}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-between cursor-pointer"
                          >
                            <span className="truncate">{f.description}</span>
                            <span className="text-xs text-neutral-500 font-mono-tabular">
                              {formatCurrency(f.amount)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right actions: Install + Mobile Search + Notifications + Mobile Menu */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={() => setSearchOpenMobile((v) => !v)}
              aria-label="Pesquisar"
              className="md:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Search className="w-5 h-5" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Notificações"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 relative cursor-pointer"
              >
                <Bell className="w-5 h-5" />
                {notifications.length > 0 && (
                  <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-[#C5A059] text-[#0B0B0D] text-[10px] font-bold flex items-center justify-center font-mono-tabular">
                    {notifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-12 w-80 max-w-[calc(100vw-2rem)] bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-xl p-3 z-50">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-neutral-200 dark:border-neutral-800">
                    <span className="text-sm font-semibold">Notificações</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-neutral-500 py-4 text-center">
                      Nenhum alerta pendente no momento.
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-72 overflow-y-auto">
                      {notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => jumpTo(n.targetView)}
                          className="w-full text-left p-2.5 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                        >
                          <p className="text-xs font-semibold text-neutral-950 dark:text-white">{n.title}</p>
                          <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">{n.detail}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Abrir menu completo"
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Mobile inline search bar when toggled */}
        {searchOpenMobile && (
          <div className="md:hidden bg-white dark:bg-[#111114] border-b border-neutral-200 dark:border-neutral-800 px-4 py-2.5">
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar cliente, serviço, produto..."
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-sm"
            />
            {searchQuery.trim() && searchResults && (
              <div className="mt-2 max-h-60 overflow-y-auto space-y-2 text-sm">
                {searchResults.clients.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => jumpTo('clients', c.id)}
                    className="w-full text-left py-1.5 px-2 rounded bg-neutral-100 dark:bg-neutral-800 flex justify-between"
                  >
                    <span>{c.full_name}</span>
                    <span className="text-xs text-neutral-500">Cliente</span>
                  </button>
                ))}
                {searchResults.appointments.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => jumpTo('agenda', a.date)}
                    className="w-full text-left py-1.5 px-2 rounded bg-neutral-100 dark:bg-neutral-800 flex justify-between"
                  >
                    <span>
                      {a.client_name} · {a.service_name}
                    </span>
                    <span className="text-xs text-neutral-500">{formatDateBr(a.date)}</span>
                  </button>
                ))}
                {searchResults.products.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => jumpTo('inventory')}
                    className="w-full text-left py-1.5 px-2 rounded bg-neutral-100 dark:bg-neutral-800 flex justify-between"
                  >
                    <span>{p.name}</span>
                    <span className="text-xs text-neutral-500">Produto</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (5 required items) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-[#0B0B0D]/95 backdrop-blur-md border-t border-neutral-800 grid grid-cols-5 items-center"
        aria-label="Navegação inferior"
      >
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => jumpTo(tab.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                active ? 'text-[#D6B87A]' : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-medium whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Secondary Menu Drawer */}
      {mobileDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative ml-auto w-72 max-w-[85vw] bg-[#0B0B0D] text-white h-full flex flex-col p-5 z-10 border-l border-neutral-800">
            <div className="flex items-center justify-between pb-4 border-b border-neutral-800">
              <div className="flex items-center gap-2.5">
                <CapelliLogo size={28} />
                <span className="font-display text-lg font-semibold">{salonName || 'CAPELLI'}</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Fechar menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-5">
              {SIDEBAR_GROUPS.map((group) => (
                <div key={group.title}>
                  <p className="text-xs font-medium text-neutral-400 mb-2 px-2">{group.title}</p>
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = activeView === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => jumpTo(item.id)}
                          className={`w-full min-h-[44px] flex items-center gap-3 px-3 rounded-lg text-sm font-medium ${
                            active ? 'bg-neutral-900 text-[#D6B87A]' : 'text-neutral-300 hover:bg-neutral-900'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-neutral-800 space-y-3">
              <PWAInstallButton />
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">{user.name}</p>
                  <p className="text-xs text-neutral-400">
                    {user.role === 'owner' ? 'Proprietária · Acesso livre' : user.email}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
