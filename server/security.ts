import crypto from 'node:crypto';
import type { Request } from 'express';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSecret(): string {
  return (process.env.SESSION_SECRET || '').trim() || EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(keyHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

export function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashIdentifier(raw: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(raw)
    .digest('hex')
    .slice(0, 32);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function shortSessionLabel(id: string): string {
  return `ses_${id.slice(0, 8)}`;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '0.0.0.0';
}

export function parseCookieValue(cookieHeader: string | undefined, name: string): string {
  if (!cookieHeader) return '';
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

const COUNTRY_NAMES: Record<string, string> = {
  BD: 'Bangladesh',
  IN: 'India',
  US: 'United States',
  GB: 'United Kingdom',
  CA: 'Canada',
  AU: 'Australia',
  DE: 'Germany',
  FR: 'France',
  JP: 'Japan',
  SG: 'Singapore',
  MY: 'Malaysia',
  AE: 'United Arab Emirates',
  SA: 'Saudi Arabia',
  PK: 'Pakistan',
  NP: 'Nepal',
  LK: 'Sri Lanka',
  NL: 'Netherlands',
  SE: 'Sweden',
  IT: 'Italy',
  ES: 'Spain',
  BR: 'Brazil',
  ID: 'Indonesia',
  PH: 'Philippines',
  KR: 'South Korea',
  LOCAL: 'Local Network',
  UN: 'Unknown',
};

export function extractCountry(headers: Record<string, string | string[] | undefined>): {
  code: string;
  name: string;
} {
  const candidates = [
    headers['cf-ipcountry'],
    headers['x-vercel-ip-country'],
    headers['x-appengine-country'],
    headers['x-country-code'],
  ];
  for (const val of candidates) {
    const raw = Array.isArray(val) ? val[0] : val;
    if (raw && typeof raw === 'string') {
      const code = raw.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
        return { code, name: COUNTRY_NAMES[code] || code };
      }
    }
  }
  return { code: 'UN', name: 'Global' };
}

export function sanitizeUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function sanitizeHexColor(raw: string, fallback: string): string {
  const trimmed = (raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

function normalizeHost(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/:(80|443)$/, '');
}

export function getAllowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function isValidOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;

  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  const normalizedOrigin = parsed.origin.replace(/\/+$/, '').toLowerCase();
  const allowedList = getAllowedOrigins().map((o) => o.toLowerCase());
  if (allowedList.includes(normalizedOrigin) || allowedList.includes('*')) {
    return true;
  }

  const originHost = normalizeHost(parsed.host);
  const candidates = new Set<string>();
  const rawForwarded = (req.headers['x-forwarded-host'] || '').toString();
  for (const part of rawForwarded.split(',')) {
    const clean = normalizeHost(part);
    if (clean) candidates.add(clean);
  }
  const rawHost = (req.headers.host || '').toString();
  for (const part of rawHost.split(',')) {
    const clean = normalizeHost(part);
    if (clean) candidates.add(clean);
  }
  if (process.env.APP_URL) {
    try {
      candidates.add(normalizeHost(new URL(process.env.APP_URL).host));
    } catch {
      // ignore invalid APP_URL
    }
  }

  return candidates.has(originHost);
}

// In-memory sliding window limiter (key -> timestamps)
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): {
  allowed: boolean;
  retryAfterSeconds: number;
} {
  const now = Date.now();
  const windowStart = now - windowMs;
  const existing = rateBuckets.get(key) || [];
  const active = existing.filter((t) => t > windowStart);

  if (active.length >= maxRequests) {
    const oldest = active[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(key, active);
    return { allowed: false, retryAfterSeconds };
  }

  active.push(now);
  rateBuckets.set(key, active);
  return { allowed: true, retryAfterSeconds: 0 };
}

setInterval(() => {
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [key, list] of rateBuckets.entries()) {
    const fresh = list.filter((t) => t > cutoff);
    if (fresh.length === 0) rateBuckets.delete(key);
    else rateBuckets.set(key, fresh);
  }
}, 5 * 60 * 1000).unref();
