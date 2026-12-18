import { useEffect, useState, type FormEvent } from 'react';
import { Download, KeyRound, Shield, Upload, UserPlus } from 'lucide-react';
import { apiFetch, downloadTextFile, toCsv } from '../lib/api';
import { formatDateBr, getTodayIsoDate } from '../lib/format';
import type { AuthUser, Client, SalonSettings } from '../types';

interface SettingsViewProps {
  currentUser: AuthUser;
  onSettingsUpdated: (settings: SalonSettings) => void;
}

const WEEKDAYS: Array<{ key: 0 | 1 | 2 | 3 | 4 | 5 | 6; label: string }> = [
  { key: 0, label: 'Domingo' },
  { key: 1, label: 'Segunda-feira' },
  { key: 2, label: 'Terça-feira' },
  { key: 3, label: 'Quarta-feira' },
  { key: 4, label: 'Quinta-feira' },
  { key: 5, label: 'Sexta-feira' },
  { key: 6, label: 'Sábado' },
];

export function SettingsView({ currentUser, onSettingsUpdated }: SettingsViewProps) {
  const [settings, setSettings] = useState<SalonSettings | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [newDayOff, setNewDayOff] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Password Change
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');

  // Team User Create (Owner only)
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('');
  const [uRole, setURole] = useState<'staff' | 'owner'>('staff');

  async function loadAll() {
    const sRes = await apiFetch<{ settings: SalonSettings }>('/api/settings');
    setSettings(sRes.settings);
    if (currentUser.role === 'owner') {
      const uRes = await apiFetch<{ users: AuthUser[] }>('/api/auth/users');
      setUsers(uRes.users);
    }
  }

  useEffect(() => {
    loadAll();
  }, [currentUser.role]);

  async function saveSettings(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setErrorMsg(null);
    const res = await apiFetch<{ settings: SalonSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    setSettings(res.settings);
    onSettingsUpdated(res.settings);
    setSavedNotice('Configurações salvas com sucesso.');
    setTimeout(() => setSavedNotice(null), 2500);
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }),
      });
      setCurPass('');
      setNewPass('');
      setSavedNotice('Senha alterada com sucesso.');
      setTimeout(() => setSavedNotice(null), 2500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao alterar senha.');
    }
  }

  async function addTeamUser(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await apiFetch('/api/auth/users', {
        method: 'POST',
        body: JSON.stringify({ name: uName, email: uEmail, password: uPass, role: uRole }),
      });
      setUName('');
      setUEmail('');
      setUPass('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao cadastrar usuário.');
    }
  }

  async function exportFullBackup() {
    const payload = await apiFetch<unknown>('/api/backup/export');
    downloadTextFile(
      `capelli-backup-${getTodayIsoDate()}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
  }

  async function exportClientsCsv() {
    const res = await apiFetch<{ clients: Client[] }>('/api/clients');
    const csv = toCsv(
      ['Nome Completo', 'Telefone', 'Tipo de Cabelo', 'Preferências', 'Observações', 'Pontos'],
      res.clients.map((c) => [
        c.fullName,
        c.phone,
        c.hairType,
        c.preferences,
        c.notes,
        c.loyaltyPoints,
      ])
    );
    downloadTextFile(`capelli-clientes-${getTodayIsoDate()}.csv`, csv, 'text/csv;charset=utf-8');
  }

  async function restoreBackupFile(file: File | undefined) {
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      await apiFetch('/api/backup/restore', {
        method: 'POST',
        body: JSON.stringify(json),
      });
      setSavedNotice('Backup restaurado com sucesso.');
      setTimeout(() => setSavedNotice(null), 3000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao restaurar arquivo de backup.');
    }
  }

  if (!settings) {
    return <p className="text-sm text-neutral-500 py-8">Carregando configurações...</p>;
  }

  return (
    <div className="space-y-8">
      {savedNotice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-700 dark:text-emerald-300">
          {savedNotice}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <form onSubmit={saveSettings} className="space-y-6">
        {/* Salon Info & Appearance */}
        <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-2xl font-semibold">Dados do Salão e Aparência</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Nome do salão</label>
              <input
                type="text"
                value={settings.salonName}
                onChange={(e) => setSettings({ ...settings, salonName: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Slogan</label>
              <input
                type="text"
                value={settings.slogan}
                onChange={(e) => setSettings({ ...settings, slogan: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Telefone do salão</label>
              <input
                type="text"
                value={settings.phone}
                onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tema visual</label>
              <select
                value={settings.theme}
                onChange={(e) =>
                  setSettings({ ...settings, theme: e.target.value === 'dark' ? 'dark' : 'light' })
                }
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              >
                <option value="light">Claro (Branco e Preto)</option>
                <option value="dark">Escuro (Preto Obsidian e Dourado)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Tom de resposta da EVO AI</label>
              <input
                type="text"
                value={settings.evoAiTone}
                onChange={(e) => setSettings({ ...settings, evoAiTone: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Aviso padrão de estoque baixo</label>
              <input
                type="number"
                min="0"
                value={settings.stockLowThreshold}
                onChange={(e) =>
                  setSettings({ ...settings, stockLowThreshold: Number(e.target.value) || 0 })
                }
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
              />
            </div>
          </div>
        </div>

        {/* Business Hours, Breaks & Days Off */}
        <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-4">
          <div>
            <h2 className="font-display text-2xl font-semibold">
              Horários de Funcionamento, Intervalos e Folgas
            </h2>
            <p className="text-xs text-neutral-500">
              A Agenda Inteligente respeita automaticamente estes horários, pausas e dias de folga.
            </p>
          </div>

          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {WEEKDAYS.map(({ key, label }) => {
              const day = settings.businessHours[key];
              return (
                <div key={key} className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs">
                  <label className="sm:col-span-3 flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={day.open}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          businessHours: {
                            ...settings.businessHours,
                            [key]: { ...day, open: e.target.checked },
                          },
                        })
                      }
                      className="w-4 h-4 accent-[#C5A059]"
                    />
                    <span>{label}</span>
                  </label>

                  {day.open ? (
                    <div className="sm:col-span-9 flex flex-wrap items-center gap-2">
                      <span>Expediente:</span>
                      <input
                        type="time"
                        value={day.start}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            businessHours: {
                              ...settings.businessHours,
                              [key]: { ...day, start: e.target.value },
                            },
                          })
                        }
                        className="h-8 px-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-mono-tabular"
                      />
                      <span>às</span>
                      <input
                        type="time"
                        value={day.end}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            businessHours: {
                              ...settings.businessHours,
                              [key]: { ...day, end: e.target.value },
                            },
                          })
                        }
                        className="h-8 px-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-mono-tabular"
                      />
                      <span className="ml-2">Intervalo:</span>
                      <input
                        type="time"
                        value={day.breakStart}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            businessHours: {
                              ...settings.businessHours,
                              [key]: { ...day, breakStart: e.target.value },
                            },
                          })
                        }
                        className="h-8 px-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-mono-tabular"
                      />
                      <span>às</span>
                      <input
                        type="time"
                        value={day.breakEnd}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            businessHours: {
                              ...settings.businessHours,
                              [key]: { ...day, breakEnd: e.target.value },
                            },
                          })
                        }
                        className="h-8 px-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-mono-tabular"
                      />
                    </div>
                  ) : (
                    <span className="sm:col-span-9 text-neutral-400">Fechado</span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
            <p className="text-xs font-medium">Datas específicas de folga / feriado</p>
            <div className="flex gap-2">
              <input
                type="date"
                value={newDayOff}
                onChange={(e) => setNewDayOff(e.target.value)}
                className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newDayOff) return;
                  if (!settings.businessHours.daysOffDates.includes(newDayOff)) {
                    setSettings({
                      ...settings,
                      businessHours: {
                        ...settings.businessHours,
                        daysOffDates: [...settings.businessHours.daysOffDates, newDayOff].sort(),
                      },
                    });
                  }
                  setNewDayOff('');
                }}
                className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs cursor-pointer"
              >
                Adicionar folga
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {settings.businessHours.daysOffDates.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() =>
                    setSettings({
                      ...settings,
                      businessHours: {
                        ...settings.businessHours,
                        daysOffDates: settings.businessHours.daysOffDates.filter((x) => x !== d),
                      },
                    })
                  }
                  className="px-2.5 py-1 rounded bg-neutral-100 dark:bg-neutral-800 text-xs font-mono-tabular cursor-pointer"
                >
                  {formatDateBr(d)} ×
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Notifications */}
        <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-3">
          <h2 className="font-display text-2xl font-semibold">Preferências de Notificações</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm">
            {(
              [
                ['upcomingAppointments', 'Próximos atendimentos'],
                ['nearTimes', 'Horários próximos'],
                ['lowStock', 'Produtos com estoque baixo'],
                ['goalsReached', 'Metas alcançadas'],
                ['pendingPayments', 'Pagamentos pendentes'],
                ['scheduleChanges', 'Alterações na agenda'],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.notifications[k]}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      notifications: { ...settings.notifications, [k]: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-[#C5A059]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="px-6 h-11 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium cursor-pointer"
          >
            Salvar todas as configurações
          </button>
        </div>
      </form>

      {/* Account Security & Team */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#A8843E]" />
            <h3 className="font-display text-xl font-semibold">Alterar minha senha</h3>
          </div>
          <form onSubmit={changePassword} className="space-y-3">
            <input
              type="password"
              required
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              placeholder="Senha atual"
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
            />
            <input
              type="password"
              required
              minLength={6}
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder="Nova senha (mín. 6 caracteres)"
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
            />
            <button
              type="submit"
              className="w-full h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
            >
              Atualizar senha
            </button>
          </form>
        </div>

        {currentUser.role === 'owner' && (
          <div className="lg:col-span-7 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#A8843E]" />
              <h3 className="font-display text-xl font-semibold">Usuários Autorizados</h3>
            </div>
            <form onSubmit={addTeamUser} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                required
                value={uName}
                onChange={(e) => setUName(e.target.value)}
                placeholder="Nome"
                className="h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              />
              <input
                type="email"
                required
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                placeholder="E-mail"
                className="h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              />
              <input
                type="password"
                required
                minLength={6}
                value={uPass}
                onChange={(e) => setUPass(e.target.value)}
                placeholder="Senha"
                className="h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              />
              <button
                type="submit"
                className="h-9 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
              >
                Adicionar
              </button>
            </form>
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {users.map((u) => (
                <div key={u.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-semibold">{u.name}</span> · {u.email} (
                    {u.role === 'owner' ? 'Proprietária' : 'Equipe'})
                  </div>
                  {u.id !== currentUser.id && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/auth/users/${u.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ active: !u.active }),
                        });
                        loadAll();
                      }}
                      className={u.active ? 'text-red-600 cursor-pointer' : 'text-emerald-600 cursor-pointer'}
                    >
                      {u.active ? 'Desativar' : 'Reativar'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Backup, Export & LGPD */}
      {currentUser.role === 'owner' && (
        <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#A8843E]" />
            <h3 className="font-display text-2xl font-semibold">Backup, Exportação e LGPD</h3>
          </div>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
            Todos os dados de clientes, procedimentos, fotos e movimentações financeiras são armazenados
            exclusivamente no servidor privado do salão e acessíveis somente mediante autenticação. Você pode
            exportar dados individuais de qualquer cliente pela sua ficha (LGPD Art. 18) ou realizar backups
            completos abaixo.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={exportFullBackup}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>Fazer backup completo (JSON)</span>
            </button>
            <button
              type="button"
              onClick={exportClientsCsv}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar lista de clientes (CSV)</span>
            </button>
            <label className="min-h-[40px] px-4 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Restaurar backup (JSON)</span>
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => restoreBackupFile(e.target.files?.[0])}
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
