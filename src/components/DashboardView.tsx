import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CalendarPlus,
  Clock,
  CreditCard,
  Lock,
  PackagePlus,
  Scissors,
  Target,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrency, formatDateBr, getAppointmentStatusTextClass } from '../lib/format';
import type { Appointment, AppView, SalonGoals } from '../types';

interface DashboardData {
  today: string;
  clientsCount: number;
  todayAppointments: Appointment[];
  upcomingAppointments: Appointment[];
  availableSlotsToday: {
    isOpen: boolean;
    intervals: Array<{ startTime: string; endTime: string; durationMinutes: number; suggestedStarts: string[] }>;
  };
  todayRevenue: number;
  weekRevenue: number;
  monthRevenue: number;
  monthEstimatedProfit: number;
  topServices: Array<{ name: string; count: number; revenue: number }>;
  lowStockProducts: Array<{
    id: string;
    name: string;
    brand: string;
    quantity: number;
    unit: string;
    minQuantity: number;
  }>;
  recentServedClients: Array<{
    clientId: string;
    fullName: string;
    phone: string;
    lastProcedure: string;
    lastDate: string;
    priceCharged: number;
  }>;
  goals: SalonGoals;
}

interface DashboardViewProps {
  onQuickNavigate: (view: AppView, action?: string) => void;
  showRevenue?: boolean;
  onOpenAdminSecret?: () => void;
}

