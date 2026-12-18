import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import type { Request, Response } from 'express';
import {
  clearSessionCookie,
  createAdminUnlockToken,
  createSession,
  ensureDefaultOwnerUser,
  extractAuthToken,
  getEnvPasscode,
  hashPassword,
  hashToken,
  mapAuthUser,
  requireAdminUnlock,
  requireAuth,
  requireOwner,
  resolveSessionUser,
  revokeSession,
  setSessionCookie,
  signPhotoUrl,
  verifyEnvAdminPanelPin,
  verifyEnvPasscode,
  verifyPassword,
  verifyPhotoSignature,
  type AuthenticatedRequest,
} from './auth.ts';
import { db, getAiMemories, getSalonSettings, UPLOADS_DIR } from './db.ts';
import {
  extractAndPersistMemories,
  runAgendaInteligente,
  runEvoAi,
  runEvoAiStream,
  type ThinkingDepth,
} from './ai.ts';
import {
  addDaysToDateStr,
  getFreeIntervalsForDate,
  getTodayDateStr,
  validateAppointmentSlot,
} from './scheduleUtils.ts';
import type { AgendaProposedAction, AppointmentStatus, PaymentMethod } from '../src/types.ts';

const router = express.Router();

function newId(): string {
  return crypto.randomUUID();
}

function nowIso(): string {
  return new Date().toISOString();
}

function sanitizeString(val: unknown, maxLen = 2000): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function safeNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

const VALID_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  'Confirmado',
  'Aguardando confirmação',
  'Concluído',
  'Cancelado',
  'Não compareceu',
];

const VALID_PAYMENT_METHODS: PaymentMethod[] = [
  'Dinheiro',
  'Pix',
  'Cartão de débito',
  'Cartão de crédito',
  'Outros',
];

// ========================
// AUTH ROUTES
// ========================

router.get('/auth/status', (_req: Request, res: Response) => {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM auth_users').get() as Record<string, unknown>;
  const count = Number(row?.cnt ?? 0);
  res.json({
    initialized: count > 0,
    envPasscodeConfigured: getEnvPasscode().length > 0,
  });
});

router.get('/auth/session', (req: Request, res: Response) => {
  const { token } = extractAuthToken(req);
  let user = token ? resolveSessionUser(token) : null;
  let activeToken: string | undefined;

  if (!user) {
    user = ensureDefaultOwnerUser();
    activeToken = createSession(user.id);
    setSessionCookie(res, activeToken);
  }

  res.json({
    authenticated: true,
    user,
    token: activeToken,
    initialized: true,
    envPasscodeConfigured: getEnvPasscode().length > 0,
  });
});

router.post('/auth/setup', (req: Request, res: Response) => {
  if (getEnvPasscode().length > 0) {
    res.status(403).json({
      error: 'O acesso inicial é controlado pela variável ADMIN_PASSCODE configurada no servidor.',
    });
    return;
  }

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM auth_users').get() as Record<string, unknown>;
  if (Number(countRow?.cnt ?? 0) > 0) {
    res.status(403).json({ error: 'A conta principal da proprietária já foi configurada.' });
    return;
  }

  const name = sanitizeString(req.body?.name, 120);
  const email = sanitizeString(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!name || !email.includes('@') || password.length < 6) {
    res.status(400).json({ error: 'Informe nome, e-mail válido e senha com no mínimo 6 caracteres.' });
    return;
  }

  const id = newId();
  const { hash, salt } = hashPassword(password);
  const createdAt = nowIso();

  db.prepare(
    `INSERT INTO auth_users (id, name, email, role, password_hash, salt, active, created_at)
     VALUES (?, ?, ?, 'owner', ?, ?, 1, ?)`
  ).run(id, name, email, hash, salt, createdAt);

  const token = createSession(id);
  setSessionCookie(res, token);
  const userRow = db.prepare('SELECT * FROM auth_users WHERE id = ?').get(id) as Record<string, unknown>;

  res.status(201).json({ token, user: mapAuthUser(userRow) });
});

router.post('/auth/login', (req: Request, res: Response) => {
  const email = sanitizeString(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Informe e-mail e senha.' });
    return;
  }

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM auth_users').get() as Record<string, unknown>;
  const count = Number(countRow?.cnt ?? 0);

  if (count === 0 && getEnvPasscode().length > 0 && verifyEnvPasscode(password)) {
    const id = newId();
    const { hash, salt } = hashPassword(password);
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO auth_users (id, name, email, role, password_hash, salt, active, created_at)
       VALUES (?, ?, ?, 'owner', ?, ?, 1, ?)`
    ).run(id, 'Proprietária', email, hash, salt, createdAt);
    const token = createSession(id);
    setSessionCookie(res, token);
    const userRow = db.prepare('SELECT * FROM auth_users WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ token, user: mapAuthUser(userRow) });
    return;
  }

  const userRow = db
    .prepare('SELECT * FROM auth_users WHERE email = ? AND active = 1')
    .get(email) as Record<string, unknown> | undefined;

  if (!userRow) {
    res.status(401).json({ error: 'Credenciais inválidas.' });
    return;
  }

  const isOwnerPasscodeMatch =
    userRow.role === 'owner' && getEnvPasscode().length > 0 && verifyEnvPasscode(password);
  const isHashMatch = verifyPassword(password, String(userRow.password_hash), String(userRow.salt));

  if (!isOwnerPasscodeMatch && !isHashMatch) {
    res.status(401).json({ error: 'Credenciais inválidas.' });
    return;
  }

  const token = createSession(String(userRow.id));
  setSessionCookie(res, token);
  res.json({ token, user: mapAuthUser(userRow) });
});

router.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.rawToken) {
    revokeSession(req.rawToken);
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

router.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 6) {
    res.status(400).json({ error: 'A nova senha deve ter no mínimo 6 caracteres.' });
    return;
  }
  const userRow = db
    .prepare('SELECT * FROM auth_users WHERE id = ?')
    .get(req.user!.id) as Record<string, unknown> | undefined;
  if (!userRow) {
    res.status(404).json({ error: 'Usuário não encontrado.' });
    return;
  }
  const ok = verifyPassword(currentPassword, String(userRow.password_hash), String(userRow.salt));
  if (!ok) {
    res.status(400).json({ error: 'Senha atual incorreta.' });
    return;
  }
  const { hash, salt } = hashPassword(newPassword);
  db.prepare('UPDATE auth_users SET password_hash = ?, salt = ? WHERE id = ?').run(
    hash,
    salt,
    req.user!.id
  );
  res.json({ ok: true });
});

router.get('/auth/users', requireAuth, requireOwner, (_req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM auth_users ORDER BY created_at ASC').all() as Record<string, unknown>[];
  res.json({ users: rows.map(mapAuthUser) });
});

router.post('/auth/users', requireAuth, requireOwner, (req: AuthenticatedRequest, res: Response) => {
  const name = sanitizeString(req.body?.name, 120);
  const email = sanitizeString(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role = req.body?.role === 'owner' ? 'owner' : 'staff';

  if (!name || !email.includes('@') || password.length < 6) {
    res.status(400).json({ error: 'Informe nome, e-mail válido e senha com no mínimo 6 caracteres.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM auth_users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'Já existe um usuário com este e-mail.' });
    return;
  }
  const id = newId();
  const { hash, salt } = hashPassword(password);
  const createdAt = nowIso();
  db.prepare(
    `INSERT INTO auth_users (id, name, email, role, password_hash, salt, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(id, name, email, role, hash, salt, createdAt);
  const row = db.prepare('SELECT * FROM auth_users WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ user: mapAuthUser(row) });
});

router.patch('/auth/users/:id', requireAuth, requireOwner, (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  if (id === req.user!.id && req.body?.active === false) {
    res.status(400).json({ error: 'Você não pode desativar sua própria conta ativa.' });
    return;
  }
  const active = req.body?.active === false ? 0 : 1;
  db.prepare('UPDATE auth_users SET active = ? WHERE id = ?').run(active, id);
  if (active === 0) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }
  const row = db.prepare('SELECT * FROM auth_users WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Usuário não encontrado.' });
    return;
  }
  res.json({ user: mapAuthUser(row) });
});

// ========================
// PHOTO FILE STREAMING (Signed URL or Bearer)
// ========================

router.get('/photos/:id/file', (req: Request, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const sig = typeof req.query.sig === 'string' ? req.query.sig : '';
  const exp = typeof req.query.exp === 'string' ? req.query.exp : '';

  let authorized = false;
  if (sig && exp && verifyPhotoSignature(id, exp, sig)) {
    authorized = true;
  } else {
    const { token } = extractAuthToken(req);
    if (token && resolveSessionUser(token)) {
      authorized = true;
    }
  }

  if (!authorized) {
    res.status(401).json({ error: 'Acesso não autorizado ao arquivo.' });
    return;
  }
  servePhotoFile(id, res);
});

function servePhotoFile(id: string, res: Response): void {
  const photo = db
    .prepare('SELECT filename, mime_type FROM photos WHERE id = ?')
    .get(id) as Record<string, unknown> | undefined;
  if (!photo) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  const safeFilename = path.basename(String(photo.filename));
  const resolved = path.resolve(UPLOADS_DIR, safeFilename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Arquivo não encontrado no servidor.' });
    return;
  }
  res.setHeader('Content-Type', String(photo.mime_type));
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(resolved);
}

// All remaining routes require authentication
router.use(requireAuth);

// ========================
// SETTINGS
// ========================

router.get('/settings', (_req: AuthenticatedRequest, res: Response) => {
  res.json({ settings: getSalonSettings() });
});

router.put('/settings', (req: AuthenticatedRequest, res: Response) => {
  const current = getSalonSettings();
  const body = req.body ?? {};

  const salonName = sanitizeString(body.salonName, 100) || current.salonName;
  const slogan = sanitizeString(body.slogan, 200) || current.slogan;
  const phone = sanitizeString(body.phone, 40);
  const address = sanitizeString(body.address, 250);
  const businessHours = body.businessHours ?? current.businessHours;
  const stockLowThreshold = Math.max(0, safeNumber(body.stockLowThreshold, current.stockLowThreshold));
  const loyaltyEnabled = body.loyaltyEnabled !== undefined ? (body.loyaltyEnabled ? 1 : 0) : (current.loyaltyEnabled ? 1 : 0);
  const loyaltyPointsPerReal = Math.max(0, safeNumber(body.loyaltyPointsPerReal, current.loyaltyPointsPerReal));
  const goals = body.goals ?? current.goals;
  const notifications = body.notifications ?? current.notifications;
  const evoAiTone = sanitizeString(body.evoAiTone, 300) || current.evoAiTone;
  const theme = body.theme === 'dark' ? 'dark' : 'light';
  const lgpdNoticeEnabled = body.lgpdNoticeEnabled !== undefined ? (body.lgpdNoticeEnabled ? 1 : 0) : (current.lgpdNoticeEnabled ? 1 : 0);
  const showRevenueOnDashboard =
    body.showRevenueOnDashboard !== undefined
      ? body.showRevenueOnDashboard
        ? 1
        : 0
      : current.showRevenueOnDashboard
        ? 1
        : 0;

  db.prepare(
    `UPDATE salon_settings SET
      salon_name = ?, slogan = ?, phone = ?, address = ?,
      business_hours_json = ?, stock_low_threshold = ?,
      loyalty_enabled = ?, loyalty_points_per_real = ?,
      goals_json = ?, notifications_json = ?, evo_ai_tone = ?,
      theme = ?, lgpd_notice_enabled = ?, show_revenue_on_dashboard = ?, updated_at = ?
     WHERE id = 1`
  ).run(
    salonName,
    slogan,
    phone,
    address,
    JSON.stringify(businessHours),
    stockLowThreshold,
    loyaltyEnabled,
    loyaltyPointsPerReal,
    JSON.stringify(goals),
    JSON.stringify(notifications),
    evoAiTone,
    theme,
    lgpdNoticeEnabled,
    showRevenueOnDashboard,
    nowIso()
  );

  res.json({ settings: getSalonSettings() });
});

// ========================
// SECRET ADM PANEL
// ========================

router.post('/admin/unlock', (req: AuthenticatedRequest, res: Response) => {
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
  if (!pin) {
    res.status(400).json({ error: 'Informe a senha administrativa.' });
    return;
  }

  const row = db
    .prepare('SELECT admin_pin_hash, admin_pin_salt FROM salon_settings WHERE id = 1')
    .get() as Record<string, unknown> | undefined;

  const envMatch = verifyEnvAdminPanelPin(pin);
  const dbMatch =
    row && row.admin_pin_hash && row.admin_pin_salt
      ? verifyPassword(pin, String(row.admin_pin_hash), String(row.admin_pin_salt))
      : false;

  if (!envMatch && !dbMatch) {
    res.status(401).json({ error: 'Senha do Painel ADM incorreta.' });
    return;
  }

  const adminToken = createAdminUnlockToken(req.user!.id);
  res.json({ adminToken, settings: getSalonSettings() });
});

router.put('/admin/settings', requireAdminUnlock, (req: AuthenticatedRequest, res: Response) => {
  const current = getSalonSettings();
  const body = req.body ?? {};

  const salonName = sanitizeString(body.salonName, 100) || current.salonName;
  const slogan = sanitizeString(body.slogan, 200) || current.slogan;
  const stockLowThreshold = Math.max(0, safeNumber(body.stockLowThreshold, current.stockLowThreshold));
  const loyaltyEnabled =
    body.loyaltyEnabled !== undefined ? (body.loyaltyEnabled ? 1 : 0) : current.loyaltyEnabled ? 1 : 0;
  const loyaltyPointsPerReal = Math.max(0, safeNumber(body.loyaltyPointsPerReal, current.loyaltyPointsPerReal));
  const evoAiTone = sanitizeString(body.evoAiTone, 300) || current.evoAiTone;
  const theme = body.theme === 'dark' ? 'dark' : body.theme === 'light' ? 'light' : current.theme;
  const lgpdNoticeEnabled =
    body.lgpdNoticeEnabled !== undefined ? (body.lgpdNoticeEnabled ? 1 : 0) : current.lgpdNoticeEnabled ? 1 : 0;
  const showRevenueOnDashboard =
    body.showRevenueOnDashboard !== undefined
      ? body.showRevenueOnDashboard
        ? 1
        : 0
      : current.showRevenueOnDashboard
        ? 1
        : 0;

  db.prepare(
    `UPDATE salon_settings SET
      salon_name = ?, slogan = ?, stock_low_threshold = ?,
      loyalty_enabled = ?, loyalty_points_per_real = ?, evo_ai_tone = ?,
      theme = ?, lgpd_notice_enabled = ?, show_revenue_on_dashboard = ?, updated_at = ?
     WHERE id = 1`
  ).run(
    salonName,
    slogan,
    stockLowThreshold,
    loyaltyEnabled,
    loyaltyPointsPerReal,
    evoAiTone,
    theme,
    lgpdNoticeEnabled,
    showRevenueOnDashboard,
    nowIso()
  );

  res.json({ settings: getSalonSettings() });
});

