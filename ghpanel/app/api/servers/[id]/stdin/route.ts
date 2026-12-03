import { NextRequest } from 'next/server';
import { agentOnline, agentStatus, enqueue, pushLines } from '@/lib/agents';
import { handle, HttpError, readJson } from '@/lib/guards';
import { requireServer } from '@/lib/servers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const MAX_LEN = 2000;

/** Kirim satu baris ke stdin proses yang jalan di agent. */
export async function POST(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    if (rec.mode !== 'agent') {
      throw new HttpError(409, 'stdin hanya ada di mode Komputer Sendiri (agent). Aktifkan di Pengaturan.');
    }
    const body = await readJson<{ data?: unknown }>(req);
    if (typeof body.data !== 'string') throw new HttpError(400, 'Input wajib berupa teks.');
    const data = body.data.replace(/\r?\n$/, '');
    if (data.length > MAX_LEN) throw new HttpError(400, `Input terlalu panjang (maks ${MAX_LEN} karakter).`);
    if (/[\u0000\r\n]/.test(data)) throw new HttpError(400, 'Input harus satu baris.');
    if (!agentOnline(rec.id)) throw new HttpError(409, 'Agent tidak tersambung.');
    if (agentStatus(rec.id) !== 'running') throw new HttpError(409, 'Server belum jalan.');

    enqueue(rec.id, { type: 'stdin', data: `${data}\n` });
    pushLines(rec.id, [`> ${data}`]);
    return { ok: true };
  });
}
