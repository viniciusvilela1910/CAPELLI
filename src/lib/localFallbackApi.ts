import {
  clearLocalAgendaMessages,
  clearLocalMemories,
  computeFreeIntervalsForDate,
  createLocalEvoConversation,
  deleteLocalEvoConversation,
  deleteLocalMemory,
  getLocalAgendaMessages,
  getLocalEvoConversations,
  getLocalEvoMessages,
  getLocalMemories,
  markLocalAgendaActionConfirmed,
  runLocalAgendaChat,
  sendLocalEvoMessage,
} from './localAiEngine';
import type {
  AgendaAiMessage,
  Appointment,
  AuthUser,
  BeforeAfterComparison,
  Client,
  ColorFormula,
  FinancialTransaction,
  LoyaltyRedemption,
  LoyaltyReward,
  PhotoRecord,
  Procedure,
  Product,
  Quote,
  Reminder,
  Review,
  SalonSettings,
  Service,
  StockMovement,
  Supplier,
} from '../types';

const STORAGE_KEY = 'capelli_static_db_v1';

interface LocalStore {
  settings: SalonSettings;
  adminPin: string;
  clients: Client[];
  services: Service[];
  products: Product[];
  suppliers: Supplier[];
  stockMovements: StockMovement[];
  appointments: Appointment[];
  reminders: Reminder[];
  procedures: Procedure[];
  colorFormulas: ColorFormula[];
  photos: PhotoRecord[];
  comparisons: BeforeAfterComparison[];
  financial: FinancialTransaction[];
  quotes: Quote[];
  loyaltyRewards: LoyaltyReward[];
  loyaltyRedemptions: LoyaltyRedemption[];
  reviews: Review[];
}