router.post('/admin/change-pin', requireAdminUnlock, (req: AuthenticatedRequest, res: Response) => {
  const newPin = typeof req.body?.newPin === 'string' ? req.body.newPin.trim() : '';
  if (newPin.length < 4 || newPin.length > 32) {
    res.status(400).json({ error: 'A nova senha do ADM deve ter entre 4 e 32 caracteres.' });
    return;
  }
  const { hash, salt } = hashPassword(newPin);
  db.prepare('UPDATE salon_settings SET admin_pin_hash = ?, admin_pin_salt = ?, updated_at = ? WHERE id = 1').run(
    hash,
    salt,
    nowIso()
  );
  res.json({ ok: true });
});

router.post('/admin/revoke-other-sessions', requireAdminUnlock, (req: AuthenticatedRequest, res: Response) => {
  if (req.rawToken) {
    const keepHash = hashToken(req.rawToken);
    db.prepare('DELETE FROM sessions WHERE token_hash != ?').run(keepHash);
  }
  res.json({ ok: true });
});

// ========================
// DASHBOARD
// ========================

router.get('/dashboard', (_req: AuthenticatedRequest, res: Response) => {
  const today = getTodayDateStr();
  const weekStart = addDaysToDateStr(today, -6);
  const monthPrefix = today.slice(0, 7);
  const settings = getSalonSettings();

  const clientsCountRow = db.prepare('SELECT COUNT(*) as cnt FROM clients').get() as Record<string, unknown>;
  const clientsCount = Number(clientsCountRow?.cnt ?? 0);

  const todayAppointmentsRows = db
    .prepare(
      `SELECT a.*, c.full_name as client_name, c.phone as client_phone
       FROM appointments a
       JOIN clients c ON c.id = a.client_id
       WHERE a.date = ?
       ORDER BY a.start_time ASC`
    )
    .all(today) as Record<string, unknown>[];

  const upcomingRows = db
    .prepare(
      `SELECT a.*, c.full_name as client_name, c.phone as client_phone
       FROM appointments a
       JOIN clients c ON c.id = a.client_id
       WHERE a.date >= ? AND a.status IN ('Confirmado', 'Aguardando confirmação')
       ORDER BY a.date ASC, a.start_time ASC
       LIMIT 8`
    )
    .all(today) as Record<string, unknown>[];

  const todayRevRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM financial_transactions
       WHERE type = 'entrada' AND status = 'Pago' AND date = ?`
    )
    .get(today) as Record<string, unknown>;

  const weekRevRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM financial_transactions
       WHERE type = 'entrada' AND status = 'Pago' AND date >= ?`
    )
    .get(weekStart) as Record<string, unknown>;

  const monthRevRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM financial_transactions
       WHERE type = 'entrada' AND status = 'Pago' AND substr(date, 1, 7) = ?`
    )
    .get(monthPrefix) as Record<string, unknown>;

  const monthExpenseRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total
       FROM financial_transactions
       WHERE type = 'saida' AND status = 'Pago' AND substr(date, 1, 7) = ?`
    )
    .get(monthPrefix) as Record<string, unknown>;

  const topServicesRows = db
    .prepare(
      `SELECT name, COUNT(*) as count, COALESCE(SUM(price_charged), 0) as revenue
       FROM procedures
       GROUP BY name
       ORDER BY count DESC
       LIMIT 5`
    )
    .all() as Record<string, unknown>[];

  const lowStockRows = db
    .prepare(
      `SELECT id, name, brand, quantity, unit, min_quantity
       FROM products
       WHERE quantity <= min_quantity
       ORDER BY quantity ASC
       LIMIT 8`
    )
    .all() as Record<string, unknown>[];

  const recentClientsRows = db
    .prepare(
      `SELECT p.client_id, c.full_name, c.phone, p.name as last_procedure, p.date as last_date, p.price_charged
       FROM procedures p
       JOIN clients c ON c.id = p.client_id
       ORDER BY p.date DESC, p.created_at DESC
       LIMIT 6`
    )
    .all() as Record<string, unknown>[];

  const availabilityToday = getFreeIntervalsForDate(today, 30);

  const mapAppt = (r: Record<string, unknown>) => ({
    id: String(r.id),
    clientId: String(r.client_id),
    clientName: String(r.client_name ?? ''),
    clientPhone: String(r.client_phone ?? ''),
    serviceId: r.service_id ? String(r.service_id) : null,
    serviceName: String(r.service_name),
    date: String(r.date),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    durationMinutes: Number(r.duration_minutes),
    status: String(r.status),
    notes: String(r.notes ?? ''),
    reminderSent: Boolean(r.reminder_sent),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  });

  const todayRevenue = Number(todayRevRow?.total ?? 0);
  const weekRevenue = Number(weekRevRow?.total ?? 0);
  const monthRevenue = Number(monthRevRow?.total ?? 0);
  const monthExpenses = Number(monthExpenseRow?.total ?? 0);

  res.json({
    today,
    clientsCount,
    todayAppointments: todayAppointmentsRows.map(mapAppt),
    upcomingAppointments: upcomingRows.map(mapAppt),
    availableSlotsToday: availabilityToday,
    todayRevenue,
    weekRevenue,
    monthRevenue,
    monthEstimatedProfit: monthRevenue - monthExpenses,
    topServices: topServicesRows.map((r) => ({
      name: String(r.name),
      count: Number(r.count),
      revenue: Number(r.revenue),
    })),
    lowStockProducts: lowStockRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      brand: String(r.brand ?? ''),
      quantity: Number(r.quantity),
      unit: String(r.unit),
      minQuantity: Number(r.min_quantity),
    })),
    recentServedClients: recentClientsRows.map((r) => ({
      clientId: String(r.client_id),
      fullName: String(r.full_name),
      phone: String(r.phone),
      lastProcedure: String(r.last_procedure),
      lastDate: String(r.last_date),
      priceCharged: Number(r.price_charged),
    })),
    goals: settings.goals,
  });
});

// ========================
// CLIENTS
// ========================

function parseUsualServices(raw: unknown): Array<{ name: string; price: number }> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parseUsualServices(parsed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const clean: Array<{ name: string; price: number }> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = sanitizeString(rec.name, 160);
    if (!name) continue;
    const price = Math.max(0, safeNumber(rec.price, 0));
    clean.push({ name, price });
  }
  return clean;
}

function mapClient(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    fullName: String(r.full_name),
    phone: String(r.phone),
    preferences: String(r.preferences ?? ''),
    hairType: String(r.hair_type ?? ''),
    usualServices: parseUsualServices(r.usual_services_json),
    notes: String(r.notes ?? ''),
    birthday: r.birthday ? String(r.birthday) : null,
    loyaltyPoints: Number(r.loyalty_points ?? 0),
    lastCutPhotoId: r.last_cut_photo_id ? String(r.last_cut_photo_id) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

router.get('/clients', (req: AuthenticatedRequest, res: Response) => {
  const search = sanitizeString(req.query.q, 120);
  let rows: Record<string, unknown>[];
  if (search) {
    const like = `%${search}%`;
    rows = db
      .prepare('SELECT * FROM clients WHERE full_name LIKE ? OR phone LIKE ? ORDER BY full_name ASC')
      .all(like, like) as Record<string, unknown>[];
  } else {
    rows = db.prepare('SELECT * FROM clients ORDER BY full_name ASC').all() as Record<string, unknown>[];
  }
  res.json({ clients: rows.map(mapClient) });
});

router.post('/clients', (req: AuthenticatedRequest, res: Response) => {
  const fullName = sanitizeString(req.body?.fullName, 160);
  const phone = sanitizeString(req.body?.phone, 40);
  const preferences = sanitizeString(req.body?.preferences, 1000);
  const hairType = sanitizeString(req.body?.hairType, 500);
  const usualServices = parseUsualServices(req.body?.usualServices);
  const notes = sanitizeString(req.body?.notes, 2000);

  if (!fullName || !phone) {
    res.status(400).json({ error: 'Nome completo e telefone/WhatsApp são obrigatórios.' });
    return;
  }

  const id = newId();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO clients (id, full_name, phone, preferences, hair_type, usual_services_json, notes, birthday, loyalty_points, last_cut_photo_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL, ?, ?)`
  ).run(id, fullName, phone, preferences, hairType, JSON.stringify(usualServices), notes, ts, ts);

  const row = db.prepare('SELECT * FROM clients WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ client: mapClient(row) });
});

router.put('/clients/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const existing = db.prepare('SELECT * FROM clients WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Cliente não encontrada.' });
    return;
  }

  const fullName = sanitizeString(req.body?.fullName, 160) || String(existing.full_name);
  const phone = sanitizeString(req.body?.phone, 40) || String(existing.phone);
  const preferences = req.body?.preferences !== undefined ? sanitizeString(req.body.preferences, 1000) : String(existing.preferences ?? '');
  const hairType = req.body?.hairType !== undefined ? sanitizeString(req.body.hairType, 500) : String(existing.hair_type ?? '');
  const usualServicesJson =
    req.body?.usualServices !== undefined
      ? JSON.stringify(parseUsualServices(req.body.usualServices))
      : String(existing.usual_services_json ?? '[]');
  const notes = req.body?.notes !== undefined ? sanitizeString(req.body.notes, 2000) : String(existing.notes ?? '');
  const birthday =
    req.body?.birthday !== undefined
      ? (sanitizeString(req.body.birthday, 20) || null)
      : (existing.birthday ? String(existing.birthday) : null);
  const lastCutPhotoId =
    req.body?.lastCutPhotoId !== undefined
      ? (sanitizeString(req.body.lastCutPhotoId, 80) || null)
      : (existing.last_cut_photo_id ? String(existing.last_cut_photo_id) : null);

  db.prepare(
    `UPDATE clients
     SET full_name = ?, phone = ?, preferences = ?, hair_type = ?, usual_services_json = ?, notes = ?, birthday = ?, last_cut_photo_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(fullName, phone, preferences, hairType, usualServicesJson, notes, birthday, lastCutPhotoId, nowIso(), id);

  const updated = db.prepare('SELECT * FROM clients WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ client: mapClient(updated) });
});

router.delete('/clients/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const photoRows = db.prepare('SELECT filename FROM photos WHERE client_id = ?').all(id) as Record<string, unknown>[];
  for (const p of photoRows) {
    const safeFile = path.basename(String(p.filename));
    const full = path.resolve(UPLOADS_DIR, safeFile);
    if (full.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
  }
  const result = db.prepare('DELETE FROM clients WHERE id = ?').run(id);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Cliente não encontrada.' });
    return;
  }
  res.json({ ok: true });
});

router.get('/clients/:id/details', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const clientRow = db.prepare('SELECT * FROM clients WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!clientRow) {
    res.status(404).json({ error: 'Cliente não encontrada.' });
    return;
  }

  const proceduresRows = db
    .prepare('SELECT * FROM procedures WHERE client_id = ? ORDER BY date DESC, created_at DESC')
    .all(id) as Record<string, unknown>[];

  const colorFormulasRows = db
    .prepare('SELECT * FROM color_formulas WHERE client_id = ? ORDER BY date DESC, created_at DESC')
    .all(id) as Record<string, unknown>[];

  const appointmentsRows = db
    .prepare('SELECT * FROM appointments WHERE client_id = ? ORDER BY date DESC, start_time DESC')
    .all(id) as Record<string, unknown>[];

  const paymentsRows = db
    .prepare('SELECT * FROM financial_transactions WHERE client_id = ? ORDER BY date DESC, created_at DESC')
    .all(id) as Record<string, unknown>[];

  const photosRows = db
    .prepare('SELECT * FROM photos WHERE client_id = ? ORDER BY date DESC, created_at DESC')
    .all(id) as Record<string, unknown>[];

  const comparisonsRows = db
    .prepare('SELECT * FROM before_after_comparisons WHERE client_id = ? ORDER BY date DESC, created_at DESC')
    .all(id) as Record<string, unknown>[];

  const redemptionsRows = db
    .prepare('SELECT * FROM loyalty_redemptions WHERE client_id = ? ORDER BY date DESC, created_at DESC')
    .all(id) as Record<string, unknown>[];

  res.json({
    client: mapClient(clientRow),
    procedures: proceduresRows.map((r) => ({
      id: String(r.id),
      clientId: String(r.client_id),
      appointmentId: r.appointment_id ? String(r.appointment_id) : null,
      name: String(r.name),
      date: String(r.date),
      productsUsed: JSON.parse(String(r.products_used_json || '[]')),
      priceCharged: Number(r.price_charged ?? 0),
      estimatedProductCost: Number(r.estimated_product_cost ?? 0),
      technicalNotes: String(r.technical_notes ?? ''),
      stockDeducted: Boolean(r.stock_deducted),
      createdAt: String(r.created_at),
    })),
    colorFormulas: colorFormulasRows.map((r) => ({
      id: String(r.id),
      clientId: String(r.client_id),
      procedureId: r.procedure_id ? String(r.procedure_id) : null,
      serviceType: String(r.service_type ?? 'Coloração'),
      date: String(r.date),
      productsUsed: String(r.products_used ?? ''),
      brands: String(r.brands ?? ''),
      shadesNumbers: String(r.shades_numbers ?? ''),
      quantities: String(r.quantities ?? ''),
      formula: String(r.formula ?? ''),
      notes: String(r.notes ?? ''),
      resultObtained: String(r.result_obtained ?? ''),
      createdAt: String(r.created_at),
    })),
    appointments: appointmentsRows.map((r) => ({
      id: String(r.id),
      clientId: String(r.client_id),
      serviceId: r.service_id ? String(r.service_id) : null,
      serviceName: String(r.service_name),
      date: String(r.date),
      startTime: String(r.start_time),
      endTime: String(r.end_time),
      durationMinutes: Number(r.duration_minutes),
      status: String(r.status),
      notes: String(r.notes ?? ''),
      reminderSent: Boolean(r.reminder_sent),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
    payments: paymentsRows.map((r) => ({
      id: String(r.id),
      type: String(r.type),
      category: String(r.category),
      description: String(r.description),
      amount: Number(r.amount),
      paymentMethod: String(r.payment_method),
      status: String(r.status),
      clientId: r.client_id ? String(r.client_id) : null,
      appointmentId: r.appointment_id ? String(r.appointment_id) : null,
      procedureId: r.procedure_id ? String(r.procedure_id) : null,
      supplierId: r.supplier_id ? String(r.supplier_id) : null,
      date: String(r.date),
      createdAt: String(r.created_at),
    })),
    photos: photosRows.map((r) => ({
      id: String(r.id),
      clientId: r.client_id ? String(r.client_id) : null,
      procedureId: r.procedure_id ? String(r.procedure_id) : null,
      category: String(r.category ?? ''),
      photoRole: String(r.photo_role),
      title: String(r.title ?? ''),
      description: String(r.description ?? ''),
      procedureName: String(r.procedure_name ?? ''),
      date: String(r.date),
      url: signPhotoUrl(String(r.id)),
      createdAt: String(r.created_at),
    })),
    comparisons: comparisonsRows.map((r) => ({
      id: String(r.id),
      clientId: String(r.client_id),
      procedureName: String(r.procedure_name),
      date: String(r.date),
      beforePhotoId: String(r.before_photo_id),
      afterPhotoId: String(r.after_photo_id),
      notes: String(r.notes ?? ''),
      createdAt: String(r.created_at),
    })),
    redemptions: redemptionsRows.map((r) => ({
      id: String(r.id),
      clientId: String(r.client_id),
      rewardId: String(r.reward_id),
      rewardTitle: String(r.reward_title),
      pointsSpent: Number(r.points_spent),
      date: String(r.date),
      createdAt: String(r.created_at),
    })),
  });
});

router.get('/clients/:id/lgpd-export', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const clientRow = db.prepare('SELECT * FROM clients WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!clientRow) {
    res.status(404).json({ error: 'Cliente não encontrada.' });
    return;
  }
  const procedures = db.prepare('SELECT * FROM procedures WHERE client_id = ?').all(id);
  const appointments = db.prepare('SELECT * FROM appointments WHERE client_id = ?').all(id);
  const payments = db.prepare('SELECT * FROM financial_transactions WHERE client_id = ?').all(id);
  const formulas = db.prepare('SELECT * FROM color_formulas WHERE client_id = ?').all(id);

  res.json({
    exportedAt: nowIso(),
    lgpdBasis: 'Portabilidade e acesso aos dados pessoais do titular (LGPD Art. 18)',
    client: mapClient(clientRow),
    procedures,
    appointments,
    payments,
    colorFormulas: formulas,
  });
});

// ========================
// SERVICES
// ========================

function mapService(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    description: String(r.description ?? ''),
    price: Number(r.price ?? 0),
    durationMinutes: Number(r.duration_minutes ?? 60),
    defaultProducts: JSON.parse(String(r.default_products_json || '[]')),
    extraCost: Number(r.extra_cost ?? 0),
    notes: String(r.notes ?? ''),
    active: Boolean(r.active),
    createdAt: String(r.created_at),
  };
}

router.get('/services', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM services ORDER BY name ASC').all() as Record<string, unknown>[];
  const usageRows = db
    .prepare('SELECT name, COUNT(*) as cnt FROM procedures GROUP BY name')
    .all() as Record<string, unknown>[];
  const usageMap = new Map<string, number>();
  for (const u of usageRows) {
    usageMap.set(String(u.name).toLowerCase(), Number(u.cnt));
  }
  res.json({
    services: rows.map((r) => ({
      ...mapService(r),
      usageCount: usageMap.get(String(r.name).toLowerCase()) ?? 0,
    })),
  });
});

