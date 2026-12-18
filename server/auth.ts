import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db, getOrCreateSessionSecret } from './db.ts';
import type { AuthUser } from '../src/types.ts';

export const SESSION_COOKIE_NAME = 'capelli_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function getSigningSecret(): string {
  return getOrCreateSessionSecret();
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  if (!storedHash || !salt) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashToken(rawToken: string): string {
  return crypto.createHmac('sha256', getSigningSecret()).update(rawToken).digest('hex');
}

export function createSession(userId: string): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expires.toISOString(), now.toISOString());
  return rawToken;
}

export function revokeSession(rawToken: string): void {
  const tokenHash = hashToken(rawToken);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function setSessionCookie(res: Response, rawToken: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function parseSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const val = pair.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

export function signPhotoUrl(photoId: string): string {
  const exp = Date.now() + 2 * 60 * 60 * 1000;
  const payload = `${photoId}:${exp}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
  return `/api/photos/${encodeURIComponent(photoId)}/file?exp=${exp}&sig=${sig}`;
}

export function verifyPhotoSignature(photoId: string, expStr: string, sigStr: string): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  if (!sigStr || sigStr.length !== 64) return false;
  const payload = `${photoId}:${exp}`;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(sigStr, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createAdminUnlockToken(userId: string): string {
  const exp = Date.now() + 30 * 60 * 1000;
  const payload = `adm:${userId}:${exp}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
  return `${exp}.${sig}`;
}

export function verifyAdminUnlockToken(token: string, userId: string): boolean {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;
  const expStr = token.slice(0, dotIdx);
  const sigStr = token.slice(dotIdx + 1);
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  if (!sigStr || sigStr.length !== 64) return false;
  const payload = `adm:${userId}:${exp}`;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(sigStr, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  rawToken?: string;
}

export function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE ?? '').trim();
}

export function verifyEnvPasscode(candidate: string): boolean {
  const expected = getEnvPasscode();
  if (!expected) return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getEnvAdminPanelPin(): string {
  return (process.env.ADMIN_PANEL_PIN ?? '').trim();
}

export function verifyEnvAdminPanelPin(candidate: string): boolean {
  const expected = getEnvAdminPanelPin();
  if (!expected) return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function mapAuthUser(row: Record<string, unknown>): AuthUser {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role === 'owner' ? 'owner' : 'staff',
    active: Boolean(row.active),
    createdAt: String(row.created_at),
  };
}

export function ensureDefaultOwnerUser(): AuthUser {
  const existing = db
    .prepare("SELECT * FROM auth_users WHERE active = 1 ORDER BY CASE WHEN role = 'owner' THEN 0 ELSE 1 END, created_at ASC LIMIT 1")
    .get() as Record<string, unknown> | undefined;
  if (existing) {
    return mapAuthUser(existing);
  }

  const id = crypto.randomUUID();
  const { hash, salt } = hashPassword(crypto.randomBytes(32).toString('hex'));
  const createdAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO auth_users (id, name, email, role, password_hash, salt, active, created_at)
     VALUES (?, ?, ?, 'owner', ?, ?, 1, ?)`
  ).run(id, 'Proprietária', 'proprietaria@capelli.app', hash, salt, createdAt);

  const created = db.prepare('SELECT * FROM auth_users WHERE id = ?').get(id) as Record<string, unknown>;
  return mapAuthUser(created);
}

export function resolveSessionUser(rawToken: string): AuthUser | null {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at
       FROM sessions s
       JOIN auth_users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND u.active = 1`
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;

  if (new Date(String(row.expires_at)).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return mapAuthUser(row);
}

export function extractAuthToken(req: Request): { token: string | null; viaCookie: boolean } {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const t = header.slice(7).trim();
    if (t) return { token: t, viaCookie: false };
  }
  const cookieToken = parseSessionCookie(req.headers.cookie);
  if (cookieToken) return { token: cookieToken, viaCookie: true };
  return { token: null, viaCookie: false };
}

function isSameOriginOrCustomHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'CAPELLI-App') return true;
  const origin = req.headers.origin;
  const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && hostHeader) {
    try {
      const originHost = new URL(origin).host;
      const expectedHost = hostHeader.split(',')[0].trim();
      return originHost === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const { token, viaCookie } = extractAuthToken(req);
  if (!token) {
    res.status(401).json({ error: 'Autenticação necessária.' });
    return;
  }

  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  if (viaCookie && isMutation && !isSameOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Solicitação bloqueada pela proteção de origem.' });
    return;
  }

  const user = resolveSessionUser(token);
  if (!user) {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
    return;
  }

  req.user = user;
  req.rawToken = token;
  next();
}

export function requireOwner(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'owner') {
    res.status(403).json({ error: 'Acesso restrito à proprietária.' });
    return;
  }
  next();
}

export function requireAdminUnlock(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = typeof req.headers['x-admin-token'] === 'string' ? req.headers['x-admin-token'] : '';
  if (!req.user || !verifyAdminUnlockToken(token, req.user.id)) {
    res.status(403).json({ error: 'Desbloqueio administrativo necessário.' });
    return;
  }
  next();
}
