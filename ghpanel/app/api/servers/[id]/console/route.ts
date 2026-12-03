import { NextRequest } from 'next/server';
import { handle } from '@/lib/guards';
import { requireServer } from '@/lib/servers';
import { readConsole } from '@/lib/views';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const q = req.nextUrl.searchParams;
    const num = (k: string) => {
      const v = q.get(k);
      return v !== null && /^\d{1,12}$/.test(v) ? Number(v) : null;
    };
    return readConsole(rec, { after: num('after'), gen: num('gen') });
  });
}