router.post('/services', (req: AuthenticatedRequest, res: Response) => {
  const name = sanitizeString(req.body?.name, 140);
  if (!name) {
    res.status(400).json({ error: 'Nome do serviço é obrigatório.' });
    return;
  }
  const id = newId();
  const description = sanitizeString(req.body?.description, 1000);
  const price = Math.max(0, safeNumber(req.body?.price, 0));
  const durationMinutes = Math.max(10, Math.round(safeNumber(req.body?.durationMinutes, 60)));
  const defaultProducts = Array.isArray(req.body?.defaultProducts) ? req.body.defaultProducts : [];
  const extraCost = Math.max(0, safeNumber(req.body?.extraCost, 0));
  const notes = sanitizeString(req.body?.notes, 1000);

  db.prepare(
    `INSERT INTO services (id, name, description, price, duration_minutes, default_products_json, extra_cost, notes, active, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    id,
    name,
    description,
    price,
    durationMinutes,
    JSON.stringify(defaultProducts),
    extraCost,
    notes,
    nowIso()
  );

  const row = db.prepare('SELECT * FROM services WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ service: mapService(row) });
});

router.put('/services/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const existing = db.prepare('SELECT * FROM services WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Serviço não encontrado.' });
    return;
  }
  const name = sanitizeString(req.body?.name, 140) || String(existing.name);
  const description = req.body?.description !== undefined ? sanitizeString(req.body.description, 1000) : String(existing.description ?? '');
  const price = req.body?.price !== undefined ? Math.max(0, safeNumber(req.body.price, 0)) : Number(existing.price);
  const durationMinutes =
    req.body?.durationMinutes !== undefined
      ? Math.max(10, Math.round(safeNumber(req.body.durationMinutes, 60)))
      : Number(existing.duration_minutes);
  const defaultProducts =
    req.body?.defaultProducts !== undefined
      ? JSON.stringify(Array.isArray(req.body.defaultProducts) ? req.body.defaultProducts : [])
      : String(existing.default_products_json ?? '[]');
  const extraCost = req.body?.extraCost !== undefined ? Math.max(0, safeNumber(req.body.extraCost, 0)) : Number(existing.extra_cost ?? 0);
  const notes = req.body?.notes !== undefined ? sanitizeString(req.body.notes, 1000) : String(existing.notes ?? '');
  const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : Number(existing.active);

  db.prepare(
    `UPDATE services
     SET name = ?, description = ?, price = ?, duration_minutes = ?, default_products_json = ?, extra_cost = ?, notes = ?, active = ?
     WHERE id = ?`
  ).run(name, description, price, durationMinutes, defaultProducts, extraCost, notes, active, id);

  const row = db.prepare('SELECT * FROM services WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ service: mapService(row) });
});

router.delete('/services/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const result = db.prepare('DELETE FROM services WHERE id = ?').run(id);
  if (Number(result.changes) === 0) {
    res.status(404).json({ error: 'Serviço não encontrado.' });
    return;
  }
  res.json({ ok: true });
});

// ========================
// SUPPLIERS
// ========================

function mapSupplier(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    contact: String(r.contact ?? ''),
    productsSupplied: String(r.products_supplied ?? ''),
    recordedPrices: String(r.recorded_prices ?? ''),
    notes: String(r.notes ?? ''),
    createdAt: String(r.created_at),
  };
}

router.get('/suppliers', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM suppliers ORDER BY name ASC').all() as Record<string, unknown>[];
  res.json({ suppliers: rows.map(mapSupplier) });
});

router.post('/suppliers', (req: AuthenticatedRequest, res: Response) => {
  const name = sanitizeString(req.body?.name, 140);
  if (!name) {
    res.status(400).json({ error: 'Nome do fornecedor é obrigatório.' });
    return;
  }
  const id = newId();
  db.prepare(
    `INSERT INTO suppliers (id, name, contact, products_supplied, recorded_prices, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    name,
    sanitizeString(req.body?.contact, 200),
    sanitizeString(req.body?.productsSupplied, 500),
    sanitizeString(req.body?.recordedPrices, 500),
    sanitizeString(req.body?.notes, 1000),
    nowIso()
  );
  const row = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ supplier: mapSupplier(row) });
});

router.put('/suppliers/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Fornecedor não encontrado.' });
    return;
  }
  db.prepare(
    `UPDATE suppliers SET name = ?, contact = ?, products_supplied = ?, recorded_prices = ?, notes = ? WHERE id = ?`
  ).run(
    sanitizeString(req.body?.name, 140) || String(existing.name),
    sanitizeString(req.body?.contact, 200),
    sanitizeString(req.body?.productsSupplied, 500),
    sanitizeString(req.body?.recordedPrices, 500),
    sanitizeString(req.body?.notes, 1000),
    id
  );
  const row = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ supplier: mapSupplier(row) });
});

router.delete('/suppliers/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ========================
// PRODUCTS & STOCK
// ========================

function mapProduct(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    brand: String(r.brand ?? ''),
    category: String(r.category ?? ''),
    quantity: Number(r.quantity ?? 0),
    unit: String(r.unit ?? 'un'),
    minQuantity: Number(r.min_quantity ?? 2),
    purchasePrice: Number(r.purchase_price ?? 0),
    unitCost: Number(r.unit_cost ?? 0),
    supplierId: r.supplier_id ? String(r.supplier_id) : null,
    notes: String(r.notes ?? ''),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

router.get('/products', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM products ORDER BY name ASC').all() as Record<string, unknown>[];
  res.json({ products: rows.map(mapProduct) });
});

router.post('/products', (req: AuthenticatedRequest, res: Response) => {
  const name = sanitizeString(req.body?.name, 160);
  if (!name) {
    res.status(400).json({ error: 'Nome do produto é obrigatório.' });
    return;
  }
  const id = newId();
  const ts = nowIso();
  const quantity = Math.max(0, safeNumber(req.body?.quantity, 0));
  const purchasePrice = Math.max(0, safeNumber(req.body?.purchasePrice, 0));
  const unitCost = Math.max(0, safeNumber(req.body?.unitCost, 0));
  const minQuantity = Math.max(0, safeNumber(req.body?.minQuantity, 2));
  const supplierId = sanitizeString(req.body?.supplierId, 80) || null;

  db.prepare(
    `INSERT INTO products (id, name, brand, category, quantity, unit, min_quantity, purchase_price, unit_cost, supplier_id, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    name,
    sanitizeString(req.body?.brand, 120),
    sanitizeString(req.body?.category, 100),
    quantity,
    sanitizeString(req.body?.unit, 30) || 'un',
    minQuantity,
    purchasePrice,
    unitCost,
    supplierId,
    sanitizeString(req.body?.notes, 1000),
    ts,
    ts
  );

  if (quantity > 0) {
    db.prepare(
      `INSERT INTO stock_movements (id, product_id, type, quantity, unit_cost, procedure_id, supplier_id, notes, created_at)
       VALUES (?, ?, 'entrada', ?, ?, NULL, ?, 'Estoque inicial cadastrado', ?)`
    ).run(newId(), id, quantity, unitCost, supplierId, ts);
  }

  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({ product: mapProduct(row) });
});

router.put('/products/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Produto não encontrado.' });
    return;
  }

  const name = sanitizeString(req.body?.name, 160) || String(existing.name);
  const brand = req.body?.brand !== undefined ? sanitizeString(req.body.brand, 120) : String(existing.brand ?? '');
  const category = req.body?.category !== undefined ? sanitizeString(req.body.category, 100) : String(existing.category ?? '');
  const unit = req.body?.unit !== undefined ? sanitizeString(req.body.unit, 30) : String(existing.unit ?? 'un');
  const minQuantity = req.body?.minQuantity !== undefined ? Math.max(0, safeNumber(req.body.minQuantity, 2)) : Number(existing.min_quantity);
  const purchasePrice = req.body?.purchasePrice !== undefined ? Math.max(0, safeNumber(req.body.purchasePrice, 0)) : Number(existing.purchase_price);
  const unitCost = req.body?.unitCost !== undefined ? Math.max(0, safeNumber(req.body.unitCost, 0)) : Number(existing.unit_cost);
  const supplierId = req.body?.supplierId !== undefined ? (sanitizeString(req.body.supplierId, 80) || null) : (existing.supplier_id ? String(existing.supplier_id) : null);
  const notes = req.body?.notes !== undefined ? sanitizeString(req.body.notes, 1000) : String(existing.notes ?? '');

  db.prepare(
    `UPDATE products
     SET name = ?, brand = ?, category = ?, unit = ?, min_quantity = ?, purchase_price = ?, unit_cost = ?, supplier_id = ?, notes = ?, updated_at = ?
     WHERE id = ?`
  ).run(name, brand, category, unit, minQuantity, purchasePrice, unitCost, supplierId, notes, nowIso(), id);

  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ product: mapProduct(row) });
});

router.delete('/products/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  res.json({ ok: true });
});

router.post('/products/:id/movement', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!product) {
    res.status(404).json({ error: 'Produto não encontrado.' });
    return;
  }

  const type = req.body?.type === 'entrada' ? 'entrada' : 'saida';
  const qty = safeNumber(req.body?.quantity, 0);
  if (qty <= 0) {
    res.status(400).json({ error: 'A quantidade da movimentação deve ser maior que zero.' });
    return;
  }

  const currentQty = Number(product.quantity ?? 0);
  if (type === 'saida' && qty > currentQty) {
    res.status(400).json({ error: `Quantidade insuficiente em estoque (disponível: ${currentQty}).` });
    return;
  }

  const nextQty = type === 'entrada' ? currentQty + qty : currentQty - qty;
  const unitCost = req.body?.unitCost !== undefined ? Math.max(0, safeNumber(req.body.unitCost, 0)) : Number(product.unit_cost ?? 0);
  const supplierId = sanitizeString(req.body?.supplierId, 80) || null;
  const notes = sanitizeString(req.body?.notes, 400);
  const registerExpense = Boolean(req.body?.registerExpense) && type === 'entrada';
  const paymentMethod: PaymentMethod = VALID_PAYMENT_METHODS.includes(req.body?.paymentMethod)
    ? req.body.paymentMethod
    : 'Pix';
  const totalCost = safeNumber(req.body?.totalCost, qty * unitCost);
  const ts = nowIso();

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE products SET quantity = ?, unit_cost = ?, updated_at = ? WHERE id = ?').run(
      nextQty,
      unitCost,
      ts,
      id
    );
    db.prepare(
      `INSERT INTO stock_movements (id, product_id, type, quantity, unit_cost, procedure_id, supplier_id, notes, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`
    ).run(newId(), id, type, qty, unitCost, supplierId, notes, ts);

    if (registerExpense && totalCost > 0) {
      db.prepare(
        `INSERT INTO financial_transactions (id, type, category, description, amount, payment_method, status, client_id, appointment_id, procedure_id, supplier_id, date, created_at)
         VALUES (?, 'saida', 'Compra de Estoque', ?, ?, ?, 'Pago', NULL, NULL, NULL, ?, ?, ?)`
      ).run(
        newId(),
        `Compra: ${String(product.name)} (${qty} ${String(product.unit)})`,
        totalCost,
        paymentMethod,
        supplierId,
        getTodayDateStr(),
        ts
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ product: mapProduct(updated) });
});

router.get('/stock-movements', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT m.*, p.name as product_name
       FROM stock_movements m
       JOIN products p ON p.id = m.product_id
       ORDER BY m.created_at DESC
       LIMIT 200`
    )
    .all() as Record<string, unknown>[];

  const topUsedRows = db
    .prepare(
      `SELECT p.id, p.name, p.unit, COALESCE(SUM(m.quantity), 0) as total_used
       FROM stock_movements m
       JOIN products p ON p.id = m.product_id
       WHERE m.type IN ('saida', 'procedimento')
       GROUP BY p.id, p.name, p.unit
       ORDER BY total_used DESC
       LIMIT 10`
    )
    .all() as Record<string, unknown>[];

  res.json({
    movements: rows.map((r) => ({
      id: String(r.id),
      productId: String(r.product_id),
      productName: String(r.product_name ?? ''),
      type: String(r.type),
      quantity: Number(r.quantity),
      unitCost: Number(r.unit_cost ?? 0),
      procedureId: r.procedure_id ? String(r.procedure_id) : null,
      supplierId: r.supplier_id ? String(r.supplier_id) : null,
      notes: String(r.notes ?? ''),
      createdAt: String(r.created_at),
    })),
    mostUsedProducts: topUsedRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      unit: String(r.unit),
      totalUsed: Number(r.total_used),
    })),
  });
});