const DEFAULT_SETTINGS: SalonSettings = {
  salonName: 'CAPELLI',
  slogan: 'Gestão inteligente para salões de beleza',
  phone: '',
  address: '',
  businessHours: {
    0: { open: false, start: '09:00', end: '18:00', breakStart: '12:00', breakEnd: '13:00' },
    1: { open: false, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
    2: { open: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
    3: { open: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
    4: { open: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
    5: { open: true, start: '09:00', end: '20:00', breakStart: '12:00', breakEnd: '13:00' },
    6: { open: true, start: '08:30', end: '18:00', breakStart: '12:00', breakEnd: '13:00' },
    daysOffDates: [],
  },
  stockLowThreshold: 3,
  loyaltyEnabled: true,
  loyaltyPointsPerReal: 1,
  goals: { daily: 1200, weekly: 6500, monthly: 26000, annual: 300000 },
  notifications: {
    upcomingAppointments: true,
    nearTimes: true,
    lowStock: true,
    goalsReached: true,
    pendingPayments: true,
    scheduleChanges: true,
  },
  evoAiTone: 'Elegante, objetiva e consultiva',
  theme: 'light',
  lgpdNoticeEnabled: true,
  showRevenueOnDashboard: true,
};

const DEFAULT_USER: AuthUser = {
  id: 'local-owner',
  name: 'Proprietária',
  email: 'salao@capelli.local',
  role: 'owner',
  active: true,
  createdAt: new Date().toISOString(),
};

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function addMinutesToTime(hhmm: string, mins: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = h * 60 + m + mins;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function newId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function emptyStore(): LocalStore {
  return {
    settings: DEFAULT_SETTINGS,
    adminPin: '1910',
    clients: [],
    services: [],
    products: [],
    suppliers: [],
    stockMovements: [],
    appointments: [],
    reminders: [],
    procedures: [],
    colorFormulas: [],
    photos: [],
    comparisons: [],
    financial: [],
    quotes: [],
    loyaltyRewards: [],
    loyaltyRedemptions: [],
    reviews: [],
  };
}

function loadStore(): LocalStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return { ...emptyStore(), ...JSON.parse(raw) };
    }
  } catch {
    // ignore corrupted local storage
  }
  return emptyStore();
}

function saveStore(store: LocalStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota error
  }
}

export async function handleStaticFallbackRequest(url: string, options: RequestInit = {}): Promise<unknown> {
  const method = (options.method || 'GET').toUpperCase();
  const parsedUrl = new URL(url, 'https://capelli.local');
  const path = parsedUrl.pathname.replace(/^\/api/, '');
  const body =
    typeof options.body === 'string' && options.body
      ? (JSON.parse(options.body) as Record<string, unknown>)
      : {};

  const store = loadStore();
  const today = todayIso();
  const weekStart = addDays(today, -6);
  const monthPrefix = today.slice(0, 7);
  const yearPrefix = today.slice(0, 4);

  // Auth & Session
  if (path === '/auth/session') {
    return {
      authenticated: true,
      user: DEFAULT_USER,
      token: 'static-local-session',
      initialized: true,
      envPasscodeConfigured: false,
    };
  }
  if (path === '/auth/status') {
    return { initialized: true, envPasscodeConfigured: false };
  }
  if (path === '/auth/users') {
    return { users: [DEFAULT_USER] };
  }
  if (path === '/auth/logout' || path === '/auth/change-password') {
    return { ok: true };
  }

  // Settings & Admin
  if (path === '/settings') {
    if (method === 'PUT') {
      store.settings = { ...store.settings, ...(body as Partial<SalonSettings>) };
      saveStore(store);
    }
    return { settings: store.settings };
  }
  if (path === '/admin/unlock' && method === 'POST') {
    if (String(body.pin ?? '') !== (store.adminPin || '1910')) {
      throw new Error('Senha do ADM incorreta.');
    }
    return { adminToken: 'local-admin-token', settings: store.settings };
  }
  if (path === '/admin/settings' && method === 'PUT') {
    const { pin: _pin, newAdminPin: _np, ...rest } = body;
    store.settings = { ...store.settings, ...(rest as Partial<SalonSettings>) };
    saveStore(store);
    return { ok: true, settings: store.settings };
  }
  if (path === '/admin/change-pin' && method === 'POST') {
    const cur = String(body.currentPin ?? '');
    const next = String(body.newPin ?? '');
    if (cur !== (store.adminPin || '1910')) throw new Error('Senha atual incorreta.');
    if (next.length < 4) throw new Error('A nova senha deve ter pelo menos 4 dígitos.');
    store.adminPin = next;
    saveStore(store);
    return { ok: true };
  }
  if (path === '/admin/revoke-other-sessions') {
    return { ok: true };
  }

  // Notifications
  if (path === '/notifications') {
    const lowStock = store.products.filter((p) => p.quantity <= p.minQuantity);
    const notifs = lowStock.slice(0, 3).map((p) => ({
      id: `stock-${p.id}`,
      category: 'stock',
      title: `Estoque baixo: ${p.name}`,
      detail: `Restam ${p.quantity} ${p.unit} (mínimo ${p.minQuantity}).`,
      targetView: 'inventory',
      severity: 'warning',
    }));
    return { notifications: notifs };
  }

  // Dashboard
  if (path === '/dashboard') {
    const todayRevenue = store.financial
      .filter((f) => f.type === 'entrada' && f.status === 'Pago' && f.date === today)
      .reduce((s, f) => s + f.amount, 0);
    const weekRevenue = store.financial
      .filter((f) => f.type === 'entrada' && f.status === 'Pago' && f.date >= weekStart)
      .reduce((s, f) => s + f.amount, 0);
    const monthRevenue = store.financial
      .filter((f) => f.type === 'entrada' && f.status === 'Pago' && f.date.startsWith(monthPrefix))
      .reduce((s, f) => s + f.amount, 0);
    const monthExpenses = store.financial
      .filter((f) => f.type === 'saida' && f.status === 'Pago' && f.date.startsWith(monthPrefix))
      .reduce((s, f) => s + f.amount, 0);

    const svcCounts = new Map<string, number>();
    for (const p of store.procedures) {
      svcCounts.set(p.name, (svcCounts.get(p.name) || 0) + 1);
    }
    const topServices = Array.from(svcCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const availToday = computeFreeIntervalsForDate(today, 30, store.appointments, store.settings.businessHours);

    return {
      today,
      clientsCount: store.clients.length,
      todayAppointments: store.appointments
        .filter((a) => a.date === today && a.status !== 'Cancelado')
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
      upcomingAppointments: store.appointments
        .filter((a) => a.date >= today && a.status !== 'Cancelado')
        .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`))
        .slice(0, 8),
      availableSlotsToday: availToday,
      todayRevenue,
      weekRevenue,
      monthRevenue,
      monthEstimatedProfit: monthRevenue - monthExpenses,
      topServices,
      lowStockProducts: store.products.filter((p) => p.quantity <= p.minQuantity),
      recentServedClients: store.procedures.slice(0, 5).map((p) => {
        const cl = store.clients.find((c) => c.id === p.clientId);
        return {
          clientId: p.clientId,
          fullName: cl?.fullName || 'Cliente',
          procedureName: p.name,
          date: p.date,
        };
      }),
      goals: store.settings.goals,
    };
  }

  // Search
  if (path === '/search') {
    const q = (parsedUrl.searchParams.get('q') || '').toLowerCase();
    return {
      clients: store.clients
        .filter((c) => c.fullName.toLowerCase().includes(q) || c.phone.includes(q))
        .map((c) => ({ id: c.id, full_name: c.fullName, phone: c.phone })),
      services: store.services
        .filter((s) => s.name.toLowerCase().includes(q))
        .map((s) => ({ id: s.id, name: s.name, price: s.price, duration_minutes: s.durationMinutes })),
      products: store.products
        .filter((p) => p.name.toLowerCase().includes(q))
        .map((p) => ({ id: p.id, name: p.name, brand: p.brand, quantity: p.quantity, unit: p.unit })),
      appointments: store.appointments
        .filter(
          (a) =>
            (a.clientName || '').toLowerCase().includes(q) ||
            a.serviceName.toLowerCase().includes(q)
        )
        .map((a) => ({
          id: a.id,
          date: a.date,
          start_time: a.startTime,
          service_name: a.serviceName,
          client_name: a.clientName || '',
        })),
      financial: store.financial
        .filter((f) => f.description.toLowerCase().includes(q))
        .map((f) => ({
          id: f.id,
          description: f.description,
          category: f.category,
          amount: f.amount,
          date: f.date,
          type: f.type,
        })),
    };
  }

  // Clients
  if (path === '/clients') {
    if (method === 'GET') {
      const q = (parsedUrl.searchParams.get('q') || '').toLowerCase();
      const filtered = q
        ? store.clients.filter((c) => c.fullName.toLowerCase().includes(q) || c.phone.includes(q))
        : store.clients;
      return { clients: filtered };
    }
    if (method === 'POST') {
      const now = new Date().toISOString();
      const client: Client = {
        id: newId(),
        fullName: String(body.fullName || ''),
        phone: String(body.phone || ''),
        preferences: String(body.preferences || ''),
        hairType: String(body.hairType || ''),
        usualServices: Array.isArray(body.usualServices) ? body.usualServices : [],
        notes: String(body.notes || ''),
        birthday: null,
        loyaltyPoints: 0,
        lastCutPhotoId: null,
        createdAt: now,
        updatedAt: now,
      };
      store.clients.unshift(client);
      saveStore(store);
      return { client };
    }
  }
  const clientExportMatch = path.match(/^\/clients\/([^/]+)\/export$/);
  if (clientExportMatch) {
    const cid = decodeURIComponent(clientExportMatch[1]);
    return {
      client: store.clients.find((c) => c.id === cid) || null,
      procedures: store.procedures.filter((p) => p.clientId === cid),
      colorFormulas: store.colorFormulas.filter((cf) => cf.clientId === cid),
      appointments: store.appointments.filter((a) => a.clientId === cid),
      payments: store.financial.filter((f) => f.clientId === cid),
    };
  }
  const clientDetailMatch = path.match(/^\/clients\/([^/]+)\/details$/);
  if (clientDetailMatch) {
    const cid = decodeURIComponent(clientDetailMatch[1]);
    const client = store.clients.find((c) => c.id === cid);
    if (!client) throw new Error('Cliente não encontrada.');
    return {
      client,
      procedures: store.procedures.filter((p) => p.clientId === cid),
      colorFormulas: store.colorFormulas.filter((cf) => cf.clientId === cid),
      appointments: store.appointments.filter((a) => a.clientId === cid),
      payments: store.financial.filter((f) => f.clientId === cid),
      photos: store.photos.filter((ph) => ph.clientId === cid),
      comparisons: store.comparisons.filter((cp) => cp.clientId === cid),
      redemptions: store.loyaltyRedemptions.filter((r) => r.clientId === cid),
    };
  }
  const clientMatch = path.match(/^\/clients\/([^/]+)$/);
  if (clientMatch) {
    const cid = decodeURIComponent(clientMatch[1]);
    if (method === 'PUT') {
      const idx = store.clients.findIndex((c) => c.id === cid);
      if (idx === -1) throw new Error('Cliente não encontrada.');
      store.clients[idx] = {
        ...store.clients[idx],
        ...(body as Partial<Client>),
        updatedAt: new Date().toISOString(),
      };
      saveStore(store);
      return { client: store.clients[idx] };
    }
    if (method === 'DELETE') {
      store.clients = store.clients.filter((c) => c.id !== cid);
      store.procedures = store.procedures.filter((p) => p.clientId !== cid);
      store.colorFormulas = store.colorFormulas.filter((cf) => cf.clientId !== cid);
      saveStore(store);
      return { ok: true };
    }
  }

  // Color formulas
  if (path === '/color-formulas' && method === 'POST') {
    const cf: ColorFormula = {
      id: newId(),
      clientId: String(body.clientId || ''),
      procedureId: null,
      serviceType: String(body.serviceType || 'Coloração'),
      date: String(body.date || today),
      productsUsed: String(body.productsUsed || ''),
      brands: String(body.brands || ''),
      shadesNumbers: String(body.shadesNumbers || ''),
      quantities: String(body.quantities || ''),
      formula: String(body.formula || ''),
      notes: String(body.notes || ''),
      resultObtained: String(body.resultObtained || ''),
      createdAt: new Date().toISOString(),
    };
    store.colorFormulas.unshift(cf);
    saveStore(store);
    return { colorFormula: cf };
  }
  const cfMatch = path.match(/^\/color-formulas\/([^/]+)$/);
  if (cfMatch) {
    const cfId = decodeURIComponent(cfMatch[1]);
    if (method === 'PUT') {
      const idx = store.colorFormulas.findIndex((c) => c.id === cfId);
      if (idx === -1) throw new Error('Registro não encontrado.');
      store.colorFormulas[idx] = { ...store.colorFormulas[idx], ...(body as Partial<ColorFormula>) };
      saveStore(store);
      return { colorFormula: store.colorFormulas[idx] };
    }
    if (method === 'DELETE') {
      store.colorFormulas = store.colorFormulas.filter((c) => c.id !== cfId);
      saveStore(store);
      return { ok: true };
    }
  }

  // Procedures
  if (path === '/procedures' && method === 'POST') {
    const proc: Procedure = {
      id: newId(),
      clientId: String(body.clientId || ''),
      appointmentId: null,
      name: String(body.name || ''),
      date: String(body.date || today),
      productsUsed: Array.isArray(body.productsUsed) ? body.productsUsed : [],
      priceCharged: Number(body.priceCharged ?? 0),
      estimatedProductCost: Number(body.estimatedProductCost ?? 0),
      technicalNotes: String(body.technicalNotes || ''),
      stockDeducted: Boolean(body.deductStock),
      createdAt: new Date().toISOString(),
    };
    store.procedures.unshift(proc);
    if (body.registerPayment) {
      store.financial.unshift({
        id: newId(),
        type: 'entrada',
        category: 'Serviço',
        description: proc.name,
        amount: proc.priceCharged,
        paymentMethod: (body.paymentMethod as FinancialTransaction['paymentMethod']) || 'Pix',
        status: (body.paymentStatus as 'Pago' | 'Pendente') || 'Pago',
        clientId: proc.clientId,
        appointmentId: null,
        procedureId: proc.id,
        supplierId: null,
        date: proc.date,
        createdAt: new Date().toISOString(),
      });
    }
    saveStore(store);
    return { procedure: proc };
  }

  // Photos & Before/After Comparisons
  if (path === '/photos') {
    if (method === 'GET') {
      const role = parsedUrl.searchParams.get('role');
      const photos = role ? store.photos.filter((p) => p.photoRole === role) : store.photos;
      return { photos };
    }
    if (method === 'POST') {
      const cl = store.clients.find((c) => c.id === body.clientId);
      const photo: PhotoRecord = {
        id: newId(),
        clientId: body.clientId ? String(body.clientId) : null,
        clientName: cl?.fullName || '',
        procedureId: null,
        category: String(body.category || 'Geral'),
        photoRole: (body.photoRole as PhotoRecord['photoRole']) || 'procedimento',
        title: String(body.title || ''),
        description: String(body.description || ''),
        procedureName: String(body.procedureName || ''),
        date: String(body.date || today),
        url: String(body.url || ''),
        createdAt: new Date().toISOString(),
      };
      store.photos.unshift(photo);
      if (photo.photoRole === 'ultimo_corte' && photo.clientId) {
        store.clients = store.clients.map((c) =>
          c.id === photo.clientId ? { ...c, lastCutPhotoId: photo.id } : c
        );
      }
      saveStore(store);
      return { photo };
    }
  }
  const photoMatch = path.match(/^\/photos\/([^/]+)$/);
  if (photoMatch && method === 'DELETE') {
    const pid = decodeURIComponent(photoMatch[1]);
    store.photos = store.photos.filter((p) => p.id !== pid);
    saveStore(store);
    return { ok: true };
  }
  if (path === '/comparisons' && method === 'POST') {
    const comp: BeforeAfterComparison = {
      id: newId(),
      clientId: String(body.clientId || ''),
      procedureName: String(body.procedureName || ''),
      date: String(body.date || today),
      beforePhotoId: String(body.beforePhotoId || ''),
      afterPhotoId: String(body.afterPhotoId || ''),
      notes: String(body.notes || ''),
      createdAt: new Date().toISOString(),
    };
    store.comparisons.unshift(comp);
    saveStore(store);
    return { comparison: comp };
  }

  // Services
  if (path === '/services') {
    if (method === 'GET') return { services: store.services };
    if (method === 'POST') {
      const svc: Service = {
        id: newId(),
        name: String(body.name || ''),
        description: String(body.description || ''),
        price: Number(body.price ?? 0),
        durationMinutes: Number(body.durationMinutes ?? 60),
        defaultProducts: Array.isArray(body.defaultProducts) ? body.defaultProducts : [],
        extraCost: Number(body.extraCost ?? 0),
        notes: String(body.notes || ''),
        active: true,
        createdAt: new Date().toISOString(),
      };
      store.services.push(svc);
      saveStore(store);
      return { service: svc };
    }
  }
  const svcMatch = path.match(/^\/services\/([^/]+)$/);
  if (svcMatch) {
    const sid = decodeURIComponent(svcMatch[1]);
    if (method === 'PUT') {
      const idx = store.services.findIndex((s) => s.id === sid);
      if (idx !== -1) {
        store.services[idx] = { ...store.services[idx], ...(body as Partial<Service>) };
        saveStore(store);
        return { service: store.services[idx] };
      }
    }
    if (method === 'DELETE') {
      store.services = store.services.filter((s) => s.id !== sid);
      saveStore(store);
      return { ok: true };
    }
  }

  // Products & Stock & Suppliers
  if (path === '/products') {
    if (method === 'GET') return { products: store.products };
    if (method === 'POST') {
      const now = new Date().toISOString();
      const prod: Product = {
        id: newId(),
        name: String(body.name || ''),
        brand: String(body.brand || ''),
        category: String(body.category || ''),
        quantity: Number(body.quantity ?? 0),
        unit: String(body.unit || 'un'),
        minQuantity: Number(body.minQuantity ?? 1),
        purchasePrice: Number(body.purchasePrice ?? 0),
        unitCost: Number(body.unitCost ?? 0),
        supplierId: body.supplierId ? String(body.supplierId) : null,
        notes: String(body.notes || ''),
        createdAt: now,
        updatedAt: now,
      };
      store.products.push(prod);
      saveStore(store);
      return { product: prod };
    }
  }
  const prodMovMatch = path.match(/^\/products\/([^/]+)\/movement$/);
  if (prodMovMatch && method === 'POST') {
    const pid = decodeURIComponent(prodMovMatch[1]);
    const idx = store.products.findIndex((p) => p.id === pid);
    if (idx === -1) throw new Error('Produto não encontrado.');
    const qty = Number(body.quantity ?? 0);
    const type = body.type === 'entrada' ? 'entrada' : 'saida';
    store.products[idx].quantity = Math.max(
      0,
      store.products[idx].quantity + (type === 'entrada' ? qty : -qty)
    );
    store.products[idx].updatedAt = new Date().toISOString();
    const mov: StockMovement = {
      id: newId(),
      productId: pid,
      productName: store.products[idx].name,
      type,
      quantity: qty,
      unitCost: Number(body.unitCost ?? store.products[idx].unitCost ?? 0),
      procedureId: null,
      supplierId: null,
      notes: String(body.notes || ''),
      createdAt: new Date().toISOString(),
    };
    store.stockMovements.unshift(mov);
    saveStore(store);
    return { product: store.products[idx], movement: mov };
  }
  const prodMatch = path.match(/^\/products\/([^/]+)$/);
  if (prodMatch) {
    const pid = decodeURIComponent(prodMatch[1]);
    if (method === 'PUT') {
      const idx = store.products.findIndex((p) => p.id === pid);
      if (idx !== -1) {
        store.products[idx] = {
          ...store.products[idx],
          ...(body as Partial<Product>),
          updatedAt: new Date().toISOString(),
        };
        saveStore(store);
        return { product: store.products[idx] };
      }
    }
    if (method === 'DELETE') {
      store.products = store.products.filter((p) => p.id !== pid);
      saveStore(store);
      return { ok: true };
    }
  }
  if (path === '/suppliers') {
    if (method === 'GET') return { suppliers: store.suppliers };
    if (method === 'POST') {
      const sup: Supplier = {
        id: newId(),
        name: String(body.name || ''),
        contact: String(body.contact || ''),
        productsSupplied: String(body.productsSupplied || ''),
        recordedPrices: String(body.recordedPrices || ''),
        notes: String(body.notes || ''),
        createdAt: new Date().toISOString(),
      };
      store.suppliers.push(sup);
      saveStore(store);
      return { supplier: sup };
    }
  }
  const supMatch = path.match(/^\/suppliers\/([^/]+)$/);
  if (supMatch) {
    const sid = decodeURIComponent(supMatch[1]);
    if (method === 'PUT') {
      const idx = store.suppliers.findIndex((s) => s.id === sid);
      if (idx !== -1) {
        store.suppliers[idx] = { ...store.suppliers[idx], ...(body as Partial<Supplier>) };
        saveStore(store);
        return { supplier: store.suppliers[idx] };
      }
    }
    if (method === 'DELETE') {
      store.suppliers = store.suppliers.filter((s) => s.id !== sid);
      saveStore(store);
      return { ok: true };
    }
  }
  if (path === '/stock-movements') {
    return { movements: store.stockMovements };
  }

  // Financial & Quotes
  if (path === '/financial') {
    if (method === 'GET') {
      const calcTotals = (pred: (f: FinancialTransaction) => boolean) => {
        const rev = store.financial
          .filter((f) => f.type === 'entrada' && f.status === 'Pago' && pred(f))
          .reduce((s, f) => s + f.amount, 0);
        const exp = store.financial
          .filter((f) => f.type === 'saida' && f.status === 'Pago' && pred(f))
          .reduce((s, f) => s + f.amount, 0);
        return { faturamento: rev, despesas: exp, lucroEstimado: rev - exp };
      };
      return {
        transactions: store.financial,
        summary: {
          daily: calcTotals((f) => f.date === today),
          weekly: calcTotals((f) => f.date >= weekStart),
          monthly: calcTotals((f) => f.date.startsWith(monthPrefix)),
          annual: calcTotals((f) => f.date.startsWith(yearPrefix)),
          pendingReceivables: store.financial
            .filter((f) => f.type === 'entrada' && f.status === 'Pendente')
            .reduce((s, f) => s + f.amount, 0),
        },
        goals: store.settings.goals,
      };
    }
    if (method === 'POST') {
      const cl = store.clients.find((c) => c.id === body.clientId);
      const tx: FinancialTransaction = {
        id: newId(),
        type: body.type === 'saida' ? 'saida' : 'entrada',
        category: String(body.category || 'Serviço'),
        description: String(body.description || ''),
        amount: Number(body.amount ?? 0),
        paymentMethod: (body.paymentMethod as FinancialTransaction['paymentMethod']) || 'Pix',
        status: body.status === 'Pendente' ? 'Pendente' : 'Pago',
        clientId: body.clientId ? String(body.clientId) : null,
        clientName: cl?.fullName,
        appointmentId: null,
        procedureId: null,
        supplierId: null,
        date: String(body.date || today),
        createdAt: new Date().toISOString(),
      };
      store.financial.unshift(tx);
      saveStore(store);
      return { transaction: tx };
    }
  }
  const finStatusMatch = path.match(/^\/financial\/([^/]+)\/status$/);
  if (finStatusMatch && (method === 'PATCH' || method === 'PUT')) {
    const fid = decodeURIComponent(finStatusMatch[1]);
    store.financial = store.financial.map((f) =>
      f.id === fid ? { ...f, status: body.status === 'Pendente' ? 'Pendente' : 'Pago' } : f
    );
    saveStore(store);
    return { ok: true };
  }
  const finMatch = path.match(/^\/financial\/([^/]+)$/);
  if (finMatch && method === 'DELETE') {
    const fid = decodeURIComponent(finMatch[1]);
    store.financial = store.financial.filter((f) => f.id !== fid);
    saveStore(store);
    return { ok: true };
  }
  if (path === '/quotes') {
    if (method === 'GET') return { quotes: store.quotes };
    if (method === 'POST') {
      const items = Array.isArray(body.items) ? body.items : [];
      const subtotal = items.reduce(
        (s: number, i: { quantity?: number; unitPrice?: number }) => s + (i.quantity || 1) * (i.unitPrice || 0),
        0
      );
      const discount = Number(body.discount ?? 0);
      const quote: Quote = {
        id: newId(),
        clientId: body.clientId ? String(body.clientId) : null,
        clientName: String(body.clientName || ''),
        items,
        discount,
        total: Math.max(0, subtotal - discount),
        notes: String(body.notes || ''),
        date: today,
        createdAt: new Date().toISOString(),
      };
      store.quotes.unshift(quote);
      saveStore(store);
      return { quote };
    }
  }
  const quoteMatch = path.match(/^\/quotes\/([^/]+)$/);
  if (quoteMatch && method === 'DELETE') {
    const qid = decodeURIComponent(quoteMatch[1]);
    store.quotes = store.quotes.filter((q) => q.id !== qid);
    saveStore(store);
    return { ok: true };
  }

  // Appointments & Availability & Reminders
  if (path === '/appointments/availability') {
    const dateStr = parsedUrl.searchParams.get('date') || today;
    const minDuration = Number(parsedUrl.searchParams.get('duration') || '30');
    return computeFreeIntervalsForDate(dateStr, minDuration, store.appointments, store.settings.businessHours);
  }
  if (path === '/appointments') {
    if (method === 'GET') {
      const from = parsedUrl.searchParams.get('from');
      const to = parsedUrl.searchParams.get('to');
      let list = store.appointments;
      if (from && to) {
        list = list.filter((a) => a.date >= from && a.date <= to);
      }
      return { appointments: list.sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`)) };
    }
    if (method === 'POST') {
      const cl = store.clients.find((c) => c.id === body.clientId);
      const now = new Date().toISOString();
      const startTime = String(body.startTime || '09:00');
      const duration = Number(body.durationMinutes ?? 60);
      const appt: Appointment = {
        id: newId(),
        clientId: String(body.clientId || ''),
        clientName: cl?.fullName || String(body.clientName || ''),
        clientPhone: cl?.phone || '',
        serviceId: body.serviceId ? String(body.serviceId) : null,
        serviceName: String(body.serviceName || 'Atendimento'),
        date: String(body.date || today),
        startTime,
        endTime: body.endTime ? String(body.endTime) : addMinutesToTime(startTime, duration),
        durationMinutes: duration,
        status: (body.status as Appointment['status']) || 'Confirmado',
        notes: String(body.notes || ''),
        reminderSent: false,
        createdAt: now,
        updatedAt: now,
      };
      store.appointments.push(appt);
      saveStore(store);
      return { appointment: appt };
    }
  }
  const apptMatch = path.match(/^\/appointments\/([^/]+)$/);
  if (apptMatch) {
    const aid = decodeURIComponent(apptMatch[1]);
    if (method === 'PUT') {
      const idx = store.appointments.findIndex((a) => a.id === aid);
      if (idx === -1) throw new Error('Agendamento não encontrado.');
      const merged = { ...store.appointments[idx], ...(body as Partial<Appointment>), updatedAt: new Date().toISOString() };
      if (body.startTime || body.durationMinutes) {
        merged.endTime = addMinutesToTime(merged.startTime, merged.durationMinutes);
      }
      store.appointments[idx] = merged;
      saveStore(store);
      return { appointment: merged };
    }
    if (method === 'DELETE') {
      store.appointments = store.appointments.filter((a) => a.id !== aid);
      saveStore(store);
      return { ok: true };
    }
  }

  if (path === '/reminders') {
    if (method === 'GET') return { reminders: store.reminders };
    if (method === 'POST') {
      const rem: Reminder = {
        id: newId(),
        appointmentId: body.appointmentId ? String(body.appointmentId) : null,
        clientId: body.clientId ? String(body.clientId) : null,
        clientName: body.clientName ? String(body.clientName) : undefined,
        type: (body.type as Reminder['type']) || 'confirmacao',
        scheduledFor: String(body.scheduledFor || today),
        message: String(body.message || ''),
        status: 'pendente',
        createdAt: new Date().toISOString(),
      };
      store.reminders.unshift(rem);
      saveStore(store);
      return { reminder: rem };
    }
  }
  const remMatch = path.match(/^\/reminders\/([^/]+)$/);
  if (remMatch) {
    const rid = decodeURIComponent(remMatch[1]);
    if (method === 'PATCH' || method === 'PUT') {
      store.reminders = store.reminders.map((r) =>
        r.id === rid ? { ...r, status: (body.status as Reminder['status']) || 'concluido' } : r
      );
      saveStore(store);
      return { ok: true };
    }
    if (method === 'DELETE') {
      store.reminders = store.reminders.filter((r) => r.id !== rid);
      saveStore(store);
      return { ok: true };
    }
  }

  // Reports, Loyalty & Reviews
  if (path === '/reports/clients') {
    const totalSpentByClient = new Map<string, number>();
    const visitsByClient = new Map<string, { count: number; lastDate: string | null }>();
    for (const p of store.procedures) {
      totalSpentByClient.set(p.clientId, (totalSpentByClient.get(p.clientId) || 0) + p.priceCharged);
      const cur = visitsByClient.get(p.clientId) || { count: 0, lastDate: null };
      visitsByClient.set(p.clientId, {
        count: cur.count + 1,
        lastDate: !cur.lastDate || p.date > cur.lastDate ? p.date : cur.lastDate,
      });
    }
    const inactiveDays = Number(parsedUrl.searchParams.get('inactiveDays') || '30');
    const cutoff = addDays(today, -inactiveDays);
    const vipClients = store.clients
      .map((c) => ({
        id: c.id,
        fullName: c.fullName,
        phone: c.phone,
        totalSpent: totalSpentByClient.get(c.id) || 0,
        visitsCount: visitsByClient.get(c.id)?.count || 0,
      }))
      .sort((a, b) => b.totalSpent - a.totalSpent)
      .slice(0, 10);
    const inactiveClients = store.clients
      .filter((c) => {
        const last = visitsByClient.get(c.id)?.lastDate;
        return !last || last < cutoff;
      })
      .map((c) => ({
        id: c.id,
        fullName: c.fullName,
        phone: c.phone,
        lastVisit: visitsByClient.get(c.id)?.lastDate || null,
      }));
    return { vipClients, inactiveClients, birthdaysThisMonth: [] };
  }
  if (path === '/loyalty') {
    return { rewards: store.loyaltyRewards, redemptions: store.loyaltyRedemptions };
  }
  if (path === '/loyalty/rewards' && method === 'POST') {
    const reward: LoyaltyReward = {
      id: newId(),
      title: String(body.title || ''),
      pointsRequired: Number(body.pointsRequired ?? 100),
      description: String(body.description || ''),
      active: true,
      createdAt: new Date().toISOString(),
    };
    store.loyaltyRewards.push(reward);
    saveStore(store);
    return { reward };
  }
  const rewardMatch = path.match(/^\/loyalty\/rewards\/([^/]+)$/);
  if (rewardMatch && method === 'DELETE') {
    const rid = decodeURIComponent(rewardMatch[1]);
    store.loyaltyRewards = store.loyaltyRewards.filter((r) => r.id !== rid);
    saveStore(store);
    return { ok: true };
  }
  if (path === '/loyalty/redeem' && method === 'POST') {
    const cl = store.clients.find((c) => c.id === body.clientId);
    const rw = store.loyaltyRewards.find((r) => r.id === body.rewardId);
    if (!cl || !rw) throw new Error('Cliente ou recompensa não encontrada.');
    if (cl.loyaltyPoints < rw.pointsRequired) throw new Error('Pontos insuficientes.');
    cl.loyaltyPoints -= rw.pointsRequired;
    const red: LoyaltyRedemption = {
      id: newId(),
      clientId: cl.id,
      clientName: cl.fullName,
      rewardId: rw.id,
      rewardTitle: rw.title,
      pointsSpent: rw.pointsRequired,
      date: today,
      createdAt: new Date().toISOString(),
    };
    store.loyaltyRedemptions.unshift(red);
    saveStore(store);
    return { redemption: red };
  }
  if (path === '/reviews') {
    if (method === 'GET') return { reviews: store.reviews };
    if (method === 'POST') {
      const rev: Review = {
        id: newId(),
        clientId: body.clientId ? String(body.clientId) : null,
        clientName: String(body.clientName || ''),
        serviceName: String(body.serviceName || ''),
        rating: Number(body.rating ?? 5),
        comment: String(body.comment || ''),
        date: String(body.date || today),
        createdAt: new Date().toISOString(),
      };
      store.reviews.unshift(rev);
      saveStore(store);
      return { review: rev };
    }
  }
  const revMatch = path.match(/^\/reviews\/([^/]+)$/);
  if (revMatch && method === 'DELETE') {
    const rid = decodeURIComponent(revMatch[1]);
    store.reviews = store.reviews.filter((r) => r.id !== rid);
    saveStore(store);
    return { ok: true };
  }

  // Backup Export & Restore
  if (path === '/backup/export') {
    return store;
  }
  if (path === '/backup/restore' && method === 'POST') {
    const nextStore = { ...emptyStore(), ...(body as Partial<LocalStore>) };
    saveStore(nextStore);
    return { ok: true };
  }

  // Browser-Local AI Routes (/api/ai/...)
  if (path === '/ai/memories') {
    if (method === 'DELETE') {
      clearLocalMemories();
      return { ok: true };
    }
    return { memories: getLocalMemories() };
  }
  const memDelMatch = path.match(/^\/ai\/memories\/([^/]+)$/);
  if (memDelMatch && method === 'DELETE') {
    deleteLocalMemory(decodeURIComponent(memDelMatch[1]));
    return { ok: true };
  }
  if (path === '/ai/evo/conversations') {
    if (method === 'GET') return { conversations: getLocalEvoConversations() };
    if (method === 'POST') return { conversation: createLocalEvoConversation(String(body.title || 'Nova conversa')) };
  }
  const evoConvDelMatch = path.match(/^\/ai\/evo\/conversations\/([^/]+)$/);
  if (evoConvDelMatch && method === 'DELETE') {
    deleteLocalEvoConversation(decodeURIComponent(evoConvDelMatch[1]));
    return { ok: true };
  }
  const evoMsgsMatch = path.match(/^\/ai\/evo\/conversations\/([^/]+)\/messages$/);
  if (evoMsgsMatch) {
    const convId = decodeURIComponent(evoMsgsMatch[1]);
    if (method === 'GET') return { messages: getLocalEvoMessages(convId) };
    if (method === 'POST') {
      return sendLocalEvoMessage(convId, String(body.message || ''), {
        salonName: store.settings.salonName,
        evoAiTone: store.settings.evoAiTone,
        clients: store.clients,
        services: store.services,
        products: store.products,
        todayAppointments: store.appointments.filter((a) => a.date === today),
      });
    }
  }
  if (path === '/ai/agenda/messages') {
    if (method === 'GET') return { messages: getLocalAgendaMessages() };
    if (method === 'DELETE') {
      clearLocalAgendaMessages();
      return { ok: true };
    }
  }
  if (path === '/ai/agenda/chat' && method === 'POST') {
    return runLocalAgendaChat(String(body.message || ''), {
      appointments: store.appointments,
      clients: store.clients,
      services: store.services,
      settings: store.settings,
    });
  }
  const agendaConfirmMatch = path.match(/^\/ai\/agenda\/confirm\/([^/]+)$/);
  if (agendaConfirmMatch && method === 'POST') {
    const msgId = decodeURIComponent(agendaConfirmMatch[1]);
    const msgs = getLocalAgendaMessages();
    const target = msgs.find((m: AgendaAiMessage) => m.id === msgId);
    if (target?.proposedAction) {
      const act = target.proposedAction;
      if (act.action === 'create' && act.clientId && act.date && act.startTime) {
        const dur = act.durationMinutes || 60;
        const cl = store.clients.find((c) => c.id === act.clientId);
        store.appointments.push({
          id: newId(),
          clientId: act.clientId,
          clientName: cl?.fullName || act.clientName || '',
          clientPhone: cl?.phone || '',
          serviceId: act.serviceId || null,
          serviceName: act.serviceName || 'Atendimento',
          date: act.date,
          startTime: act.startTime,
          endTime: addMinutesToTime(act.startTime, dur),
          durationMinutes: dur,
          status: 'Confirmado',
          notes: act.notes || 'Agendado via Agenda Inteligente',
          reminderSent: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        saveStore(store);
      } else if (act.action === 'cancel' && act.appointmentId) {
        store.appointments = store.appointments.map((a) =>
          a.id === act.appointmentId ? { ...a, status: 'Cancelado' } : a
        );
        saveStore(store);
      } else if (act.action === 'update_status' && act.appointmentId && act.status) {
        store.appointments = store.appointments.map((a) =>
          a.id === act.appointmentId ? { ...a, status: act.status! } : a
        );
        saveStore(store);
      } else if (act.action === 'reschedule' && act.appointmentId) {
        store.appointments = store.appointments.map((a) => {
          if (a.id !== act.appointmentId) return a;
          const nextStart = act.startTime || a.startTime;
          const nextDur = act.durationMinutes || a.durationMinutes;
          return {
            ...a,
            date: act.date || a.date,
            startTime: nextStart,
            durationMinutes: nextDur,
            endTime: addMinutesToTime(nextStart, nextDur),
          };
        });
        saveStore(store);
      }
      markLocalAgendaActionConfirmed(msgId);
    }
    return { ok: true };
  }

  return {};
}

