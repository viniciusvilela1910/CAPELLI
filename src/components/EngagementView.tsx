import { useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  BarChart3,
  Cake,
  Image as ImageIcon,
  Plus,
  Star,
  Trash2,
  Upload,
  UserX,
} from 'lucide-react';
import { apiFetch, fileToDataUrl } from '../lib/api';
import { formatCurrency, formatDateBr, getTodayIsoDate } from '../lib/format';
import type {
  Client,
  LoyaltyRedemption,
  LoyaltyReward,
  PhotoRecord,
  Review,
  SalonSettings,
} from '../types';

interface EngagementViewProps {
  onNavigateToClient: (clientId: string) => void;
}

interface ReportsResponse {
  frequentClients: Array<{
    clientId: string;
    fullName: string;
    phone: string;
    visitCount: number;
    lastDate: string | null;
    lastService: string | null;
    totalSpent: number;
    loyaltyPoints: number;
  }>;
  inactiveClients: Array<{
    clientId: string;
    fullName: string;
    phone: string;
    lastDate: string | null;
    lastService: string | null;
    daysSince: number;
  }>;
  inactiveDays: number;
  servicesByClient: Array<{ clientName: string; serviceName: string; count: number }>;
  mostUsedProducts: Array<{ id: string; name: string; brand: string; unit: string; totalUsed: number }>;
}

const INSPIRATION_CATEGORIES = [
  'Cortes',
  'Penteados',
  'Colorações',
  'Luzes',
  'Transformações',
  'Outros',
];