// ========================
// APPOINTMENTS
// ========================

function mapAppointment(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    clientId: String(r.client_id),
    clientName: String(r.client_name ?? ''),
    clientPhone: String(r.client_phone ?? ''),
    serviceId: r.service_id ? String(r.service_id) : null,
    serviceName: String(r.service_name),
    date: String(r.date),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    durationMinutes: Number(r.duration_minutes),
    status: String(r.status),
    notes: String(r.notes ?? ''),
    reminderSent: Boolean(r.reminder_sent),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

router.get('/appointments', (req: AuthenticatedRequest, res: Response) => {
  const from = sanitizeString(req.query.from, 20);
  const to = sanitizeString(req.query.to, 20);
  let rows: Record<string, unknown>[];
  if (from && to) {
    rows = db
      .prepare(
        `SELECT a.*, c.full_name as client_name, c.phone as client_phone
         FROM appointments a
         JOIN clients c ON c.id = a.client_id
         WHERE a.date >= ? AND a.date <= ?
         ORDER BY a.date ASC, a.start_time ASC`
      )
      .all(from, to) as Record<string, unknown>[];
  } else {
    rows = db
      .prepare(
        `SELECT a.*, c.full_name as client_name, c.phone as client_phone
         FROM appointments a
         JOIN clients c ON c.id = a.client_id
         ORDER BY a.date DESC, a.start_time ASC
         LIMIT 500`
      )
      .all() as Record<string, unknown>[];
  }
  res.json({ appointments: rows.map(mapAppointment) });
});

router.get('/appointments/availability', (req: AuthenticatedRequest, res: Response) => {
  const date = sanitizeString(req.query.date, 20) || getTodayDateStr();
  const duration = Math.max(15, Math.round(safeNumber(req.query.duration, 60)));
  const avail = getFreeIntervalsForDate(date, duration);
  res.json({ date, duration, ...avail });
});

router.post('/appointments', (req: AuthenticatedRequest, res: Response) => {
  const clientId = sanitizeString(req.body?.clientId, 80);
  const serviceId = sanitizeString(req.body?.serviceId, 80) || null;
  let serviceName = sanitizeString(req.body?.serviceName, 160);
  const date = sanitizeString(req.body?.date, 20);
  const startTime = sanitizeString(req.body?.startTime, 10);
  let durationMinutes = Math.round(safeNumber(req.body?.durationMinutes, 0));
  const status: AppointmentStatus = VALID_APPOINTMENT_STATUSES.includes(req.body?.status)
    ? req.body.status
    : 'Confirmado';
  const notes = sanitizeString(req.body?.notes, 1000);

  const client = db.prepare('SELECT id, full_name FROM clients WHERE id = ?').get(clientId) as
    | Record<string, unknown>
    | undefined;
  if (!client) {
    res.status(400).json({ error: 'Selecione uma cliente cadastrada.' });
    return;
  }

  if (serviceId) {
    const svc = db.prepare('SELECT name, duration_minutes FROM services WHERE id = ?').get(serviceId) as
      | Record<string, unknown>
      | undefined;
    if (svc) {
      if (!serviceName) serviceName = String(svc.name);
      if (durationMinutes <= 0) durationMinutes = Number(svc.duration_minutes);
    }
  }
  if (!serviceName || durationMinutes <= 0 || !date || !startTime) {
    res.status(400).json({ error: 'Informe serviço, data, horário de início e duração.' });
    return;
  }

  if (status !== 'Cancelado' && status !== 'Não compareceu') {
    const check = validateAppointmentSlot(date, startTime, durationMinutes);
    if (!check.ok) {
      res.status(409).json({ error: check.reason });
      return;
    }
    const id = newId();
    const ts = nowIso();
    db.prepare(
      `INSERT INTO appointments (id, client_id, service_id, service_name, date, start_time, end_time, duration_minutes, status, notes, reminder_sent, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(id, clientId, serviceId, serviceName, date, startTime, check.endTime, durationMinutes, status, notes, ts, ts);

    const row = db
      .prepare(
        `SELECT a.*, c.full_name as client_name, c.phone as client_phone
         FROM appointments a JOIN clients c ON c.id = a.client_id WHERE a.id = ?`
      )
      .get(id) as Record<string, unknown>;
    res.status(201).json({ appointment: mapAppointment(row) });
    return;
  }

  const endTime = validateAppointmentSlot(date, startTime, durationMinutes).endTime;
  const id = newId();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO appointments (id, client_id, service_id, service_name, date, start_time, end_time, duration_minutes, status, notes, reminder_sent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(id, clientId, serviceId, serviceName, date, startTime, endTime, durationMinutes, status, notes, ts, ts);

  const row = db
    .prepare(
      `SELECT a.*, c.full_name as client_name, c.phone as client_phone
       FROM appointments a JOIN clients c ON c.id = a.client_id WHERE a.id = ?`
    )
    .get(id) as Record<string, unknown>;
  res.status(201).json({ appointment: mapAppointment(row) });
});

router.put('/appointments/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const existing = db.prepare('SELECT * FROM appointments WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Agendamento não encontrado.' });
    return;
  }

  const clientId = sanitizeString(req.body?.clientId, 80) || String(existing.client_id);
  const serviceId =
    req.body?.serviceId !== undefined ? (sanitizeString(req.body.serviceId, 80) || null) : (existing.service_id ? String(existing.service_id) : null);
  const serviceName = sanitizeString(req.body?.serviceName, 160) || String(existing.service_name);
  const date = sanitizeString(req.body?.date, 20) || String(existing.date);
  const startTime = sanitizeString(req.body?.startTime, 10) || String(existing.start_time);
  const durationMinutes =
    req.body?.durationMinutes !== undefined
      ? Math.max(10, Math.round(safeNumber(req.body.durationMinutes, 60)))
      : Number(existing.duration_minutes);
  const status: AppointmentStatus = VALID_APPOINTMENT_STATUSES.includes(req.body?.status)
    ? req.body.status
    : (String(existing.status) as AppointmentStatus);
  const notes = req.body?.notes !== undefined ? sanitizeString(req.body.notes, 1000) : String(existing.notes ?? '');

  const check = validateAppointmentSlot(date, startTime, durationMinutes, id);
  if (status !== 'Cancelado' && status !== 'Não compareceu' && !check.ok) {
    res.status(409).json({ error: check.reason });
    return;
  }

  db.prepare(
    `UPDATE appointments
     SET client_id = ?, service_id = ?, service_name = ?, date = ?, start_time = ?, end_time = ?, duration_minutes = ?, status = ?, notes = ?, updated_at = ?
     WHERE id = ?`
  ).run(clientId, serviceId, serviceName, date, startTime, check.endTime, durationMinutes, status, notes, nowIso(), id);

  const row = db
    .prepare(
      `SELECT a.*, c.full_name as client_name, c.phone as client_phone
       FROM appointments a JOIN clients c ON c.id = a.client_id WHERE a.id = ?`
    )
    .get(id) as Record<string, unknown>;
  res.json({ appointment: mapAppointment(row) });
});

router.delete('/appointments/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  db.prepare('DELETE FROM appointments WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ========================
// PROCEDURES (with safe one-time stock deduction + loyalty)
// ========================

router.post('/procedures', (req: AuthenticatedRequest, res: Response) => {
  const clientId = sanitizeString(req.body?.clientId, 80);
  const appointmentId = sanitizeString(req.body?.appointmentId, 80) || null;
  const name = sanitizeString(req.body?.name, 160);
  const date = sanitizeString(req.body?.date, 20) || getTodayDateStr();
  const priceCharged = Math.max(0, safeNumber(req.body?.priceCharged, 0));
  const technicalNotes = sanitizeString(req.body?.technicalNotes, 2000);
  const deductStock = Boolean(req.body?.deductStock);
  const registerPayment = Boolean(req.body?.registerPayment);
  const paymentStatus = req.body?.paymentStatus === 'Pendente' ? 'Pendente' : 'Pago';
  const paymentMethod: PaymentMethod = VALID_PAYMENT_METHODS.includes(req.body?.paymentMethod)
    ? req.body.paymentMethod
    : 'Pix';

  const rawProducts: Array<{ productId?: string; productName?: string; quantity?: number }> = Array.isArray(
    req.body?.productsUsed
  )
    ? req.body.productsUsed
    : [];

  if (!clientId || !name) {
    res.status(400).json({ error: 'Cliente e nome do procedimento são obrigatórios.' });
    return;
  }

  const clientRow = db.prepare('SELECT id, loyalty_points FROM clients WHERE id = ?').get(clientId) as
    | Record<string, unknown>
    | undefined;
  if (!clientRow) {
    res.status(404).json({ error: 'Cliente não encontrada.' });
    return;
  }

  const productsUsed: Array<{
    productId: string;
    productName: string;
    quantity: number;
    unit: string;
    unitCost: number;
  }> = [];

  let estimatedProductCost = 0;

  for (const item of rawProducts) {
    const qty = Math.max(0, safeNumber(item.quantity, 0));
    if (qty <= 0) continue;
    if (item.productId) {
      const pRow = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId) as
        | Record<string, unknown>
        | undefined;
      if (pRow) {
        const uCost = Number(pRow.unit_cost ?? 0);
        productsUsed.push({
          productId: String(pRow.id),
          productName: String(pRow.name),
          quantity: qty,
          unit: String(pRow.unit ?? 'un'),
          unitCost: uCost,
        });
        estimatedProductCost += qty * uCost;
        continue;
      }
    }
    if (item.productName) {
      productsUsed.push({
        productId: '',
        productName: sanitizeString(item.productName, 140),
        quantity: qty,
        unit: 'un',
        unitCost: 0,
      });
    }
  }

  const id = newId();
  const ts = nowIso();
  const settings = getSalonSettings();

  db.exec('BEGIN');
  try {
    let stockDeductedFlag = 0;
    if (deductStock && productsUsed.some((p) => p.productId)) {
      for (const item of productsUsed) {
        if (!item.productId) continue;
        const prod = db.prepare('SELECT quantity, name FROM products WHERE id = ?').get(item.productId) as
          | Record<string, unknown>
          | undefined;
        if (!prod) continue;
        const avail = Number(prod.quantity ?? 0);
        if (item.quantity > avail) {
          throw new Error(
            `Estoque insuficiente para "${String(prod.name)}" (disponível: ${avail}, solicitado: ${item.quantity}).`
          );
        }
        db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(
          avail - item.quantity,
          ts,
          item.productId
        );
        db.prepare(
          `INSERT INTO stock_movements (id, product_id, type, quantity, unit_cost, procedure_id, supplier_id, notes, created_at)
           VALUES (?, ?, 'procedimento', ?, ?, ?, NULL, ?, ?)`
        ).run(newId(), item.productId, item.quantity, item.unitCost, id, `Procedimento: ${name}`, ts);
      }
      stockDeductedFlag = 1;
    }

    db.prepare(
      `INSERT INTO procedures (id, client_id, appointment_id, name, date, products_used_json, price_charged, estimated_product_cost, technical_notes, stock_deducted, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      clientId,
      appointmentId,
      name,
      date,
      JSON.stringify(productsUsed),
      priceCharged,
      estimatedProductCost,
      technicalNotes,
      stockDeductedFlag,
      ts
    );

    if (appointmentId) {
      db.prepare("UPDATE appointments SET status = 'Concluído', updated_at = ? WHERE id = ?").run(ts, appointmentId);
    }

    if (registerPayment && priceCharged > 0) {
      db.prepare(
        `INSERT INTO financial_transactions (id, type, category, description, amount, payment_method, status, client_id, appointment_id, procedure_id, supplier_id, date, created_at)
         VALUES (?, 'entrada', 'Serviço', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
      ).run(newId(), name, priceCharged, paymentMethod, paymentStatus, clientId, appointmentId, id, date, ts);
    }

    if (settings.loyaltyEnabled && priceCharged > 0) {
      const earned = Math.floor(priceCharged * settings.loyaltyPointsPerReal);
      if (earned > 0) {
        db.prepare('UPDATE clients SET loyalty_points = loyalty_points + ?, updated_at = ? WHERE id = ?').run(
          earned,
          ts,
          clientId
        );
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao registrar procedimento.' });
    return;
  }

  const created = db.prepare('SELECT * FROM procedures WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({
    procedure: {
      id: String(created.id),
      clientId: String(created.client_id),
      appointmentId: created.appointment_id ? String(created.appointment_id) : null,
      name: String(created.name),
      date: String(created.date),
      productsUsed,
      priceCharged: Number(created.price_charged),
      estimatedProductCost: Number(created.estimated_product_cost),
      technicalNotes: String(created.technical_notes ?? ''),
      stockDeducted: Boolean(created.stock_deducted),
      createdAt: String(created.created_at),
    },
  });
});

router.post('/procedures/:id/deduct-stock', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const proc = db.prepare('SELECT * FROM procedures WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!proc) {
    res.status(404).json({ error: 'Procedimento não encontrado.' });
    return;
  }
  if (Boolean(proc.stock_deducted)) {
    res.status(409).json({ error: 'A baixa de estoque já foi realizada para este procedimento.' });
    return;
  }
  const productsUsed = JSON.parse(String(proc.products_used_json || '[]')) as Array<{
    productId: string;
    productName: string;
    quantity: number;
    unitCost: number;
  }>;
  const ts = nowIso();

  db.exec('BEGIN');
  try {
    for (const item of productsUsed) {
      if (!item.productId || item.quantity <= 0) continue;
      const prod = db.prepare('SELECT quantity, name FROM products WHERE id = ?').get(item.productId) as
        | Record<string, unknown>
        | undefined;
      if (!prod) continue;
      const avail = Number(prod.quantity ?? 0);
      if (item.quantity > avail) {
        throw new Error(`Estoque insuficiente para "${String(prod.name)}".`);
      }
      db.prepare('UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?').run(
        avail - item.quantity,
        ts,
        item.productId
      );
      db.prepare(
        `INSERT INTO stock_movements (id, product_id, type, quantity, unit_cost, procedure_id, supplier_id, notes, created_at)
         VALUES (?, ?, 'procedimento', ?, ?, ?, NULL, ?, ?)`
      ).run(newId(), item.productId, item.quantity, item.unitCost ?? 0, id, `Baixa: ${String(proc.name)}`, ts);
    }
    db.prepare('UPDATE procedures SET stock_deducted = 1 WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erro ao baixar estoque.' });
    return;
  }

  res.json({ ok: true });
});

router.delete('/procedures/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  db.prepare('DELETE FROM procedures WHERE id = ?').run(id);
  res.json({ ok: true });
});

// ========================
// COLOR FORMULAS
// ========================

function mapColorFormula(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    clientId: String(row.client_id),
    procedureId: row.procedure_id ? String(row.procedure_id) : null,
    serviceType: String(row.service_type ?? 'Coloração'),
    date: String(row.date),
    productsUsed: String(row.products_used ?? ''),
    brands: String(row.brands ?? ''),
    shadesNumbers: String(row.shades_numbers ?? ''),
    quantities: String(row.quantities ?? ''),
    formula: String(row.formula ?? ''),
    notes: String(row.notes ?? ''),
    resultObtained: String(row.result_obtained ?? ''),
    createdAt: String(row.created_at),
  };
}

router.post('/color-formulas', (req: AuthenticatedRequest, res: Response) => {
  const clientId = sanitizeString(req.body?.clientId, 80);
  if (!clientId) {
    res.status(400).json({ error: 'Cliente obrigatória.' });
    return;
  }
  const id = newId();
  const date = sanitizeString(req.body?.date, 20) || getTodayDateStr();
  const serviceType = sanitizeString(req.body?.serviceType, 80) || 'Coloração';
  db.prepare(
    `INSERT INTO color_formulas (id, client_id, procedure_id, service_type, date, products_used, brands, shades_numbers, quantities, formula, notes, result_obtained, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    clientId,
    sanitizeString(req.body?.procedureId, 80) || null,
    serviceType,
    date,
    sanitizeString(req.body?.productsUsed, 500),
    sanitizeString(req.body?.brands, 300),
    sanitizeString(req.body?.shadesNumbers, 300),
    sanitizeString(req.body?.quantities, 300),
    sanitizeString(req.body?.formula, 1000),
    sanitizeString(req.body?.notes, 1000),
    sanitizeString(req.body?.resultObtained, 1000),
    nowIso()
  );
  const row = db.prepare('SELECT * FROM color_formulas WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({
    colorFormula: mapColorFormula(row),
  });
});

router.put('/color-formulas/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const existing = db.prepare('SELECT * FROM color_formulas WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Ficha de coloração não encontrada.' });
    return;
  }
  db.prepare(
    `UPDATE color_formulas
     SET service_type = ?, date = ?, products_used = ?, brands = ?, shades_numbers = ?, quantities = ?, formula = ?, notes = ?, result_obtained = ?
     WHERE id = ?`
  ).run(
    sanitizeString(req.body?.serviceType, 80) || String(existing.service_type ?? 'Coloração'),
    sanitizeString(req.body?.date, 20) || String(existing.date),
    req.body?.productsUsed !== undefined ? sanitizeString(req.body.productsUsed, 500) : String(existing.products_used ?? ''),
    req.body?.brands !== undefined ? sanitizeString(req.body.brands, 300) : String(existing.brands ?? ''),
    req.body?.shadesNumbers !== undefined ? sanitizeString(req.body.shadesNumbers, 300) : String(existing.shades_numbers ?? ''),
    req.body?.quantities !== undefined ? sanitizeString(req.body.quantities, 300) : String(existing.quantities ?? ''),
    req.body?.formula !== undefined ? sanitizeString(req.body.formula, 1000) : String(existing.formula ?? ''),
    req.body?.notes !== undefined ? sanitizeString(req.body.notes, 1000) : String(existing.notes ?? ''),
    req.body?.resultObtained !== undefined ? sanitizeString(req.body.resultObtained, 1000) : String(existing.result_obtained ?? ''),
    id
  );
  const row = db.prepare('SELECT * FROM color_formulas WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ colorFormula: mapColorFormula(row) });
});

router.delete('/color-formulas/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM color_formulas WHERE id = ?').run(sanitizeString(req.params.id, 80));
  res.json({ ok: true });
});

// ========================
// PHOTOS & BEFORE/AFTER COMPARISONS
// ========================

const ALLOWED_IMAGE_MIME = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

router.get('/photos', (req: AuthenticatedRequest, res: Response) => {
  const role = sanitizeString(req.query.role, 40);
  const category = sanitizeString(req.query.category, 80);
  let sql = `SELECT ph.*, c.full_name as client_name FROM photos ph LEFT JOIN clients c ON c.id = ph.client_id WHERE 1=1`;
  const params: Array<string | number | null> = [];
  if (role) {
    sql += ' AND ph.photo_role = ?';
    params.push(role);
  }
  if (category) {
    sql += ' AND ph.category = ?';
    params.push(category);
  }
  sql += ' ORDER BY ph.date DESC, ph.created_at DESC LIMIT 200';
  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
  res.json({
    photos: rows.map((r) => ({
      id: String(r.id),
      clientId: r.client_id ? String(r.client_id) : null,
      clientName: r.client_name ? String(r.client_name) : undefined,
      procedureId: r.procedure_id ? String(r.procedure_id) : null,
      category: String(r.category ?? ''),
      photoRole: String(r.photo_role),
      title: String(r.title ?? ''),
      description: String(r.description ?? ''),
      procedureName: String(r.procedure_name ?? ''),
      date: String(r.date),
      url: signPhotoUrl(String(r.id)),
      createdAt: String(r.created_at),
    })),
  });
});

router.post('/photos', (req: AuthenticatedRequest, res: Response) => {
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    res.status(400).json({ error: 'Formato de imagem inválido. Utilize JPG, PNG ou WebP.' });
    return;
  }

  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const ext = ALLOWED_IMAGE_MIME.get(mimeType);
  if (!ext) {
    res.status(400).json({ error: 'Tipo de imagem não suportado.' });
    return;
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 8 * 1024 * 1024) {
    res.status(400).json({ error: 'Imagem excede o limite de 8 MB.' });
    return;
  }

  const id = newId();
  const filename = `${id}${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Caminho de arquivo inválido.' });
    return;
  }

  fs.writeFileSync(targetPath, buffer);

  const clientId = sanitizeString(req.body?.clientId, 80) || null;
  const procedureId = sanitizeString(req.body?.procedureId, 80) || null;
  const category = sanitizeString(req.body?.category, 80);
  const allowedRoles = ['ultimo_corte', 'antes', 'depois', 'procedimento', 'inspiracao'];
  const photoRole = allowedRoles.includes(req.body?.photoRole) ? req.body.photoRole : 'procedimento';
  const title = sanitizeString(req.body?.title, 160);
  const description = sanitizeString(req.body?.description, 1000);
  const procedureName = sanitizeString(req.body?.procedureName, 160);
  const date = sanitizeString(req.body?.date, 20) || getTodayDateStr();

  db.prepare(
    `INSERT INTO photos (id, client_id, procedure_id, category, photo_role, title, description, procedure_name, date, filename, mime_type, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, clientId, procedureId, category, photoRole, title, description, procedureName, date, filename, mimeType, nowIso());

  if (clientId && photoRole === 'ultimo_corte') {
    db.prepare('UPDATE clients SET last_cut_photo_id = ?, updated_at = ? WHERE id = ?').run(id, nowIso(), clientId);
  }

  res.status(201).json({
    photo: {
      id,
      clientId,
      procedureId,
      category,
      photoRole,
      title,
      description,
      procedureName,
      date,
      url: signPhotoUrl(id),
      createdAt: nowIso(),
    },
  });
});

