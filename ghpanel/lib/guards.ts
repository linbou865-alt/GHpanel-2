import { NextRequest, NextResponse } from 'next/server';
import { getRequestActor } from './auth';
import { runAs, type Actor } from './ctx';
import { GitHubError } from './github';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function readJson<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  try {
    const data = (await req.json()) as unknown;
    if (data && typeof data === 'object') return data as T;
  } catch {
    // jatuh ke error di bawah
  }
  throw new HttpError(400, 'Body JSON tidak valid.');
}

interface HandleOptions {
  public?: boolean;
  admin?: boolean;
}

export async function handle(
  req: NextRequest,
  fn: (actor: Actor | null) => Promise<unknown>,
  opts: HandleOptions = {}
): Promise<Response> {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) {
      throw new HttpError(403, 'Origin tidak valid.');
    }
    let result: unknown;
    if (opts.public) {
      result = await fn(null);
    } else {
      const who = await getRequestActor(req);
      if (!who) throw new HttpError(401, 'Belum masuk.');
      if (opts.admin && who.role !== 'admin') throw new HttpError(403, 'Hanya admin.');
      result = await runAs(who, () => fn(who));
    }
    if (result instanceof Response) return result;
    return NextResponse.json(result ?? { ok: true });
  } catch (err) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof GitHubError) {
      // 401 dari GitHub = token salah. Jangan kirim 401 ke browser (dianggap sesi habis).
      const status = err.status === 401 || err.status < 400 || err.status > 599 ? 502 : err.status;
      return NextResponse.json({ error: err.message }, { status });
    }
    console.error('[ghpanel]', err);
    return NextResponse.json({ error: 'Terjadi kesalahan di server.' }, { status: 500 });
  }
}
