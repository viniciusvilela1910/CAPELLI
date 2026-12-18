import { useEffect, useState, type FormEvent } from 'react';
import {
  BellRing,
  Bot,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  clearLocalAgendaMessages,
  getLocalAgendaMessages,
  markLocalAgendaActionConfirmed,
  runLocalAgendaChat,
} from '../lib/localAiEngine';
import {
  addDaysIso,
  formatDateBr,
  getAppointmentStatusTextClass,
  getMonthCalendarGrid,
  getTodayIsoDate,
  getWeekDates,
  getWeekdayName,
} from '../lib/format';
import type {
  AgendaAiMessage,
  Appointment,
  AppointmentStatus,
  Client,
  Reminder,
  SalonSettings,
  Service,
} from '../types';

interface AgendaViewProps {
  initialFocusDate?: string;
  initialAction?: string;
  onDataChanged: () => void;
}

const AGENDA_STATUS_OPTIONS: AppointmentStatus[] = [
  'Confirmado',
  'Aguardando confirmação',
  'Concluído',
  'Cancelado',
  'Não compareceu',
];

const QUICK_AI_PROMPTS = [
  'Quais horários estão livres amanhã?',
  'Encontre um horário de duas horas na sexta-feira.',
  'Qual é o próximo horário disponível?',
  'Tenho algum espaço livre hoje à tarde?',
  'Quais são meus compromissos de amanhã?',
  'Quais dias desta semana estão mais ocupados?',
];