router.delete('/photos/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const row = db.prepare('SELECT filename, client_id FROM photos WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Foto não encontrada.' });
    return;
  }
  const safeFile = path.basename(String(row.filename));
  const full = path.resolve(UPLOADS_DIR, safeFile);
  if (full.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(full)) {
    fs.unlinkSync(full);
  }
  db.prepare('UPDATE clients SET last_cut_photo_id = NULL WHERE last_cut_photo_id = ?').run(id);
  db.prepare('DELETE FROM photos WHERE id = ?').run(id);
  res.json({ ok: true });
});

router.post('/comparisons', (req: AuthenticatedRequest, res: Response) => {
  const clientId = sanitizeString(req.body?.clientId, 80);
  const beforePhotoId = sanitizeString(req.body?.beforePhotoId, 80);
  const afterPhotoId = sanitizeString(req.body?.afterPhotoId, 80);
  const procedureName = sanitizeString(req.body?.procedureName, 160) || 'Transformação';
  const date = sanitizeString(req.body?.date, 20) || getTodayDateStr();
  const notes = sanitizeString(req.body?.notes, 1000);

  if (!clientId || !beforePhotoId || !afterPhotoId || beforePhotoId === afterPhotoId) {
    res.status(400).json({ error: 'Selecione duas fotos distintas (Antes e Depois).' });
    return;
  }

  const id = newId();
  db.prepare(
    `INSERT INTO before_after_comparisons (id, client_id, procedure_name, date, before_photo_id, after_photo_id, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, clientId, procedureName, date, beforePhotoId, afterPhotoId, notes, nowIso());

  res.status(201).json({
    comparison: { id, clientId, procedureName, date, beforePhotoId, afterPhotoId, notes, createdAt: nowIso() },
  });
});

router.delete('/comparisons/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM before_after_comparisons WHERE id = ?').run(sanitizeString(req.params.id, 80));
  res.json({ ok: true });
});

// ========================
// FINANCIAL & PAYMENTS
// ========================

router.get('/financial', (req: AuthenticatedRequest, res: Response) => {
  const from = sanitizeString(req.query.from, 20);
  const to = sanitizeString(req.query.to, 20);
  const category = sanitizeString(req.query.category, 80);
  const type = sanitizeString(req.query.type, 20);

  let sql = `SELECT f.*, c.full_name as client_name
             FROM financial_transactions f
             LEFT JOIN clients c ON c.id = f.client_id
             WHERE 1=1`;
  const params: Array<string | number | null> = [];

  if (from) {
    sql += ' AND f.date >= ?';
    params.push(from);
  }
  if (to) {
    sql += ' AND f.date <= ?';
    params.push(to);
  }
  if (category) {
    sql += ' AND f.category = ?';
    params.push(category);
  }
  if (type === 'entrada' || type === 'saida') {
    sql += ' AND f.type = ?';
    params.push(type);
  }
  sql += ' ORDER BY f.date DESC, f.created_at DESC LIMIT 500';

  const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];

  const today = getTodayDateStr();
  const weekStart = addDaysToDateStr(today, -6);
  const monthPrefix = today.slice(0, 7);
  const yearPrefix = today.slice(0, 4);

  const calcTotals = (whereClause: string, arg: string) => {
    const revRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as total FROM financial_transactions WHERE type = 'entrada' AND status = 'Pago' AND ${whereClause}`
      )
      .get(arg) as Record<string, unknown>;
    const expRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) as total FROM financial_transactions WHERE type = 'saida' AND status = 'Pago' AND ${whereClause}`
      )
      .get(arg) as Record<string, unknown>;
    const faturamento = Number(revRow?.total ?? 0);
    const despesas = Number(expRow?.total ?? 0);
    return {
      faturamento,
      despesas,
      lucroEstimado: faturamento - despesas,
    };
  };

  const pendingRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) as total FROM financial_transactions WHERE type = 'entrada' AND status = 'Pendente'`
    )
    .get() as Record<string, unknown>;

  res.json({
    transactions: rows.map((r) => ({
      id: String(r.id),
      type: String(r.type),
      category: String(r.category),
      description: String(r.description),
      amount: Number(r.amount),
      paymentMethod: String(r.payment_method),
      status: String(r.status),
      clientId: r.client_id ? String(r.client_id) : null,
      clientName: r.client_name ? String(r.client_name) : undefined,
      appointmentId: r.appointment_id ? String(r.appointment_id) : null,
      procedureId: r.procedure_id ? String(r.procedure_id) : null,
      supplierId: r.supplier_id ? String(r.supplier_id) : null,
      date: String(r.date),
      createdAt: String(r.created_at),
    })),
    summary: {
      daily: calcTotals('date = ?', today),
      weekly: calcTotals('date >= ?', weekStart),
      monthly: calcTotals('substr(date, 1, 7) = ?', monthPrefix),
      annual: calcTotals('substr(date, 1, 4) = ?', yearPrefix),
      pendingReceivables: Number(pendingRow?.total ?? 0),
    },
    goals: getSalonSettings().goals,
  });
});

