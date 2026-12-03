import { NextRequest } from 'next/server';
import { fsCall } from '@/lib/agents';
import { handle, HttpError } from '@/lib/guards';
import { requireServer } from '@/lib/servers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export interface SpeedResult {
  pingMs: number | null;
  downMbps: number | null;
  upMbps: number | null;
  server: string;
}

/** Tes kecepatan internet dari sisi komputer / HP tempat agent jalan. */
export async function POST(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    if (rec.mode !== 'agent') throw new HttpError(409, 'Aktifkan mode Komputer Sendiri dulu.');
    return fsCall<SpeedResult>(rec.id, 'speedtest', {}, 60_000);
  });
}
