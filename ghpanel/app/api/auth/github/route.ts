import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { baseUrl, isSecureRequest, STATE_COOKIE } from '@/lib/auth';
import { cfg, oauthConfigured } from '@/lib/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const base = baseUrl(req);
  if (!oauthConfigured()) {
    return NextResponse.redirect(`${base}/login?error=${encodeURIComponent('GitHub OAuth belum diatur di server.')}`);
  }
  const state = crypto.randomBytes(16).toString('hex');
  const next = req.nextUrl.searchParams.get('next') || '/';
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const url = new URL(`${cfg.webBase()}/login/oauth/authorize`);
  url.searchParams.set('client_id', cfg.clientId());
  url.searchParams.set('redirect_uri', `${base}/api/auth/github/callback`);
  url.searchParams.set('scope', 'repo workflow');
  url.searchParams.set('state', state);
  const res = NextResponse.redirect(url.toString());
  res.cookies.set(STATE_COOKIE, `${state}|${encodeURIComponent(safeNext)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: 600,
  });
  return res;
}
