import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/auth';
import { handle } from '@/lib/guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  return handle(
    req,
    async () => {
      const res = NextResponse.json({ ok: true });
      res.cookies.set(SESSION_COOKIE, '', { path: '/', maxAge: 0 });
      return res;
    },
    { public: true }
  );
}
