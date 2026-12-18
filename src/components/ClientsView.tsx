import { useEffect, useState, type FormEvent } from 'react';
import {
  Camera,
  CheckCircle2,
  Columns2,
  Download,
  Edit3,
  FileText,
  FlaskConical,
  Plus,
  Receipt,
  Search,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { apiFetch, downloadTextFile, fileToDataUrl } from '../lib/api';
import { parseDecimalInput, roundCurrency, sumExact } from '../lib/calcMath';
import { formatCurrency, formatDateBr, getTodayIsoDate } from '../lib/format';
import type {
  Appointment,
  BeforeAfterComparison,
  Client,
  ColorFormula,
  FinancialTransaction,
  PaymentMethod,
  PhotoRecord,
  Procedure,
  Product,
  Service,
} from '../types';

interface ClientsViewProps {
  initialFocusId?: string;
  initialAction?: string;
  salonName: string;
  onDataChanged: () => void;
}

interface ClientDetailsPayload {
  client: Client;
  procedures: Procedure[];
  colorFormulas: ColorFormula[];
  appointments: Appointment[];
  payments: FinancialTransaction[];
  photos: PhotoRecord[];
  comparisons: BeforeAfterComparison[];
}

const PROCEDURE_EXAMPLES = [
  'Corte',
  'Escova',
  'Hidratação',
  'Coloração',
  'Tonalização',
  'Matização',
  'Luzes',
  'Progressiva',
  'Reconstrução capilar',
];

const COLOR_SERVICE_TYPES = [
  'Coloração',
  'Tonalização',
  'Luzes / Mechas',
  'Matização',
  'Banho de brilho',
  'Outro',
];

export function ClientsView({ initialFocusId, initialAction, salonName, onDataChanged }: ClientsViewProps) {
  const [clients, setClients] = useState<Client[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(initialFocusId || null);
  const [details, setDetails] = useState<ClientDetailsPayload | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [tab, setTab] = useState<'dados' | 'procedimentos' | 'coloracao' | 'pagamentos' | 'fotos'>('dados');

  // Create / Edit Client Modal
  const [clientModalOpen, setClientModalOpen] = useState(initialAction === 'new');
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cPrefs, setCPrefs] = useState('');
  const [cHair, setCHair] = useState('');
  const [cUsualServices, setCUsualServices] = useState<Array<{ name: string; price: string }>>([]);
  const [cNotes, setCNotes] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Procedure Form
  const [procModalOpen, setProcModalOpen] = useState(false);
  const [pName, setPName] = useState('');
  const [pDate, setPDate] = useState(getTodayIsoDate());
  const [pPrice, setPPrice] = useState('');
  const [pNotes, setPNotes] = useState('');
  const [pProducts, setPProducts] = useState<Array<{ productId: string; quantity: string }>>([]);
  const [pDeductStock, setPDeductStock] = useState(true);
  const [pRegisterPayment, setPRegisterPayment] = useState(true);
  const [pPaymentMethod, setPPaymentMethod] = useState<PaymentMethod>('Pix');
  const [pPaymentStatus, setPPaymentStatus] = useState<'Pago' | 'Pendente'>('Pago');

  // Color Formula Form (Coloração / Tonalização)
  const [colorModalOpen, setColorModalOpen] = useState(false);
  const [editingColorId, setEditingColorId] = useState<string | null>(null);
  const [cfServiceType, setCfServiceType] = useState('Coloração');
  const [cfDate, setCfDate] = useState(getTodayIsoDate());
  const [cfProducts, setCfProducts] = useState('');
  const [cfBrands, setCfBrands] = useState('');
  const [cfShades, setCfShades] = useState('');
  const [cfQuantities, setCfQuantities] = useState('');
  const [cfFormula, setCfFormula] = useState('');
  const [cfResult, setCfResult] = useState('');
  const [cfNotes, setCfNotes] = useState('');

  // Photo Upload & Comparison
  const [photoRole, setPhotoRole] = useState<'ultimo_corte' | 'antes' | 'depois' | 'procedimento'>('procedimento');
  const [photoProcName, setPhotoProcName] = useState('');
  const [photoDate, setPhotoDate] = useState(getTodayIsoDate());
  const [photoDesc, setPhotoDesc] = useState('');
  const [beforePhotoId, setBeforePhotoId] = useState('');
  const [afterPhotoId, setAfterPhotoId] = useState('');
  const [compProcName, setCompProcName] = useState('');
  const [compNotes, setCompNotes] = useState('');

  // Receipt Modal
  const [receiptTx, setReceiptTx] = useState<FinancialTransaction | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadAll(q = search) {
    setLoading(true);
    try {
      const [cRes, sRes, pRes] = await Promise.all([
        apiFetch<{ clients: Client[] }>(`/api/clients${q ? `?q=${encodeURIComponent(q)}` : ''}`),
        apiFetch<{ services: Service[] }>('/api/services'),
        apiFetch<{ products: Product[] }>('/api/products'),
      ]);
      setClients(cRes.clients);
      setServices(sRes.services);
      setProducts(pRes.products);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar clientes.');
    } finally {
      setLoading(false);
    }
  }

  async function loadDetails(id: string) {
    setDetailsLoading(true);
    try {
      const res = await apiFetch<ClientDetailsPayload>(`/api/clients/${encodeURIComponent(id)}/details`);
      setDetails(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar ficha da cliente.');
    } finally {
      setDetailsLoading(false);
    }
  }

  useEffect(() => {
    loadAll('');
  }, []);

  useEffect(() => {
    if (initialFocusId) {
      setSelectedId(initialFocusId);
      loadDetails(initialFocusId);
    }
  }, [initialFocusId]);

  useEffect(() => {
    if (initialAction === 'new') {
      openClientModal(null);
    }
  }, [initialAction]);

  function openClientModal(client: Client | null) {
    setEditingClient(client);
    setCName(client?.fullName ?? '');
    setCPhone(client?.phone ?? '');
    setCPrefs(client?.preferences ?? '');
    setCHair(client?.hairType ?? '');
    setCUsualServices(
      client?.usualServices && client.usualServices.length > 0
        ? client.usualServices.map((u) => ({ name: u.name, price: String(u.price) }))
        : []
    );
    setCNotes(client?.notes ?? '');
    setErrorMsg(null);
    setClientModalOpen(true);
  }

  function openColorModal(formula: ColorFormula | null) {
    setEditingColorId(formula?.id ?? null);
    setCfServiceType(formula?.serviceType || 'Coloração');
    setCfDate(formula?.date || getTodayIsoDate());
    setCfProducts(formula?.productsUsed ?? '');
    setCfBrands(formula?.brands ?? '');
    setCfShades(formula?.shadesNumbers ?? '');
    setCfQuantities(formula?.quantities ?? '');
    setCfFormula(formula?.formula ?? '');
    setCfResult(formula?.resultObtained ?? '');
    setCfNotes(formula?.notes ?? '');
    setErrorMsg(null);
    setColorModalOpen(true);
  }

  async function saveClient(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    const usualPayload = cUsualServices
      .filter((x) => x.name.trim().length > 0)
      .map((x) => ({
        name: x.name.trim(),
        price: Math.max(0, roundCurrency(parseDecimalInput(x.price))),
      }));

    try {
      if (editingClient) {
        await apiFetch(`/api/clients/${editingClient.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            fullName: cName,
            phone: cPhone,
            preferences: cPrefs,
            hairType: cHair,
            usualServices: usualPayload,
            notes: cNotes,
          }),
        });
        await loadDetails(editingClient.id);
      } else {
        const res = await apiFetch<{ client: Client }>('/api/clients', {
          method: 'POST',
          body: JSON.stringify({
            fullName: cName,
            phone: cPhone,
            preferences: cPrefs,
            hairType: cHair,
            usualServices: usualPayload,
            notes: cNotes,
          }),
        });
        setSelectedId(res.client.id);
        await loadDetails(res.client.id);
      }
      setClientModalOpen(false);
      await loadAll(search);
      onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar cliente.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteClient(id: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/clients/${id}`, { method: 'DELETE' });
      setDeleteConfirmId(null);
      if (selectedId === id) {
        setSelectedId(null);
        setDetails(null);
      }
      await loadAll(search);
      onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir cliente.');
    } finally {
      setBusy(false);
    }
  }

  async function saveProcedure(e: FormEvent) {
    e.preventDefault();
    if (!details) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const items = pProducts
        .filter((x) => x.productId && parseDecimalInput(x.quantity) > 0)
        .map((x) => ({ productId: x.productId, quantity: parseDecimalInput(x.quantity) }));

      await apiFetch('/api/procedures', {
        method: 'POST',
        body: JSON.stringify({
          clientId: details.client.id,
          name: pName,
          date: pDate,
          priceCharged: Math.max(0, roundCurrency(parseDecimalInput(pPrice))),
          technicalNotes: pNotes,
          productsUsed: items,
          deductStock: pDeductStock,
          registerPayment: pRegisterPayment,
          paymentMethod: pPaymentMethod,
          paymentStatus: pPaymentStatus,
        }),
      });
      setProcModalOpen(false);
      setPName('');
      setPPrice('');
      setPNotes('');
      setPProducts([]);
      await Promise.all([loadDetails(details.client.id), loadAll(search)]);
      onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registrar procedimento.');
    } finally {
      setBusy(false);
    }
  }

  async function deductStockOnce(procedureId: string) {
    if (!details) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/procedures/${procedureId}/deduct-stock`, { method: 'POST' });
      await Promise.all([loadDetails(details.client.id), loadAll(search)]);
      onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao dar baixa no estoque.');
    } finally {
      setBusy(false);
    }
  }

  async function saveColorFormula(e: FormEvent) {
    e.preventDefault();
    if (!details) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const payload = {
        clientId: details.client.id,
        serviceType: cfServiceType,
        date: cfDate,
        productsUsed: cfProducts,
        brands: cfBrands,
        shadesNumbers: cfShades,
        quantities: cfQuantities,
        formula: cfFormula,
        resultObtained: cfResult,
        notes: cfNotes,
      };
      if (editingColorId) {
        await apiFetch(`/api/color-formulas/${editingColorId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/color-formulas', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setColorModalOpen(false);
      setEditingColorId(null);
      setCfServiceType('Coloração');
      setCfProducts('');
      setCfBrands('');
      setCfShades('');
      setCfQuantities('');
      setCfFormula('');
      setCfResult('');
      setCfNotes('');
      await loadDetails(details.client.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar ficha de coloração/tonalização.');
    } finally {
      setBusy(false);
    }
  }

  async function deleteColorFormula(formulaId: string) {
    if (!details) return;
    setBusy(true);
    try {
      await apiFetch(`/api/color-formulas/${formulaId}`, { method: 'DELETE' });
      await loadDetails(details.client.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir registro.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePhotoUpload(file: File | undefined) {
    if (!file || !details) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const dataUrl = await fileToDataUrl(file);
      await apiFetch('/api/photos', {
        method: 'POST',
        body: JSON.stringify({
          clientId: details.client.id,
          photoRole,
          procedureName: photoProcName || 'Registro capilar',
          date: photoDate,
          description: photoDesc,
          dataUrl,
        }),
      });
      setPhotoDesc('');
      await loadDetails(details.client.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar foto.');
    } finally {
      setBusy(false);
    }
  }

  async function saveComparison(e: FormEvent) {
    e.preventDefault();
    if (!details) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/comparisons', {
        method: 'POST',
        body: JSON.stringify({
          clientId: details.client.id,
          beforePhotoId,
          afterPhotoId,
          procedureName: compProcName || 'Antes e Depois',
          date: getTodayIsoDate(),
          notes: compNotes,
        }),
      });
      setBeforePhotoId('');
      setAfterPhotoId('');
      setCompProcName('');
      setCompNotes('');
      await loadDetails(details.client.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar comparação.');
    } finally {
      setBusy(false);
    }
  }

  async function markPaymentPaid(txId: string) {
    if (!details) return;
    setBusy(true);
    try {
      await apiFetch(`/api/financial/${txId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'Pago' }),
      });
      await loadDetails(details.client.id);
      onDataChanged();
    } finally {
      setBusy(false);
    }
  }

  async function exportLgpdData(clientId: string, fullName: string) {
    const data = await apiFetch<unknown>(`/api/clients/${clientId}/lgpd-export`);
    downloadTextFile(
      `capelli-lgpd-${fullName.toLowerCase().replace(/\s+/g, '-')}.json`,
      JSON.stringify(data, null, 2),
      'application/json'
    );
  }

  const estimatedFormCost = sumExact(
    pProducts.map((row) => {
      const prod = products.find((p) => p.id === row.productId);
      return prod ? roundCurrency(prod.unitCost * parseDecimalInput(row.quantity)) : 0;
    })
  );

  const totalPaidByClient = details
    ? sumExact(details.payments.filter((p) => p.type === 'entrada' && p.status === 'Pago').map((p) => p.amount))
    : 0;
  const totalPendingByClient = details
    ? sumExact(details.payments.filter((p) => p.type === 'entrada' && p.status === 'Pendente').map((p) => p.amount))
    : 0;

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300 flex justify-between items-center">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-xs underline cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">Lista de Clientes</h2>
            <button
              type="button"
              onClick={() => openClientModal(null)}
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5 text-[#C5A059]" />
              <span>Nova cliente</span>
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                loadAll(e.target.value);
              }}
              placeholder="Pesquisar por nome ou telefone..."
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 text-sm"
            />
          </div>

          {loading ? (
            <p className="text-xs text-neutral-500 py-6 text-center">Carregando clientes...</p>
          ) : clients.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-neutral-600 dark:text-neutral-400">Nenhuma cliente cadastrada.</p>
              <button
                type="button"
                onClick={() => openClientModal(null)}
                className="mt-3 px-4 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium cursor-pointer"
              >
                Cadastrar primeira cliente
              </button>
            </div>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-[600px] overflow-y-auto">
              {clients.map((c) => {
                const active = selectedId === c.id;
                const usualTotal = sumExact((c.usualServices || []).map((item) => item.price));
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      loadDetails(c.id);
                    }}
                    className={`w-full text-left py-3 px-2.5 rounded-lg transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      active
                        ? 'bg-neutral-100 dark:bg-neutral-800/80'
                        : 'hover:bg-neutral-50 dark:hover:bg-neutral-900/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{c.fullName}</p>
                      <p className="text-xs text-neutral-500 font-mono-tabular mt-0.5">{c.phone}</p>
                      {c.usualServices && c.usualServices.length > 0 && (
                        <p className="text-[11px] text-[#A8843E] truncate mt-0.5 font-mono-tabular">
                          {c.usualServices.map((u) => u.name).join(', ')} · {formatCurrency(usualTotal)}
                        </p>
                      )}
                    </div>
                    <span className="text-xs text-neutral-400 font-mono-tabular shrink-0">
                      {c.loyaltyPoints} pts
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Client Sheet */}
        <div className="lg:col-span-8 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 sm:p-6">
          {!selectedId ? (
            <div className="py-16 text-center">
              <p className="font-display text-2xl font-semibold text-neutral-800 dark:text-neutral-200">
                Selecione uma cliente para abrir sua ficha individual
              </p>
              <p className="text-sm text-neutral-500 mt-1.5 max-w-md mx-auto">
                Visualize histórico de procedimentos, produtos utilizados, ficha técnica de coloração,
                pagamentos, fotos de antes e depois e observações exclusivas.
              </p>
            </div>
          ) : detailsLoading || !details ? (
            <p className="text-sm text-neutral-500 py-12 text-center">Carregando ficha...</p>
          ) : (
            <div className="space-y-6">
              {/* Client Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-neutral-200 dark:border-neutral-800">
                <div>
                  <h2 className="font-display text-3xl font-semibold">{details.client.fullName}</h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 mt-1">
                    <span className="font-mono-tabular">{details.client.phone}</span>
                    <span>·</span>
                    <span className="font-mono-tabular">{details.client.loyaltyPoints} pontos fidelidade</span>
                    <span>·</span>
                    <span className="font-mono-tabular">Pago: {formatCurrency(totalPaidByClient)}</span>
                    {totalPendingByClient > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-amber-700 dark:text-amber-400 font-medium font-mono-tabular">
                          Pendente: {formatCurrency(totalPendingByClient)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openClientModal(details.client)}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Editar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportLgpdData(details.client.id, details.client.fullName)}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exportar LGPD</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmId(details.client.id)}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Excluir</span>
                  </button>
                </div>
              </div>

              {/* Sub-navigation tabs */}
              <div className="flex flex-wrap gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-900 rounded-lg">
                {(
                  [
                    ['dados', 'Ficha e Preferências'],
                    ['procedimentos', `Procedimentos (${details.procedures.length})`],
                    ['coloracao', `Coloração e Tonalização (${details.colorFormulas.length})`],
                    ['pagamentos', `Pagamentos (${details.payments.length})`],
                    ['fotos', `Fotos e Antes/Depois (${details.photos.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      tab === key
                        ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                        : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* TAB 1: Dados & Preferências */}
              {tab === 'dados' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-4">
                      <div>
                        <p className="text-xs font-medium text-neutral-500">Tipo e características do cabelo</p>
                        <p className="text-sm mt-1 text-neutral-900 dark:text-neutral-100 whitespace-pre-wrap">
                          {details.client.hairType || 'Não informado.'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-neutral-500">Preferências da cliente</p>
                        <p className="text-sm mt-1 text-neutral-900 dark:text-neutral-100 whitespace-pre-wrap">
                          {details.client.preferences || 'Nenhuma preferência registrada.'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-neutral-500">O que faz geralmente e preços</p>
                        {details.client.usualServices && details.client.usualServices.length > 0 ? (
                          <div className="mt-1.5 rounded-xl border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-100 dark:divide-neutral-800">
                            {details.client.usualServices.map((item, idx) => (
                              <div key={idx} className="flex items-center justify-between px-3 py-2 text-sm">
                                <span className="text-neutral-900 dark:text-neutral-100">{item.name}</span>
                                <span className="font-mono-tabular font-medium text-neutral-900 dark:text-neutral-100">
                                  {formatCurrency(item.price)}
                                </span>
                              </div>
                            ))}
                            <div className="flex items-center justify-between px-3 py-2 text-sm font-semibold bg-neutral-50 dark:bg-neutral-900/60">
                              <span>Total de tudo</span>
                              <span className="font-mono-tabular text-[#A8843E]">
                                {formatCurrency(
                                  sumExact(details.client.usualServices.map((item) => item.price))
                                )}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <p className="text-sm mt-1 text-neutral-500">
                            Nenhum serviço habitual cadastrado.
                          </p>
                        )}
                      </div>
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-medium text-neutral-500">
                            Coloração, tonalização e o que usou na cliente
                          </p>
                          <button
                            type="button"
                            onClick={() => openColorModal(null)}
                            className="text-xs font-medium text-[#A8843E] hover:underline cursor-pointer"
                          >
                            + Registrar
                          </button>
                        </div>
                        {details.colorFormulas.length > 0 ? (
                          <div className="mt-1.5 rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                                {details.colorFormulas[0].serviceType || 'Coloração'}
                                {details.colorFormulas[0].shadesNumbers
                                  ? ` · ${details.colorFormulas[0].shadesNumbers}`
                                  : ''}
                              </span>
                              <span className="font-mono-tabular text-neutral-500">
                                {formatDateBr(details.colorFormulas[0].date)}
                              </span>
                            </div>
                            {details.colorFormulas[0].productsUsed && (
                              <p className="text-neutral-600 dark:text-neutral-300">
                                <span className="font-medium">O que usou:</span>{' '}
                                {details.colorFormulas[0].productsUsed}
                                {details.colorFormulas[0].quantities
                                  ? ` (${details.colorFormulas[0].quantities})`
                                  : ''}
                              </p>
                            )}
                            {details.colorFormulas[0].formula && (
                              <p className="text-neutral-600 dark:text-neutral-400">
                                <span className="font-medium">Fórmula:</span> {details.colorFormulas[0].formula}
                              </p>
                            )}
                            <button
                              type="button"
                              onClick={() => setTab('coloracao')}
                              className="text-[11px] font-medium text-[#A8843E] hover:underline cursor-pointer pt-0.5"
                            >
                              Ver todas ({details.colorFormulas.length})
                            </button>
                          </div>
                        ) : (
                          <p className="text-sm mt-1 text-neutral-500">
                            Nenhuma coloração ou tonalização registrada ainda.
                          </p>
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-medium text-neutral-500">Observações personalizadas</p>
                        <p className="text-sm mt-1 text-neutral-900 dark:text-neutral-100 whitespace-pre-wrap">
                          {details.client.notes || 'Sem observações.'}
                        </p>
                      </div>
                    </div>

                    <div>
                      <p className="text-xs font-medium text-neutral-500 mb-2">Foto do último corte</p>
                      {(() => {
                        const lastCut =
                          details.photos.find((ph) => ph.id === details.client.lastCutPhotoId) ||
                          details.photos.find((ph) => ph.photoRole === 'ultimo_corte');
                        if (!lastCut) {
                          return (
                            <div className="border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl p-6 text-center">
                              <Camera className="w-6 h-6 text-neutral-400 mx-auto mb-2" />
                              <p className="text-xs text-neutral-500">
                                Nenhuma foto de último corte enviada ainda.
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  setPhotoRole('ultimo_corte');
                                  setTab('fotos');
                                }}
                                className="mt-2.5 text-xs font-medium text-[#A8843E] hover:underline cursor-pointer"
                              >
                                Adicionar foto do último corte
                              </button>
                            </div>
                          );
                        }
                        return (
                          <div className="rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800">
                            <img
                              src={lastCut.url}
                              alt="Último corte da cliente"
                              referrerPolicy="no-referrer"
                              className="w-full h-56 object-cover"
                            />
                            <div className="p-2.5 text-xs text-neutral-500 flex justify-between">
                              <span>{lastCut.procedureName || 'Último corte'}</span>
                              <span className="font-mono-tabular">{formatDateBr(lastCut.date)}</span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: Procedimentos */}
              {tab === 'procedimentos' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold">Histórico de Procedimentos</h3>
                    <button
                      type="button"
                      onClick={() => setProcModalOpen(true)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
                      <span>Registrar procedimento</span>
                    </button>
                  </div>

                  {details.procedures.length === 0 ? (
                    <p className="text-sm text-neutral-500 py-8 text-center">
                      Nenhum procedimento registrado para esta cliente.
                    </p>
                  ) : (
                    <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {details.procedures.map((proc) => (
                        <div key={proc.id} className="py-4 space-y-2">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-base font-semibold">{proc.name}</p>
                              <p className="text-xs text-neutral-500 font-mono-tabular">
                                {formatDateBr(proc.date)} · Valor cobrado: {formatCurrency(proc.priceCharged)} ·
                                Custo est. produtos: {formatCurrency(proc.estimatedProductCost)}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              {proc.stockDeducted ? (
                                <span className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Estoque baixado
                                </span>
                              ) : proc.productsUsed.some((u) => u.productId) ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => deductStockOnce(proc.id)}
                                  className="px-2.5 py-1 rounded border border-neutral-300 dark:border-neutral-700 text-xs hover:border-[#C5A059] cursor-pointer"
                                >
                                  Dar baixa no estoque
                                </button>
                              ) : null}
                            </div>
                          </div>

                          {proc.productsUsed.length > 0 && (
                            <p className="text-xs text-neutral-600 dark:text-neutral-300">
                              <span className="font-medium">Produtos:</span>{' '}
                              {proc.productsUsed
                                .map((u) => `${u.productName} (${u.quantity} ${u.unit})`)
                                .join(' · ')}
                            </p>
                          )}

                          {proc.technicalNotes && (
                            <p className="text-xs text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap">
                              <span className="font-medium">Observações técnicas:</span> {proc.technicalNotes}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Coloração, Tonalização e Produtos Usados */}
              {tab === 'coloracao' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold">Coloração, Tonalização e O que foi usado</h3>
                      <p className="text-xs text-neutral-500">
                        Registre colorações, tonalizações, produtos utilizados, proporções e resultados na cliente.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openColorModal(null)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <FlaskConical className="w-3.5 h-3.5 text-[#C5A059]" />
                      <span>Nova coloração / tonalização</span>
                    </button>
                  </div>

                  {details.colorFormulas.length === 0 ? (
                    <p className="text-sm text-neutral-500 py-8 text-center">
                      Nenhuma coloração ou tonalização registrada para esta cliente.
                    </p>
                  ) : (
                    <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {details.colorFormulas.map((cf) => (
                        <div key={cf.id} className="py-4 space-y-1.5 text-sm">
                          <div className="flex flex-wrap justify-between items-start gap-2">
                            <div>
                              <p className="font-semibold">
                                {cf.serviceType || 'Coloração'}
                                {cf.shadesNumbers ? ` · ${cf.shadesNumbers}` : ''}
                              </p>
                              <p className="text-xs text-neutral-500 font-mono-tabular">
                                {formatDateBr(cf.date)}
                                {cf.brands ? ` · ${cf.brands}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openColorModal(cf)}
                                className="text-xs text-neutral-600 dark:text-neutral-300 hover:underline cursor-pointer"
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteColorFormula(cf.id)}
                                className="text-xs text-red-600 hover:underline cursor-pointer"
                              >
                                Excluir
                              </button>
                            </div>
                          </div>
                          {cf.productsUsed && (
                            <p className="text-xs text-neutral-700 dark:text-neutral-300">
                              <span className="font-medium">O que usou na cliente:</span> {cf.productsUsed}
                            </p>
                          )}
                          {cf.quantities && (
                            <p className="text-xs text-neutral-600 dark:text-neutral-400">
                              <span className="font-medium">Quantidades:</span> {cf.quantities}
                            </p>
                          )}
                          {cf.formula && (
                            <p className="text-xs text-neutral-700 dark:text-neutral-300">
                              <span className="font-medium">Fórmula e preparo:</span> {cf.formula}
                            </p>
                          )}
                          {cf.resultObtained && (
                            <p className="text-xs text-emerald-700 dark:text-emerald-400">
                              <span className="font-medium">Resultado obtido:</span> {cf.resultObtained}
                            </p>
                          )}
                          {cf.notes && <p className="text-xs text-neutral-500">{cf.notes}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: Pagamentos */}
              {tab === 'pagamentos' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold">Histórico de Pagamentos</h3>
                    <div className="text-xs font-mono-tabular text-neutral-500">
                      Total pago: {formatCurrency(totalPaidByClient)} · Pendente:{' '}
                      {formatCurrency(totalPendingByClient)}
                    </div>
                  </div>

                  {details.payments.length === 0 ? (
                    <p className="text-sm text-neutral-500 py-8 text-center">
                      Nenhum pagamento registrado para esta cliente.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 text-left">
                            <th className="py-2 pr-3">Data</th>
                            <th className="py-2 pr-3">Serviço / Descrição</th>
                            <th className="py-2 pr-3">Forma</th>
                            <th className="py-2 pr-3">Status</th>
                            <th className="py-2 text-right">Valor</th>
                            <th className="py-2 pl-3 text-right">Ações</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                          {details.payments.map((tx) => (
                            <tr key={tx.id}>
                              <td className="py-2.5 pr-3 font-mono-tabular text-xs">{formatDateBr(tx.date)}</td>
                              <td className="py-2.5 pr-3 font-medium">{tx.description}</td>
                              <td className="py-2.5 pr-3 text-xs text-neutral-500">{tx.paymentMethod}</td>
                              <td className="py-2.5 pr-3 text-xs">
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
                              <td className="py-2.5 text-right font-mono-tabular font-medium">
                                {formatCurrency(tx.amount)}
                              </td>
                              <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-2">
                                  {tx.status === 'Pendente' && (
                                    <button
                                      type="button"
                                      onClick={() => markPaymentPaid(tx.id)}
                                      className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                                    >
                                      Quitar
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setReceiptTx(tx)}
                                    className="text-xs text-neutral-600 dark:text-neutral-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Receipt className="w-3.5 h-3.5" />
                                    Recibo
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
              )}

              {/* TAB 5: Fotos & Comparação Antes e Depois */}
              {tab === 'fotos' && (
                <div className="space-y-8">
                  {/* Upload photo */}
                  <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-900/50 border border-neutral-200 dark:border-neutral-800 space-y-3">
                    <h3 className="text-sm font-semibold">Adicionar foto ao histórico</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <select
                        value={photoRole}
                        onChange={(e) =>
                          setPhotoRole(
                            e.target.value as 'ultimo_corte' | 'antes' | 'depois' | 'procedimento'
                          )
                        }
                        className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                      >
                        <option value="ultimo_corte">Foto do último corte</option>
                        <option value="antes">Foto Antes</option>
                        <option value="depois">Foto Depois</option>
                        <option value="procedimento">Foto de procedimento</option>
                      </select>
                      <input
                        type="text"
                        value={photoProcName}
                        onChange={(e) => setPhotoProcName(e.target.value)}
                        placeholder="Procedimento (ex.: Luzes)"
                        className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                      />
                      <input
                        type="date"
                        value={photoDate}
                        onChange={(e) => setPhotoDate(e.target.value)}
                        className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        type="text"
                        value={photoDesc}
                        onChange={(e) => setPhotoDesc(e.target.value)}
                        placeholder="Observação sobre a foto (opcional)"
                        className="flex-1 min-w-[200px] h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                      />
                      <label className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium inline-flex items-center gap-2 cursor-pointer">
                        <Upload className="w-3.5 h-3.5 text-[#C5A059]" />
                        <span>Selecionar imagem</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                        />
                      </label>
                    </div>
                  </div>

                  {/* Gallery */}
                  <div>
                    <h3 className="text-sm font-semibold mb-3">Galeria organizada por procedimento e data</h3>
                    {details.photos.length === 0 ? (
                      <p className="text-xs text-neutral-500">Nenhuma foto registrada para esta cliente.</p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {details.photos.map((ph) => (
                          <div
                            key={ph.id}
                            className="rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                          >
                            <img
                              src={ph.url}
                              alt={ph.procedureName || 'Foto da cliente'}
                              referrerPolicy="no-referrer"
                              className="w-full h-40 object-cover"
                            />
                            <div className="p-2.5 text-xs space-y-1">
                              <div className="flex justify-between items-center">
                                <span className="font-semibold truncate">{ph.procedureName || 'Registro'}</span>
                                <span className="text-neutral-500 font-mono-tabular">{formatDateBr(ph.date)}</span>
                              </div>
                              <p className="text-neutral-500">
                                {ph.photoRole === 'ultimo_corte'
                                  ? 'Último corte'
                                  : ph.photoRole === 'antes'
                                    ? 'Antes'
                                    : ph.photoRole === 'depois'
                                      ? 'Depois'
                                      : 'Procedimento'}
                              </p>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/photos/${ph.id}`, { method: 'DELETE' });
                                  await loadDetails(details.client.id);
                                }}
                                className="text-red-600 hover:underline text-[11px] cursor-pointer"
                              >
                                Remover foto
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Before / After Comparison Tool */}
                  {details.photos.length >= 2 && (
                    <div className="pt-6 border-t border-neutral-200 dark:border-neutral-800 space-y-4">
                      <div className="flex items-center gap-2">
                        <Columns2 className="w-4 h-4 text-[#A8843E]" />
                        <h3 className="text-sm font-semibold">Comparação de Antes e Depois</h3>
                      </div>

                      <form onSubmit={saveComparison} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <select
                          required
                          value={beforePhotoId}
                          onChange={(e) => setBeforePhotoId(e.target.value)}
                          className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                        >
                          <option value="">Selecionar foto ANTES</option>
                          {details.photos.map((ph) => (
                            <option key={ph.id} value={ph.id}>
                              {formatDateBr(ph.date)} · {ph.procedureName} ({ph.photoRole})
                            </option>
                          ))}
                        </select>
                        <select
                          required
                          value={afterPhotoId}
                          onChange={(e) => setAfterPhotoId(e.target.value)}
                          className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                        >
                          <option value="">Selecionar foto DEPOIS</option>
                          {details.photos.map((ph) => (
                            <option key={ph.id} value={ph.id}>
                              {formatDateBr(ph.date)} · {ph.procedureName} ({ph.photoRole})
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={compProcName}
                          onChange={(e) => setCompProcName(e.target.value)}
                          placeholder="Nome do procedimento"
                          className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                        />
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={compNotes}
                            onChange={(e) => setCompNotes(e.target.value)}
                            placeholder="Notas da transformação"
                            className="flex-1 h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                          />
                          <button
                            type="submit"
                            disabled={busy}
                            className="px-4 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            Salvar comparação
                          </button>
                        </div>
                      </form>

                      {beforePhotoId && afterPhotoId && beforePhotoId !== afterPhotoId && (
                        <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
                          <div>
                            <p className="text-xs font-semibold mb-1.5">Antes</p>
                            <img
                              src={details.photos.find((p) => p.id === beforePhotoId)?.url}
                              alt="Antes"
                              className="w-full h-52 object-cover rounded-lg"
                            />
                          </div>
                          <div>
                            <p className="text-xs font-semibold mb-1.5 text-[#A8843E]">Depois</p>
                            <img
                              src={details.photos.find((p) => p.id === afterPhotoId)?.url}
                              alt="Depois"
                              className="w-full h-52 object-cover rounded-lg"
                            />
                          </div>
                        </div>
                      )}

                      {details.comparisons.length > 0 && (
                        <div className="space-y-4">
                          <p className="text-xs font-medium text-neutral-500">Comparações salvas</p>
                          {details.comparisons.map((comp) => {
                            const bPhoto = details.photos.find((p) => p.id === comp.beforePhotoId);
                            const aPhoto = details.photos.find((p) => p.id === comp.afterPhotoId);
                            if (!bPhoto || !aPhoto) return null;
                            return (
                              <div
                                key={comp.id}
                                className="p-3 rounded-xl border border-neutral-200 dark:border-neutral-800 space-y-2"
                              >
                                <div className="flex justify-between items-center text-xs">
                                  <span className="font-semibold">{comp.procedureName}</span>
                                  <span className="text-neutral-500 font-mono-tabular">
                                    {formatDateBr(comp.date)}
                                  </span>
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                  <div>
                                    <p className="text-[11px] text-neutral-500 mb-1">Anterior (Antes)</p>
                                    <img
                                      src={bPhoto.url}
                                      alt="Foto anterior"
                                      className="w-full h-44 object-cover rounded-lg"
                                    />
                                  </div>
                                  <div>
                                    <p className="text-[11px] text-[#A8843E] mb-1">Posterior (Depois)</p>
                                    <img
                                      src={aPhoto.url}
                                      alt="Foto posterior"
                                      className="w-full h-44 object-cover rounded-lg"
                                    />
                                  </div>
                                </div>
                                {comp.notes && <p className="text-xs text-neutral-600">{comp.notes}</p>}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modal: Create/Edit Client (Strict fields only) */}
      {clientModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="font-display text-2xl font-semibold">
              {editingClient ? 'Editar ficha da cliente' : 'Cadastrar nova cliente'}
            </h3>
            <form onSubmit={saveClient} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Nome completo *
                </label>
                <input
                  type="text"
                  required
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Telefone / WhatsApp *
                </label>
                <input
                  type="tel"
                  required
                  value={cPhone}
                  onChange={(e) => setCPhone(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Tipo e características do cabelo
                </label>
                <input
                  type="text"
                  value={cHair}
                  onChange={(e) => setCHair(e.target.value)}
                  placeholder="Ex.: Ondulado 2B, fios finos, coloração anterior"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Preferências da cliente
                </label>
                <textarea
                  rows={2}
                  value={cPrefs}
                  onChange={(e) => setCPrefs(e.target.value)}
                  placeholder="Ex.: Prefere escova modelada nas pontas, café sem açúcar"
                  className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-900/60 border border-neutral-200 dark:border-neutral-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                    O que faz geralmente e preços
                  </label>
                  <button
                    type="button"
                    onClick={() => setCUsualServices((prev) => [...prev, { name: '', price: '' }])}
                    className="text-xs font-medium text-[#A8843E] hover:underline cursor-pointer"
                  >
                    + Adicionar item
                  </button>
                </div>

                {services.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {services.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() =>
                          setCUsualServices((prev) => [...prev, { name: s.name, price: String(s.price) }])
                        }
                        className="px-2 py-1 rounded-md border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-[11px] hover:border-[#C5A059] cursor-pointer"
                      >
                        + {s.name} ({formatCurrency(s.price)})
                      </button>
                    ))}
                  </div>
                )}

                {cUsualServices.length === 0 ? (
                  <p className="text-xs text-neutral-500">
                    Adicione os serviços ou procedimentos que a cliente costuma fazer e o valor de cada um.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {cUsualServices.map((row, idx) => (
                      <div key={idx} className="flex gap-2 items-center">
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) => {
                            const next = [...cUsualServices];
                            next[idx].name = e.target.value;
                            setCUsualServices(next);
                          }}
                          placeholder="Ex.: Corte, Escova, Hidratação..."
                          className="flex-1 h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.price}
                          onChange={(e) => {
                            const next = [...cUsualServices];
                            next[idx].price = e.target.value;
                            setCUsualServices(next);
                          }}
                          placeholder="0,00"
                          className="w-28 h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                        />
                        <button
                          type="button"
                          onClick={() => setCUsualServices((prev) => prev.filter((_, i) => i !== idx))}
                          className="min-h-[36px] px-2 text-xs text-red-600 hover:underline cursor-pointer"
                        >
                          Remover
                        </button>
                      </div>
                    ))}
                    <div className="flex items-center justify-between pt-2 border-t border-neutral-200 dark:border-neutral-800 text-xs font-semibold">
                      <span>Preço total de tudo</span>
                      <span className="font-mono-tabular text-sm text-[#A8843E]">
                        {formatCurrency(sumExact(cUsualServices.map((item) => item.price)))}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  Observações personalizadas
                </label>
                <textarea
                  rows={2}
                  value={cNotes}
                  onChange={(e) => setCNotes(e.target.value)}
                  className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClientModalOpen(false)}
                  className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium cursor-pointer"
                >
                  {busy ? 'Salvando...' : 'Salvar cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Delete confirmation */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
            <h3 className="font-display text-xl font-semibold">Confirmar exclusão</h3>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Tem certeza que deseja excluir esta cliente? Os procedimentos, fórmulas e fotos vinculados à
              ficha também serão removidos permanentemente.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => confirmDeleteClient(deleteConfirmId)}
                className="px-4 h-10 rounded-lg bg-red-600 text-white text-sm font-medium cursor-pointer"
              >
                Excluir definitivamente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Register Procedure */}
      {procModalOpen && details && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="font-display text-2xl font-semibold">Registrar procedimento</h3>
            <form onSubmit={saveProcedure} className="space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Nome do procedimento *</label>
                <input
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="Digite ou escolha um exemplo abaixo"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {PROCEDURE_EXAMPLES.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => {
                        setPName(ex);
                        const match = services.find((s) => s.name.toLowerCase() === ex.toLowerCase());
                        if (match) setPPrice(String(match.price));
                      }}
                      className="px-2.5 py-1 rounded-md bg-neutral-100 dark:bg-neutral-800 text-xs hover:bg-neutral-200 dark:hover:bg-neutral-700 cursor-pointer"
                    >
                      {ex}
                    </button>
                  ))}
                  {services.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setPName(s.name);
                        setPPrice(String(s.price));
                      }}
                      className="px-2.5 py-1 rounded-md border border-[#C5A059]/40 text-xs cursor-pointer"
                    >
                      {s.name} ({formatCurrency(s.price)})
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Data</label>
                  <input
                    type="date"
                    required
                    value={pDate}
                    onChange={(e) => setPDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Valor cobrado (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={pPrice}
                    onChange={(e) => setPPrice(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium">Produtos utilizados e quantidades</label>
                  <button
                    type="button"
                    onClick={() => setPProducts((prev) => [...prev, { productId: '', quantity: '1' }])}
                    className="text-xs text-[#A8843E] hover:underline cursor-pointer"
                  >
                    + Adicionar produto
                  </button>
                </div>
                {pProducts.map((row, idx) => (
                  <div key={idx} className="flex gap-2 items-center">
                    <select
                      value={row.productId}
                      onChange={(e) => {
                        const next = [...pProducts];
                        next[idx].productId = e.target.value;
                        setPProducts(next);
                      }}
                      className="flex-1 h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                    >
                      <option value="">Selecionar produto do estoque...</option>
                      {products.map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.name} (disp.: {pr.quantity} {pr.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.quantity}
                      onChange={(e) => {
                        const next = [...pProducts];
                        next[idx].quantity = e.target.value;
                        setPProducts(next);
                      }}
                      className="w-24 h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                      placeholder="Qtd"
                    />
                    <button
                      type="button"
                      onClick={() => setPProducts((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-xs text-red-600 px-2 cursor-pointer"
                    >
                      Remover
                    </button>
                  </div>
                ))}
                {pProducts.length > 0 && (
                  <p className="text-xs text-neutral-500 font-mono-tabular">
                    Custo estimado dos produtos: {formatCurrency(estimatedFormCost)}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Observações técnicas</label>
                <textarea
                  rows={2}
                  value={pNotes}
                  onChange={(e) => setPNotes(e.target.value)}
                  className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <div className="space-y-2 pt-2 border-t border-neutral-200 dark:border-neutral-800 text-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pDeductStock}
                    onChange={(e) => setPDeductStock(e.target.checked)}
                    className="w-4 h-4 accent-[#C5A059]"
                  />
                  <span>Descontar produtos utilizados do estoque automaticamente</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pRegisterPayment}
                    onChange={(e) => setPRegisterPayment(e.target.checked)}
                    className="w-4 h-4 accent-[#C5A059]"
                  />
                  <span>Registrar lançamento no financeiro</span>
                </label>
                {pRegisterPayment && (
                  <div className="grid grid-cols-2 gap-3 pl-6">
                    <select
                      value={pPaymentMethod}
                      onChange={(e) => setPPaymentMethod(e.target.value as PaymentMethod)}
                      className="h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                    >
                      <option value="Pix">Pix</option>
                      <option value="Dinheiro">Dinheiro</option>
                      <option value="Cartão de débito">Cartão de débito</option>
                      <option value="Cartão de crédito">Cartão de crédito</option>
                      <option value="Outros">Outros</option>
                    </select>
                    <select
                      value={pPaymentStatus}
                      onChange={(e) => setPPaymentStatus(e.target.value as 'Pago' | 'Pendente')}
                      className="h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                    >
                      <option value="Pago">Pago</option>
                      <option value="Pendente">Pendente</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProcModalOpen(false)}
                  className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium cursor-pointer"
                >
                  {busy ? 'Salvando...' : 'Salvar procedimento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Coloração / Tonalização & Produtos Usados */}
      {colorModalOpen && details && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="font-display text-2xl font-semibold">
              {editingColorId ? 'Editar coloração / tonalização' : 'Registrar coloração ou tonalização'}
            </h3>
            <form onSubmit={saveColorFormula} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium mb-1.5">O que foi feito na cliente</label>
                <div className="flex flex-wrap gap-1.5">
                  {COLOR_SERVICE_TYPES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setCfServiceType(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        cfServiceType === st
                          ? 'bg-[#0B0B0D] dark:bg-[#C5A059] text-white dark:text-[#0B0B0D]'
                          : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Data</label>
                  <input
                    type="date"
                    value={cfDate}
                    onChange={(e) => setCfDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Marcas</label>
                  <input
                    type="text"
                    value={cfBrands}
                    onChange={(e) => setCfBrands(e.target.value)}
                    placeholder="Ex.: Wella, Schwarzkopf"
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Tons e numerações</label>
                <input
                  type="text"
                  value={cfShades}
                  onChange={(e) => setCfShades(e.target.value)}
                  placeholder="Ex.: 7.1 + 8.0 ou Tonalizante 9.89"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium">Produtos utilizados nela</label>
                <input
                  type="text"
                  value={cfProducts}
                  onChange={(e) => setCfProducts(e.target.value)}
                  placeholder="Coloração, tonalizante, oxidante, pó descolorante, máscara..."
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
                {products.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {products.slice(0, 8).map((pr) => (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() =>
                          setCfProducts((prev) =>
                            prev.trim() ? `${prev.trim()}, ${pr.name}` : pr.name
                          )
                        }
                        className="px-2 py-1 rounded-md border border-neutral-300 dark:border-neutral-700 text-[11px] hover:border-[#C5A059] cursor-pointer"
                      >
                        + {pr.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Quantidades usadas</label>
                <input
                  type="text"
                  value={cfQuantities}
                  onChange={(e) => setCfQuantities(e.target.value)}
                  placeholder="Ex.: 40g 7.1 + 20g 8.0 + 90ml OX 20vol"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Fórmula e tempo de pausa</label>
                <textarea
                  rows={2}
                  value={cfFormula}
                  onChange={(e) => setCfFormula(e.target.value)}
                  placeholder="Ex.: Raiz 35 min + tonalização nas pontas por 15 min"
                  className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Resultado obtido</label>
                <input
                  type="text"
                  value={cfResult}
                  onChange={(e) => setCfResult(e.target.value)}
                  placeholder="Ex.: Loiro pérola uniforme sem manchas"
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Observações</label>
                <input
                  type="text"
                  value={cfNotes}
                  onChange={(e) => setCfNotes(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setColorModalOpen(false);
                    setEditingColorId(null);
                  }}
                  className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-[#C5A059] text-white dark:text-[#0B0B0D] text-sm font-medium cursor-pointer"
                >
                  {busy ? 'Salvando...' : editingColorId ? 'Atualizar registro' : 'Salvar registro'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Receipt (Recibo) */}
      {receiptTx && details && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white text-neutral-950 rounded-2xl border border-neutral-200 p-6 space-y-4">
            <div className="text-center border-b border-neutral-200 pb-4">
              <p className="font-display text-2xl font-semibold tracking-wider">{salonName || 'CAPELLI'}</p>
              <p className="text-xs text-neutral-500 mt-1">Recibo de Pagamento</p>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-neutral-500">Cliente</span>
                <span className="font-semibold">{details.client.fullName}</span>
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
                  const text = [
                    `RECIBO DE PAGAMENTO - ${salonName || 'CAPELLI'}`,
                    `Cliente: ${details.client.fullName}`,
                    `Serviço: ${receiptTx.description}`,
                    `Data: ${formatDateBr(receiptTx.date)}`,
                    `Forma de pagamento: ${receiptTx.paymentMethod}`,
                    `Valor pago: ${formatCurrency(receiptTx.amount)}`,
                  ].join('\n');
                  downloadTextFile(`recibo-${receiptTx.id.slice(0, 8)}.txt`, text);
                }}
                className="px-4 h-10 rounded-lg border border-neutral-300 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Baixar recibo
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
    </div>
  );
}
