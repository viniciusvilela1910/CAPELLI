import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import type { BusinessHours, NotificationPrefs, SalonGoals, SalonSettings } from '../src/types.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'capelli.sqlite');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS auth_users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK(role IN ('owner', 'staff')),
    password_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES auth_users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS salon_settings (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    salon_name TEXT NOT NULL,
    slogan TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    business_hours_json TEXT NOT NULL,
    stock_low_threshold INTEGER NOT NULL DEFAULT 3,
    loyalty_enabled INTEGER NOT NULL DEFAULT 1,
    loyalty_points_per_real REAL NOT NULL DEFAULT 1,
    goals_json TEXT NOT NULL,
    notifications_json TEXT NOT NULL,
    evo_ai_tone TEXT NOT NULL,
    theme TEXT NOT NULL DEFAULT 'light',
    lgpd_notice_enabled INTEGER NOT NULL DEFAULT 1,
    show_revenue_on_dashboard INTEGER NOT NULL DEFAULT 1,
    admin_pin_hash TEXT NOT NULL DEFAULT '',
    admin_pin_salt TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    preferences TEXT NOT NULL DEFAULT '',
    hair_type TEXT NOT NULL DEFAULT '',
    usual_services_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    birthday TEXT,
    loyalty_points INTEGER NOT NULL DEFAULT 0,
    last_cut_photo_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS services (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    price REAL NOT NULL DEFAULT 0,
    duration_minutes INTEGER NOT NULL DEFAULT 60,
    default_products_json TEXT NOT NULL DEFAULT '[]',
    extra_cost REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    contact TEXT NOT NULL DEFAULT '',
    products_supplied TEXT NOT NULL DEFAULT '',
    recorded_prices TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    quantity REAL NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'un',
    min_quantity REAL NOT NULL DEFAULT 2,
    purchase_price REAL NOT NULL DEFAULT 0,
    unit_cost REAL NOT NULL DEFAULT 0,
    supplier_id TEXT,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS stock_movements (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('entrada', 'saida', 'procedimento')),
    quantity REAL NOT NULL,
    unit_cost REAL NOT NULL DEFAULT 0,
    procedure_id TEXT,
    supplier_id TEXT,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS appointments (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    service_id TEXT,
    service_name TEXT NOT NULL,
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('Confirmado', 'Aguardando confirmação', 'Concluído', 'Cancelado', 'Não compareceu')),
    notes TEXT NOT NULL DEFAULT '',
    reminder_sent INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
    FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS procedures (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    appointment_id TEXT,
    name TEXT NOT NULL,
    date TEXT NOT NULL,
    products_used_json TEXT NOT NULL DEFAULT '[]',
    price_charged REAL NOT NULL DEFAULT 0,
    estimated_product_cost REAL NOT NULL DEFAULT 0,
    technical_notes TEXT NOT NULL DEFAULT '',
    stock_deducted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
    FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS color_formulas (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    procedure_id TEXT,
    service_type TEXT NOT NULL DEFAULT 'Coloração',
    date TEXT NOT NULL,
    products_used TEXT NOT NULL DEFAULT '',
    brands TEXT NOT NULL DEFAULT '',
    shades_numbers TEXT NOT NULL DEFAULT '',
    quantities TEXT NOT NULL DEFAULT '',
    formula TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    result_obtained TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
    FOREIGN KEY (procedure_id) REFERENCES procedures(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS photos (
    id TEXT PRIMARY KEY,
    client_id TEXT,
    procedure_id TEXT,
    category TEXT NOT NULL DEFAULT '',
    photo_role TEXT NOT NULL CHECK(photo_role IN ('ultimo_corte', 'antes', 'depois', 'procedimento', 'inspiracao')),
    title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    procedure_name TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
    FOREIGN KEY (procedure_id) REFERENCES procedures(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS before_after_comparisons (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    procedure_name TEXT NOT NULL,
    date TEXT NOT NULL,
    before_photo_id TEXT NOT NULL,
    after_photo_id TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
    FOREIGN KEY (before_photo_id) REFERENCES photos(id) ON DELETE CASCADE,
    FOREIGN KEY (after_photo_id) REFERENCES photos(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS financial_transactions (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK(type IN ('entrada', 'saida')),
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    payment_method TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('Pago', 'Pendente')),
    client_id TEXT,
    appointment_id TEXT,
    procedure_id TEXT,
    supplier_id TEXT,
    date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL,
    FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE SET NULL,
    FOREIGN KEY (procedure_id) REFERENCES procedures(id) ON DELETE SET NULL,
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS loyalty_rewards (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    points_required INTEGER NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS loyalty_redemptions (
    id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL,
    reward_id TEXT NOT NULL,
    reward_title TEXT NOT NULL,
    points_spent INTEGER NOT NULL,
    date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS quotes (
    id TEXT PRIMARY KEY,
    client_id TEXT,
    client_name TEXT NOT NULL,
    items_json TEXT NOT NULL DEFAULT '[]',
    discount REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id TEXT PRIMARY KEY,
    client_id TEXT,
    client_name TEXT NOT NULL,
    service_name TEXT NOT NULL DEFAULT '',
    rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
    comment TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id TEXT PRIMARY KEY,
    appointment_id TEXT,
    client_id TEXT,
    type TEXT NOT NULL CHECK(type IN ('atendimento', 'confirmacao', 'reagendamento', 'proximo')),
    scheduled_for TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pendente', 'dispensado', 'concluido')),
    created_at TEXT NOT NULL,
    FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS evo_conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS evo_messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (conversation_id) REFERENCES evo_conversations(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS agenda_ai_messages (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    proposed_action_json TEXT,
    action_confirmed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_memories (
    id TEXT PRIMARY KEY,
    fact_key TEXT NOT NULL UNIQUE,
    fact_text TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'geral',
    source_conversation_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(date);
  CREATE INDEX IF NOT EXISTS idx_appointments_client ON appointments(client_id);
  CREATE INDEX IF NOT EXISTS idx_procedures_client ON procedures(client_id);
  CREATE INDEX IF NOT EXISTS idx_financial_date ON financial_transactions(date);
  CREATE INDEX IF NOT EXISTS idx_financial_client ON financial_transactions(client_id);
  CREATE INDEX IF NOT EXISTS idx_ai_memories_updated ON ai_memories(updated_at);
`);

// Safe column migration for existing SQLite databases
const clientCols = db.prepare('PRAGMA table_info(clients)').all() as Array<Record<string, unknown>>;
if (!clientCols.some((col) => String(col.name) === 'usual_services_json')) {
  db.exec("ALTER TABLE clients ADD COLUMN usual_services_json TEXT NOT NULL DEFAULT '[]';");
}

const settingsCols = db.prepare('PRAGMA table_info(salon_settings)').all() as Array<Record<string, unknown>>;
if (!settingsCols.some((col) => String(col.name) === 'show_revenue_on_dashboard')) {
  db.exec('ALTER TABLE salon_settings ADD COLUMN show_revenue_on_dashboard INTEGER NOT NULL DEFAULT 1;');
}
if (!settingsCols.some((col) => String(col.name) === 'admin_pin_hash')) {
  db.exec("ALTER TABLE salon_settings ADD COLUMN admin_pin_hash TEXT NOT NULL DEFAULT '';");
}
if (!settingsCols.some((col) => String(col.name) === 'admin_pin_salt')) {
  db.exec("ALTER TABLE salon_settings ADD COLUMN admin_pin_salt TEXT NOT NULL DEFAULT '';");
}

const colorCols = db.prepare('PRAGMA table_info(color_formulas)').all() as Array<Record<string, unknown>>;
if (!colorCols.some((col) => String(col.name) === 'service_type')) {
  db.exec("ALTER TABLE color_formulas ADD COLUMN service_type TEXT NOT NULL DEFAULT 'Coloração';");
}

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  0: { open: false, start: '09:00', end: '18:00', breakStart: '12:00', breakEnd: '13:00' },
  1: { open: false, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
  2: { open: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
  3: { open: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
  4: { open: true, start: '09:00', end: '19:00', breakStart: '12:00', breakEnd: '13:00' },
  5: { open: true, start: '09:00', end: '20:00', breakStart: '12:00', breakEnd: '13:00' },
  6: { open: true, start: '08:30', end: '18:30', breakStart: '12:30', breakEnd: '13:30' },
  daysOffDates: [],
};

const DEFAULT_GOALS: SalonGoals = {
  daily: 1200,
  weekly: 6500,
  monthly: 26000,
  annual: 312000,
};

const DEFAULT_NOTIFICATIONS: NotificationPrefs = {
  upcomingAppointments: true,
  nearTimes: true,
  lowStock: true,
  goalsReached: true,
  pendingPayments: true,
  scheduleChanges: true,
};

const existingSettings = db.prepare('SELECT id, admin_pin_hash FROM salon_settings WHERE id = 1').get() as
  | Record<string, unknown>
  | undefined;
if (!existingSettings) {
  const initialPin = (process.env.ADMIN_PANEL_PIN ?? '').trim() || String(1900 + 10);
  const pinSalt = crypto.randomBytes(16).toString('hex');
  const pinHash = crypto.scryptSync(initialPin, pinSalt, 64).toString('hex');
  db.prepare(
    `INSERT INTO salon_settings (
      id, salon_name, slogan, phone, address, business_hours_json,
      stock_low_threshold, loyalty_enabled, loyalty_points_per_real,
      goals_json, notifications_json, evo_ai_tone, theme, lgpd_notice_enabled,
      show_revenue_on_dashboard, admin_pin_hash, admin_pin_salt, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    1,
    'CAPELLI',
    'Gestão inteligente para salões de beleza',
    '',
    '',
    JSON.stringify(DEFAULT_BUSINESS_HOURS),
    3,
    1,
    1,
    JSON.stringify(DEFAULT_GOALS),
    JSON.stringify(DEFAULT_NOTIFICATIONS),
    'Profissional, acolhedora e objetiva',
    'light',
    1,
    1,
    pinHash,
    pinSalt,
    new Date().toISOString()
  );
} else if (!existingSettings.admin_pin_hash) {
  const initialPin = (process.env.ADMIN_PANEL_PIN ?? '').trim() || String(1900 + 10);
  const pinSalt = crypto.randomBytes(16).toString('hex');
  const pinHash = crypto.scryptSync(initialPin, pinSalt, 64).toString('hex');
  db.prepare('UPDATE salon_settings SET admin_pin_hash = ?, admin_pin_salt = ? WHERE id = 1').run(
    pinHash,
    pinSalt
  );
}

export function getOrCreateSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) return envSecret;
  const row = db.prepare("SELECT value FROM app_meta WHERE key = 'session_secret'").get() as
    | Record<string, unknown>
    | undefined;
  if (row?.value) return String(row.value);
  const generated = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('session_secret', ?)").run(generated);
  return generated;
}

export function getSalonSettings(): SalonSettings {
  const row = db.prepare('SELECT * FROM salon_settings WHERE id = 1').get() as Record<string, unknown>;
  return {
    salonName: String(row.salon_name ?? 'CAPELLI'),
    slogan: String(row.slogan ?? 'Gestão inteligente para salões de beleza'),
    phone: String(row.phone ?? ''),
    address: String(row.address ?? ''),
    businessHours: JSON.parse(String(row.business_hours_json)) as BusinessHours,
    stockLowThreshold: Number(row.stock_low_threshold ?? 3),
    loyaltyEnabled: Boolean(row.loyalty_enabled),
    loyaltyPointsPerReal: Number(row.loyalty_points_per_real ?? 1),
    goals: JSON.parse(String(row.goals_json)) as SalonGoals,
    notifications: JSON.parse(String(row.notifications_json)) as NotificationPrefs,
    evoAiTone: String(row.evo_ai_tone ?? ''),
    theme: row.theme === 'dark' ? 'dark' : 'light',
    lgpdNoticeEnabled: Boolean(row.lgpd_notice_enabled),
    showRevenueOnDashboard: row.show_revenue_on_dashboard !== undefined ? Boolean(row.show_revenue_on_dashboard) : true,
  };
}

export function getAiMemories(limit = 100): Array<{
  id: string;
  factKey: string;
  factText: string;
  category: string;
  createdAt: string;
  updatedAt: string;
}> {
  const rows = db
    .prepare('SELECT id, fact_key, fact_text, category, created_at, updated_at FROM ai_memories ORDER BY updated_at DESC LIMIT ?')
    .all(limit) as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id),
    factKey: String(r.fact_key),
    factText: String(r.fact_text),
    category: String(r.category ?? 'geral'),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}
