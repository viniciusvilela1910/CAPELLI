import { useEffect, useState, type FormEvent } from 'react';
import {
  Calculator,
  Download,
  FileText,
  Plus,
  Receipt,
  Share2,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, downloadTextFile, toCsv } from '../lib/api';
import { parseDecimalInput, roundCurrency, sumExact } from '../lib/calcMath';
import { formatCurrency, formatDateBr, getTodayIsoDate } from '../lib/format';
import type {
  Client,
  FinancialTransaction,
  PaymentMethod,
  Product,
  Quote,
  SalonGoals,
  Service,
} from '../types';

interface FinancialViewProps {
  initialAction?: string;
  salonName: string;
  onDataChanged: () => void;
}

interface SummaryBlock {
  faturamento: number;
  despesas: number;
  lucroEstimado: number;
}

interface FinancialResponse {
  transactions: FinancialTransaction[];
  summary: {
    daily: SummaryBlock;
    weekly: SummaryBlock;
    monthly: SummaryBlock;
    annual: SummaryBlock;
    pendingReceivables: number;
  };
  goals: SalonGoals;
}

const CATEGORIES = [
  'Serviço',
  'Produto',
  'Compra de Estoque',
  'Despesa Fixa',
  'Fornecedor',
  'Outros',
];

const PAYMENT_METHODS: PaymentMethod[] = [
  'Dinheiro',
  'Pix',
  'Cartão de débito',
  'Cartão de crédito',
  'Outros',
];

