import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { cfg, oauthConfigured } from './config';
import type { Actor } from './ctx';
import { decryptToken } from './crypto';
import { getUser, type UserRecord } from './db';

export const SESSION_COOKIE = 'ghp_session';
export const STATE_COOKIE = 'ghp_oauth';
const SESSION_TTL_SEC = 60 * 60 * 24 * 7;

function sign(data: string): string {
  return crypto.createHmac('sha256', cfg.sessionSecret()).update(data).digest('base64url');
}

export function createSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ u: userId, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC })
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined | null): string | null {
  if (!token || !oauthConfigured()) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const a = Buffer.from(token.slice(dot + 1));
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { u?: unknown; exp?: unknown };
    if (typeof data.u !== 'string' || typeof data.exp !== 'number') return null;
    if (data.exp < Math.floor(Date.now() / 1000)) return null;
    return data.u;
  } catch {
    return null;
  }
}

export function roleOf(user: UserRecord): 'admin' | 'user' {
  const admins = cfg.adminLogins();
  if (admins.length > 0) return admins.includes(user.login.toLowerCase()) ? 'admin' : 'user';
  return user.firstUser ? 'admin' : 'user';
}

export function isAllowedLogin(login: string): boolean {
  const allow = cfg.allowedLogins();
  if (allow.length === 0) return true;
  return allow.includes(login.toLowerCase()) || cfg.adminLogins().includes(login.toLowerCase());
}

async function actorFromToken(token: string | undefined): Promise<Actor | null> {
  const id = verifySessionToken(token);
  if (!id) return null;
  const user = await getUser(id);
  if (!user || user.banned || !isAllowedLogin(user.login)) return null;
  const gh = decryptToken(user.tokenEnc);
  if (!gh) return null;
  return { id: user.id, login: user.login, name: user.name, avatar: user.avatar, role: roleOf(user), token: gh };
}

export async function getSessionActor(): Promise<Actor | null> {
  const store = await cookies();
  return actorFromToken(store.get(SESSION_COOKIE)?.value);
}

export function getRequestActor(req: NextRequest): Promise<Actor | null> {
  return actorFromToken(req.cookies.get(SESSION_COOKIE)?.value);
}

export function sessionCookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: 'lax' as const, secure, path: '/', maxAge: SESSION_TTL_SEC };
}

export function isSecureRequest(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim() === 'https';
  return req.nextUrl.protocol === 'https:';
}

/** Alamat publik panel (untuk redirect_uri OAuth dan redirect). */
export function baseUrl(req: NextRequest): string {
  const fixed = cfg.appUrl();
  if (fixed) return fixed;
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || req.nextUrl.host;
  const proto = isSecureRequest(req) ? 'https' : 'http';
  return `${proto}://${host}`;
}
