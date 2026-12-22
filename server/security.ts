import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const FALLBACK_SECRET_ENV_KEYS = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'POSTGRES_PRISMA_URL',
  'POSTGRES_URL_NON_POOLING',
  'DATABASE_URL_UNPOOLED',
  'STORAGE_POSTGRES_URL',
  'NEON_DATABASE_URL',
  'SUPABASE_DB_URL',
  'SQL_PASSWORD',
  'ADMIN_PASSCODE',
  'MARKUP_PAY_SECRET_KEY',
  'HIGHLIGHTLY_API_KEY',
  'API_FOOTBALL_KEY',
  'PAYSTACK_SECRET_KEY',
  'FLUTTERWAVE_SECRET_KEY',
  'HUBTEL_CLIENT_SECRET',
  'GEMINI_API_KEY',
] as const;

function getSessionSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;

  // On multi-instance / serverless deployments (e.g. Vercel), derive a consistent
  // 256-bit HMAC key from an existing private server-side environment secret so
  // session cookies/tokens signed by one instance verify cleanly on every other instance.
  for (const key of FALLBACK_SECRET_ENV_KEYS) {
    const raw = process.env[key]?.trim();
    if (raw) {
      const salt = key === 'SQL_PASSWORD' ? `:${process.env.SQL_HOST?.trim() || ''}` : '';
      return crypto
        .createHmac('sha256', `${raw}${salt}`)
        .update('strikebet:session-signing-key:v1')
        .digest('hex');
    }
  }

  return EPHEMERAL_SESSION_SECRET;
}

export function getSessionSecretStatus(): {
  configured: boolean;
  mode: 'env-secret' | 'derived-server-env' | 'ephemeral-fallback';
} {
  if (process.env.SESSION_SECRET?.trim()) {
    return { configured: true, mode: 'env-secret' };
  }
  for (const key of FALLBACK_SECRET_ENV_KEYS) {
    if (process.env[key]?.trim()) {
      return { configured: true, mode: 'derived-server-env' };
    }
  }
  return { configured: false, mode: 'ephemeral-fallback' };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || !password) return false;
  if (typeof storedHash !== 'string' || !storedHash.trim()) return false;
  const parts = storedHash.trim().split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex || keyHex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(keyHex)) {
    return false;
  }
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (keyBuf.length < 16 || keyBuf.length > 128) return false;
    const derived = crypto.scryptSync(password, salt, keyBuf.length);
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function generateAccountId(): string {
  const num = crypto.randomInt(10000000, 99999999);
  return `SB-${num}`;
}

export function generateReference(prefix: string): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}

export function generateBookingCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    out += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return `SB-${out}`;
}

export function generateNumericCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export interface SessionPayload {
  userId: string;
  role: 'USER' | 'SUB_ADMIN' | 'ADMIN';
  jti: string;
  exp: number;
}

// Active server-side revocation set for logout
const revokedJtis = new Set<string>();

export function signSessionToken(userId: string, role: SessionPayload['role']): string {
  const payload: SessionPayload = {
    userId,
    role,
    jti: crypto.randomBytes(12).toString('hex'),
    exp: Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expected = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(sig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.userId || !payload.jti || !payload.exp || Date.now() > payload.exp) return null;
    if (revokedJtis.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string): void {
  const payload = verifySessionToken(token);
  if (payload) revokedJtis.add(payload.jti);
}

export const SESSION_COOKIE_NAME = 'strikebet_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return req.secure || forwardedProto === 'https' || Boolean(process.env.VERCEL);
}

function getSessionCookieSecurityAttrs(req: Request): string[] {
  if (!isHttpsRequest(req)) {
    return ['SameSite=Lax'];
  }
  // On Vercel production domains (e.g. https://www.strikebet.online), the app runs
  // as a first-party top-level site where SameSite=Lax + Secure is maximally reliable
  // across Safari, iOS Safari, Firefox, and Chrome. Inside HTTPS embedded preview
  // iframes (non-Vercel), SameSite=None + Partitioned is required.
  if (process.env.VERCEL) {
    return ['Secure', 'SameSite=Lax'];
  }
  return ['Secure', 'SameSite=None', 'Partitioned'];
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
    ...getSessionCookieSecurityAttrs(req),
  ];
  res.append('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    ...getSessionCookieSecurityAttrs(req),
  ];
  res.append('Set-Cookie', attrs.join('; '));
}

export function hasValidCookieCsrf(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const xRequestedWith = String(req.headers['x-requested-with'] ?? '').trim();
  if (xRequestedWith) return true;
  const origin = String(req.headers.origin ?? '').trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (origin && hostHeader) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === hostHeader;
    } catch {
      return false;
    }
  }
  return false;
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function createRateLimiter(options: {
  bucket: string;
  windowMs: number;
  max: number;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.bucket}:${ip}`;
    const now = Date.now();
    const entry = rateBuckets.get(key);
    if (!entry || now > entry.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > options.max) {
      return res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
    }
    return next();
  };
}

export function maskIdentifier(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, trimmed.length - 4))}${trimmed.slice(-4)}`;
}

export function calculateAgeYears(dobIso: string): number | null {
  const d = new Date(dobIso);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) {
    age -= 1;
  }
  return age;
}
