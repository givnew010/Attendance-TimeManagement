import crypto from 'crypto';
import type { Response } from 'express';
import type { ProblemDetails, UserRole } from '../src/shared/types';

// مفاتيح التوقيع والتشفير تُقرأ من متغيرات البيئة مع توليد عشوائي آمن في الذاكرة كاحتياط
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
const CONFIG_KEY = process.env.CONFIG_ENCRYPTION_KEY
  ? crypto.createHash('sha256').update(process.env.CONFIG_ENCRYPTION_KEY).digest()
  : crypto.randomBytes(32);

export interface JwtPayload {
  sub: string;
  username: string;
  fullName: string;
  role: UserRole;
  employeeId?: string | null;
  branchIds: string[];
  departmentIds: string[];
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  let base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) base64 += '=';
  return Buffer.from(base64, 'base64').toString('utf8');
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signJwt(payload: Omit<JwtPayload, 'iat' | 'exp'>, ttlSeconds = 1800): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: JwtPayload = { ...payload, iat: now, exp: now + ttlSeconds };
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${header}.${body}`)
    .digest();
  return `${header}.${body}.${base64UrlEncode(signature)}`;
}

export function verifyJwt(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest(),
    );
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(body)) as JwtPayload;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(36).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * تشفير إعدادات اتصال أجهزة البصمة باستخدام AES-256-GCM
 */
export function encryptConnectionConfig(plainJson: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', CONFIG_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plainJson, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${authTag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptConnectionConfig(cipherPayload: string): string {
  const [ivB64, tagB64, dataB64] = cipherPayload.split('.');
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', CONFIG_KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/**
 * إرجاع خطأ موحد وفق معيار RFC 7807 (ProblemDetails)
 */
export function sendProblem(
  res: Response,
  status: number,
  title: string,
  detail: string,
  instance?: string,
  errors?: Record<string, string[]>,
): void {
  const typeMap: Record<number, string> = {
    400: 'https://datatracker.ietf.org/doc/html/rfc7231#section-6.5.1',
    401: 'https://datatracker.ietf.org/doc/html/rfc7235#section-3.1',
    403: 'https://datatracker.ietf.org/doc/html/rfc7231#section-6.5.3',
    404: 'https://datatracker.ietf.org/doc/html/rfc7231#section-6.5.4',
    409: 'https://datatracker.ietf.org/doc/html/rfc7231#section-6.5.8',
    429: 'https://datatracker.ietf.org/doc/html/rfc6585#section-4',
    500: 'https://datatracker.ietf.org/doc/html/rfc7231#section-6.6.1',
  };
  const body: ProblemDetails = {
    type: typeMap[status] || 'about:blank',
    title,
    status,
    detail,
    instance,
    errors,
    traceId: crypto.randomUUID(),
  };
  res.status(status).setHeader('Content-Type', 'application/problem+json; charset=utf-8').json(body);
}

/**
 * خريطة إزاحات المناطق الزمنية بالدقائق (معيار UTC + TimeZoneId)
 */
export function getUtcOffsetMinutes(timeZoneId: string): number {
  switch (timeZoneId) {
    case 'Asia/Riyadh':
    case 'Asia/Kuwait':
    case 'Asia/Bahrain':
    case 'Asia/Qatar':
    case 'Asia/Baghdad':
      return 180;
    case 'Asia/Dubai':
    case 'Asia/Muscat':
      return 240;
    case 'Africa/Cairo':
    case 'Asia/Amman':
      return 120;
    case 'UTC':
      return 0;
    default:
      return 180;
  }
}

/**
 * حماية خلايا CSV من هجمات Formula Injection
 */
export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}
