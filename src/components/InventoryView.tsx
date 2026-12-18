import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Edit3,
  Package,
  Plus,
  Trash2,
  Truck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrency, formatDateTimeBr } from '../lib/format';
import type { PaymentMethod, Product, StockMovement, Supplier } from '../types';

interface InventoryViewProps {
  initialAction?: string;
  onDataChanged: () => void;
}

export function InventoryView({ initialAction, onDataChanged }: InventoryViewProps) {
  const [subTab, setSubTab] = useState<'products' | 'movements' | 'suppliers'>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [mostUsed, setMostUsed] = useState<Array<{ id: string; name: string; unit: string; totalUsed: number }>>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Product Modal
  const [prodModalOpen, setProdModalOpen] = useState(initialAction === 'new');
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [pName, setPName] = useState('');
  const [pBrand, setPBrand] = useState('');
  const [pCategory, setPCategory] = useState('');
  const [pQty, setPQty] = useState('0');
  const [pUnit, setPUnit] = useState('un');
  const [pMinQty, setPMinQty] = useState('2');
  const [pPurchase, setPPurchase] = useState('0');
  const [pUnitCost, setPUnitCost] = useState('0');
  const [pSupplierId, setPSupplierId] = useState('');
  const [pNotes, setPNotes] = useState('');

  // Stock Movement Modal
  const [movProduct, setMovProduct] = useState<Product | null>(null);
  const [movType, setMovType] = useState<'entrada' | 'saida'>('entrada');
  const [movQty, setMovQty] = useState('1');
  const [movUnitCost, setMovUnitCost] = useState('0');
  const [movSupplierId, setMovSupplierId] = useState('');
  const [movNotes, setMovNotes] = useState('');
  const [movRegisterExpense, setMovRegisterExpense] = useState(true);
  const [movPayMethod, setMovPayMethod] = useState<PaymentMethod>('Pix');

  // Supplier Modal
  const [supModalOpen, setSupModalOpen] = useState(false);
  const [editingSup, setEditingSup] = useState<Supplier | null>(null);
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supProducts, setSupProducts] = useState('');
  const [supPrices, setSupPrices] = useState('');
  const [supNotes, setSupNotes] = useState('');

  async function loadAll() {
    try {
      const [pRes, sRes, mRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/api/products'),
        apiFetch<{ suppliers: Supplier[] }>('/api/suppliers'),
        apiFetch<{
          movements: StockMovement[];
          mostUsedProducts: Array<{ id: string; name: string; unit: string; totalUsed: number }>;
        }>('/api/stock-movements'),
      ]);
      setProducts(pRes.products);
      setSuppliers(sRes.suppliers);
      setMovements(mRes.movements);
      setMostUsed(mRes.mostUsedProducts);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar estoque.');
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (initialAction === 'new') {
      openProductModal(null);
    }
  }, [initialAction]);

  function openProductModal(prod: Product | null) {
    setEditingProd(prod);
    setPName(prod?.name ?? '');
    setPBrand(prod?.brand ?? '');
    setPCategory(prod?.category ?? '');
    setPQty(prod ? String(prod.quantity) : '0');
    setPUnit(prod?.unit ?? 'un');
    setPMinQty(prod ? String(prod.minQuantity) : '2');
    setPPurchase(prod ? String(prod.purchasePrice) : '0');
    setPUnitCost(prod ? String(prod.unitCost) : '0');
    setPSupplierId(prod?.supplierId ?? '');
    setPNotes(prod?.notes ?? '');
    setProdModalOpen(true);
  }

  async function saveProduct(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const payload = {
        name: pName,
        brand: pBrand,
        category: pCategory,
        quantity: Number(pQty) || 0,
        unit: pUnit,
        minQuantity: Number(pMinQty) || 0,
        purchasePrice: Number(pPurchase) || 0,
        unitCost: Number(pUnitCost) || 0,
        supplierId: pSupplierId || null,
        notes: pNotes,
      };
      if (editingProd) {
        await apiFetch(`/api/products/${editingProd.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setProdModalOpen(false);
      await loadAll();
      onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar produto.');
    }
  }

  async function submitMovement(e: FormEvent) {
    e.preventDefault();
    if (!movProduct) return;
    setErrorMsg(null);
    try {
      const q = Number(movQty) || 0;
      const uCost = Number(movUnitCost) || 0;
      await apiFetch(`/api/products/${movProduct.id}/movement`, {
        method: 'POST',
        body: JSON.stringify({
          type: movType,
          quantity: q,
          unitCost: uCost,
          supplierId: movSupplierId || null,
          notes: movNotes,
          registerExpense: movType === 'entrada' && movRegisterExpense,
          paymentMethod: movPayMethod,
          totalCost: q * uCost,
        }),
      });
      setMovProduct(null);
      await loadAll();
      onDataChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registrar movimentação.');
    }
  }

  function openSupplierModal(sup: Supplier | null) {
    setEditingSup(sup);
    setSupName(sup?.name ?? '');
    setSupContact(sup?.contact ?? '');
    setSupProducts(sup?.productsSupplied ?? '');
    setSupPrices(sup?.recordedPrices ?? '');
    setSupNotes(sup?.notes ?? '');
    setSupModalOpen(true);
  }

  async function saveSupplier(e: FormEvent) {
    e.preventDefault();
    const payload = {
      name: supName,
      contact: supContact,
      productsSupplied: supProducts,
      recordedPrices: supPrices,
      notes: supNotes,
    };
    if (editingSup) {
      await apiFetch(`/api/suppliers/${editingSup.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await apiFetch('/api/suppliers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    setSupModalOpen(false);
    await loadAll();
  }

  const lowStockCount = products.filter((p) => p.quantity <= p.minQuantity).length;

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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-900 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('products')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              subTab === 'products'
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Produtos ({products.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('movements')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
              subTab === 'movements'
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            Movimentações e Mais Usados
          </button>
          <button
            type="button"
            onClick={() => setSubTab('suppliers')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
              subTab === 'suppliers'
                ? 'bg-white dark:bg-[#1E1E24] text-neutral-950 dark:text-white shadow-sm'
                : 'text-neutral-600 dark:text-neutral-400'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span>Fornecedores ({suppliers.length})</span>
          </button>
        </div>

        {subTab === 'products' && (
          <button
            type="button"
            onClick={() => openProductModal(null)}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
            <span>Cadastrar produto</span>
          </button>
        )}

        {subTab === 'suppliers' && (
          <button
            type="button"
            onClick={() => openSupplierModal(null)}
            className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#C5A059]" />
            <span>Cadastrar fornecedor</span>
          </button>
        )}
      </div>

      {/* PRODUCTS TAB */}
      {subTab === 'products' && (
        <div className="space-y-4">
          {lowStockCount > 0 && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900 flex items-center gap-3 text-sm text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>
                {lowStockCount} produto(s) com estoque igual ou abaixo do mínimo configurado.
              </span>
            </div>
          )}

          <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
            {products.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <p className="text-sm text-neutral-500">Nenhum produto cadastrado no estoque.</p>
                <button
                  type="button"
                  onClick={() => openProductModal(null)}
                  className="px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
                >
                  Cadastrar primeiro produto
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 text-left">
                      <th className="py-2 pr-3">Produto</th>
                      <th className="py-2 pr-3">Marca / Categoria</th>
                      <th className="py-2 pr-3 text-right">Disponível</th>
                      <th className="py-2 pr-3 text-right">Custo/Unid.</th>
                      <th className="py-2 text-right">Movimentar & Editar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {products.map((p) => {
                      const isLow = p.quantity <= p.minQuantity;
                      return (
                        <tr key={p.id}>
                          <td className="py-3 pr-3">
                            <p className="font-semibold">{p.name}</p>
                            {isLow && (
                              <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                                Estoque baixo (mín. {p.minQuantity} {p.unit})
                              </p>
                            )}
                          </td>
                          <td className="py-3 pr-3 text-xs text-neutral-500">
                            {p.brand || '—'} · {p.category || 'Geral'}
                          </td>
                          <td className="py-3 pr-3 text-right font-mono-tabular font-semibold">
                            {p.quantity} {p.unit}
                          </td>
                          <td className="py-3 pr-3 text-right font-mono-tabular text-xs">
                            {formatCurrency(p.unitCost)}
                          </td>
                          <td className="py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setMovProduct(p);
                                  setMovType('entrada');
                                  setMovQty('1');
                                  setMovUnitCost(String(p.unitCost));
                                  setMovSupplierId(p.supplierId ?? '');
                                  setMovNotes('');
                                }}
                                title="Registrar entrada"
                                className="px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs inline-flex items-center gap-1 hover:border-emerald-500 cursor-pointer"
                              >
                                <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-600" />
                                Entrada
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMovProduct(p);
                                  setMovType('saida');
                                  setMovQty('1');
                                  setMovUnitCost(String(p.unitCost));
                                  setMovNotes('');
                                }}
                                title="Registrar saída"
                                className="px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs inline-flex items-center gap-1 hover:border-amber-500 cursor-pointer"
                              >
                                <ArrowDownCircle className="w-3.5 h-3.5 text-amber-600" />
                                Saída
                              </button>
                              <button
                                type="button"
                                onClick={() => openProductModal(p)}
                                aria-label="Editar produto"
                                className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiFetch(`/api/products/${p.id}`, { method: 'DELETE' });
                                  await loadAll();
                                  onDataChanged();
                                }}
                                aria-label="Excluir produto"
                                className="p-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MOVEMENTS & TOP USED */}
      {subTab === 'movements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-2xl font-semibold">Histórico de Movimentações</h2>
            {movements.length === 0 ? (
              <p className="text-sm text-neutral-500 py-6">Nenhuma movimentação registrada ainda.</p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800 max-h-[500px] overflow-y-auto">
                {movements.map((m) => (
                  <div key={m.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <p className="font-medium">{m.productName}</p>
                      <p className="text-xs text-neutral-500">
                        {m.type === 'entrada'
                          ? 'Entrada'
                          : m.type === 'procedimento'
                            ? 'Uso em procedimento'
                            : 'Saída manual'}
                        {m.notes ? ` · ${m.notes}` : ''}
                      </p>
                    </div>
                    <div className="text-right font-mono-tabular">
                      <p
                        className={`text-sm font-semibold ${
                          m.type === 'entrada' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {m.type === 'entrada' ? '+' : '-'}
                        {m.quantity}
                      </p>
                      <p className="text-[11px] text-neutral-500">{formatDateTimeBr(m.createdAt)}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-2xl font-semibold">Mais utilizados</h2>
            {mostUsed.length === 0 ? (
              <p className="text-xs text-neutral-500 py-4">Sem saídas registradas ainda.</p>
            ) : (
              <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {mostUsed.map((u) => (
                  <div key={u.id} className="py-2.5 flex justify-between text-sm">
                    <span className="font-medium truncate">{u.name}</span>
                    <span className="font-mono-tabular text-xs font-semibold">
                      {u.totalUsed} {u.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUPPLIERS */}
      {subTab === 'suppliers' && (
        <div className="bg-white dark:bg-[#141418] border border-neutral-200 dark:border-neutral-800 rounded-xl p-5">
          {suppliers.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm text-neutral-500">Nenhum fornecedor cadastrado.</p>
              <button
                type="button"
                onClick={() => openSupplierModal(null)}
                className="px-4 py-2 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-xs font-medium cursor-pointer"
              >
                Cadastrar primeiro fornecedor
              </button>
            </div>
          ) : (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {suppliers.map((sup) => (
                <div key={sup.id} className="py-4 flex flex-wrap justify-between gap-4">
                  <div className="space-y-1 max-w-2xl">
                    <h3 className="text-base font-semibold">{sup.name}</h3>
                    {sup.contact && <p className="text-xs text-neutral-500">Contato: {sup.contact}</p>}
                    {sup.productsSupplied && (
                      <p className="text-xs text-neutral-600 dark:text-neutral-300">
                        Produtos: {sup.productsSupplied}
                      </p>
                    )}
                    {sup.recordedPrices && (
                      <p className="text-xs text-neutral-500">Preços: {sup.recordedPrices}</p>
                    )}
                    {sup.notes && <p className="text-xs text-neutral-500">{sup.notes}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openSupplierModal(sup)}
                      className="p-2 rounded-lg border border-neutral-200 dark:border-neutral-700 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/suppliers/${sup.id}`, { method: 'DELETE' });
                        loadAll();
                      }}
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

      {/* Modal: Product */}
      {prodModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="font-display text-2xl font-semibold">
              {editingProd ? 'Editar produto' : 'Cadastrar produto'}
            </h3>
            <form onSubmit={saveProduct} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nome do produto *</label>
                <input
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Marca</label>
                  <input
                    type="text"
                    value={pBrand}
                    onChange={(e) => setPBrand(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Categoria</label>
                  <input
                    type="text"
                    value={pCategory}
                    onChange={(e) => setPCategory(e.target.value)}
                    placeholder="Ex.: Coloração, Tratamento"
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {!editingProd && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Qtd inicial</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={pQty}
                      onChange={(e) => setPQty(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium mb-1">Unidade</label>
                  <input
                    type="text"
                    value={pUnit}
                    onChange={(e) => setPUnit(e.target.value)}
                    placeholder="ml, g, un"
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Estoque mín.</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={pMinQty}
                    onChange={(e) => setPMinQty(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Preço de compra (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={pPurchase}
                    onChange={(e) => setPPurchase(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Custo por unidade (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={pUnitCost}
                    onChange={(e) => setPUnitCost(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Fornecedor</label>
                <select
                  value={pSupplierId}
                  onChange={(e) => setPSupplierId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                >
                  <option value="">Sem fornecedor vinculado</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Observações</label>
                <input
                  type="text"
                  value={pNotes}
                  onChange={(e) => setPNotes(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProdModalOpen(false)}
                  className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium cursor-pointer"
                >
                  Salvar produto
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Stock Movement */}
      {movProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold">
              {movType === 'entrada' ? 'Registrar entrada' : 'Registrar saída'} · {movProduct.name}
            </h3>
            <form onSubmit={submitMovement} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Quantidade ({movProduct.unit})</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={movQty}
                    onChange={(e) => setMovQty(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                  />
                </div>
                {movType === 'entrada' && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Custo unitário (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={movUnitCost}
                      onChange={(e) => setMovUnitCost(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm font-mono-tabular"
                    />
                  </div>
                )}
              </div>

              {movType === 'entrada' && (
                <>
                  <select
                    value={movSupplierId}
                    onChange={(e) => setMovSupplierId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                  >
                    <option value="">Fornecedor (opcional)</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={movRegisterExpense}
                      onChange={(e) => setMovRegisterExpense(e.target.checked)}
                      className="w-4 h-4 accent-[#C5A059]"
                    />
                    <span>Lançar compra automaticamente como despesa no Financeiro</span>
                  </label>
                  {movRegisterExpense && (
                    <select
                      value={movPayMethod}
                      onChange={(e) => setMovPayMethod(e.target.value as PaymentMethod)}
                      className="w-full h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
                    >
                      <option value="Pix">Pix</option>
                      <option value="Dinheiro">Dinheiro</option>
                      <option value="Cartão de débito">Cartão de débito</option>
                      <option value="Cartão de crédito">Cartão de crédito</option>
                      <option value="Outros">Outros</option>
                    </select>
                  )}
                </>
              )}

              <div>
                <label className="block text-xs font-medium mb-1">Observação</label>
                <input
                  type="text"
                  value={movNotes}
                  onChange={(e) => setMovNotes(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMovProduct(null)}
                  className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium cursor-pointer"
                >
                  Confirmar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Supplier */}
      {supModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white dark:bg-[#16161A] rounded-2xl border border-neutral-200 dark:border-neutral-800 p-6 space-y-4">
            <h3 className="font-display text-2xl font-semibold">
              {editingSup ? 'Editar fornecedor' : 'Cadastrar fornecedor'}
            </h3>
            <form onSubmit={saveSupplier} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nome do fornecedor *</label>
                <input
                  type="text"
                  required
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Contato (Telefone / E-mail)</label>
                <input
                  type="text"
                  value={supContact}
                  onChange={(e) => setSupContact(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Produtos fornecidos</label>
                <input
                  type="text"
                  value={supProducts}
                  onChange={(e) => setSupProducts(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Preços registrados</label>
                <input
                  type="text"
                  value={supPrices}
                  onChange={(e) => setSupPrices(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={supNotes}
                  onChange={(e) => setSupNotes(e.target.value)}
                  className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSupModalOpen(false)}
                  className="px-4 h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 h-10 rounded-lg bg-[#0B0B0D] dark:bg-white text-white dark:text-black text-sm font-medium cursor-pointer"
                >
                  Salvar fornecedor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
