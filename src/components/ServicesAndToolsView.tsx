import { useEffect, useState, type FormEvent } from 'react';
import { Beaker, Calculator, Edit3, Plus, Scissors, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { parseDecimalInput, roundCurrency, sumExact } from '../lib/calcMath';
import { formatCurrency } from '../lib/format';
import type { Product, Service } from '../types';

interface ServicesAndToolsViewProps {
  initialAction?: string;
  onDataChanged: () => void;
  onOpenCalculator?: () => void;
}

type ServiceWithUsage = Service & { usageCount?: number };

export function ServicesAndToolsView({
  initialAction,
  onDataChanged,
  onOpenCalculator,
}: ServicesAndToolsViewProps) {
  const [subTab, setSubTab] = useState<'services' | 'cost_calc' | 'mix_calc'>('services');
  const [services, setServices] = useState<ServiceWithUsage[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  // Service Form Modal
  const [modalOpen, setModalOpen] = useState(initialAction === 'new');
  const [editing, setEditing] = useState<ServiceWithUsage | null>(null);
  const [sName, setSName] = useState('');
  const [sDesc, setSDesc] = useState('');
  const [sPrice, setSPrice] = useState('');
  const [sDuration, setSDuration] = useState('60');
  const [sExtraCost, setSExtraCost] = useState('0');
  const [sNotes, setSNotes] = useState('');
  const [sDefaultProds, setSDefaultProds] = useState<Array<{ productId: string; quantity: string }>>([]);

  // Cost Calculator state
  const [calcServiceId, setCalcServiceId] = useState('');
  const [calcPrice, setCalcPrice] = useState('150');
  const [calcExtra, setCalcExtra] = useState('10');
  const [calcItems, setCalcItems] = useState<Array<{ productId: string; quantity: string }>>([]);
  const [calcSavedNotice, setCalcSavedNotice] = useState<string | null>(null);

  // Mixture Calculator state (strictly follows manufacturer ratio entered by owner)
  const [mixPartA, setMixPartA] = useState('1');
  const [mixPartB, setMixPartB] = useState('1.5');
  const [mixTotalDesired, setMixTotalDesired] = useState('100');
  const [mixLabelA, setMixLabelA] = useState('Coloração / Pó');
  const [mixLabelB, setMixLabelB] = useState('Oxidante / Diluente');

  async function loadAll() {
    setLoading(true);
    try {
      const [sRes, pRes] = await Promise.all([
        apiFetch<{ services: ServiceWithUsage[] }>('/api/services'),
        apiFetch<{ products: Product[] }>('/api/products'),
      ]);
      setServices(sRes.services);
      setProducts(pRes.products);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (initialAction === 'new') {
      openServiceModal(null);
    }
  }, [initialAction]);

  function openServiceModal(svc: ServiceWithUsage | null) {
    setEditing(svc);
    setSName(svc?.name ?? '');
    setSDesc(svc?.description ?? '');
    setSPrice(svc ? String(svc.price) : '');
    setSDuration(svc ? String(svc.durationMinutes) : '60');
    setSExtraCost(svc ? String(svc.extraCost) : '0');
    setSNotes(svc?.notes ?? '');
    setSDefaultProds(
      svc?.defaultProducts.map((d) => ({ productId: d.productId, quantity: String(d.quantity) })) ?? []
    );
    setModalOpen(true);
  }

  async function saveService(e: FormEvent) {
    e.preventDefault();
    const payload = {
      name: sName,
      description: sDesc,
      price: Math.max(0, parseDecimalInput(sPrice)),
      durationMinutes: Math.max(5, parseDecimalInput(sDuration) || 60),
      extraCost: Math.max(0, parseDecimalInput(sExtraCost)),
      notes: sNotes,
      defaultProducts: sDefaultProds
        .filter((d) => d.productId && parseDecimalInput(d.quantity) > 0)
        .map((d) => ({ productId: d.productId, quantity: parseDecimalInput(d.quantity) })),
    };

    if (editing) {
      await apiFetch(`/api/services/${editing.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await apiFetch('/api/services', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    setModalOpen(false);
    await loadAll();
    onDataChanged();
  }

  async function deleteService(id: string) {
    await apiFetch(`/api/services/${id}`, { method: 'DELETE' });
    await loadAll();
    onDataChanged();
  }

  function loadServiceIntoCalculator(serviceId: string) {
    setCalcServiceId(serviceId);
    setCalcSavedNotice(null);
    const svc = services.find((s) => s.id === serviceId);
    if (!svc) return;
    setCalcPrice(String(svc.price));
    setCalcExtra(String(svc.extraCost ?? 0));
    setCalcItems(
      svc.defaultProducts.map((d) => ({ productId: d.productId, quantity: String(d.quantity) }))
    );
  }

  async function saveCalculationToService() {
    if (!calcServiceId) return;
    await apiFetch(`/api/services/${calcServiceId}`, {
      method: 'PUT',
      body: JSON.stringify({
        price: Math.max(0, parseDecimalInput(calcPrice)),
        extraCost: Math.max(0, parseDecimalInput(calcExtra)),
        defaultProducts: calcItems
          .filter((d) => d.productId && parseDecimalInput(d.quantity) > 0)
          .map((d) => ({ productId: d.productId, quantity: parseDecimalInput(d.quantity) })),
      }),
    });
    setCalcSavedNotice('Cálculo salvo e vinculado ao serviço com sucesso.');
    await loadAll();
  }

  const calcProductsCost = sumExact(
    calcItems.map((item) => {
      const p = products.find((x) => x.id === item.productId);
      return p ? roundCurrency(p.unitCost * parseDecimalInput(item.quantity)) : 0;
    })
  );
  const calcTotalCost = sumExact([calcProductsCost, parseDecimalInput(calcExtra)]);
  const calcCharged = parseDecimalInput(calcPrice);
  const calcProfit = roundCurrency(calcCharged - calcTotalCost);
  const calcMargin = calcCharged > 0 ? (calcProfit / calcCharged) * 100 : 0;

  const partA = Math.max(0.01, parseDecimalInput(mixPartA));
  const partB = Math.max(0, parseDecimalInput(mixPartB));
  const totalDesired = Math.max(0, parseDecimalInput(mixTotalDesired));
  const ratioSum = sumExact([partA, partB]);
  const amountA = ratioSum > 0 ? (totalDesired * partA) / ratioSum : 0;
  const amountB = ratioSum > 0 ? (totalDesired * partB) / ratioSum : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-900 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('services')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              subTab === 'services'
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Serviços do Salão</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('cost_calc')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              subTab === 'cost_calc'
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Calculadora de Custos</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('mix_calc')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              subTab === 'mix_calc'
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <Beaker className="w-3.5 h-3.5" />
            <span>Calculadora de Misturas</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {onOpenCalculator && (
            <button
              type="button"
              onClick={onOpenCalculator}
              className="min-h-[40px] px-3.5 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium flex items-center gap-1.5 hover:border-[#C5A059] cursor-pointer whitespace-nowrap"
            >
              <Calculator className="w-3.5 h-3.5 text-[#A8843E]" />
              <span>Calculadora geral</span>
            </button>
          )}
          {subTab === 'services' && (
            <button
              type="button"
              onClick={() => openServiceModal(null)}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>Cadastrar serviço</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: SERVICES */}
      {subTab === 'services' && (
        <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          {loading ? (
            <p className="text-sm text-neutral-500 py-8 text-center">Carregando serviços...</p>
          ) : services.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Nenhum serviço cadastrado ainda. A duração dos serviços é usada diretamente pela Agenda
                Inteligente.
              </p>
              <button
                type="button"
                onClick={() => openServiceModal(null)}
                className="px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
              >
                Cadastrar primeiro serviço
              </button>
            </div>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {services.map((svc) => (
                <div key={svc.id} className="py-4 flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold">{svc.name}</h3>
                      <span className="text-xs text-neutral-500 font-mono-tabular">
                        · {svc.durationMinutes} min · {svc.usageCount ?? 0} realizados
                      </span>
                    </div>
                    {svc.description && (
                      <p className="text-xs text-neutral-600 dark:text-neutral-400">{svc.description}</p>
                    )}
                    {svc.notes && <p className="text-xs text-neutral-500">Obs.: {svc.notes}</p>}
                  </div>

                  <div className="flex items-center gap-4">
                    <span className="text-lg font-semibold font-mono-tabular">{formatCurrency(svc.price)}</span>
                    <button
                      type="button"
                      onClick={() => openServiceModal(svc)}
                      aria-label="Editar serviço"
                      className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:border-[#C5A059] cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteService(svc.id)}
                      aria-label="Excluir serviço"
                      className="p-2 rounded-lg border border-red-200 dark:border-red-900 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: COST CALCULATOR */}
      {subTab === 'cost_calc' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-2xl font-semibold">Calculadora de Custos do Procedimento</h2>

            <div>
              <label className="block text-xs font-medium mb-1">Associar a um serviço cadastrado (opcional)</label>
              <select
                value={calcServiceId}
                onChange={(e) => loadServiceIntoCalculator(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
              >
                <option value="">Cálculo avulso...</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({formatCurrency(s.price)})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium">Produtos utilizados</label>
                <button
                  type="button"
                  onClick={() => setCalcItems((prev) => [...prev, { productId: '', quantity: '1' }])}
                  className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                >
                  + Adicionar produto
                </button>
              </div>
              {calcItems.map((row, idx) => (
                <div key={idx} className="flex gap-2 items-center">
                  <select
                    value={row.productId}
                    onChange={(e) => {
                      const next = [...calcItems];
                      next[idx].productId = e.target.value;
                      setCalcItems(next);
                    }}
                    className="flex-1 h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  >
                    <option value="">Selecionar produto...</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatCurrency(p.unitCost)} / {p.unit})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={row.quantity}
                    onChange={(e) => {
                      const next = [...calcItems];
                      next[idx].quantity = e.target.value;
                      setCalcItems(next);
                    }}
                    className="w-24 h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                  <button
                    type="button"
                    onClick={() => setCalcItems((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-xs text-red-600 cursor-pointer"
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Outros custos informados (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={calcExtra}
                  onChange={(e) => setCalcExtra(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Preço cobrado da cliente (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={calcPrice}
                  onChange={(e) => setCalcPrice(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                />
              </div>
            </div>

            {calcServiceId && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={saveCalculationToService}
                  className="px-4 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
                >
                  Salvar cálculo no serviço selecionado
                </button>
                {calcSavedNotice && (
                  <p className="text-xs text-emerald-600 mt-2">{calcSavedNotice}</p>
                )}
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-[#0B0B0D] text-white border border-neutral-800 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold text-[#D6B87A]">Resultado Financeiro</h3>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between py-2 border-b border-neutral-800">
                <span className="text-neutral-400">Custo de produtos</span>
                <span className="font-mono-tabular">{formatCurrency(calcProductsCost)}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-neutral-800">
                <span className="text-neutral-400">Custo total estimado</span>
                <span className="font-mono-tabular font-semibold">{formatCurrency(calcTotalCost)}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-neutral-800">
                <span className="text-neutral-400">Preço cobrado</span>
                <span className="font-mono-tabular font-semibold">{formatCurrency(calcCharged)}</span>
              </div>
              <div className="flex justify-between py-2 border-b border-neutral-800">
                <span className="text-neutral-400">Lucro bruto estimado</span>
                <span
                  className={`font-mono-tabular font-semibold ${
                    calcProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {formatCurrency(calcProfit)}
                </span>
              </div>
              <div className="flex justify-between pt-1">
                <span className="text-neutral-400">Margem percentual</span>
                <span className="font-mono-tabular text-lg font-semibold text-[#D6B87A]">
                  {calcMargin.toFixed(1)}%
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: MIXTURE CALCULATOR */}
      {subTab === 'mix_calc' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-2xl font-semibold">Calculadora de Misturas</h2>
            <p className="text-xs text-neutral-500">
              Informe exatamente a proporção indicada pelo fabricante na embalagem do produto e a quantidade
              total desejada da mistura.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Componente A (ex.: Coloração / Pó)</label>
                <input
                  type="text"
                  value={mixLabelA}
                  onChange={(e) => setMixLabelA(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Componente B (ex.: Oxidante)</label>
                <input
                  type="text"
                  value={mixLabelB}
                  onChange={(e) => setMixLabelB(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Proporção A (fabricante)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={mixPartA}
                  onChange={(e) => setMixPartA(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Proporção B (fabricante)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={mixPartB}
                  onChange={(e) => setMixPartB(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Mistura total (g / ml)</label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  value={mixTotalDesired}
                  onChange={(e) => setMixTotalDesired(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-[#0B0B0D] text-white border border-neutral-800 rounded-xl p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold text-[#D6B87A]">
              Proporção {partA} : {partB}
            </h3>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between py-2 border-b border-neutral-800">
                <span className="text-neutral-300">{mixLabelA || 'Componente A'}</span>
                <span className="font-mono-tabular text-lg font-semibold">{amountA.toFixed(1)} g / ml</span>
              </div>
              <div className="flex justify-between py-2 border-b border-neutral-800">
                <span className="text-neutral-300">{mixLabelB || 'Componente B'}</span>
                <span className="font-mono-tabular text-lg font-semibold">{amountB.toFixed(1)} g / ml</span>
              </div>
              <div className="flex justify-between pt-1">
                <span className="text-neutral-400">Volume final calculado</span>
                <span className="font-mono-tabular text-[#D6B87A] font-semibold">
                  {(amountA + amountB).toFixed(1)} g / ml
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create/Edit Service */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="font-display text-2xl font-semibold">
              {editing ? 'Editar serviço' : 'Cadastrar serviço'}
            </h3>
            <form onSubmit={saveService} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1">Nome do serviço *</label>
                <input
                  type="text"
                  required
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Descrição</label>
                <textarea
                  rows={2}
                  value={sDesc}
                  onChange={(e) => setSDesc(e.target.value)}
                  className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium mb-1">Preço (R$) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={sPrice}
                    onChange={(e) => setSPrice(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Duração (min) *</label>
                  <input
                    type="number"
                    min="10"
                    step="5"
                    required
                    value={sDuration}
                    onChange={(e) => setSDuration(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Custo extra (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={sExtraCost}
                    onChange={(e) => setSExtraCost(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-medium">Produtos normalmente utilizados</label>
                  <button
                    type="button"
                    onClick={() => setSDefaultProds((prev) => [...prev, { productId: '', quantity: '1' }])}
                    className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                  >
                    + Adicionar
                  </button>
                </div>
                {sDefaultProds.map((row, idx) => (
                  <div key={idx} className="flex gap-2">
                    <select
                      value={row.productId}
                      onChange={(e) => {
                        const next = [...sDefaultProds];
                        next[idx].productId = e.target.value;
                        setSDefaultProds(next);
                      }}
                      className="flex-1 h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                    >
                      <option value="">Selecionar produto...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.quantity}
                      onChange={(e) => {
                        const next = [...sDefaultProds];
                        next[idx].quantity = e.target.value;
                        setSDefaultProds(next);
                      }}
                      className="w-20 h-9 px-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono-tabular"
                    />
                    <button
                      type="button"
                      onClick={() => setSDefaultProds((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-xs text-red-600 cursor-pointer"
                    >
                      Remover
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Observações</label>
                <input
                  type="text"
                  value={sNotes}
                  onChange={(e) => setSNotes(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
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
                  className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium cursor-pointer"
                >
                  Salvar serviço
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
