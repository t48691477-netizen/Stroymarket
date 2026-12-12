import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import type { AdminAuthStatus, SecurityEvent } from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const ADMIN_AUTH_FILE = path.resolve(DATA_DIR, 'admin-auth.json');

// Ephemeral process-lifetime signing key for admin bearer tokens.
// Generated safely in memory at startup; never hardcoded or stored in .env.example.
const SESSION_SIGNING_KEY = crypto.randomBytes(32);
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

interface StoredAdminHash {
  salt: string;
  hash: string;
  createdAt: string;
}

const securityAuditLog: SecurityEvent[] = [];

export function recordSecurityEvent(
  type: SecurityEvent['type'],
  severity: SecurityEvent['severity'],
  message: string
): void {
  securityAuditLog.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    type,
    severity,
    message: message.slice(0, 200),
  });
  if (securityAuditLog.length > 100) {
    securityAuditLog.length = 100;
  }
}

export function getSecurityAuditLog(): SecurityEvent[] {
  return securityAuditLog.slice(0, 60);
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function getEnvAdminPasscode(): string | null {
  const val = (process.env.ADMIN_PASSCODE || '').trim();
  if (!val || val === 'MY_ADMIN_PASSCODE') {
    return null;
  }
  return val;
}

function readStoredAdminHash(): StoredAdminHash | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_FILE)) {
      return null;
    }
    const raw = fs.readFileSync(ADMIN_AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminHash>;
    if (typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function isAdminConfigured(): boolean {
  return Boolean(getEnvAdminPasscode() || readStoredAdminHash());
}

export function getAdminAuthStatus(authenticated: boolean): AdminAuthStatus {
  const envManaged = Boolean(getEnvAdminPasscode());
  return {
    configured: envManaged || Boolean(readStoredAdminHash()),
    envManaged,
    authenticated,
  };
}

export function claimFirstRunAdminPasscode(passcode: string): { ok: true } | { ok: false; error: string } {
  if (getEnvAdminPasscode()) {
    return { ok: false, error: 'Пароль администратора задан через переменные окружения сервера.' };
  }
  if (readStoredAdminHash()) {
    return { ok: false, error: 'Администратор уже настроен. Используйте вход по паролю.' };
  }
  const trimmed = passcode.trim();
  if (passcode.length < 8 || passcode.length > 128 || trimmed.length < 8) {
    return { ok: false, error: 'Пароль должен содержать от 8 до 128 символов и не состоять из пробелов.' };
  }
  if (/^(.)\1+$/.test(trimmed)) {
    return { ok: false, error: 'Пароль слишком простой: используйте разные символы.' };
  }

  ensureDataDir();
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  const payload: StoredAdminHash = {
    salt,
    hash: derived,
    createdAt: new Date().toISOString(),
  };

  try {
    fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(payload, null, 2), {
      flag: 'wx',
      mode: 0o600,
    });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EEXIST') {
      return { ok: false, error: 'Администратор уже настроен.' };
    }
    throw err;
  }

  recordSecurityEvent('auth', 'info', 'Выполнена первичная защита панели администратора (scrypt).');
  return { ok: true };
}

export function verifyAdminPasscode(passcode: string): boolean {
  if (!passcode || passcode.length > 256) {
    return false;
  }

  const envPass = getEnvAdminPasscode();
  if (envPass) {
    const a = crypto.createHash('sha256').update(passcode).digest();
    const b = crypto.createHash('sha256').update(envPass).digest();
    return crypto.timingSafeEqual(a, b);
  }

  const stored = readStoredAdminHash();
  if (!stored) {
    return false;
  }

  const candidate = crypto.scryptSync(passcode, stored.salt, 64);
  const expected = Buffer.from(stored.hash, 'hex');
  if (candidate.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidate, expected);
}

export function issueAdminSessionToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payloadObj = {
    role: 'admin',
    iat: Date.now(),
    exp: expiresAt,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payloadB64).digest('base64url');
  return {
    token: `${payloadB64}.${sig}`,
    expiresAt,
  };
}

export function verifyAdminSessionToken(token: string | undefined): boolean {
  if (!token || typeof token !== 'string') {
    return false;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return false;
  }
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64 || payloadB64.length > 512 || sigB64.length > 128) {
    return false;
  }

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(payloadB64)
    .digest();

  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return false;
  }

  if (providedSig.length !== expectedSig.length) {
    return false;
  }
  if (!crypto.timingSafeEqual(providedSig, expectedSig)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    if (parsed.role !== 'admin' || typeof parsed.exp !== 'number') {
      return false;
    }
    return Date.now() < parsed.exp;
  } catch {
    return false;
  }
}