export function DashboardView({
  onQuickNavigate,
  showRevenue = true,
  onOpenAdminSecret,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<DashboardData>('/api/dashboard');
        if (active) setData(res);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Erro ao carregar painel.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((k) => (
            <div
              key={k}
              className="h-28 rounded-xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 animate-pulse"
            />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
        {error || 'Não foi possível carregar o resumo.'}
      </div>
    );
  }

  const dayGoalPct =
    data.goals.daily > 0 ? Math.min(100, Math.round((data.todayRevenue / data.goals.daily) * 100)) : 0;
  const weekGoalPct =
    data.goals.weekly > 0 ? Math.min(100, Math.round((data.weekRevenue / data.goals.weekly) * 100)) : 0;
  const monthGoalPct =
    data.goals.monthly > 0 ? Math.min(100, Math.round((data.monthRevenue / data.goals.monthly) * 100)) : 0;

  return (
    <div className="space-y-8">
      {/* Quick Shortcuts */}
      <section aria-label="Atalhos rápidos">
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => onQuickNavigate('clients', 'new')}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-[#0B0B0D] text-sm font-medium flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4 text-[#C5A059]" />
            <span>Cadastrar cliente</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickNavigate('agenda', 'new')}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-sm font-medium flex items-center gap-2 hover:border-[#C5A059] transition-colors cursor-pointer whitespace-nowrap"
          >
            <CalendarPlus className="w-4 h-4 text-[#A8843E]" />
            <span>Criar agendamento</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickNavigate('financial', 'new')}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-sm font-medium flex items-center gap-2 hover:border-[#C5A059] transition-colors cursor-pointer whitespace-nowrap"
          >
            <CreditCard className="w-4 h-4 text-[#A8843E]" />
            <span>Registrar pagamento</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickNavigate('services', 'new')}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-sm font-medium flex items-center gap-2 hover:border-[#C5A059] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Scissors className="w-4 h-4 text-[#A8843E]" />
            <span>Cadastrar serviço</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickNavigate('inventory', 'new')}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-sm font-medium flex items-center gap-2 hover:border-[#C5A059] transition-colors cursor-pointer whitespace-nowrap"
          >
            <PackagePlus className="w-4 h-4 text-[#A8843E]" />
            <span>Cadastrar produto</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickNavigate('calculator')}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-sm font-medium flex items-center gap-2 hover:border-[#C5A059] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Calculator className="w-4 h-4 text-[#A8843E]" />
            <span>Calculadora</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickNavigate('financial', 'goals')}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-white dark:bg-[#16161A] border border-neutral-200 dark:border-neutral-800 text-sm font-medium flex items-center gap-2 hover:border-[#C5A059] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Target className="w-4 h-4 text-[#A8843E]" />
            <span>Metas</span>
          </button>
        </div>
      </section>

      {/* Primary KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">Clientes cadastradas</p>
          <p className="text-3xl font-semibold mt-2 font-mono-tabular">{data.clientsCount}</p>
          <p className="text-xs text-neutral-500 mt-2">Base ativa do salão</p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">Agendamentos de hoje</p>
          <p className="text-3xl font-semibold mt-2 font-mono-tabular">{data.todayAppointments.length}</p>
          <p className="text-xs text-neutral-500 mt-2">{formatDateBr(data.today)}</p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Quanto fez hoje</p>
            <button
              type="button"
              onClick={() => onQuickNavigate('financial', 'goals')}
              className="text-[11px] font-medium text-[#A8843E] hover:underline cursor-pointer"
            >
              Metas
            </button>
          </div>
          <p className="text-3xl font-semibold mt-2 font-mono-tabular text-neutral-950 dark:text-white">
            {showRevenue ? formatCurrency(data.todayRevenue) : '••••'}
          </p>
          <p className="text-xs text-neutral-500 mt-2 font-mono-tabular">
            {showRevenue
              ? `Meta dia: ${formatCurrency(data.goals.daily)} (${dayGoalPct}%)`
              : 'Oculto pelo modo privado ADM'}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-[#0B0B0D] text-white border border-neutral-800">
          <p className="text-xs text-neutral-400">Faturamento da semana e mês</p>
          <p className="text-3xl font-semibold mt-2 font-mono-tabular text-[#D6B87A]">
            {showRevenue ? formatCurrency(data.monthRevenue) : '••••'}
          </p>
          <p className="text-xs text-neutral-300 mt-2 font-mono-tabular">
            {showRevenue
              ? `Sem.: ${formatCurrency(data.weekRevenue)} (${weekGoalPct}%) · Mês: ${monthGoalPct}%`
              : 'Valores financeiros ocultos pelo ADM'}
          </p>
        </div>
      </section>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Today's & Upcoming Appointments + Free Slots */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-2xl font-semibold">Próximos atendimentos</h2>
              <button
                type="button"
                onClick={() => onQuickNavigate('agenda')}
                className="text-xs font-medium text-[#A8843E] hover:underline cursor-pointer"
              >
                Abrir agenda completa
              </button>
            </div>

            {data.upcomingAppointments.length === 0 ? (
              <div className="py-8 text-center border-t border-neutral-100 dark:border-neutral-800">
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Nenhum compromisso futuro marcado ainda.
                </p>
                <button
                  type="button"
                  onClick={() => onQuickNavigate('agenda', 'new')}
                  className="mt-3 px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
                >
                  Agendar primeiro atendimento
                </button>
              </div>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {data.upcomingAppointments.map((appt) => (
                  <div key={appt.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{appt.clientName}</p>
                      <p className="text-xs text-neutral-500 mt-0.5 truncate">
                        {appt.serviceName} · {appt.durationMinutes} min
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-mono-tabular font-medium">
                        {formatDateBr(appt.date)} · {appt.startTime}–{appt.endTime}
                      </p>
                      <p className={`text-xs mt-0.5 font-medium ${getAppointmentStatusTextClass(appt.status)}`}>
                        {appt.status}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#A8843E]" />
                <h2 className="font-display text-2xl font-semibold">Horários disponíveis hoje</h2>
              </div>
              <span className="text-xs text-neutral-500 font-mono-tabular">{formatDateBr(data.today)}</span>
            </div>

            {!data.availableSlotsToday.isOpen ? (
              <p className="text-sm text-neutral-500 py-3">
                Hoje está configurado como dia sem atendimento ou folga nas configurações.
              </p>
            ) : data.availableSlotsToday.intervals.length === 0 ? (
              <p className="text-sm text-neutral-500 py-3">Agenda de hoje totalmente preenchida.</p>
            ) : (
              <div className="space-y-2.5">
                {data.availableSlotsToday.intervals.map((iv, idx) => (
                  <div
                    key={idx}
                    className="py-2.5 border-b border-neutral-100 dark:border-neutral-800 last:border-0 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-medium font-mono-tabular">
                        {iv.startTime} às {iv.endTime}
                      </p>
                      <p className="text-xs text-neutral-500">{iv.durationMinutes} minutos livres</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onQuickNavigate('agenda', `book:${data.today}:${iv.startTime}`)}
                      className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C5A059] cursor-pointer"
                    >
                      Reservar às {iv.startTime}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Top Services, Low Stock, Recent Clients */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-2xl font-semibold">Serviços mais realizados</h2>
              <button
                type="button"
                onClick={() => onQuickNavigate('services')}
                className="text-xs font-medium text-[#A8843E] hover:underline cursor-pointer"
              >
                Gerenciar
              </button>
            </div>
            {data.topServices.length === 0 ? (
              <p className="text-sm text-neutral-500 py-3">
                Os serviços aparecerão aqui conforme os procedimentos forem registrados.
              </p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {data.topServices.map((svc) => (
                  <div key={svc.name} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium">{svc.name}</p>
                      <p className="text-xs text-neutral-500">{svc.count} realizações</p>
                    </div>
                    <p className="text-sm font-mono-tabular font-medium">{formatCurrency(svc.revenue)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <h2 className="font-display text-2xl font-semibold">Produtos com estoque baixo</h2>
              </div>
              <button
                type="button"
                onClick={() => onQuickNavigate('inventory')}
                className="text-xs font-medium text-[#A8843E] hover:underline cursor-pointer"
              >
                Ver estoque
              </button>
            </div>
            {data.lowStockProducts.length === 0 ? (
              <p className="text-sm text-neutral-500 py-3">Nenhum produto abaixo do estoque mínimo.</p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {data.lowStockProducts.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium">{p.name}</p>
                      <p className="text-xs text-neutral-500">{p.brand || 'Sem marca informada'}</p>
                    </div>
                    <span className="text-xs font-mono-tabular text-amber-700 dark:text-amber-400 font-semibold">
                      {p.quantity} {p.unit} (mín. {p.minQuantity})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-2xl font-semibold">Últimos clientes atendidos</h2>
              <button
                type="button"
                onClick={() => onQuickNavigate('clients')}
                className="text-xs font-medium text-[#A8843E] hover:underline cursor-pointer"
              >
                Ver todas
              </button>
            </div>
            {data.recentServedClients.length === 0 ? (
              <p className="text-sm text-neutral-500 py-3">Nenhum atendimento registrado ainda.</p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {data.recentServedClients.map((c, idx) => (
                  <button
                    key={`${c.clientId}-${idx}`}
                    type="button"
                    onClick={() => onQuickNavigate('clients', c.clientId)}
                    className="w-full text-left py-2.5 flex items-center justify-between hover:bg-neutral-50 dark:hover:bg-neutral-900/40 rounded px-1 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{c.fullName}</p>
                      <p className="text-xs text-neutral-500 truncate">
                        {c.lastProcedure} · {formatDateBr(c.lastDate)}
                      </p>
                    </div>
                    <span className="text-xs font-mono-tabular font-medium shrink-0">
                      {formatCurrency(c.priceCharged)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {onOpenAdminSecret && (
        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onOpenAdminSecret}
            className="inline-flex items-center gap-1.5 text-[11px] text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 transition-colors cursor-pointer py-1 px-2"
            title="Acesso administrativo"
          >
            <Lock className="w-3 h-3" />
            <span>Código secreto · ADM</span>
          </button>
        </div>
      )}
    </div>
  );
}