router.post('/financial', (req: AuthenticatedRequest, res: Response) => {
  const type = req.body?.type === 'saida' ? 'saida' : 'entrada';
  const category = sanitizeString(req.body?.category, 80) || (type === 'entrada' ? 'Serviço' : 'Despesa Fixa');
  const description = sanitizeString(req.body?.description, 250);
  const amount = Math.max(0, safeNumber(req.body?.amount, 0));
  const paymentMethod: PaymentMethod = VALID_PAYMENT_METHODS.includes(req.body?.paymentMethod)
    ? req.body.paymentMethod
    : 'Pix';
  const status = req.body?.status === 'Pendente' ? 'Pendente' : 'Pago';
  const clientId = sanitizeString(req.body?.clientId, 80) || null;
  const appointmentId = sanitizeString(req.body?.appointmentId, 80) || null;
  const procedureId = sanitizeString(req.body?.procedureId, 80) || null;
  const supplierId = sanitizeString(req.body?.supplierId, 80) || null;
  const date = sanitizeString(req.body?.date, 20) || getTodayDateStr();

  if (!description || amount <= 0) {
    res.status(400).json({ error: 'Descrição e valor maior que zero são obrigatórios.' });
    return;
  }

  // Prevent duplicate payment for the same appointment or procedure
  if (type === 'entrada' && appointmentId) {
    const dup = db
      .prepare(
        "SELECT id FROM financial_transactions WHERE appointment_id = ? AND type = 'entrada' AND status = 'Pago'"
      )
      .get(appointmentId);
    if (dup) {
      res.status(409).json({ error: 'Já existe um pagamento registrado para este agendamento.' });
      return;
    }
  }
  if (type === 'entrada' && procedureId) {
    const dup = db
      .prepare(
        "SELECT id FROM financial_transactions WHERE procedure_id = ? AND type = 'entrada' AND status = 'Pago'"
      )
      .get(procedureId);
    if (dup) {
      res.status(409).json({ error: 'Já existe um pagamento registrado para este procedimento.' });
      return;
    }
  }

  const id = newId();
  db.prepare(
    `INSERT INTO financial_transactions (id, type, category, description, amount, payment_method, status, client_id, appointment_id, procedure_id, supplier_id, date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    type,
    category,
    description,
    amount,
    paymentMethod,
    status,
    clientId,
    appointmentId,
    procedureId,
    supplierId,
    date,
    nowIso()
  );

  const row = db.prepare('SELECT * FROM financial_transactions WHERE id = ?').get(id) as Record<string, unknown>;
  res.status(201).json({
    transaction: {
      id: String(row.id),
      type: String(row.type),
      category: String(row.category),
      description: String(row.description),
      amount: Number(row.amount),
      paymentMethod: String(row.payment_method),
      status: String(row.status),
      clientId: row.client_id ? String(row.client_id) : null,
      appointmentId: row.appointment_id ? String(row.appointment_id) : null,
      procedureId: row.procedure_id ? String(row.procedure_id) : null,
      supplierId: row.supplier_id ? String(row.supplier_id) : null,
      date: String(row.date),
      createdAt: String(row.created_at),
    },
  });
});

router.patch('/financial/:id/status', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const status = req.body?.status === 'Pendente' ? 'Pendente' : 'Pago';
  const paymentMethod: PaymentMethod | undefined = VALID_PAYMENT_METHODS.includes(req.body?.paymentMethod)
    ? req.body.paymentMethod
    : undefined;
  if (paymentMethod) {
    db.prepare('UPDATE financial_transactions SET status = ?, payment_method = ? WHERE id = ?').run(
      status,
      paymentMethod,
      id
    );
  } else {
    db.prepare('UPDATE financial_transactions SET status = ? WHERE id = ?').run(status, id);
  }
  res.json({ ok: true });
});

router.delete('/financial/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM financial_transactions WHERE id = ?').run(sanitizeString(req.params.id, 80));
  res.json({ ok: true });
});

// ========================
// LOYALTY, QUOTES, REVIEWS, REMINDERS
// ========================

router.get('/loyalty', (_req: AuthenticatedRequest, res: Response) => {
  const rewards = db
    .prepare('SELECT * FROM loyalty_rewards ORDER BY points_required ASC')
    .all() as Record<string, unknown>[];
  const redemptions = db
    .prepare(
      `SELECT lr.*, c.full_name as client_name
       FROM loyalty_redemptions lr
       JOIN clients c ON c.id = lr.client_id
       ORDER BY lr.date DESC, lr.created_at DESC
       LIMIT 100`
    )
    .all() as Record<string, unknown>[];

  res.json({
    rewards: rewards.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      pointsRequired: Number(r.points_required),
      description: String(r.description ?? ''),
      active: Boolean(r.active),
      createdAt: String(r.created_at),
    })),
    redemptions: redemptions.map((r) => ({
      id: String(r.id),
      clientId: String(r.client_id),
      clientName: String(r.client_name ?? ''),
      rewardId: String(r.reward_id),
      rewardTitle: String(r.reward_title),
      pointsSpent: Number(r.points_spent),
      date: String(r.date),
      createdAt: String(r.created_at),
    })),
  });
});

router.post('/loyalty/rewards', (req: AuthenticatedRequest, res: Response) => {
  const title = sanitizeString(req.body?.title, 160);
  const pointsRequired = Math.max(1, Math.round(safeNumber(req.body?.pointsRequired, 100)));
  const description = sanitizeString(req.body?.description, 500);
  if (!title) {
    res.status(400).json({ error: 'Título da recompensa é obrigatório.' });
    return;
  }
  const id = newId();
  db.prepare(
    'INSERT INTO loyalty_rewards (id, title, points_required, description, active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
  ).run(id, title, pointsRequired, description, nowIso());
  res.status(201).json({ reward: { id, title, pointsRequired, description, active: true, createdAt: nowIso() } });
});

router.delete('/loyalty/rewards/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM loyalty_rewards WHERE id = ?').run(sanitizeString(req.params.id, 80));
  res.json({ ok: true });
});

router.post('/loyalty/redeem', (req: AuthenticatedRequest, res: Response) => {
  const clientId = sanitizeString(req.body?.clientId, 80);
  const rewardId = sanitizeString(req.body?.rewardId, 80);
  const client = db.prepare('SELECT id, loyalty_points FROM clients WHERE id = ?').get(clientId) as
    | Record<string, unknown>
    | undefined;
  const reward = db.prepare('SELECT * FROM loyalty_rewards WHERE id = ?').get(rewardId) as
    | Record<string, unknown>
    | undefined;
  if (!client || !reward) {
    res.status(404).json({ error: 'Cliente ou recompensa não encontrada.' });
    return;
  }
  const pts = Number(client.loyalty_points ?? 0);
  const reqPts = Number(reward.points_required ?? 0);
  if (pts < reqPts) {
    res.status(400).json({ error: `Pontos insuficientes (${pts} disponíveis, ${reqPts} necessários).` });
    return;
  }

  db.exec('BEGIN');
  try {
    db.prepare('UPDATE clients SET loyalty_points = loyalty_points - ?, updated_at = ? WHERE id = ?').run(
      reqPts,
      nowIso(),
      clientId
    );
    db.prepare(
      `INSERT INTO loyalty_redemptions (id, client_id, reward_id, reward_title, points_spent, date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(newId(), clientId, rewardId, String(reward.title), reqPts, getTodayDateStr(), nowIso());
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  res.json({ ok: true });
});

router.get('/quotes', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM quotes ORDER BY date DESC, created_at DESC LIMIT 100').all() as Record<string, unknown>[];
  res.json({
    quotes: rows.map((r) => ({
      id: String(r.id),
      clientId: r.client_id ? String(r.client_id) : null,
      clientName: String(r.client_name),
      items: JSON.parse(String(r.items_json || '[]')),
      discount: Number(r.discount ?? 0),
      total: Number(r.total ?? 0),
      notes: String(r.notes ?? ''),
      date: String(r.date),
      createdAt: String(r.created_at),
    })),
  });
});

router.post('/quotes', (req: AuthenticatedRequest, res: Response) => {
  const clientId = sanitizeString(req.body?.clientId, 80) || null;
  const clientName = sanitizeString(req.body?.clientName, 160);
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  const discount = Math.max(0, safeNumber(req.body?.discount, 0));
  const notes = sanitizeString(req.body?.notes, 1000);
  if (!clientName || items.length === 0) {
    res.status(400).json({ error: 'Informe o nome da cliente e ao menos um item no orçamento.' });
    return;
  }
  const subtotal = items.reduce(
    (acc: number, it: { quantity?: number; unitPrice?: number }) =>
      acc + Math.max(0, safeNumber(it.quantity, 1)) * Math.max(0, safeNumber(it.unitPrice, 0)),
    0
  );
  const total = Math.max(0, subtotal - discount);
  const id = newId();
  const date = getTodayDateStr();
  db.prepare(
    `INSERT INTO quotes (id, client_id, client_name, items_json, discount, total, notes, date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, clientId, clientName, JSON.stringify(items), discount, total, notes, date, nowIso());
  res.status(201).json({
    quote: { id, clientId, clientName, items, discount, total, notes, date, createdAt: nowIso() },
  });
});

router.delete('/quotes/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM quotes WHERE id = ?').run(sanitizeString(req.params.id, 80));
  res.json({ ok: true });
});

router.get('/reviews', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db.prepare('SELECT * FROM reviews ORDER BY date DESC, created_at DESC LIMIT 100').all() as Record<string, unknown>[];
  res.json({
    reviews: rows.map((r) => ({
      id: String(r.id),
      clientId: r.client_id ? String(r.client_id) : null,
      clientName: String(r.client_name),
      serviceName: String(r.service_name ?? ''),
      rating: Number(r.rating),
      comment: String(r.comment ?? ''),
      date: String(r.date),
      createdAt: String(r.created_at),
    })),
  });
});

router.post('/reviews', (req: AuthenticatedRequest, res: Response) => {
  const clientId = sanitizeString(req.body?.clientId, 80) || null;
  const clientName = sanitizeString(req.body?.clientName, 160);
  const serviceName = sanitizeString(req.body?.serviceName, 160);
  const rating = Math.min(5, Math.max(1, Math.round(safeNumber(req.body?.rating, 5))));
  const comment = sanitizeString(req.body?.comment, 1000);
  const date = sanitizeString(req.body?.date, 20) || getTodayDateStr();
  if (!clientName) {
    res.status(400).json({ error: 'Informe o nome da cliente.' });
    return;
  }
  const id = newId();
  db.prepare(
    `INSERT INTO reviews (id, client_id, client_name, service_name, rating, comment, date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, clientId, clientName, serviceName, rating, comment, date, nowIso());
  res.status(201).json({
    review: { id, clientId, clientName, serviceName, rating, comment, date, createdAt: nowIso() },
  });
});

router.delete('/reviews/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM reviews WHERE id = ?').run(sanitizeString(req.params.id, 80));
  res.json({ ok: true });
});

router.get('/reminders', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(
      `SELECT r.*, c.full_name as client_name
       FROM reminders r
       LEFT JOIN clients c ON c.id = r.client_id
       ORDER BY r.scheduled_for ASC, r.created_at DESC
       LIMIT 100`
    )
    .all() as Record<string, unknown>[];
  res.json({
    reminders: rows.map((r) => ({
      id: String(r.id),
      appointmentId: r.appointment_id ? String(r.appointment_id) : null,
      clientId: r.client_id ? String(r.client_id) : null,
      clientName: r.client_name ? String(r.client_name) : undefined,
      type: String(r.type),
      scheduledFor: String(r.scheduled_for),
      message: String(r.message),
      status: String(r.status),
      createdAt: String(r.created_at),
    })),
  });
});

router.post('/reminders', (req: AuthenticatedRequest, res: Response) => {
  const appointmentId = sanitizeString(req.body?.appointmentId, 80) || null;
  const clientId = sanitizeString(req.body?.clientId, 80) || null;
  const validTypes = ['atendimento', 'confirmacao', 'reagendamento', 'proximo'];
  const type = validTypes.includes(req.body?.type) ? req.body.type : 'atendimento';
  const scheduledFor = sanitizeString(req.body?.scheduledFor, 40) || getTodayDateStr();
  const message = sanitizeString(req.body?.message, 600);
  if (!message) {
    res.status(400).json({ error: 'Mensagem do lembrete é obrigatória.' });
    return;
  }
  const id = newId();
  db.prepare(
    `INSERT INTO reminders (id, appointment_id, client_id, type, scheduled_for, message, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pendente', ?)`
  ).run(id, appointmentId, clientId, type, scheduledFor, message, nowIso());
  res.status(201).json({ ok: true, id });
});

router.patch('/reminders/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = sanitizeString(req.params.id, 80);
  const status = req.body?.status === 'concluido' ? 'concluido' : req.body?.status === 'dispensado' ? 'dispensado' : 'pendente';
  db.prepare('UPDATE reminders SET status = ? WHERE id = ?').run(status, id);
  res.json({ ok: true });
});

router.delete('/reminders/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM reminders WHERE id = ?').run(sanitizeString(req.params.id, 80));
  res.json({ ok: true });
});

// ========================
// REPORTS & INACTIVE CLIENTS
// ========================