export function extractBearerToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (!auth || typeof auth !== 'string') {
    return undefined;
  }
  if (!auth.startsWith('Bearer ')) {
    return undefined;
  }
  return auth.slice('Bearer '.length).trim();
}

export function requireAdminMiddleware(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!verifyAdminSessionToken(token)) {
    res.status(401).json({ error: 'Требуется авторизация администратора.' });
    return;
  }
  next();
}

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  const isProd = process.env.NODE_ENV === 'production';
  const scriptPolicy = isProd
    ? "script-src 'self' https://telegram.org"
    : "script-src 'self' 'unsafe-inline' https://telegram.org";
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; ${scriptPolicy}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`
  );
  next();
}

interface RateBucket {
  timestamps: number[];
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  label: string;
}) {
  const buckets = new Map<string, RateBucket>();

  // Periodic sweep of stale buckets to keep memory bounded
  setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [ip, bucket] of buckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
      if (bucket.timestamps.length === 0) {
        buckets.delete(ip);
      }
    }
  }, Math.max(options.windowMs, 60_000)).unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    // Use Express req.ip (derived from trusted proxy hop when trust proxy = 1)
    // rather than raw client-spoofable X-Forwarded-For leftmost entries.
    const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
    const key = rawIp.slice(0, 64);

    const now = Date.now();
    const cutoff = now - options.windowMs;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      buckets.set(key, bucket);
    }
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

    if (bucket.timestamps.length >= options.maxRequests) {
      recordSecurityEvent(
        'rate_limit',
        'warning',
        `Превышен лимит запросов (${options.label}) с адреса ${key}.`
      );
      res.status(429).json({
        error: 'Слишком много запросов. Повторите попытку через минуту.',
      });
      return;
    }

    bucket.timestamps.push(now);
    next();
  };
}

export interface VerifiedTelegramUser {
  id: number;
  username?: string;
  firstName?: string;
}

/**
 * Verifies Telegram Mini App `window.Telegram.WebApp.initData` using HMAC-SHA256
 * with secret = HMAC_SHA256("WebAppData", botToken) and checks auth_date freshness (24h).
 */
export function verifyTelegramInitData(
  initData: string,
  botToken: string
): { valid: boolean; user?: VerifiedTelegramUser; reason?: string } {
  if (!initData || typeof initData !== 'string' || initData.length > 4096) {
    return { valid: false, reason: 'missing_or_oversized_init_data' };
  }
  if (!botToken) {
    return { valid: false, reason: 'bot_token_not_configured' };
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) {
    return { valid: false, reason: 'invalid_hash_format' };
  }

  const entries: string[] = [];
  for (const [k, v] of params.entries()) {
    if (k === 'hash') continue;
    entries.push(`${k}=${v}`);
  }
  entries.sort((a, b) => a.localeCompare(b));
  const dataCheckString = entries.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest();

  const providedHash = Buffer.from(hash, 'hex');
  if (providedHash.length !== computedHash.length) {
    return { valid: false, reason: 'hash_length_mismatch' };
  }
  if (!crypto.timingSafeEqual(providedHash, computedHash)) {
    return { valid: false, reason: 'hash_mismatch' };
  }

  const authDateSec = Number.parseInt(params.get('auth_date') || '0', 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !Number.isFinite(authDateSec) ||
    authDateSec <= 0 ||
    authDateSec > nowSec + 60 ||
    nowSec - authDateSec > 86_400
  ) {
    return { valid: false, reason: 'expired_auth_date' };
  }

  const userJson = params.get('user');
  if (userJson) {
    try {
      const parsed = JSON.parse(userJson) as {
        id?: number;
        username?: string;
        first_name?: string;
      };
      if (typeof parsed.id === 'number') {
        return {
          valid: true,
          user: {
            id: parsed.id,
            username: typeof parsed.username === 'string' ? parsed.username : undefined,
            firstName: typeof parsed.first_name === 'string' ? parsed.first_name : undefined,
          },
        };
      }
    } catch {
      return { valid: false, reason: 'invalid_user_json' };
    }
  }

  return { valid: true };
}

export function verifyWebhookSecretToken(headerValue: string | undefined, expected: string): boolean {
  if (!expected) {
    return true;
  }
  if (!headerValue || typeof headerValue !== 'string') {
    return false;
  }
  const a = Buffer.from(headerValue, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

export function sanitizePhone(value: unknown): string {
  if (typeof value !== 'string') return '';
  const cleaned = value.replace(/[^\d+\-() ]/g, '').trim().slice(0, 24);
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return '';
  }
  return cleaned;
}

export function isValidSkuCode(code: unknown): code is string {
  return typeof code === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(code);
}