export function AgendaView({ initialFocusDate, initialAction, onDataChanged }: AgendaViewProps) {
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('day');
  const [selectedDate, setSelectedDate] = useState(
    initialFocusDate && /^\d{4}-\d{2}-\d{2}$/.test(initialFocusDate) ? initialFocusDate : getTodayIsoDate()
  );
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [settings, setSettings] = useState<SalonSettings | null>(null);
  const [availability, setAvailability] = useState<{
    isOpen: boolean;
    intervals: Array<{ startTime: string; endTime: string; durationMinutes: number; suggestedStarts: string[] }>;
  } | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [remindersOpen, setRemindersOpen] = useState(false);

  // Appointment Form Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<Appointment | null>(null);
  const [fClientId, setFClientId] = useState('');
  const [fServiceId, setFServiceId] = useState('');
  const [fServiceName, setFServiceName] = useState('');
  const [fDate, setFDate] = useState(selectedDate);
  const [fStart, setFStart] = useState('09:00');
  const [fDuration, setFDuration] = useState('60');
  const [fStatus, setFStatus] = useState<AppointmentStatus>('Confirmado');
  const [fNotes, setFNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Reminder Form
  const [remType, setRemType] = useState<'atendimento' | 'confirmacao' | 'reagendamento' | 'proximo'>('confirmacao');
  const [remApptId, setRemApptId] = useState('');
  const [remMsg, setRemMsg] = useState('');

  // Agenda Inteligente AI Chat
  const [aiOpenMobile, setAiOpenMobile] = useState(false);
  const [aiMessages, setAiMessages] = useState<AgendaAiMessage[]>([]);
  const [aiInput, setAiInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  async function loadSchedule(anchor = selectedDate, mode = viewMode) {
    let from = anchor;
    let to = anchor;
    if (mode === 'week') {
      const week = getWeekDates(anchor);
      from = week[0];
      to = week[6];
    } else if (mode === 'month') {
      const [y, m] = anchor.split('-').map(Number);
      const grid = getMonthCalendarGrid(y, m - 1);
      from = grid[0].date;
      to = grid[grid.length - 1].date;
    }

    const [apptRes, availRes, clRes, svRes, setRes, remRes] = await Promise.all([
      apiFetch<{ appointments: Appointment[] }>(`/api/appointments?from=${from}&to=${to}`),
      apiFetch<{
        isOpen: boolean;
        intervals: Array<{ startTime: string; endTime: string; durationMinutes: number; suggestedStarts: string[] }>;
      }>(`/api/appointments/availability?date=${anchor}&duration=30`),
      apiFetch<{ clients: Client[] }>('/api/clients'),
      apiFetch<{ services: Service[] }>('/api/services'),
      apiFetch<{ settings: SalonSettings }>('/api/settings'),
      apiFetch<{ reminders: Reminder[] }>('/api/reminders'),
    ]);

    setAppointments(apptRes.appointments);
    setAvailability({ isOpen: availRes.isOpen, intervals: availRes.intervals });
    setClients(clRes.clients);
    setServices(svRes.services.filter((s) => s.active));
    setSettings(setRes.settings);
    setReminders(remRes.reminders);
  }

  async function loadAiHistory() {
    setAiMessages(getLocalAgendaMessages());
  }

  useEffect(() => {
    loadSchedule(selectedDate, viewMode);
  }, [selectedDate, viewMode]);

  useEffect(() => {
    loadAiHistory();
  }, []);

  useEffect(() => {
    if (initialAction === 'new') {
      openBookingModal(null, selectedDate, '09:00');
    } else if (initialAction?.startsWith('book:')) {
      const [, datePart, timePart] = initialAction.split(':');
      const d = datePart || selectedDate;
      const t = timePart || '09:00';
      setSelectedDate(d);
      openBookingModal(null, d, t);
    }
  }, [initialAction]);

  function openBookingModal(appt: Appointment | null, defaultDate = selectedDate, defaultTime = '09:00') {
    setEditingAppt(appt);
    setFClientId(appt?.clientId ?? clients[0]?.id ?? '');
    setFServiceId(appt?.serviceId ?? '');
    setFServiceName(appt?.serviceName ?? '');
    setFDate(appt?.date ?? defaultDate);
    setFStart(appt?.startTime ?? defaultTime);
    setFDuration(String(appt?.durationMinutes ?? 60));
    setFStatus(appt?.status ?? 'Confirmado');
    setFNotes(appt?.notes ?? '');
    setFormError(null);
    setModalOpen(true);
  }

  async function submitBooking(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        clientId: fClientId,
        serviceId: fServiceId || null,
        serviceName: fServiceName,
        date: fDate,
        startTime: fStart,
        durationMinutes: Number(fDuration) || 60,
        status: fStatus,
        notes: fNotes,
      };
      if (editingAppt) {
        await apiFetch(`/api/appointments/${editingAppt.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/appointments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadSchedule(selectedDate, viewMode);
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Não foi possível salvar o agendamento.');
    } finally {
      setSaving(false);
    }
  }

  async function quickStatusChange(apptId: string, status: AppointmentStatus) {
    await apiFetch(`/api/appointments/${apptId}`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    });
    await loadSchedule(selectedDate, viewMode);
    onDataChanged();
  }

  async function sendAiMessage(textToSend?: string) {
    const msg = (textToSend ?? aiInput).trim();
    if (!msg || aiBusy) return;
    if (!textToSend) setAiInput('');
    setAiError(null);
    setAiBusy(true);
    try {
      const today = getTodayIsoDate();
      const from = addDaysIso(today, -1);
      const to = addDaysIso(today, 21);
      const [apptsRes, clRes, svRes, setRes] = await Promise.all([
        apiFetch<{ appointments: Appointment[] }>(`/api/appointments?from=${from}&to=${to}`),
        apiFetch<{ clients: Client[] }>('/api/clients'),
        apiFetch<{ services: Service[] }>('/api/services'),
        apiFetch<{ settings: SalonSettings }>('/api/settings'),
      ]);

      const res = runLocalAgendaChat(msg, {
        appointments: apptsRes.appointments,
        clients: clRes.clients,
        services: svRes.services.filter((s) => s.active),
        settings: setRes.settings,
      });
      setAiMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Erro ao consultar a Agenda Inteligente.');
    } finally {
      setAiBusy(false);
    }
  }

  async function confirmAiProposal(messageId: string) {
    const targetMsg = aiMessages.find((m) => m.id === messageId);
    const act = targetMsg?.proposedAction;
    if (!act) return;

    setAiError(null);
    setAiBusy(true);
    try {
      if (act.action === 'create') {
        await apiFetch('/api/appointments', {
          method: 'POST',
          body: JSON.stringify({
            clientId: act.clientId,
            serviceId: act.serviceId || null,
            serviceName: act.serviceName || 'Atendimento',
            date: act.date,
            startTime: act.startTime,
            durationMinutes: act.durationMinutes || 60,
            status: 'Confirmado',
            notes: act.notes || 'Agendado via Agenda Inteligente',
          }),
        });
      } else if (act.action === 'reschedule' && act.appointmentId) {
        await apiFetch(`/api/appointments/${act.appointmentId}`, {
          method: 'PUT',
          body: JSON.stringify({
            date: act.date,
            startTime: act.startTime,
            durationMinutes: act.durationMinutes,
          }),
        });
      } else if (act.action === 'cancel' && act.appointmentId) {
        await apiFetch(`/api/appointments/${act.appointmentId}`, {
          method: 'PUT',
          body: JSON.stringify({ status: 'Cancelado' }),
        });
      } else if (act.action === 'update_status' && act.appointmentId && act.status) {
        await apiFetch(`/api/appointments/${act.appointmentId}`, {
          method: 'PUT',
          body: JSON.stringify({ status: act.status }),
        });
      }

      markLocalAgendaActionConfirmed(messageId);
      setAiMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, actionConfirmed: true } : m))
      );
      await loadSchedule(selectedDate, viewMode);
      onDataChanged();
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Não foi possível executar a alteração.');
    } finally {
      setAiBusy(false);
    }
  }

  async function createReminder(e: FormEvent) {
    e.preventDefault();
    const appt = appointments.find((a) => a.id === remApptId);
    await apiFetch('/api/reminders', {
      method: 'POST',
      body: JSON.stringify({
        appointmentId: appt?.id || null,
        clientId: appt?.clientId || null,
        type: remType,
        scheduledFor: appt?.date || selectedDate,
        message: remMsg,
      }),
    });
    setRemMsg('');
    setRemApptId('');
    await loadSchedule(selectedDate, viewMode);
  }

  function stepDate(direction: -1 | 1) {
    if (viewMode === 'day') {
      setSelectedDate(addDaysIso(selectedDate, direction));
    } else if (viewMode === 'week') {
      setSelectedDate(addDaysIso(selectedDate, direction * 7));
    } else {
      const [y, m] = selectedDate.split('-').map(Number);
      const dt = new Date(y, m - 1 + direction, 1);
      setSelectedDate(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-01`);
    }
  }

  const dayScheduleInfo = (() => {
    if (!settings) return null;
    if (settings.businessHours.daysOffDates?.includes(selectedDate)) {
      return { open: false, reason: 'Dia marcado como folga' };
    }
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dow = new Date(y, m - 1, d).getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
    const sched = settings.businessHours[dow];
    if (!sched?.open) return { open: false, reason: 'Dia sem expediente' };
    return {
      open: true,
      hours: `${sched.start} às ${sched.end}`,
      breakWindow: sched.breakStart && sched.breakEnd ? `${sched.breakStart}–${sched.breakEnd}` : null,
    };
  })();

  const dayAppointments = appointments.filter((a) => a.date === selectedDate);
  const weekDates = getWeekDates(selectedDate);
  const [selYear, selMonth] = selectedDate.split('-').map(Number);
  const monthGrid = getMonthCalendarGrid(selYear, selMonth - 1);

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-neutral-100 dark:bg-neutral-900 rounded-lg">
            {(['day', 'week', 'month'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  viewMode === m
                    ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {m === 'day' ? 'Diária' : m === 'week' ? 'Semanal' : 'Mensal'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => stepDate(-1)}
              aria-label="Período anterior"
              className="h-9 w-9 flex items-center justify-center rounded-lg border border-neutral-200 dark:border-neutral-700 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono-tabular"
            />
            <button
              type="button"
              onClick={() => stepDate(1)}
              aria-label="Próximo período"
              className="h-9 w-9 flex items-center justify-center rounded-lg border border-neutral-200 dark:border-neutral-700 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(getTodayIsoDate())}
              className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium cursor-pointer"
            >
              Hoje
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setRemindersOpen((v) => !v)}
            className="min-h-[40px] px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <BellRing className="w-3.5 h-3.5 text-[#A8843E]" />
            <span>Lembretes ({reminders.filter((r) => r.status === 'pendente').length})</span>
          </button>

          <button
            type="button"
            onClick={() => setAiOpenMobile((v) => !v)}
            className="lg:hidden min-h-[40px] px-3 py-1.5 rounded-lg border border-[#C5A059] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Bot className="w-3.5 h-3.5 text-[#A8843E]" />
            <span>Agenda Inteligente</span>
          </button>

          <button
            type="button"
            onClick={() => openBookingModal(null, selectedDate, '09:00')}
            className="min-h-[40px] px-4 py-1.5 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
            <span>Novo agendamento</span>
          </button>
        </div>
      </div>

      {/* Reminders panel */}
      {remindersOpen && (
        <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl font-semibold">Lembretes de Atendimento</h3>
            <button
              type="button"
              onClick={() => setRemindersOpen(false)}
              className="text-xs text-neutral-500 cursor-pointer"
            >
              Fechar
            </button>
          </div>
          <form onSubmit={createReminder} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <select
              value={remType}
              onChange={(e) => setRemType(e.target.value as typeof remType)}
              className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
            >
              <option value="confirmacao">Lembrete de confirmação</option>
              <option value="atendimento">Lembrete de atendimento</option>
              <option value="proximo">Aviso de compromisso próximo</option>
              <option value="reagendamento">Aviso de reagendamento</option>
            </select>
            <select
              value={remApptId}
              onChange={(e) => setRemApptId(e.target.value)}
              className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
            >
              <option value="">Vincular a agendamento (opcional)</option>
              {appointments.map((a) => (
                <option key={a.id} value={a.id}>
                  {formatDateBr(a.date)} {a.startTime} · {a.clientName}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={remMsg}
              onChange={(e) => setRemMsg(e.target.value)}
              placeholder="Texto do lembrete..."
              className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
            />
            <button
              type="submit"
              className="h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
            >
              Criar lembrete
            </button>
          </form>
          {reminders.length === 0 ? (
            <p className="text-xs text-neutral-500">Nenhum lembrete registrado.</p>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {reminders.map((r) => (
                <div key={r.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-medium">
                      {r.clientName ? `${r.clientName} · ` : ''}
                      {r.message}
                    </p>
                    <p className="text-neutral-500 font-mono-tabular">
                      {formatDateBr(r.scheduledFor)} · {r.type} · {r.status}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {r.status === 'pendente' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/reminders/${r.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'concluido' }),
                          });
                          loadSchedule(selectedDate, viewMode);
                        }}
                        className="text-emerald-700 hover:underline cursor-pointer"
                      >
                        Concluir
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/reminders/${r.id}`, { method: 'DELETE' });
                        loadSchedule(selectedDate, viewMode);
                      }}
                      className="text-red-600 hover:underline cursor-pointer"
                    >
                      Remover
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Split: Calendar (left) + Agenda Inteligente AI (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-5">
          {/* DAY VIEW */}
          {viewMode === 'day' && (
            <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-200 dark:border-neutral-800">
                <div>
                  <h2 className="font-display text-2xl font-semibold">
                    {getWeekdayName(selectedDate)} · {formatDateBr(selectedDate)}
                  </h2>
                  <p className="text-xs text-neutral-500 mt-0.5">
                    {dayScheduleInfo?.open
                      ? `Funcionamento: ${dayScheduleInfo.hours}${
                          dayScheduleInfo.breakWindow ? ` · Intervalo: ${dayScheduleInfo.breakWindow}` : ''
                        }`
                      : dayScheduleInfo?.reason || 'Fechado'}
                  </p>
                </div>
                <span className="text-xs font-mono-tabular text-neutral-500">
                  {dayAppointments.filter((a) => a.status !== 'Cancelado').length} atendimentos ativos
                </span>
              </div>

              {/* Appointments List */}
              {dayAppointments.length === 0 ? (
                <p className="text-sm text-neutral-500 py-4">Nenhum agendamento registrado para este dia.</p>
              ) : (
                <div className="space-y-3">
                  {dayAppointments.map((appt) => (
                    <div
                      key={appt.id}
                      className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/50 space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-mono-tabular font-semibold text-[#A8843E]">
                            {appt.startTime} – {appt.endTime} ({appt.durationMinutes} min)
                          </p>
                          <p className="text-base font-semibold mt-0.5">{appt.clientName}</p>
                          <p className="text-sm text-neutral-600 dark:text-neutral-300">{appt.serviceName}</p>
                        </div>

                        <div className="flex flex-col items-end gap-1.5">
                          <span className={`text-xs font-semibold ${getAppointmentStatusTextClass(appt.status)}`}>
                            {appt.status}
                          </span>
                          <select
                            value={appt.status}
                            onChange={(e) => quickStatusChange(appt.id, e.target.value as AppointmentStatus)}
                            aria-label="Alterar status do agendamento"
                            className="h-8 px-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                          >
                            {AGENDA_STATUS_OPTIONS.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {appt.notes && <p className="text-xs text-neutral-500">{appt.notes}</p>}

                      <div className="flex flex-wrap gap-3 pt-1 text-xs">
                        <button
                          type="button"
                          onClick={() => openBookingModal(appt)}
                          className="font-medium text-neutral-800 dark:text-neutral-200 hover:underline cursor-pointer"
                        >
                          Editar / Reagendar
                        </button>
                        {appt.status !== 'Cancelado' && (
                          <button
                            type="button"
                            onClick={() => quickStatusChange(appt.id, 'Cancelado')}
                            className="text-red-600 hover:underline cursor-pointer"
                          >
                            Cancelar horário
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Free Slots */}
              <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800">
                <div className="flex items-center gap-2 mb-3">
                  <Clock className="w-4 h-4 text-[#A8843E]" />
                  <h3 className="text-sm font-semibold">Horários livres neste dia</h3>
                </div>
                {!availability?.isOpen ? (
                  <p className="text-xs text-neutral-500">Salão fechado ou de folga nesta data.</p>
                ) : availability.intervals.length === 0 ? (
                  <p className="text-xs text-neutral-500">Não há janelas livres disponíveis.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {availability.intervals.map((iv, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => openBookingModal(null, selectedDate, iv.startTime)}
                        className="p-3 rounded-lg border border-dashed border-neutral-300 dark:border-neutral-700 hover:border-[#C5A059] text-left transition-colors cursor-pointer"
                      >
                        <p className="text-sm font-mono-tabular font-semibold">
                          {iv.startTime} – {iv.endTime}
                        </p>
                        <p className="text-xs text-neutral-500">{iv.durationMinutes} min disponíveis · Clique para agendar</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* WEEK VIEW */}
          {viewMode === 'week' && (
            <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
              <h2 className="font-display text-2xl font-semibold">Visão Semanal</h2>
              <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {weekDates.map((dStr) => {
                  const list = appointments.filter((a) => a.date === dStr);
                  const isToday = dStr === getTodayIsoDate();
                  return (
                    <div key={dStr} className="py-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDate(dStr);
                            setViewMode('day');
                          }}
                          className="text-sm font-semibold hover:text-[#A8843E] cursor-pointer"
                        >
                          {getWeekdayName(dStr)} · {formatDateBr(dStr)} {isToday ? '(Hoje)' : ''}
                        </button>
                        <button
                          type="button"
                          onClick={() => openBookingModal(null, dStr, '09:00')}
                          className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                        >
                          + Agendar
                        </button>
                      </div>
                      {list.length === 0 ? (
                        <p className="text-xs text-neutral-400">Sem agendamentos</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {list.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => openBookingModal(a)}
                              className="p-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 text-left hover:border-[#C5A059] cursor-pointer"
                            >
                              <p className="text-xs font-mono-tabular font-semibold">
                                {a.startTime}–{a.endTime} ·{' '}
                                <span className={getAppointmentStatusTextClass(a.status)}>{a.status}</span>
                              </p>
                              <p className="text-xs font-medium mt-0.5 truncate">{a.clientName}</p>
                              <p className="text-[11px] text-neutral-500 truncate">{a.serviceName}</p>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* MONTH VIEW */}
          {viewMode === 'month' && (
            <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
              <h2 className="font-display text-2xl font-semibold">
                {new Date(selYear, selMonth - 1, 1).toLocaleDateString('pt-BR', {
                  month: 'long',
                  year: 'numeric',
                })}
              </h2>
              <div className="grid grid-cols-7 gap-1 text-center text-xs text-neutral-500 pb-1">
                {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((w) => (
                  <div key={w}>{w}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {monthGrid.map((cell) => {
                  const count = appointments.filter(
                    (a) => a.date === cell.date && a.status !== 'Cancelado'
                  ).length;
                  const isSel = cell.date === selectedDate;
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      onClick={() => {
                        setSelectedDate(cell.date);
                        setViewMode('day');
                      }}
                      className={`min-h-[60px] p-1.5 rounded-lg border text-left flex flex-col justify-between transition-colors cursor-pointer ${
                        isSel
                          ? 'border-[#C5A059] bg-[#C5A059]/10'
                          : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                      } ${!cell.inMonth ? 'opacity-40' : ''}`}
                    >
                      <span className="text-xs font-mono-tabular font-medium">
                        {cell.date.slice(8, 10)}
                      </span>
                      {count > 0 && (
                        <span className="text-[11px] font-mono-tabular text-[#A8843E] font-semibold">
                          {count} agend.
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: AGENDA INTELIGENTE AI */}
        <aside
          className={`lg:col-span-5 bg-[#0B0B0D] text-white border border-neutral-800 rounded-xl flex flex-col h-[640px] ${
            aiOpenMobile ? 'block' : 'hidden lg:flex'
          }`}
        >
          <div className="p-4 border-b border-neutral-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-neutral-900 border border-[#C5A059]/50 flex items-center justify-center">
                <CalendarIcon className="w-4 h-4 text-[#C5A059]" />
              </div>
              <div>
                <h2 className="font-display text-xl font-semibold">Agenda Inteligente</h2>
                <p className="text-[11px] text-neutral-400">Conectada aos horários reais do salão</p>
              </div>
            </div>
            {aiMessages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearLocalAgendaMessages();
                  setAiMessages([]);
                }}
                title="Limpar conversa"
                className="text-neutral-400 hover:text-white p-1.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {aiMessages.length === 0 && (
              <div className="space-y-3">
                <p className="text-xs text-neutral-300 leading-relaxed">
                  Consulte horários disponíveis, encontre encaixes considerando a duração de cada serviço ou
                  peça para reagendar uma cliente. Toda alteração exige sua confirmação.
                </p>
                <div className="space-y-1.5">
                  <p className="text-[11px] text-neutral-400">Perguntas rápidas:</p>
                  {QUICK_AI_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendAiMessage(q)}
                      className="w-full text-left px-3 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs text-neutral-200 transition-colors cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {aiMessages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-[#C5A059] text-[#0B0B0D] font-medium'
                      : 'bg-neutral-900 text-neutral-100 border border-neutral-800'
                  }`}
                >
                  {m.content}
                </div>

                {m.role === 'assistant' && m.proposedAction && (
                  <div className="mt-2 w-full max-w-[92%] p-3 rounded-xl bg-neutral-900/90 border border-[#C5A059]/60 space-y-2.5">
                    <p className="text-xs font-semibold text-[#D6B87A]">Alteração proposta para confirmação</p>
                    <p className="text-xs text-neutral-200">{m.proposedAction.summary}</p>
                    {m.actionConfirmed ? (
                      <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                        <Check className="w-3.5 h-3.5" />
                        Alteração confirmada e aplicada na agenda.
                      </p>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={aiBusy}
                          onClick={() => confirmAiProposal(m.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#C5A059] text-[#0B0B0D] text-xs font-semibold cursor-pointer"
                        >
                          Confirmar alteração
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setAiMessages((prev) =>
                              prev.map((x) => (x.id === m.id ? { ...x, proposedAction: null } : x))
                            )
                          }
                          className="px-3 py-1.5 rounded-lg border border-neutral-700 text-xs text-neutral-300 cursor-pointer"
                        >
                          Dispensar
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {aiBusy && (
              <div className="text-xs text-[#D6B87A]">Consultando agenda real...</div>
            )}
            {aiError && (
              <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800 text-xs text-red-200">
                {aiError}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendAiMessage();
            }}
            className="p-3 border-t border-neutral-800 flex gap-2"
          >
            <input
              type="text"
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              placeholder="Pergunte sobre horários, encaixes ou clientes..."
              className="flex-1 h-10 px-3 rounded-lg bg-neutral-900 border border-neutral-700 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:ring-1 focus:ring-[#C5A059]"
            />
            <button
              type="submit"
              disabled={aiBusy || !aiInput.trim()}
              aria-label="Enviar consulta"
              className="h-10 w-10 rounded-lg bg-[#C5A059] text-[#0B0B0D] flex items-center justify-center disabled:opacity-40 cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      </div>

      {/* Modal: Create / Edit Appointment */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-2xl font-semibold">
                {editingAppt ? 'Editar / Reagendar atendimento' : 'Novo agendamento'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-neutral-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {formError}
              </div>
            )}

            <form onSubmit={submitBooking} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">Cliente *</label>
                <select
                  required
                  value={fClientId}
                  onChange={(e) => setFClientId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                >
                  <option value="">Selecionar cliente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.phone})
                    </option>
                  ))}
                </select>
                {clients.length === 0 && (
                  <p className="text-xs text-amber-600 mt-1">
                    Cadastre uma cliente na aba Clientes antes de criar um agendamento.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Serviço cadastrado</label>
                <select
                  value={fServiceId}
                  onChange={(e) => {
                    const sid = e.target.value;
                    setFServiceId(sid);
                    const svc = services.find((s) => s.id === sid);
                    if (svc) {
                      setFServiceName(svc.name);
                      setFDuration(String(svc.durationMinutes));
                    }
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                >
                  <option value="">Selecionar serviço ou digitar abaixo...</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.durationMinutes} min)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Nome do serviço *</label>
                <input
                  type="text"
                  required
                  value={fServiceName}
                  onChange={(e) => setFServiceName(e.target.value)}
                  placeholder="Ex.: Corte e Escova"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={fDate}
                    onChange={(e) => setFDate(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Início *</label>
                  <input
                    type="time"
                    required
                    value={fStart}
                    onChange={(e) => setFStart(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Duração (min)</label>
                  <input
                    type="number"
                    min="10"
                    step="5"
                    required
                    value={fDuration}
                    onChange={(e) => setFDuration(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Status</label>
                <select
                  value={fStatus}
                  onChange={(e) => setFStatus(e.target.value as AppointmentStatus)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                >
                  {AGENDA_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={fNotes}
                  onChange={(e) => setFNotes(e.target.value)}
                  className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium cursor-pointer"
                >
                  {saving ? 'Verificando horário...' : 'Salvar agendamento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
