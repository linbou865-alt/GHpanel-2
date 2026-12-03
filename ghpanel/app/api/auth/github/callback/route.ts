import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  baseUrl,
  createSessionToken,
  isAllowedLogin,
  isSecureRequest,
  SESSION_COOKIE,
  sessionCookieOptions,
  STATE_COOKIE,
} from '@/lib/auth';
import { cfg, oauthConfigured } from '@/lib/config';
import { encryptToken } from '@/lib/crypto';
import { upsertUser, getUser } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function fail(req: NextRequest, message: string) {
  const res = NextResponse.redirect(`${baseUrl(req)}/login?error=${encodeURIComponent(message)}`);
  res.cookies.set(STATE_COOKIE, '', { path: '/', maxAge: 0 });
  return res;
}

export async function GET(req: NextRequest) {
  if (!oauthConfigured()) return fail(req, 'GitHub OAuth belum diatur di server.');
  const sp = req.nextUrl.searchParams;
  if (sp.get('error')) return fail(req, sp.get('error_description') || 'Login dibatalkan.');

  const code = sp.get('code') || '';
  const state = sp.get('state') || '';
  const cookie = req.cookies.get(STATE_COOKIE)?.value || '';
  const [savedState, savedNext = '%2F'] = cookie.split('|');
  const a = Buffer.from(state);
  const b = Buffer.from(savedState || '');
  if (!code || !state || a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return fail(req, 'State login tidak cocok. Coba lagi.');
  }

  let token = '';
  try {
    const tr = await fetch(`${cfg.webBase()}/login/oauth/access_token`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'ghpanel' },
      body: JSON.stringify({
        client_id: cfg.clientId(),
        client_secret: cfg.clientSecret(),
        code,
        redirect_uri: `${baseUrl(req)}/api/auth/github/callback`,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await tr.json()) as { access_token?: string; error_description?: string };
    if (!data.access_token) return fail(req, data.error_description || 'GitHub menolak kode login.');
    token = data.access_token;
  } catch {
    return fail(req, 'Tidak bisa menghubungi GitHub.');
  }

  let profile: { id: number; login: string; name: string | null; avatar_url: string };
  let scopes: string[] | null = null;
  try {
    const ur = await fetch(`${cfg.apiBase()}/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'ghpanel',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    if (!ur.ok) return fail(req, 'Gagal membaca akun GitHub.');
    profile = (await ur.json()) as typeof profile;
    const sh = ur.headers.get('x-oauth-scopes');
    scopes = sh === null ? null : sh.split(',').map((s) => s.trim()).filter(Boolean);
  } catch {
    return fail(req, 'Tidak bisa menghubungi GitHub.');
  }

  if (scopes && (!scopes.includes('repo') || !scopes.includes('workflow'))) {
    return fail(req, 'Izin "repo" dan "workflow" wajib dicentang saat otorisasi.');
  }
  if (!isAllowedLogin(profile.login)) return fail(req, 'Akun GitHub ini tidak diizinkan masuk.');

  const id = String(profile.id);
  const existing = await getUser(id);
  if (existing?.banned) return fail(req, 'Akun ini diblokir admin.');

  await upsertUser({
    id,
    login: profile.login,
    name: profile.name,
    avatar: profile.avatar_url,
    tokenEnc: encryptToken(token),
    scopes,
    makeFirstAdmin: cfg.adminLogins().length === 0,
  });

  const next = decodeURIComponent(savedNext);
  const dest = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const res = NextResponse.redirect(`${baseUrl(req)}${dest}`);
  res.cookies.set(SESSION_COOKIE, createSessionToken(id), sessionCookieOptions(isSecureRequest(req)));
  res.cookies.set(STATE_COOKIE, '', { path: '/', maxAge: 0 });
  return res;
}