router.get('/reports/clients', (req: AuthenticatedRequest, res: Response) => {
  const inactiveDays = Math.max(1, Math.round(safeNumber(req.query.inactiveDays, 45)));
  const cutoffDate = addDaysToDateStr(getTodayDateStr(), -inactiveDays);

  const clientStatsRows = db
    .prepare(
      `SELECT c.id, c.full_name, c.phone, c.loyalty_points,
              COUNT(DISTINCT p.id) as visit_count,
              MAX(p.date) as last_procedure_date,
              COALESCE(SUM(p.price_charged), 0) as total_procedure_value
       FROM clients c
       LEFT JOIN procedures p ON p.client_id = c.id
       GROUP BY c.id, c.full_name, c.phone, c.loyalty_points
       ORDER BY visit_count DESC, total_procedure_value DESC`
    )
    .all() as Record<string, unknown>[];

  const paidByClientRows = db
    .prepare(
      `SELECT client_id, COALESCE(SUM(amount), 0) as paid_total
       FROM financial_transactions
       WHERE type = 'entrada' AND status = 'Pago' AND client_id IS NOT NULL
       GROUP BY client_id`
    )
    .all() as Record<string, unknown>[];

  const paidMap = new Map<string, number>();
  for (const r of paidByClientRows) {
    paidMap.set(String(r.client_id), Number(r.paid_total));
  }

  const lastServiceByClientRows = db
    .prepare(
      `SELECT p.client_id, p.name, p.date
       FROM procedures p
       INNER JOIN (
         SELECT client_id, MAX(date || created_at) as max_key
         FROM procedures
         GROUP BY client_id
       ) latest ON latest.client_id = p.client_id AND (p.date || p.created_at) = latest.max_key`
    )
    .all() as Record<string, unknown>[];
  const lastServiceMap = new Map<string, string>();
  for (const r of lastServiceByClientRows) {
    lastServiceMap.set(String(r.client_id), String(r.name));
  }

  const frequentClients = clientStatsRows.map((r) => {
    const cid = String(r.id);
    const paid = paidMap.get(cid) ?? Number(r.total_procedure_value ?? 0);
    return {
      clientId: cid,
      fullName: String(r.full_name),
      phone: String(r.phone),
      visitCount: Number(r.visit_count ?? 0),
      lastDate: r.last_procedure_date ? String(r.last_procedure_date) : null,
      lastService: lastServiceMap.get(cid) ?? null,
      totalSpent: paid,
      loyaltyPoints: Number(r.loyalty_points ?? 0),
    };
  });

  const inactiveClients = frequentClients
    .filter((c) => c.lastDate !== null && c.lastDate <= cutoffDate)
    .map((c) => {
      const [y, m, d] = (c.lastDate as string).split('-').map(Number);
      const daysSince = Math.floor((Date.now() - new Date(y, m - 1, d).getTime()) / (1000 * 60 * 60 * 24));
      return { ...c, daysSince };
    })
    .sort((a, b) => b.daysSince - a.daysSince);

  const servicesByClientRows = db
    .prepare(
      `SELECT c.full_name as client_name, p.name as service_name, COUNT(*) as count
       FROM procedures p
       JOIN clients c ON c.id = p.client_id
       GROUP BY p.client_id, c.full_name, p.name
       ORDER BY count DESC
       LIMIT 30`
    )
    .all() as Record<string, unknown>[];

  const topProductsRows = db
    .prepare(
      `SELECT p.id, p.name, p.brand, p.unit, COALESCE(SUM(m.quantity), 0) as total_used
       FROM stock_movements m
       JOIN products p ON p.id = m.product_id
       WHERE m.type IN ('saida', 'procedimento')
       GROUP BY p.id, p.name, p.brand, p.unit
       ORDER BY total_used DESC
       LIMIT 10`
    )
    .all() as Record<string, unknown>[];

  res.json({
    frequentClients,
    inactiveClients,
    inactiveDays,
    servicesByClient: servicesByClientRows.map((r) => ({
      clientName: String(r.client_name),
      serviceName: String(r.service_name),
      count: Number(r.count),
    })),
    mostUsedProducts: topProductsRows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      brand: String(r.brand ?? ''),
      unit: String(r.unit),
      totalUsed: Number(r.total_used),
    })),
  });
});

// ========================
// NOTIFICATIONS & GLOBAL SEARCH
// ========================

router.get('/notifications', (_req: AuthenticatedRequest, res: Response) => {
  const settings = getSalonSettings();
  const prefs = settings.notifications;
  const today = getTodayDateStr();
  const tomorrow = addDaysToDateStr(today, 1);
  const notifications: Array<{
    id: string;
    category: string;
    title: string;
    detail: string;
    targetView: string;
    severity: 'info' | 'warning' | 'success';
  }> = [];

  if (prefs.upcomingAppointments || prefs.nearTimes) {
    const upcoming = db
      .prepare(
        `SELECT a.id, a.date, a.start_time, a.service_name, c.full_name
         FROM appointments a
         JOIN clients c ON c.id = a.client_id
         WHERE a.date IN (?, ?) AND a.status IN ('Confirmado', 'Aguardando confirmação')
         ORDER BY a.date ASC, a.start_time ASC
         LIMIT 5`
      )
      .all(today, tomorrow) as Record<string, unknown>[];
    for (const u of upcoming) {
      notifications.push({
        id: `appt-${String(u.id)}`,
        category: 'appointment',
        title: `${String(u.date) === today ? 'Hoje' : 'Amanhã'} às ${String(u.start_time)}`,
        detail: `${String(u.full_name)} · ${String(u.service_name)}`,
        targetView: 'agenda',
        severity: 'info',
      });
    }
  }

  if (prefs.lowStock) {
    const low = db
      .prepare('SELECT id, name, quantity, unit FROM products WHERE quantity <= min_quantity LIMIT 5')
      .all() as Record<string, unknown>[];
    for (const p of low) {
      notifications.push({
        id: `stock-${String(p.id)}`,
        category: 'stock',
        title: `Estoque baixo: ${String(p.name)}`,
        detail: `Restam ${Number(p.quantity)} ${String(p.unit)}`,
        targetView: 'inventory',
        severity: 'warning',
      });
    }
  }

  if (prefs.pendingPayments) {
    const pending = db
      .prepare(
        `SELECT f.id, f.description, f.amount, c.full_name
         FROM financial_transactions f
         LEFT JOIN clients c ON c.id = f.client_id
         WHERE f.type = 'entrada' AND f.status = 'Pendente'
         LIMIT 5`
      )
      .all() as Record<string, unknown>[];
    for (const pay of pending) {
      notifications.push({
        id: `pay-${String(pay.id)}`,
        category: 'payment',
        title: `Pagamento pendente`,
        detail: `${pay.full_name ? String(pay.full_name) + ' · ' : ''}${String(pay.description)} (R$ ${Number(pay.amount).toFixed(2)})`,
        targetView: 'financial',
        severity: 'warning',
      });
    }
  }

  if (prefs.goalsReached && settings.goals.daily > 0) {
    const revRow = db
      .prepare(
        "SELECT COALESCE(SUM(amount), 0) as total FROM financial_transactions WHERE type = 'entrada' AND status = 'Pago' AND date = ?"
      )
      .get(today) as Record<string, unknown>;
    const rev = Number(revRow?.total ?? 0);
    if (rev >= settings.goals.daily) {
      notifications.push({
        id: `goal-daily-${today}`,
        category: 'goal',
        title: 'Meta diária atingida',
        detail: `Faturamento de hoje chegou a R$ ${rev.toFixed(2)}`,
        targetView: 'financial',
        severity: 'success',
      });
    }
  }

  res.json({ notifications });
});

router.get('/search', (req: AuthenticatedRequest, res: Response) => {
  const q = sanitizeString(req.query.q, 100);
  if (!q) {
    res.json({ clients: [], services: [], products: [], appointments: [], financial: [] });
    return;
  }
  const like = `%${q}%`;

  const clients = db
    .prepare('SELECT id, full_name, phone FROM clients WHERE full_name LIKE ? OR phone LIKE ? LIMIT 6')
    .all(like, like);
  const services = db
    .prepare('SELECT id, name, price, duration_minutes FROM services WHERE name LIKE ? OR description LIKE ? LIMIT 6')
    .all(like, like);
  const products = db
    .prepare('SELECT id, name, brand, quantity, unit FROM products WHERE name LIKE ? OR brand LIKE ? LIMIT 6')
    .all(like, like);
  const appointments = db
    .prepare(
      `SELECT a.id, a.date, a.start_time, a.service_name, c.full_name as client_name
       FROM appointments a JOIN clients c ON c.id = a.client_id
       WHERE c.full_name LIKE ? OR a.service_name LIKE ?
       ORDER BY a.date DESC LIMIT 6`
    )
    .all(like, like);
  const financial = db
    .prepare(
      `SELECT id, description, category, amount, date, type
       FROM financial_transactions
       WHERE description LIKE ? OR category LIKE ?
       ORDER BY date DESC LIMIT 6`
    )
    .all(like, like);

  res.json({ clients, services, products, appointments, financial });
});

// ========================
// BACKUP & EXPORT / RESTORE
// ========================

router.get('/backup/export', requireOwner, (_req: AuthenticatedRequest, res: Response) => {
  const payload = {
    app: 'CAPELLI',
    version: 1,
    exportedAt: nowIso(),
    settings: getSalonSettings(),
    clients: db.prepare('SELECT * FROM clients').all(),
    services: db.prepare('SELECT * FROM services').all(),
    suppliers: db.prepare('SELECT * FROM suppliers').all(),
    products: db.prepare('SELECT * FROM products').all(),
    stock_movements: db.prepare('SELECT * FROM stock_movements').all(),
    appointments: db.prepare('SELECT * FROM appointments').all(),
    procedures: db.prepare('SELECT * FROM procedures').all(),
    color_formulas: db.prepare('SELECT * FROM color_formulas').all(),
    financial_transactions: db.prepare('SELECT * FROM financial_transactions').all(),
    loyalty_rewards: db.prepare('SELECT * FROM loyalty_rewards').all(),
    loyalty_redemptions: db.prepare('SELECT * FROM loyalty_redemptions').all(),
    quotes: db.prepare('SELECT * FROM quotes').all(),
    reviews: db.prepare('SELECT * FROM reviews').all(),
    reminders: db.prepare('SELECT * FROM reminders').all(),
    ai_memories: db.prepare('SELECT * FROM ai_memories').all(),
  };
  res.json(payload);
});