export function FinancialView({ initialAction, salonName, onDataChanged }: FinancialViewProps) {
  const [subTab, setSubTab] = useState<'overview' | 'goals' | 'quotes'>(
    initialAction === 'goals' ? 'goals' : 'overview'
  );
  const [data, setData] = useState<FinancialResponse | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);

  // Filters
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterType, setFilterType] = useState('');

  // Transaction Modal
  const [txModalOpen, setTxModalOpen] = useState(initialAction === 'new');
  const [tType, setTType] = useState<'entrada' | 'saida'>('entrada');
  const [tCategory, setTCategory] = useState('Serviço');
  const [tDesc, setTDesc] = useState('');
  const [tAmount, setTAmount] = useState('');
  const [tMethod, setTMethod] = useState<PaymentMethod>('Pix');
  const [tStatus, setTStatus] = useState<'Pago' | 'Pendente'>('Pago');
  const [tClientId, setTClientId] = useState('');
  const [tDate, setTDate] = useState(getTodayIsoDate());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Goals Form & Personalizar Modal
  const [customizeGoalsOpen, setCustomizeGoalsOpen] = useState(false);
  const [gDaily, setGDaily] = useState('0');
  const [gWeekly, setGWeekly] = useState('0');
  const [gMonthly, setGMonthly] = useState('0');
  const [gAnnual, setGAnnual] = useState('0');
  const [goalsSaved, setGoalsSaved] = useState(false);

  // Quote Builder
  const [qClientId, setQClientId] = useState('');
  const [qClientName, setQClientName] = useState('');
  const [qDiscount, setQDiscount] = useState('0');
  const [qNotes, setQNotes] = useState('');
  const [qItems, setQItems] = useState<
    Array<{ type: 'service' | 'product'; name: string; quantity: string; unitPrice: string }>
  >([]);
  const [selectedQuotePreview, setSelectedQuotePreview] = useState<Quote | null>(null);

  // Receipt Modal
  const [receiptTx, setReceiptTx] = useState<FinancialTransaction | null>(null);

  async function loadAll() {
    const params = new URLSearchParams();
    if (filterFrom) params.set('from', filterFrom);
    if (filterTo) params.set('to', filterTo);
    if (filterCategory) params.set('category', filterCategory);
    if (filterType) params.set('type', filterType);

    const [fRes, cRes, sRes, pRes, qRes] = await Promise.all([
      apiFetch<FinancialResponse>(`/api/financial?${params.toString()}`),
      apiFetch<{ clients: Client[] }>('/api/clients'),
      apiFetch<{ services: Service[] }>('/api/services'),
      apiFetch<{ products: Product[] }>('/api/products'),
      apiFetch<{ quotes: Quote[] }>('/api/quotes'),
    ]);
    setData(fRes);
    setClients(cRes.clients);
    setServices(sRes.services);
    setProducts(pRes.products);
    setQuotes(qRes.quotes);
    setGDaily(String(fRes.goals.daily));
    setGWeekly(String(fRes.goals.weekly));
    setGMonthly(String(fRes.goals.monthly));
    setGAnnual(String(fRes.goals.annual));
  }

  useEffect(() => {
    loadAll();
  }, [filterFrom, filterTo, filterCategory, filterType]);

  useEffect(() => {
    if (initialAction === 'new') setTxModalOpen(true);
    if (initialAction === 'goals') setSubTab('goals');
  }, [initialAction]);

  async function submitTransaction(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await apiFetch('/api/financial', {
        method: 'POST',
        body: JSON.stringify({
          type: tType,
          category: tCategory,
          description: tDesc,
          amount: Math.max(0, roundCurrency(parseDecimalInput(tAmount))),
          paymentMethod: tMethod,
          status: tStatus,
          clientId: tClientId || null,
          date: tDate,
        }),
      });
      setTxModalOpen(false);
      setTDesc('');
      setTAmount('');
      await loadAll();
      onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registrar lançamento.');
    }
  }

  async function saveGoals(e: FormEvent) {
    e.preventDefault();
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({
        goals: {
          daily: Math.max(0, roundCurrency(parseDecimalInput(gDaily))),
          weekly: Math.max(0, roundCurrency(parseDecimalInput(gWeekly))),
          monthly: Math.max(0, roundCurrency(parseDecimalInput(gMonthly))),
          annual: Math.max(0, roundCurrency(parseDecimalInput(gAnnual))),
        },
      }),
    });
    setGoalsSaved(true);
    setCustomizeGoalsOpen(false);
    setTimeout(() => setGoalsSaved(false), 3000);
    await loadAll();
    onDataChanged();
  }

  async function saveQuote(e: FormEvent) {
    e.preventDefault();
    const formattedItems = qItems
      .filter((i) => i.name.trim())
      .map((i) => ({
        type: i.type,
        name: i.name,
        quantity: Math.max(0.01, parseDecimalInput(i.quantity) || 1),
        unitPrice: Math.max(0, roundCurrency(parseDecimalInput(i.unitPrice))),
      }));
    const res = await apiFetch<{ quote: Quote }>('/api/quotes', {
      method: 'POST',
      body: JSON.stringify({
        clientId: qClientId || null,
        clientName: qClientName,
        items: formattedItems,
        discount: Math.max(0, roundCurrency(parseDecimalInput(qDiscount))),
        notes: qNotes,
      }),
    });
    setSelectedQuotePreview(res.quote);
    setQItems([]);
    setQNotes('');
    setQDiscount('0');
    await loadAll();
  }

  async function shareOrDownloadText(title: string, filename: string, text: string) {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title, text });
        return;
      } catch {
        // fallback to download
      }
    }
    downloadTextFile(filename, text);
  }

  function exportFinancialCsv() {
    if (!data) return;
    const csv = toCsv(
      ['Data', 'Tipo', 'Categoria', 'Descrição', 'Cliente', 'Forma', 'Status', 'Valor'],
      data.transactions.map((t) => [
        formatDateBr(t.date),
        t.type === 'entrada' ? 'Entrada' : 'Saída',
        t.category,
        t.description,
        t.clientName || '',
        t.paymentMethod,
        t.status,
        t.amount.toFixed(2),
      ])
    );
    downloadTextFile(`capelli-financeiro-${getTodayIsoDate()}.csv`, csv, 'text/csv;charset=utf-8');
  }

  const quoteSubtotal = sumExact(
    qItems.map((i) =>
      roundCurrency((parseDecimalInput(i.quantity) || 1) * parseDecimalInput(i.unitPrice))
    )
  );
  const quoteTotal = Math.max(0, roundCurrency(quoteSubtotal - parseDecimalInput(qDiscount)));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-900 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('overview')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer ${
              subTab === 'overview'
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            Fluxo e Faturamento
          </button>
          <button
            type="button"
            onClick={() => setSubTab('goals')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer flex items-center gap-1.5 ${
              subTab === 'goals'
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <Target className="w-3.5 h-3.5" />
            <span>Metas do Salão</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('quotes')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer flex items-center gap-1.5 ${
              subTab === 'quotes'
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Orçamentos</span>
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={exportFinancialCsv}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setTxModalOpen(true)}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
            <span>Novo lançamento</span>
          </button>
        </div>
      </div>

      {/* TAB 1: FINANCIAL OVERVIEW */}
      {subTab === 'overview' && data && (
        <div className="space-y-6">
          {/* Separated Faturamento vs Despesas vs Lucro Estimado */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {(
              [
                ['Diário', data.summary.daily],
                ['Semanal (7 dias)', data.summary.weekly],
                ['Mensal', data.summary.monthly],
                ['Anual', data.summary.annual],
              ] as const
            ).map(([label, block]) => (
              <div
                key={label}
                className="p-5 rounded-xl bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 space-y-2"
              >
                <p className="text-xs font-semibold text-neutral-500">{label}</p>
                <div>
                  <p className="text-[11px] text-neutral-500">Faturamento bruto</p>
                  <p className="text-xl font-semibold font-mono-tabular">{formatCurrency(block.faturamento)}</p>
                </div>
                <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex justify-between text-xs">
                  <span className="text-neutral-500">Saídas</span>
                  <span className="font-mono-tabular text-red-600 dark:text-red-400">
                    {formatCurrency(block.despesas)}
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-neutral-500">Lucro estimado</span>
                  <span
                    className={`font-mono-tabular font-semibold ${
                      block.lucroEstimado >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatCurrency(block.lucroEstimado)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {data.summary.pendingReceivables > 0 && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900 flex items-center justify-between text-sm">
              <span className="text-amber-900 dark:text-amber-300">
                Existem pagamentos pendentes de recebimento.
              </span>
              <span className="font-mono-tabular font-semibold text-amber-900 dark:text-amber-300">
                {formatCurrency(data.summary.pendingReceivables)}
              </span>
            </div>
          )}

          {/* Filters */}
          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">Data inicial</label>
              <input
                type="date"
                value={filterFrom}
                onChange={(e) => setFilterFrom(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">Data final</label>
              <input
                type="date"
                value={filterTo}
                onChange={(e) => setFilterTo(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">Categoria</label>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              >
                <option value="">Todas as categorias</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-neutral-500 mb-1">Tipo</label>
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              >
                <option value="">Entradas e Saídas</option>
                <option value="entrada">Somente Entradas</option>
                <option value="saida">Somente Saídas</option>
              </select>
            </div>
          </div>

          {/* Ledger Table */}
          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
            <h2 className="font-display text-2xl font-semibold mb-4">Histórico Financeiro</h2>
            {data.transactions.length === 0 ? (
              <p className="text-sm text-neutral-500 py-8 text-center">
                Nenhum lançamento encontrado para os filtros selecionados.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 text-left">
                      <th className="py-2 pr-3">Data</th>
                      <th className="py-2 pr-3">Descrição</th>
                      <th className="py-2 pr-3">Categoria</th>
                      <th className="py-2 pr-3">Forma</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Valor</th>
                      <th className="py-2 pl-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {data.transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-3 pr-3 font-mono-tabular text-xs">{formatDateBr(tx.date)}</td>
                        <td className="py-3 pr-3">
                          <p className="font-medium">{tx.description}</p>
                          {tx.clientName && <p className="text-xs text-neutral-500">{tx.clientName}</p>}
                        </td>
                        <td className="py-3 pr-3 text-xs text-neutral-500">{tx.category}</td>
                        <td className="py-3 pr-3 text-xs text-neutral-500">{tx.paymentMethod}</td>
                        <td className="py-3 pr-3 text-xs">
                          <span
                            className={
                              tx.status === 'Pago'
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : 'text-amber-700 dark:text-amber-400 font-medium'
                            }
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td
                          className={`py-3 text-right font-mono-tabular font-semibold ${
                            tx.type === 'entrada'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {tx.type === 'entrada' ? '+' : '-'}
                          {formatCurrency(tx.amount)}
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {tx.status === 'Pendente' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/financial/${tx.id}/status`, {
                                    method: 'PATCH',
                                    body: JSON.stringify({ status: 'Pago' }),
                                  });
                                  await loadAll();
                                  onDataChanged();
                                }}
                                className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                              >
                                Marcar pago
                              </button>
                            )}
                            {tx.type === 'entrada' && (
                              <button
                                type="button"
                                onClick={() => setReceiptTx(tx)}
                                title="Gerar recibo"
                                className="text-xs text-neutral-600 dark:text-neutral-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                Recibo
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/financial/${tx.id}`, { method: 'DELETE' });
                                await loadAll();
                                onDataChanged();
                              }}
                              aria-label="Excluir lançamento"
                              className="text-red-600 p-1 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SALON GOALS */}
      {subTab === 'goals' && data && (
        <div className="space-y-6">
          {/* Cabeçalho das Metas com botão Personalizar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
            <div>
              <h2 className="font-display text-2xl font-semibold">Metas Diárias, Semanais e Gerais</h2>
              <p className="text-xs text-neutral-500 mt-1">
                Acompanhe quanto fez no dia, o acumulado da semana e ajuste suas metas pelo botão Personalizar.
              </p>
            </div>
            <div className="flex items-center gap-3">
              {goalsSaved && (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Metas personalizadas salvas.
                </span>
              )}
              <button
                type="button"
                onClick={() => setCustomizeGoalsOpen(true)}
                className="min-h-[42px] px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-[#C5A059] text-white dark:text-[#0B0B0D] text-xs font-semibold flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Personalizar</span>
              </button>
            </div>
          </div>

          {/* Destaque: Quanto fez no dia (Meta Diária) + Meta Semanal */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(
              [
                {
                  title: 'Hoje · Quanto fez no dia',
                  subtitle: formatDateBr(getTodayIsoDate()),
                  achieved: data.summary.daily.faturamento,
                  goal: data.goals.daily,
                  darkCard: true,
                },
                {
                  title: 'Meta Semanal · Últimos 7 dias',
                  subtitle: 'Acumulado da semana',
                  achieved: data.summary.weekly.faturamento,
                  goal: data.goals.weekly,
                  darkCard: false,
                },
              ] as const
            ).map((card) => {
              const pct = card.goal > 0 ? Math.min(100, Math.round((card.achieved / card.goal) * 100)) : 0;
              const diff = roundCurrency(card.goal - card.achieved);
              const hit = card.goal > 0 && card.achieved >= card.goal;
              return (
                <div
                  key={card.title}
                  className={
                    card.darkCard
                      ? 'rounded-xl p-6 bg-[#0B0B0D] text-white border border-neutral-800 space-y-4'
                      : 'rounded-xl p-6 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 space-y-4'
                  }
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className={`text-xs ${card.darkCard ? 'text-neutral-400' : 'text-neutral-500'}`}>
                        {card.title}
                      </p>
                      <p
                        className={`text-3xl font-semibold mt-1 font-mono-tabular ${
                          card.darkCard ? 'text-[#D6B87A]' : 'text-neutral-950 dark:text-white'
                        }`}
                      >
                        {formatCurrency(card.achieved)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={`text-xs ${card.darkCard ? 'text-neutral-400' : 'text-neutral-500'}`}>
                        {card.subtitle}
                      </p>
                      <p className="text-sm font-semibold font-mono-tabular mt-1">
                        Meta: {formatCurrency(card.goal)}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div
                      className={`h-2.5 w-full rounded-full overflow-hidden ${
                        card.darkCard ? 'bg-neutral-800' : 'bg-neutral-200 dark:bg-neutral-800'
                      }`}
                    >
                      <div
                        className="h-full bg-[#C5A059] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs font-mono-tabular">
                      <span className={card.darkCard ? 'text-neutral-300' : 'text-neutral-600 dark:text-neutral-400'}>
                        {pct}% atingido
                      </span>
                      <span
                        className={
                          hit
                            ? 'text-emerald-500 font-medium'
                            : card.darkCard
                              ? 'text-neutral-300'
                              : 'text-neutral-600 dark:text-neutral-400'
                        }
                      >
                        {card.goal <= 0
                          ? 'Defina sua meta em Personalizar'
                          : hit
                            ? `Meta batida (+${formatCurrency(Math.abs(diff))})`
                            : `Falta ${formatCurrency(diff)}`}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Visão completa das 4 metas (Diária, Semanal, Mensal, Anual) */}
          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-xl font-semibold">Resumo Geral das Metas</h3>
              <button
                type="button"
                onClick={() => setCustomizeGoalsOpen(true)}
                className="text-xs font-medium text-[#A8843E] hover:underline cursor-pointer"
              >
                Personalizar valores
              </button>
            </div>
            {(
              [
                ['Meta Diária (Hoje)', data.summary.daily.faturamento, data.goals.daily],
                ['Meta Semanal (7 dias)', data.summary.weekly.faturamento, data.goals.weekly],
                ['Meta Mensal', data.summary.monthly.faturamento, data.goals.monthly],
                ['Meta Anual', data.summary.annual.faturamento, data.goals.annual],
              ] as const
            ).map(([label, achieved, goal]) => {
              const pct = goal > 0 ? Math.min(100, Math.round((achieved / goal) * 100)) : 0;
              return (
                <div key={label} className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="font-medium">{label}</span>
                    <span className="font-mono-tabular">
                      {formatCurrency(achieved)} / {formatCurrency(goal)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                    <div
                      className="h-full bg-[#C5A059] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Modal: Personalizar Metas */}
          {customizeGoalsOpen && (
            <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="w-full max-w-md bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-2xl font-semibold">Personalizar Metas</h3>
                  <button
                    type="button"
                    onClick={() => setCustomizeGoalsOpen(false)}
                    aria-label="Fechar"
                    className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <p className="text-xs text-neutral-500">
                  Ajuste quanto deseja faturar por dia, semana, mês e ano. Você pode calcular automaticamente com base na meta diária se quiser.
                </p>

                <form onSubmit={saveGoals} className="space-y-3.5">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium">Meta diária (R$)</label>
                      <button
                        type="button"
                        onClick={() => {
                          const d = Math.max(0, parseDecimalInput(gDaily));
                          if (d > 0) {
                            setGWeekly(String(roundCurrency(d * 6)));
                            setGMonthly(String(roundCurrency(d * 24)));
                            setGAnnual(String(roundCurrency(d * 288)));
                          }
                        }}
                        className="text-[11px] font-medium text-[#A8843E] hover:underline cursor-pointer"
                      >
                        Projetar semanal/mensal pela diária
                      </button>
                    </div>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={gDaily}
                      onChange={(e) => setGDaily(e.target.value)}
                      placeholder="Ex.: 1200,00"
                      className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Meta semanal (R$)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={gWeekly}
                      onChange={(e) => setGWeekly(e.target.value)}
                      placeholder="Ex.: 6500,00"
                      className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Meta mensal (R$)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={gMonthly}
                      onChange={(e) => setGMonthly(e.target.value)}
                      placeholder="Ex.: 26000,00"
                      className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Meta anual (R$)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={gAnnual}
                      onChange={(e) => setGAnnual(e.target.value)}
                      placeholder="Ex.: 300000,00"
                      className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setCustomizeGoalsOpen(false)}
                      className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-[#C5A059] text-white dark:text-[#0B0B0D] text-sm font-medium cursor-pointer"
                    >
                      Salvar metas
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: QUOTES (ORÇAMENTOS PERSONALIZADOS) */}
      {subTab === 'quotes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-2xl font-semibold">Montar Orçamento Personalizado</h2>
            <form onSubmit={saveQuote} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Cliente cadastrada (opcional)</label>
                  <select
                    value={qClientId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setQClientId(cid);
                      const cl = clients.find((c) => c.id === cid);
                      if (cl) setQClientName(cl.fullName);
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  >
                    <option value="">Informar nome manualmente</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Nome da cliente *</label>
                  <input
                    type="text"
                    required
                    value={qClientName}
                    onChange={(e) => setQClientName(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <label className="text-xs font-medium">Serviços e produtos do orçamento</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setQItems((prev) => [
                          ...prev,
                          { type: 'service', name: '', quantity: '1', unitPrice: '0' },
                        ])
                      }
                      className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                    >
                      + Serviço
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setQItems((prev) => [
                          ...prev,
                          { type: 'product', name: '', quantity: '1', unitPrice: '0' },
                        ])
                      }
                      className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                    >
                      + Produto
                    </button>
                  </div>
                </div>

                {qItems.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        const next = [...qItems];
                        if (item.type === 'service') {
                          const s = services.find((x) => x.id === val);
                          if (s) {
                            next[idx].name = s.name;
                            next[idx].unitPrice = String(s.price);
                          }
                        } else {
                          const p = products.find((x) => x.id === val);
                          if (p) {
                            next[idx].name = p.name;
                            next[idx].unitPrice = String(p.purchasePrice || p.unitCost);
                          }
                        }
                        setQItems(next);
                      }}
                      className="col-span-4 h-9 px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                    >
                      <option value="">
                        {item.type === 'service' ? 'Puxar serviço...' : 'Puxar produto...'}
                      </option>
                      {item.type === 'service'
                        ? services.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))
                        : products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={item.name}
                      onChange={(e) => {
                        const next = [...qItems];
                        next[idx].name = e.target.value;
                        setQItems(next);
                      }}
                      placeholder="Item"
                      className="col-span-3 h-9 px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                    />
                    <input
                      type="number"
                      min="1"
                      value={item.quantity}
                      onChange={(e) => {
                        const next = [...qItems];
                        next[idx].quantity = e.target.value;
                        setQItems(next);
                      }}
                      className="col-span-2 h-9 px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono-tabular"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={item.unitPrice}
                      onChange={(e) => {
                        const next = [...qItems];
                        next[idx].unitPrice = e.target.value;
                        setQItems(next);
                      }}
                      className="col-span-2 h-9 px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono-tabular"
                    />
                    <button
                      type="button"
                      onClick={() => setQItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-1 text-xs text-red-600 cursor-pointer"
                    >
                      X
                    </button>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Desconto opcional (R$)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={qDiscount}
                    onChange={(e) => setQDiscount(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
                <div className="flex flex-col justify-end">
                  <p className="text-xs text-neutral-500">Total calculado</p>
                  <p className="text-2xl font-semibold font-mono-tabular">{formatCurrency(quoteTotal)}</p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={qNotes}
                  onChange={(e) => setQNotes(e.target.value)}
                  className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={qItems.length === 0}
                className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium disabled:opacity-40 cursor-pointer"
              >
                Salvar orçamento
              </button>
            </form>
          </div>

          <div className="lg:col-span-5 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold">Orçamentos Salvos</h3>
            {quotes.length === 0 ? (
              <p className="text-xs text-neutral-500">Nenhum orçamento criado ainda.</p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {quotes.map((q) => (
                  <div key={q.id} className="py-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{q.clientName}</p>
                      <p className="text-xs text-neutral-500 font-mono-tabular">
                        {formatDateBr(q.date)} · {q.items.length} item(ns) · {formatCurrency(q.total)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedQuotePreview(q)}
                        className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                      >
                        Ver / Enviar
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/quotes/${q.id}`, { method: 'DELETE' });
                          loadAll();
                        }}
                        className="text-xs text-red-600 cursor-pointer"
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: New Transaction */}
      {txModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold">Novo lançamento financeiro</h3>
            {errorMsg && (
              <div className="p-2.5 rounded-lg bg-red-50 text-xs text-red-700">{errorMsg}</div>
            )}
            <form onSubmit={submitTransaction} className="space-y-3">
              <div className="grid grid-cols-2 gap-2 p-1 bg-neutral-100 dark:bg-neutral-900 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setTType('entrada');
                    setTCategory('Serviço');
                  }}
                  className={`py-2 text-xs font-medium rounded-md cursor-pointer ${
                    tType === 'entrada' ? 'bg-white dark:bg-[#1E1E24] shadow-sm' : 'text-neutral-500'
                  }`}
                >
                  Entrada / Pagamento
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTType('saida');
                    setTCategory('Despesa Fixa');
                  }}
                  className={`py-2 text-xs font-medium rounded-md cursor-pointer ${
                    tType === 'saida' ? 'bg-white dark:bg-[#1E1E24] shadow-sm' : 'text-neutral-500'
                  }`}
                >
                  Saída / Despesa
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Descrição *</label>
                <input
                  type="text"
                  required
                  value={tDesc}
                  onChange={(e) => setTDesc(e.target.value)}
                  placeholder="Ex.: Escova + Hidratação ou Conta de energia"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Valor (R$) *</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={tAmount}
                    onChange={(e) => setTAmount(e.target.value)}
                    placeholder="0,00"
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={tDate}
                    onChange={(e) => setTDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Categoria</label>
                  <select
                    value={tCategory}
                    onChange={(e) => setTCategory(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Forma de pagamento</label>
                  <select
                    value={tMethod}
                    onChange={(e) => setTMethod(e.target.value as PaymentMethod)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Status</label>
                  <select
                    value={tStatus}
                    onChange={(e) => setTStatus(e.target.value as 'Pago' | 'Pendente')}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                  >
                    <option value="Pago">Pago</option>
                    <option value="Pendente">Pendente</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Cliente (opcional)</label>
                  <select
                    value={tClientId}
                    onChange={(e) => setTClientId(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                  >
                    <option value="">Sem vínculo</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTxModalOpen(false)}
                  className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium cursor-pointer"
                >
                  Registrar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Receipt */}
      {receiptTx && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white text-neutral-950 rounded-2xl border border-neutral-200 p-6 space-y-4">
            <div className="text-center border-b border-neutral-200 pb-4">
              <p className="font-display text-2xl font-semibold tracking-wider">{salonName || 'CAPELLI'}</p>
              <p className="text-xs text-neutral-500 mt-1">Recibo de Pagamento</p>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-neutral-500">Cliente</span>
                <span className="font-semibold">{receiptTx.clientName || 'Cliente do salão'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Serviço realizado</span>
                <span className="font-medium">{receiptTx.description}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Data</span>
                <span className="font-mono-tabular">{formatDateBr(receiptTx.date)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-500">Forma de pagamento</span>
                <span>{receiptTx.paymentMethod}</span>
              </div>
              <div className="flex justify-between pt-3 border-t border-neutral-200 text-base font-semibold">
                <span>Valor pago</span>
                <span className="font-mono-tabular">{formatCurrency(receiptTx.amount)}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => {
                  const txt = [
                    `RECIBO - ${salonName || 'CAPELLI'}`,
                    `Cliente: ${receiptTx.clientName || 'Não informada'}`,
                    `Serviço: ${receiptTx.description}`,
                    `Data: ${formatDateBr(receiptTx.date)}`,
                    `Forma de pagamento: ${receiptTx.paymentMethod}`,
                    `Valor pago: ${formatCurrency(receiptTx.amount)}`,
                  ].join('\n');
                  shareOrDownloadText('Recibo CAPELLI', `recibo-${receiptTx.id.slice(0, 8)}.txt`, txt);
                }}
                className="px-4 h-10 rounded-lg border border-neutral-300 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                Compartilhar / Baixar
              </button>
              <button
                type="button"
                onClick={() => setReceiptTx(null)}
                className="px-4 h-10 rounded-lg bg-[#0B0B0D] text-white text-xs font-medium cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Quote Preview */}
      {selectedQuotePreview && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white text-neutral-950 rounded-2xl border border-neutral-200 p-6 space-y-4">
            <div className="text-center border-b border-neutral-200 pb-4">
              <p className="font-display text-2xl font-semibold tracking-wider">{salonName || 'CAPELLI'}</p>
              <p className="text-xs text-neutral-500 mt-1">
                Orçamento Personalizado · {formatDateBr(selectedQuotePreview.date)}
              </p>
            </div>
            <p className="text-sm font-semibold">Cliente: {selectedQuotePreview.clientName}</p>
            <div className="divide-y divide-neutral-200 text-sm">
              {selectedQuotePreview.items.map((it, i) => (
                <div key={i} className="py-2 flex justify-between">
                  <span>
                    {it.name} ({it.quantity}x)
                  </span>
                  <span className="font-mono-tabular">{formatCurrency(it.quantity * it.unitPrice)}</span>
                </div>
              ))}
            </div>
            {selectedQuotePreview.discount > 0 && (
              <div className="flex justify-between text-xs text-neutral-600">
                <span>Desconto</span>
                <span className="font-mono-tabular">-{formatCurrency(selectedQuotePreview.discount)}</span>
              </div>
            )}
            <div className="flex justify-between pt-2 border-t border-neutral-200 text-base font-semibold">
              <span>Total</span>
              <span className="font-mono-tabular">{formatCurrency(selectedQuotePreview.total)}</span>
            </div>
            {selectedQuotePreview.notes && (
              <p className="text-xs text-neutral-600">{selectedQuotePreview.notes}</p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  const lines = [
                    `ORÇAMENTO - ${salonName || 'CAPELLI'}`,
                    `Cliente: ${selectedQuotePreview.clientName}`,
                    `Data: ${formatDateBr(selectedQuotePreview.date)}`,
                    '',
                    ...selectedQuotePreview.items.map(
                      (i) => `- ${i.name} (${i.quantity}x): ${formatCurrency(i.quantity * i.unitPrice)}`
                    ),
                    selectedQuotePreview.discount > 0
                      ? `Desconto: -${formatCurrency(selectedQuotePreview.discount)}`
                      : '',
                    `Total: ${formatCurrency(selectedQuotePreview.total)}`,
                    selectedQuotePreview.notes ? `Obs.: ${selectedQuotePreview.notes}` : '',
                  ]
                    .filter(Boolean)
                    .join('\n');
                  shareOrDownloadText(
                    `Orçamento ${salonName || 'CAPELLI'}`,
                    `orcamento-${selectedQuotePreview.id.slice(0, 8)}.txt`,
                    lines
                  );
                }}
                className="px-4 h-10 rounded-lg border border-neutral-300 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Compartilhar
              </button>
              <button
                type="button"
                onClick={() => setSelectedQuotePreview(null)}
                className="px-4 h-10 rounded-lg bg-[#0B0B0D] text-white text-xs font-medium cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
