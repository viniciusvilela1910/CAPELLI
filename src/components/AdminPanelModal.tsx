import { useState, type FormEvent } from 'react';
import {
  Check,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch, downloadTextFile } from '../lib/api';
import type { SalonSettings } from '../types';

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  onSettingsUpdated: (settings: SalonSettings) => void;
}

export function AdminPanelModal({ open, onClose, onSettingsUpdated }: AdminPanelModalProps) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [draft, setDraft] = useState<SalonSettings | null>(null);

  const [saving, setSaving] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);

  if (!open) return null;

  function resetAndClose() {
    setPin('');
    setShowPin(false);
    setUnlockError(null);
    setAdminToken(null);
    setDraft(null);
    setNewPin('');
    setConfirmPin('');
    setFeedback(null);
    setPanelError(null);
    onClose();
  }

  async function handleUnlock(e: FormEvent) {
    e.preventDefault();
    if (!pin.trim() || unlocking) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      const res = await apiFetch<{ adminToken: string; settings: SalonSettings }>('/api/admin/unlock', {
        method: 'POST',
        body: JSON.stringify({ pin: pin.trim() }),
      });
      setAdminToken(res.adminToken);
      setDraft(res.settings);
      setPin('');
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Senha administrativa inválida.');
    } finally {
      setUnlocking(false);
    }
  }

  async function saveAdminSettings(e: FormEvent) {
    e.preventDefault();
    if (!adminToken || !draft || saving) return;
    setSaving(true);
    setFeedback(null);
    setPanelError(null);
    try {
      const res = await apiFetch<{ settings: SalonSettings }>('/api/admin/settings', {
        method: 'PUT',
        headers: { 'X-Admin-Token': adminToken },
        body: JSON.stringify({
          salonName: draft.salonName,
          slogan: draft.slogan,
          theme: draft.theme,
          showRevenueOnDashboard: draft.showRevenueOnDashboard,
          loyaltyEnabled: draft.loyaltyEnabled,
          loyaltyPointsPerReal: draft.loyaltyPointsPerReal,
          stockLowThreshold: draft.stockLowThreshold,
          lgpdNoticeEnabled: draft.lgpdNoticeEnabled,
          evoAiTone: draft.evoAiTone,
        }),
      });
      setDraft(res.settings);
      onSettingsUpdated(res.settings);
      setFeedback('Alterações administrativas salvas no aplicativo.');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Não foi possível salvar as alterações.');
    } finally {
      setSaving(false);
    }
  }

  async function handleChangeAdminPin(e: FormEvent) {
    e.preventDefault();
    if (!adminToken || pinBusy) return;
    setFeedback(null);
    setPanelError(null);
    if (newPin.trim().length < 4) {
      setPanelError('A nova senha ADM deve ter pelo menos 4 caracteres.');
      return;
    }
    if (newPin.trim() !== confirmPin.trim()) {
      setPanelError('As senhas digitadas não conferem.');
      return;
    }
    setPinBusy(true);
    try {
      await apiFetch('/api/admin/change-pin', {
        method: 'POST',
        headers: { 'X-Admin-Token': adminToken },
        body: JSON.stringify({ newPin: newPin.trim() }),
      });
      setNewPin('');
      setConfirmPin('');
      setFeedback('Senha do Painel ADM atualizada com sucesso.');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Erro ao atualizar a senha ADM.');
    } finally {
      setPinBusy(false);
    }
  }

  async function revokeOtherSessions() {
    if (!adminToken || sessionBusy) return;
    setSessionBusy(true);
    setFeedback(null);
    setPanelError(null);
    try {
      await apiFetch('/api/admin/revoke-other-sessions', {
        method: 'POST',
        headers: { 'X-Admin-Token': adminToken },
      });
      setFeedback('Todos os outros aparelhos desconectados. Este aparelho permanece salvo.');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Não foi possível encerrar as outras sessões.');
    } finally {
      setSessionBusy(false);
    }
  }

  async function exportBackup() {
    try {
      const data = await apiFetch<Record<string, unknown>>('/api/backup/export');
      downloadTextFile(
        `capelli-backup-adm-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(data, null, 2),
        'application/json;charset=utf-8'
      );
      setFeedback('Backup completo exportado.');
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Erro ao exportar backup.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#121216] border border-neutral-200 dark:border-neutral-800 shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 px-6 py-4 bg-white/95 dark:bg-[#121216]/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#0B0B0D] text-[#D6B87A] flex items-center justify-center border border-[#C5A059]/40">
              {adminToken ? <Sliders className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            </div>
            <div>
              <h2 className="font-display text-xl font-semibold text-neutral-950 dark:text-white">
                {adminToken ? 'Painel ADM CAPELLI' : 'Acesso Restrito ADM'}
              </h2>
              <p className="text-xs text-neutral-500">
                {adminToken
                  ? 'Ajustes avançados do aplicativo e privacidade'
                  : 'Digite a senha administrativa para liberar os controles'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Fechar painel ADM"
            className="min-h-[40px] min-w-[40px] rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-500 hover:text-neutral-950 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Locked: Password Prompt */}
        {!adminToken || !draft ? (
          <form onSubmit={handleUnlock} className="p-6 space-y-5">
            <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#18181D] border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-600 dark:text-neutral-400">
              Área reservada da proprietária para alterar aparência, ocultar faturamento da tela inicial,
              gerenciar acessos salvos e ajustar regras gerais do sistema.
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                Senha do Painel ADM
              </label>
              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  autoFocus
                  inputMode="numeric"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="Digite a senha do ADM"
                  className="w-full h-12 pl-4 pr-12 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-base tracking-widest focus:outline-none focus:ring-2 focus:ring-[#C5A059]"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  aria-label="Mostrar ou ocultar senha"
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center text-neutral-500 cursor-pointer"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {unlockError && (
              <p className="text-xs text-red-600 dark:text-red-400 font-medium">{unlockError}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetAndClose}
                className="min-h-[44px] px-4 rounded-xl border border-neutral-300 dark:border-neutral-700 text-sm font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={unlocking || !pin.trim()}
                className="min-h-[44px] px-5 rounded-xl bg-[#0B0B0D] dark:bg-white text-white dark:text-[#0B0B0D] text-sm font-medium flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-[#C5A059]" />
                <span>{unlocking ? 'Verificando...' : 'Desbloquear ADM'}</span>
              </button>
            </div>
          </form>
        ) : (
          /* Unlocked ADM Controls */
          <div className="p-6 space-y-6">
            {feedback && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{feedback}</span>
              </div>
            )}
            {panelError && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                {panelError}
              </div>
            )}

            <form onSubmit={saveAdminSettings} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    Nome exibido no aplicativo
                  </label>
                  <input
                    type="text"
                    value={draft.salonName}
                    onChange={(e) => setDraft({ ...draft, salonName: e.target.value })}
                    className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    Tema visual do sistema
                  </label>
                  <select
                    value={draft.theme}
                    onChange={(e) =>
                      setDraft({ ...draft, theme: e.target.value === 'dark' ? 'dark' : 'light' })
                    }
                    className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  >
                    <option value="light">Claro elegante (Branco &amp; Preto)</option>
                    <option value="dark">Escuro luxuoso (Preto &amp; Dourado)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Slogan / subtítulo
                </label>
                <input
                  type="text"
                  value={draft.slogan}
                  onChange={(e) => setDraft({ ...draft, slogan: e.target.value })}
                  className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium">Exibir faturamento na tela inicial</p>
                    <p className="text-xs text-neutral-500">
                      Desative para ocultar valores (••••) na frente de clientes
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.showRevenueOnDashboard}
                    onChange={(e) =>
                      setDraft({ ...draft, showRevenueOnDashboard: e.target.checked })
                    }
                    className="w-5 h-5 accent-[#C5A059] shrink-0"
                  />
                </label>

                <label className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <p className="text-sm font-medium">Programa de fidelidade ativo</p>
                    <p className="text-xs text-neutral-500">Pontuação automática por atendimento</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={draft.loyaltyEnabled}
                    onChange={(e) => setDraft({ ...draft, loyaltyEnabled: e.target.checked })}
                    className="w-5 h-5 accent-[#C5A059] shrink-0"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    Pontos por R$ 1,00 gasto
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={draft.loyaltyPointsPerReal}
                    onChange={(e) =>
                      setDraft({ ...draft, loyaltyPointsPerReal: Number(e.target.value) || 0 })
                    }
                    className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    Limite mínimo de estoque baixo
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={draft.stockLowThreshold}
                    onChange={(e) =>
                      setDraft({ ...draft, stockLowThreshold: Number(e.target.value) || 0 })
                    }
                    className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>Personalidade / tom da EVO AI</span>
                </label>
                <input
                  type="text"
                  value={draft.evoAiTone}
                  onChange={(e) => setDraft({ ...draft, evoAiTone: e.target.value })}
                  className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 rounded-xl bg-[#0B0B0D] dark:bg-white text-white dark:text-[#0B0B0D] text-sm font-medium cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : 'Salvar ajustes do aplicativo'}
                </button>
              </div>
            </form>

            {/* ADM PIN Change + Session Control */}
            <div className="pt-5 border-t border-neutral-200 dark:border-neutral-800 space-y-4">
              <h3 className="font-display text-lg font-semibold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#C5A059]" />
                <span>Segurança do ADM &amp; Acessos</span>
              </h3>

              <form onSubmit={handleChangeAdminPin} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Nova senha do ADM</label>
                  <input
                    type="password"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="Mín. 4 caracteres"
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-500 mb-1">Confirmar senha ADM</label>
                  <input
                    type="password"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value)}
                    placeholder="Repita a nova senha"
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pinBusy || !newPin.trim()}
                  className="h-10 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-[#C5A059] cursor-pointer disabled:opacity-50"
                >
                  {pinBusy ? 'Atualizando...' : 'Alterar senha ADM'}
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={revokeOtherSessions}
                  disabled={sessionBusy}
                  className="min-h-[40px] px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:border-red-400 cursor-pointer"
                >
                  {sessionBusy ? 'Encerrando...' : 'Desconectar outros aparelhos salvos'}
                </button>
                <button
                  type="button"
                  onClick={exportBackup}
                  className="min-h-[40px] px-3.5 rounded-lg bg-neutral-100 dark:bg-neutral-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#C5A059]" />
                  <span>Exportar backup JSON</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