router.post('/backup/restore', requireOwner, (req: AuthenticatedRequest, res: Response) => {
  const data = req.body;
  if (!data || data.app !== 'CAPELLI' || !Array.isArray(data.clients)) {
    res.status(400).json({ error: 'Arquivo de backup CAPELLI inválido.' });
    return;
  }

  db.exec('BEGIN');
  try {
    const upsertClient = db.prepare(
      `INSERT OR REPLACE INTO clients (id, full_name, phone, preferences, hair_type, usual_services_json, notes, birthday, loyalty_points, last_cut_photo_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of data.clients) {
      upsertClient.run(
        String(c.id),
        String(c.full_name),
        String(c.phone),
        String(c.preferences ?? ''),
        String(c.hair_type ?? ''),
        String(c.usual_services_json ?? '[]'),
        String(c.notes ?? ''),
        c.birthday ? String(c.birthday) : null,
        Number(c.loyalty_points ?? 0),
        c.last_cut_photo_id ? String(c.last_cut_photo_id) : null,
        String(c.created_at ?? nowIso()),
        String(c.updated_at ?? nowIso())
      );
    }

    if (Array.isArray(data.services)) {
      const stmt = db.prepare(
        `INSERT OR REPLACE INTO services (id, name, description, price, duration_minutes, default_products_json, extra_cost, notes, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of data.services) {
        stmt.run(
          String(s.id),
          String(s.name),
          String(s.description ?? ''),
          Number(s.price ?? 0),
          Number(s.duration_minutes ?? 60),
          String(s.default_products_json ?? '[]'),
          Number(s.extra_cost ?? 0),
          String(s.notes ?? ''),
          Number(s.active ?? 1),
          String(s.created_at ?? nowIso())
        );
      }
    }

    if (Array.isArray(data.suppliers)) {
      const stmt = db.prepare(
        `INSERT OR REPLACE INTO suppliers (id, name, contact, products_supplied, recorded_prices, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of data.suppliers) {
        stmt.run(
          String(s.id),
          String(s.name),
          String(s.contact ?? ''),
          String(s.products_supplied ?? ''),
          String(s.recorded_prices ?? ''),
          String(s.notes ?? ''),
          String(s.created_at ?? nowIso())
        );
      }
    }

    if (Array.isArray(data.products)) {
      const stmt = db.prepare(
        `INSERT OR REPLACE INTO products (id, name, brand, category, quantity, unit, min_quantity, purchase_price, unit_cost, supplier_id, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of data.products) {
        stmt.run(
          String(p.id),
          String(p.name),
          String(p.brand ?? ''),
          String(p.category ?? ''),
          Number(p.quantity ?? 0),
          String(p.unit ?? 'un'),
          Number(p.min_quantity ?? 2),
          Number(p.purchase_price ?? 0),
          Number(p.unit_cost ?? 0),
          p.supplier_id ? String(p.supplier_id) : null,
          String(p.notes ?? ''),
          String(p.created_at ?? nowIso()),
          String(p.updated_at ?? nowIso())
        );
      }
    }

    if (Array.isArray(data.appointments)) {
      const stmt = db.prepare(
        `INSERT OR REPLACE INTO appointments (id, client_id, service_id, service_name, date, start_time, end_time, duration_minutes, status, notes, reminder_sent, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const a of data.appointments) {
        stmt.run(
          String(a.id),
          String(a.client_id),
          a.service_id ? String(a.service_id) : null,
          String(a.service_name),
          String(a.date),
          String(a.start_time),
          String(a.end_time),
          Number(a.duration_minutes ?? 60),
          String(a.status ?? 'Confirmado'),
          String(a.notes ?? ''),
          Number(a.reminder_sent ?? 0),
          String(a.created_at ?? nowIso()),
          String(a.updated_at ?? nowIso())
        );
      }
    }

    if (Array.isArray(data.procedures)) {
      const stmt = db.prepare(
        `INSERT OR REPLACE INTO procedures (id, client_id, appointment_id, name, date, products_used_json, price_charged, estimated_product_cost, technical_notes, stock_deducted, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const p of data.procedures) {
        stmt.run(
          String(p.id),
          String(p.client_id),
          p.appointment_id ? String(p.appointment_id) : null,
          String(p.name),
          String(p.date),
          String(p.products_used_json ?? '[]'),
          Number(p.price_charged ?? 0),
          Number(p.estimated_product_cost ?? 0),
          String(p.technical_notes ?? ''),
          Number(p.stock_deducted ?? 0),
          String(p.created_at ?? nowIso())
        );
      }
    }

    if (Array.isArray(data.financial_transactions)) {
      const stmt = db.prepare(
        `INSERT OR REPLACE INTO financial_transactions (id, type, category, description, amount, payment_method, status, client_id, appointment_id, procedure_id, supplier_id, date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const f of data.financial_transactions) {
        stmt.run(
          String(f.id),
          String(f.type),
          String(f.category),
          String(f.description),
          Number(f.amount ?? 0),
          String(f.payment_method ?? 'Pix'),
          String(f.status ?? 'Pago'),
          f.client_id ? String(f.client_id) : null,
          f.appointment_id ? String(f.appointment_id) : null,
          f.procedure_id ? String(f.procedure_id) : null,
          f.supplier_id ? String(f.supplier_id) : null,
          String(f.date),
          String(f.created_at ?? nowIso())
        );
      }
    }

    if (Array.isArray(data.ai_memories)) {
      const memStmt = db.prepare(
        `INSERT OR REPLACE INTO ai_memories (id, fact_key, fact_text, category, source_conversation_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const m of data.ai_memories) {
        memStmt.run(
          String(m.id),
          String(m.fact_key),
          String(m.fact_text),
          String(m.category ?? 'geral'),
          m.source_conversation_id ? String(m.source_conversation_id) : null,
          String(m.created_at ?? nowIso()),
          String(m.updated_at ?? nowIso())
        );
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    res.status(400).json({ error: err instanceof Error ? err.message : 'Falha ao restaurar backup.' });
    return;
  }

  res.json({ ok: true });
});

// ========================
// AGENDA INTELIGENTE AI
// ========================

router.get('/ai/agenda/messages', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM agenda_ai_messages ORDER BY created_at ASC LIMIT 100')
    .all() as Record<string, unknown>[];
  res.json({
    messages: rows.map((r) => ({
      id: String(r.id),
      role: String(r.role),
      content: String(r.content),
      proposedAction: r.proposed_action_json ? JSON.parse(String(r.proposed_action_json)) : null,
      actionConfirmed: Boolean(r.action_confirmed),
      createdAt: String(r.created_at),
    })),
  });
});

router.delete('/ai/agenda/messages', (_req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM agenda_ai_messages').run();
  res.json({ ok: true });
});

router.post('/ai/agenda/chat', async (req: AuthenticatedRequest, res: Response) => {
  const message = sanitizeString(req.body?.message, 2000);
  if (!message) {
    res.status(400).json({ error: 'Digite uma pergunta ou solicitação para a Agenda Inteligente.' });
    return;
  }

  const historyRows = db
    .prepare('SELECT role, content FROM agenda_ai_messages ORDER BY created_at ASC LIMIT 20')
    .all() as Record<string, unknown>[];
  const history = historyRows.map((r) => ({
    role: (r.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
    content: String(r.content),
  }));

  try {
    const memoryPromise = extractAndPersistMemories(message, 'agenda');
    const result = await runAgendaInteligente(message, history);
    await Promise.race([memoryPromise, new Promise((r) => setTimeout(r, 800))]);
    const userMsgId = newId();
    const aiMsgId = newId();
    const ts1 = nowIso();
    const ts2 = new Date(Date.now() + 5).toISOString();

    db.prepare(
      'INSERT INTO agenda_ai_messages (id, role, content, proposed_action_json, action_confirmed, created_at) VALUES (?, ?, ?, NULL, 0, ?)'
    ).run(userMsgId, 'user', message, ts1);

    db.prepare(
      'INSERT INTO agenda_ai_messages (id, role, content, proposed_action_json, action_confirmed, created_at) VALUES (?, ?, ?, ?, 0, ?)'
    ).run(
      aiMsgId,
      'assistant',
      result.reply,
      result.proposedAction ? JSON.stringify(result.proposedAction) : null,
      ts2
    );

    res.json({
      userMessage: { id: userMsgId, role: 'user', content: message, createdAt: ts1 },
      assistantMessage: {
        id: aiMsgId,
        role: 'assistant',
        content: result.reply,
        proposedAction: result.proposedAction,
        actionConfirmed: false,
        createdAt: ts2,
      },
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao consultar a Agenda Inteligente.',
    });
  }
});

router.post('/ai/agenda/confirm/:messageId', (req: AuthenticatedRequest, res: Response) => {
  const messageId = sanitizeString(req.params.messageId, 80);
  const msgRow = db
    .prepare('SELECT * FROM agenda_ai_messages WHERE id = ?')
    .get(messageId) as Record<string, unknown> | undefined;

  if (!msgRow || !msgRow.proposed_action_json) {
    res.status(404).json({ error: 'Proposta de alteração não encontrada.' });
    return;
  }
  if (Boolean(msgRow.action_confirmed)) {
    res.status(409).json({ error: 'Esta alteração já foi confirmada anteriormente.' });
    return;
  }

  const action = JSON.parse(String(msgRow.proposed_action_json)) as AgendaProposedAction;
  const ts = nowIso();

  if (action.action === 'create') {
    const clientId = action.clientId || '';
    const date = action.date || '';
    const startTime = action.startTime || '';
    const duration = action.durationMinutes || 60;
    const serviceName = action.serviceName || 'Atendimento';

    const clientExists = db.prepare('SELECT id FROM clients WHERE id = ?').get(clientId);
    if (!clientExists) {
      res.status(400).json({ error: 'Cliente da proposta não foi encontrada no cadastro.' });
      return;
    }

    const check = validateAppointmentSlot(date, startTime, duration);
    if (!check.ok) {
      res.status(409).json({ error: check.reason });
      return;
    }

    db.prepare(
      `INSERT INTO appointments (id, client_id, service_id, service_name, date, start_time, end_time, duration_minutes, status, notes, reminder_sent, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Confirmado', ?, 0, ?, ?)`
    ).run(
      newId(),
      clientId,
      action.serviceId || null,
      serviceName,
      date,
      startTime,
      check.endTime,
      duration,
      action.notes || 'Agendado via Agenda Inteligente',
      ts,
      ts
    );
  } else if (action.action === 'reschedule' && action.appointmentId) {
    const existing = db.prepare('SELECT * FROM appointments WHERE id = ?').get(action.appointmentId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Agendamento original não encontrado.' });
      return;
    }
    const newDate = action.date || String(existing.date);
    const newStart = action.startTime || String(existing.start_time);
    const duration = action.durationMinutes || Number(existing.duration_minutes);
    const check = validateAppointmentSlot(newDate, newStart, duration, action.appointmentId);
    if (!check.ok) {
      res.status(409).json({ error: check.reason });
      return;
    }
    db.prepare(
      `UPDATE appointments SET date = ?, start_time = ?, end_time = ?, duration_minutes = ?, updated_at = ? WHERE id = ?`
    ).run(newDate, newStart, check.endTime, duration, ts, action.appointmentId);
  } else if (action.action === 'cancel' && action.appointmentId) {
    db.prepare("UPDATE appointments SET status = 'Cancelado', updated_at = ? WHERE id = ?").run(
      ts,
      action.appointmentId
    );
  } else if (action.action === 'update_status' && action.appointmentId && action.status) {
    db.prepare('UPDATE appointments SET status = ?, updated_at = ? WHERE id = ?').run(
      action.status,
      ts,
      action.appointmentId
    );
  } else {
    res.status(400).json({ error: 'Ação proposta incompleta para execução.' });
    return;
  }

  db.prepare('UPDATE agenda_ai_messages SET action_confirmed = 1 WHERE id = ?').run(messageId);
  res.json({ ok: true });
});

// ========================
// EVO AI (INDEPENDENT GENERAL ASSISTANT)
// ========================

router.get('/ai/evo/conversations', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM evo_conversations ORDER BY updated_at DESC LIMIT 50')
    .all() as Record<string, unknown>[];
  res.json({
    conversations: rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      updatedAt: String(r.updated_at),
      createdAt: String(r.created_at),
    })),
  });
});

router.post('/ai/evo/conversations', (req: AuthenticatedRequest, res: Response) => {
  const title = sanitizeString(req.body?.title, 120) || 'Nova conversa';
  const id = newId();
  const ts = nowIso();
  db.prepare('INSERT INTO evo_conversations (id, title, updated_at, created_at) VALUES (?, ?, ?, ?)').run(
    id,
    title,
    ts,
    ts
  );
  res.status(201).json({ conversation: { id, title, updatedAt: ts, createdAt: ts } });
});

router.delete('/ai/evo/conversations/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM evo_conversations WHERE id = ?').run(sanitizeString(req.params.id, 80));
  res.json({ ok: true });
});

router.get('/ai/memories', (_req: AuthenticatedRequest, res: Response) => {
  res.json({ memories: getAiMemories(200) });
});

router.delete('/ai/memories/:id', (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM ai_memories WHERE id = ?').run(sanitizeString(req.params.id, 80));
  res.json({ ok: true });
});

router.delete('/ai/memories', (_req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM ai_memories').run();
  res.json({ ok: true });
});

router.get('/ai/evo/conversations/:id/messages', (req: AuthenticatedRequest, res: Response) => {
  const convId = sanitizeString(req.params.id, 80);
  const rows = db
    .prepare('SELECT * FROM evo_messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(convId) as Record<string, unknown>[];
  res.json({
    messages: rows.map((r) => ({
      id: String(r.id),
      conversationId: String(r.conversation_id),
      role: String(r.role),
      content: String(r.content),
      createdAt: String(r.created_at),
    })),
  });
});

router.post('/ai/evo/conversations/:id/messages', async (req: AuthenticatedRequest, res: Response) => {
  let convId = sanitizeString(req.params.id, 80);
  const message = sanitizeString(req.body?.message, 4000);
  const rawDepth = req.body?.thinkingLevel;
  const thinkingLevel: ThinkingDepth =
    rawDepth === 'high' || rawDepth === 'medium' || rawDepth === 'low' ? rawDepth : 'low';

  if (!message) {
    res.status(400).json({ error: 'Digite uma mensagem para a EVO AI.' });
    return;
  }

  let conv = db.prepare('SELECT * FROM evo_conversations WHERE id = ?').get(convId) as
    | Record<string, unknown>
    | undefined;
  const ts0 = nowIso();
  if (!conv) {
    convId = newId();
    const autoTitle = message.length > 42 ? `${message.slice(0, 42)}...` : message;
    db.prepare('INSERT INTO evo_conversations (id, title, updated_at, created_at) VALUES (?, ?, ?, ?)').run(
      convId,
      autoTitle,
      ts0,
      ts0
    );
    conv = db.prepare('SELECT * FROM evo_conversations WHERE id = ?').get(convId) as Record<string, unknown>;
  }

  const historyRows = db
    .prepare('SELECT role, content FROM evo_messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(convId) as Record<string, unknown>[];

  const history = historyRows.map((r) => ({
    role: (r.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
    content: String(r.content),
  }));

  try {
    const memoryPromise = extractAndPersistMemories(message, convId);
    const reply = await runEvoAi(message, history, thinkingLevel);
    await Promise.race([memoryPromise, new Promise((r) => setTimeout(r, 900))]);
    const userMsgId = newId();
    const aiMsgId = newId();
    const ts1 = nowIso();
    const ts2 = new Date(Date.now() + 5).toISOString();

    db.prepare('INSERT INTO evo_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)').run(
      userMsgId,
      convId,
      'user',
      message,
      ts1
    );
    db.prepare('INSERT INTO evo_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)').run(
      aiMsgId,
      convId,
      'assistant',
      reply,
      ts2
    );

    const updatedTitle =
      historyRows.length === 0 && String(conv.title) === 'Nova conversa'
        ? message.length > 42
          ? `${message.slice(0, 42)}...`
          : message
        : String(conv.title);

    db.prepare('UPDATE evo_conversations SET title = ?, updated_at = ? WHERE id = ?').run(
      updatedTitle,
      ts2,
      convId
    );

    res.json({
      conversation: {
        id: convId,
        title: updatedTitle,
        updatedAt: ts2,
        createdAt: String(conv.created_at),
      },
      userMessage: { id: userMsgId, conversationId: convId, role: 'user', content: message, createdAt: ts1 },
      assistantMessage: { id: aiMsgId, conversationId: convId, role: 'assistant', content: reply, createdAt: ts2 },
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Erro ao conversar com a EVO AI.',
    });
  }
});

router.post('/ai/evo/conversations/:id/stream', async (req: AuthenticatedRequest, res: Response) => {
  let convId = sanitizeString(req.params.id, 80);
  const message = sanitizeString(req.body?.message, 4000);
  const rawDepth = req.body?.thinkingLevel;
  const thinkingLevel: ThinkingDepth =
    rawDepth === 'high' || rawDepth === 'medium' || rawDepth === 'low' ? rawDepth : 'low';

  if (!message) {
    res.status(400).json({ error: 'Digite uma mensagem para a EVO AI.' });
    return;
  }

  let conv = db.prepare('SELECT * FROM evo_conversations WHERE id = ?').get(convId) as
    | Record<string, unknown>
    | undefined;
  const ts0 = nowIso();
  if (!conv) {
    convId = newId();
    const autoTitle = message.length > 42 ? `${message.slice(0, 42)}...` : message;
    db.prepare('INSERT INTO evo_conversations (id, title, updated_at, created_at) VALUES (?, ?, ?, ?)').run(
      convId,
      autoTitle,
      ts0,
      ts0
    );
    conv = db.prepare('SELECT * FROM evo_conversations WHERE id = ?').get(convId) as Record<string, unknown>;
  }

  const historyRows = db
    .prepare('SELECT role, content FROM evo_messages WHERE conversation_id = ? ORDER BY created_at ASC')
    .all(convId) as Record<string, unknown>[];

  const history = historyRows.map((r) => ({
    role: (r.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
    content: String(r.content),
  }));

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const sendEvent = (payload: Record<string, unknown>) => {
    if (!clientClosed && !res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  sendEvent({ type: 'start', conversationId: convId });

  try {
    const memoryPromise = extractAndPersistMemories(message, convId);
    const reply = await runEvoAiStream(
      message,
      history,
      (deltaText) => {
        sendEvent({ type: 'delta', text: deltaText });
      },
      thinkingLevel
    );

    const memoryChanges = await Promise.race([
      memoryPromise,
      new Promise<number>((r) => setTimeout(() => r(0), 1000)),
    ]);

    const userMsgId = newId();
    const aiMsgId = newId();
    const ts1 = nowIso();
    const ts2 = new Date(Date.now() + 5).toISOString();

    db.prepare('INSERT INTO evo_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)').run(
      userMsgId,
      convId,
      'user',
      message,
      ts1
    );
    db.prepare('INSERT INTO evo_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)').run(
      aiMsgId,
      convId,
      'assistant',
      reply,
      ts2
    );

    const updatedTitle =
      historyRows.length === 0 && String(conv.title) === 'Nova conversa'
        ? message.length > 42
          ? `${message.slice(0, 42)}...`
          : message
        : String(conv.title);

    db.prepare('UPDATE evo_conversations SET title = ?, updated_at = ? WHERE id = ?').run(
      updatedTitle,
      ts2,
      convId
    );

    sendEvent({
      type: 'done',
      memoryChanged: memoryChanges,
      conversation: {
        id: convId,
        title: updatedTitle,
        updatedAt: ts2,
        createdAt: String(conv.created_at),
      },
      userMessage: { id: userMsgId, conversationId: convId, role: 'user', content: message, createdAt: ts1 },
      assistantMessage: { id: aiMsgId, conversationId: convId, role: 'assistant', content: reply, createdAt: ts2 },
    });
  } catch (err) {
    sendEvent({
      type: 'error',
      error: err instanceof Error ? err.message : 'Erro ao conversar com a EVO AI.',
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

export default router;
