import crypto from 'node:crypto';
import { promisify } from 'node:util';
import type { NextRequest, NextResponse } from 'next/server';

export const SESSION_COOKIE = 'visualize_session';
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 days

export interface PublicAccount {
  handle: string;
  displayName: string;
  bio: string;
  hue: number;
  uid: string;
}

export function defaultHueForHandle(handle: string): number {
  let hash = 2166136261;
  for (let i = 0; i < handle.length; i++) {
    hash ^= handle.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 360;
}

export function toPublicAccount(record: {
  handle: string;
  displayName: string;
  bio?: string;
  hue?: number;
  uid: string;
}): PublicAccount {
  return {
    handle: record.handle,
    displayName: record.displayName || record.handle,
    bio: record.bio ?? '',
    hue: typeof record.hue === 'number' && Number.isFinite(record.hue) ? record.hue : defaultHueForHandle(record.handle),
    uid: record.uid
  };
}

interface SessionPayload extends PublicAccount {
  exp: number;
}

function signingSecret(): string {
  const explicit = process.env.AUTH_SECRET?.trim();
  if (explicit) return explicit;
  const seed = process.env.DATABASE_URL?.trim() || process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (seed) return crypto.createHash('sha256').update(`visualize-auth-v1:${seed}`).digest('hex');
  if (process.env.NODE_ENV === 'production') {
    throw new Error('AUTH_SECRET is required in production: refusing to sign sessions with a public fallback');
  }
  return crypto.createHash('sha256').update('visualize-auth-v1:visualize-local-dev-secret').digest('hex');
}

export function normalizeHandle(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

export function validateHandle(handle: string): string | null {
  if (handle.length < 3 || handle.length > 24) return 'Handle must be 3–24 characters.';
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(handle)) {
    return 'Handle can use lowercase letters, numbers, underscores, and hyphens.';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 128) return 'Password is too long.';
  return null;
}

// scryptSync pins the single-threaded runtime for ~80ms per hash; concurrent
// login attempts queue behind each other. The async variant runs on the
// thread pool, and the promisified overload needs the Buffer return narrowed.
const scryptAsync = promisify(crypto.scrypt) as (
  password: crypto.BinaryLike,
  salt: string,
  keylen: number
) => Promise<Buffer>;

export async function hashPassword(
  password: string,
  salt = crypto.randomBytes(16).toString('hex')
): Promise<{ salt: string; passwordHash: string }> {
  const passwordHash = (await scryptAsync(password, salt, 64)).toString('hex');
  return { salt, passwordHash };
}

export async function verifyPassword(password: string, salt: string, expectedHash: string): Promise<boolean> {
  const actual = await scryptAsync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function createAccountUid(): string {
  return 'acct-' + crypto.randomBytes(10).toString('hex');
}

function sign(encoded: string): string {
  return crypto.createHmac('sha256', signingSecret()).update(encoded).digest('base64url');
}

export function createSessionToken(account: PublicAccount): string {
  const payload: SessionPayload = {
    uid: account.uid,
    handle: account.handle,
    displayName: account.displayName,
    bio: account.bio,
    hue: account.hue,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

export function verifySessionToken(token: string | undefined | null): PublicAccount | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = sign(encoded);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<SessionPayload>;
    if (!parsed?.uid || !parsed?.handle || typeof parsed.exp !== 'number') return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return toPublicAccount({
      uid: parsed.uid,
      handle: parsed.handle,
      displayName: parsed.displayName || parsed.handle,
      bio: parsed.bio,
      hue: parsed.hue
    });
  } catch {
    return null;
  }
}

export function getSessionFromRequest(request: NextRequest): PublicAccount | null {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  return verifySessionToken(token);
}

export function resolveRequestIdentity(
  request: NextRequest,
  fallbackUid?: string | null
): { uid: string; account: PublicAccount | null } {
  const session = getSessionFromRequest(request);
  if (session) return { uid: session.uid, account: session };
  const fallback = (fallbackUid ?? '').trim();
  // Account uids are only authoritative through a signed session cookie; a bare
  // `acct-…` in a body or query would otherwise let anyone mutate that profile.
  if (fallback.startsWith('acct-')) return { uid: '', account: null };
  return { uid: fallback, account: null };
}

export function setSessionCookie(response: NextResponse, account: PublicAccount): void {
  response.cookies.set(SESSION_COOKIE, createSessionToken(account), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SEC
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0
  });
}