export function EngagementView({ onNavigateToClient }: EngagementViewProps) {
  const [subTab, setSubTab] = useState<
    'reports' | 'inactive' | 'birthdays' | 'loyalty' | 'inspirations' | 'reviews'
  >('reports');

  const [reports, setReports] = useState<ReportsResponse | null>(null);
  const [inactiveDays, setInactiveDays] = useState('45');
  const [clients, setClients] = useState<Client[]>([]);
  const [settings, setSettings] = useState<SalonSettings | null>(null);

  // Loyalty
  const [rewards, setRewards] = useState<LoyaltyReward[]>([]);
  const [redemptions, setRedemptions] = useState<LoyaltyRedemption[]>([]);
  const [rewTitle, setRewTitle] = useState('');
  const [rewPoints, setRewPoints] = useState('200');
  const [rewDesc, setRewDesc] = useState('');
  const [redeemClientId, setRedeemClientId] = useState('');
  const [redeemRewardId, setRedeemRewardId] = useState('');

  // Birthdays (optional resource)
  const [bClientId, setBClientId] = useState('');
  const [bDateVal, setBDateVal] = useState('');
  const [bDraftMessage, setBDraftMessage] = useState('');

  // Inspirations
  const [inspirations, setInspirations] = useState<PhotoRecord[]>([]);
  const [inspCategory, setInspCategory] = useState('Cortes');
  const [inspFilterCat, setInspFilterCat] = useState('');
  const [inspTitle, setInspTitle] = useState('');
  const [inspDesc, setInspDesc] = useState('');

  // Reviews
  const [reviews, setReviews] = useState<Review[]>([]);
  const [revClientId, setRevClientId] = useState('');
  const [revClientName, setRevClientName] = useState('');
  const [revService, setRevService] = useState('');
  const [revRating, setRevRating] = useState('5');
  const [revComment, setRevComment] = useState('');

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadAll(days = inactiveDays) {
    try {
      const [rRes, cRes, sRes, lRes, phRes, rvRes] = await Promise.all([
        apiFetch<ReportsResponse>(`/api/reports/clients?inactiveDays=${encodeURIComponent(days)}`),
        apiFetch<{ clients: Client[] }>('/api/clients'),
        apiFetch<{ settings: SalonSettings }>('/api/settings'),
        apiFetch<{ rewards: LoyaltyReward[]; redemptions: LoyaltyRedemption[] }>('/api/loyalty'),
        apiFetch<{ photos: PhotoRecord[] }>('/api/photos?role=inspiracao'),
        apiFetch<{ reviews: Review[] }>('/api/reviews'),
      ]);
      setReports(rRes);
      setClients(cRes.clients);
      setSettings(sRes.settings);
      setRewards(lRes.rewards);
      setRedemptions(lRes.redemptions);
      setInspirations(phRes.photos);
      setReviews(rvRes.reviews);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar dados.');
    }
  }

  useEffect(() => {
    loadAll(inactiveDays);
  }, [inactiveDays]);

  async function saveBirthday(e: FormEvent) {
    e.preventDefault();
    if (!bClientId) return;
    await apiFetch(`/api/clients/${bClientId}`, {
      method: 'PUT',
      body: JSON.stringify({ birthday: bDateVal }),
    });
    setBClientId('');
    setBDateVal('');
    await loadAll();
  }

  async function createReward(e: FormEvent) {
    e.preventDefault();
    await apiFetch('/api/loyalty/rewards', {
      method: 'POST',
      body: JSON.stringify({
        title: rewTitle,
        pointsRequired: Number(rewPoints) || 100,
        description: rewDesc,
      }),
    });
    setRewTitle('');
    setRewDesc('');
    await loadAll();
  }

  async function redeemReward(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await apiFetch('/api/loyalty/redeem', {
        method: 'POST',
        body: JSON.stringify({ clientId: redeemClientId, rewardId: redeemRewardId }),
      });
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao resgatar recompensa.');
    }
  }

  async function uploadInspiration(file: File | undefined) {
    if (!file) return;
    setErrorMsg(null);
    try {
      const dataUrl = await fileToDataUrl(file);
      await apiFetch('/api/photos', {
        method: 'POST',
        body: JSON.stringify({
          photoRole: 'inspiracao',
          category: inspCategory,
          title: inspTitle || inspCategory,
          description: inspDesc,
          date: getTodayIsoDate(),
          dataUrl,
        }),
      });
      setInspTitle('');
      setInspDesc('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar referência.');
    }
  }

  async function createReview(e: FormEvent) {
    e.preventDefault();
    await apiFetch('/api/reviews', {
      method: 'POST',
      body: JSON.stringify({
        clientId: revClientId || null,
        clientName: revClientName,
        serviceName: revService,
        rating: Number(revRating) || 5,
        comment: revComment,
      }),
    });
    setRevClientName('');
    setRevService('');
    setRevComment('');
    await loadAll();
  }

  const birthdayClients = clients.filter((c) => c.birthday);
  const filteredInspirations = inspFilterCat
    ? inspirations.filter((i) => i.category === inspFilterCat)
    : inspirations;

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 flex justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-xs underline cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-900 rounded-lg">
        {(
          [
            ['reports', 'Relatórios de Clientes', BarChart3],
            ['inactive', 'Clientes Inativas', UserX],
            ['birthdays', 'Aniversários', Cake],
            ['loyalty', 'Fidelidade', Award],
            ['inspirations', 'Galeria de Inspirações', ImageIcon],
            ['reviews', 'Avaliações', Star],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`px-3 py-2 text-xs font-medium rounded-md cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              subTab === key
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* 1. CLIENT REPORTS */}
      {subTab === 'reports' && reports && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-2xl font-semibold">Clientes Mais Frequentes e Gastos</h2>
            {reports.frequentClients.length === 0 ? (
              <p className="text-sm text-neutral-500">Nenhuma cliente cadastrada.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 text-left">
                      <th className="py-2 pr-3">Cliente</th>
                      <th className="py-2 pr-3 text-right">Atendimentos</th>
                      <th className="py-2 pr-3 text-right">Último</th>
                      <th className="py-2 text-right">Total gasto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {reports.frequentClients.map((c) => (
                      <tr key={c.clientId}>
                        <td className="py-2.5 pr-3">
                          <button
                            type="button"
                            onClick={() => onNavigateToClient(c.clientId)}
                            className="font-semibold hover:text-[#A8843E] cursor-pointer text-left"
                          >
                            {c.fullName}
                          </button>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono-tabular">{c.visitCount}</td>
                        <td className="py-2.5 pr-3 text-right font-mono-tabular text-xs text-neutral-500">
                          {formatDateBr(c.lastDate)}
                        </td>
                        <td className="py-2.5 text-right font-mono-tabular font-semibold">
                          {formatCurrency(c.totalSpent)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-xl font-semibold">Serviços mais realizados por cliente</h3>
              {reports.servicesByClient.length === 0 ? (
                <p className="text-xs text-neutral-500">Sem procedimentos registrados ainda.</p>
              ) : (
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-60 overflow-y-auto">
                  {reports.servicesByClient.map((row, idx) => (
                    <div key={idx} className="py-2 flex justify-between text-xs">
                      <span>
                        <strong>{row.clientName}</strong> · {row.serviceName}
                      </span>
                      <span className="font-mono-tabular font-semibold">{row.count}x</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-xl font-semibold">Produtos mais utilizados</h3>
              {reports.mostUsedProducts.length === 0 ? (
                <p className="text-xs text-neutral-500">Sem movimentações registradas ainda.</p>
              ) : (
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {reports.mostUsedProducts.map((p) => (
                    <div key={p.id} className="py-2 flex justify-between text-xs">
                      <span className="font-medium">{p.name}</span>
                      <span className="font-mono-tabular font-semibold">
                        {p.totalUsed} {p.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. INACTIVE CLIENTS */}
      {subTab === 'inactive' && reports && (
        <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-semibold">Acompanhamento de Clientes Inativas</h2>
              <p className="text-xs text-neutral-500">
                Nenhuma mensagem é enviada automaticamente sem sua autorização.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span>Sem retornar há mais de</span>
              <select
                value={inactiveDays}
                onChange={(e) => setInactiveDays(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
              >
                <option value="15">15 dias</option>
                <option value="30">30 dias</option>
                <option value="45">45 dias</option>
                <option value="60">60 dias</option>
                <option value="90">90 dias</option>
                <option value="120">120 dias</option>
              </select>
            </div>
          </div>

          {reports.inactiveClients.length === 0 ? (
            <p className="text-sm text-neutral-500 py-8 text-center">
              Nenhuma cliente inativa neste período.
            </p>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {reports.inactiveClients.map((c) => (
                <div key={c.clientId} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <button
                      type="button"
                      onClick={() => onNavigateToClient(c.clientId)}
                      className="text-sm font-semibold hover:text-[#A8843E] cursor-pointer"
                    >
                      {c.fullName}
                    </button>
                    <p className="text-xs text-neutral-500">
                      Último serviço: {c.lastService || '—'} · Último atendimento: {formatDateBr(c.lastDate)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-mono-tabular font-semibold text-amber-700 dark:text-amber-400">
                      {c.daysSince} dias sem retornar
                    </span>
                    <p className="text-[11px] text-neutral-500 font-mono-tabular">{c.phone}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. BIRTHDAYS (OPTIONAL) */}
      {subTab === 'birthdays' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-2xl font-semibold">Registrar Aniversário (Opcional)</h2>
            <p className="text-xs text-neutral-500">
              Recurso opcional e separado da ficha principal da cliente.
            </p>
            <form onSubmit={saveBirthday} className="space-y-3">
              <select
                required
                value={bClientId}
                onChange={(e) => setBClientId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              >
                <option value="">Selecionar cliente...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={bDateVal}
                onChange={(e) => setBDateVal(e.target.value)}
                placeholder="Dia e Mês (ex.: 15/08)"
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
              <button
                type="submit"
                className="w-full h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
              >
                Salvar data de aniversário
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
            <h3 className="font-display text-2xl font-semibold">Datas Cadastradas</h3>
            {birthdayClients.length === 0 ? (
              <p className="text-sm text-neutral-500">Nenhum aniversário cadastrado ainda.</p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {birthdayClients.map((c) => (
                  <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold">{c.fullName}</p>
                      <p className="text-xs text-neutral-500 font-mono-tabular">
                        Aniversário: {c.birthday} · {c.phone}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setBDraftMessage(
                          `Olá ${c.fullName.split(' ')[0]}! A equipe do salão CAPELLI deseja um feliz aniversário! Preparamos um carinho especial para sua próxima visita.`
                        )
                      }
                      className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                    >
                      Preparar mensagem
                    </button>
                  </div>
                ))}
              </div>
            )}

            {bDraftMessage && (
              <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-2">
                <p className="text-xs font-medium">Mensagem personalizada preparada:</p>
                <textarea
                  rows={3}
                  value={bDraftMessage}
                  onChange={(e) => setBDraftMessage(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                />
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(bDraftMessage)}
                  className="px-3 py-1.5 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs cursor-pointer"
                >
                  Copiar texto
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. LOYALTY PROGRAM */}
      {subTab === 'loyalty' && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
              <h2 className="font-display text-2xl font-semibold">Regras de Pontuação</h2>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.loyaltyEnabled}
                  onChange={async (e) => {
                    const next = e.target.checked;
                    await apiFetch('/api/settings', {
                      method: 'PUT',
                      body: JSON.stringify({ loyaltyEnabled: next }),
                    });
                    loadAll();
                  }}
                  className="w-4 h-4 accent-[#C5A059]"
                />
                <span>Ativar acúmulo automático de pontos em procedimentos</span>
              </label>
              <div className="flex items-center gap-2 text-xs">
                <span>Pontos por R$ 1,00 gasto:</span>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  defaultValue={settings.loyaltyPointsPerReal}
                  onBlur={async (e) => {
                    await apiFetch('/api/settings', {
                      method: 'PUT',
                      body: JSON.stringify({ loyaltyPointsPerReal: Number(e.target.value) || 1 }),
                    });
                    loadAll();
                  }}
                  className="w-20 h-9 px-2 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-mono-tabular"
                />
              </div>
            </div>

            <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-xl font-semibold">Criar Recompensa</h3>
              <form onSubmit={createReward} className="space-y-2.5">
                <input
                  type="text"
                  required
                  value={rewTitle}
                  onChange={(e) => setRewTitle(e.target.value)}
                  placeholder="Ex.: Hidratação cortesia"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
                <input
                  type="number"
                  min="1"
                  required
                  value={rewPoints}
                  onChange={(e) => setRewPoints(e.target.value)}
                  placeholder="Pontos necessários"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                />
                <input
                  type="text"
                  value={rewDesc}
                  onChange={(e) => setRewDesc(e.target.value)}
                  placeholder="Descrição opcional"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
                <button
                  type="submit"
                  className="w-full h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
                >
                  Adicionar recompensa
                </button>
              </form>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
              <h3 className="font-display text-2xl font-semibold">Registrar Resgate</h3>
              <form onSubmit={redeemReward} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  required
                  value={redeemClientId}
                  onChange={(e) => setRedeemClientId(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                >
                  <option value="">Selecionar cliente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.loyaltyPoints} pts)
                    </option>
                  ))}
                </select>
                <select
                  required
                  value={redeemRewardId}
                  onChange={(e) => setRedeemRewardId(e.target.value)}
                  className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                >
                  <option value="">Selecionar recompensa...</option>
                  {rewards.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title} ({r.pointsRequired} pts)
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
                >
                  Resgatar pontos
                </button>
              </form>

              <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800">
                <p className="text-xs font-medium text-neutral-500 mb-2">Recompensas ativas</p>
                {rewards.length === 0 ? (
                  <p className="text-xs text-neutral-500">Nenhuma recompensa cadastrada.</p>
                ) : (
                  <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {rewards.map((r) => (
                      <div key={r.id} className="py-2 flex justify-between items-center text-sm">
                        <div>
                          <span className="font-medium">{r.title}</span>
                          {r.description && <p className="text-xs text-neutral-500">{r.description}</p>}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono-tabular text-xs font-semibold text-[#A8843E]">
                            {r.pointsRequired} pts
                          </span>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch(`/api/loyalty/rewards/${r.id}`, { method: 'DELETE' });
                              loadAll();
                            }}
                            className="text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {redemptions.length > 0 && (
                <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800">
                  <p className="text-xs font-medium text-neutral-500 mb-2">Últimos resgates</p>
                  {redemptions.slice(0, 6).map((rd) => (
                    <div key={rd.id} className="py-1.5 flex justify-between text-xs">
                      <span>
                        {rd.clientName} · {rd.rewardTitle}
                      </span>
                      <span className="font-mono-tabular text-neutral-500">
                        -{rd.pointsSpent} pts ({formatDateBr(rd.date)})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5. INSPIRATION GALLERY */}
      {subTab === 'inspirations' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-2xl font-semibold">Adicionar Referência à Galeria</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={inspCategory}
                onChange={(e) => setInspCategory(e.target.value)}
                className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              >
                {INSPIRATION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={inspTitle}
                onChange={(e) => setInspTitle(e.target.value)}
                placeholder="Título da referência (ex.: Long Bob iluminado)"
                className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
              <input
                type="text"
                value={inspDesc}
                onChange={(e) => setInspDesc(e.target.value)}
                placeholder="Descrição ou técnica"
                className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
            </div>
            <label className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium inline-flex items-center gap-2 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>Enviar imagem de inspiração</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => uploadInspiration(e.target.files?.[0])}
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setInspFilterCat('')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                !inspFilterCat
                  ? 'bg-[#0B0B0D] dark:bg-white text-white dark:text-black'
                  : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600'
              }`}
            >
              Todas
            </button>
            {INSPIRATION_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setInspFilterCat(c)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  inspFilterCat === c
                    ? 'bg-[#0B0B0D] dark:bg-white text-white dark:text-black'
                    : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          {filteredInspirations.length === 0 ? (
            <p className="text-sm text-neutral-500 text-center py-8">
              Nenhuma referência adicionada nesta categoria.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {filteredInspirations.map((ph) => (
                <div
                  key={ph.id}
                  className="rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141418]"
                >
                  <img
                    src={ph.url}
                    alt={ph.title || ph.category}
                    referrerPolicy="no-referrer"
                    className="w-full h-48 object-cover"
                  />
                  <div className="p-3 space-y-1 text-xs">
                    <p className="font-semibold truncate">{ph.title || ph.category}</p>
                    <p className="text-neutral-500">{ph.category}</p>
                    {ph.description && <p className="text-neutral-600 dark:text-neutral-400">{ph.description}</p>}
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/photos/${ph.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
                      className="text-red-600 hover:underline text-[11px] pt-1 cursor-pointer"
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

      {/* 6. REVIEWS (REAL OWNER-ENTERED ONLY) */}
      {subTab === 'reviews' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-2xl font-semibold">Registrar Avaliação Recebida</h2>
            <form onSubmit={createReview} className="space-y-3">
              <select
                value={revClientId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setRevClientId(cid);
                  const cl = clients.find((c) => c.id === cid);
                  if (cl) setRevClientName(cl.fullName);
                }}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              >
                <option value="">Selecionar cliente (opcional)</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={revClientName}
                onChange={(e) => setRevClientName(e.target.value)}
                placeholder="Nome da cliente *"
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
              <input
                type="text"
                value={revService}
                onChange={(e) => setRevService(e.target.value)}
                placeholder="Serviço relacionado"
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
              <select
                value={revRating}
                onChange={(e) => setRevRating(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              >
                <option value="5">Nota 5 — Excelente</option>
                <option value="4">Nota 4 — Muito bom</option>
                <option value="3">Nota 3 — Regular</option>
                <option value="2">Nota 2 — Abaixo do esperado</option>
                <option value="1">Nota 1 — Insatisfeita</option>
              </select>
              <textarea
                rows={3}
                value={revComment}
                onChange={(e) => setRevComment(e.target.value)}
                placeholder="Comentário da cliente..."
                className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              />
              <button
                type="submit"
                className="w-full h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
                Salvar avaliação
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
            <h3 className="font-display text-2xl font-semibold">Avaliações Registradas</h3>
            {reviews.length === 0 ? (
              <p className="text-sm text-neutral-500 py-8 text-center">
                Nenhuma avaliação registrada ainda.
              </p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {reviews.map((rv) => (
                  <div key={rv.id} className="py-3.5 space-y-1">
                    <div className="flex justify-between items-center">
                      <p className="text-sm font-semibold">{rv.clientName}</p>
                      <span className="text-xs font-mono-tabular text-[#A8843E]">
                        {rv.rating}/5 · {formatDateBr(rv.date)}
                      </span>
                    </div>
                    {rv.serviceName && <p className="text-xs text-neutral-500">{rv.serviceName}</p>}
                    {rv.comment && <p className="text-sm text-neutral-700 dark:text-neutral-300">{rv.comment}</p>}
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/reviews/${rv.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
                      className="text-xs text-red-600 hover:underline cursor-pointer"
                    >
                      Excluir
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
