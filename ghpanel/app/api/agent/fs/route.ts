import { NextRequest } from 'next/server';
import { authAgent, fsResolve, touchAgent } from '@/lib/agents';
import { handle, readJson } from '@/lib/guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Agent kirim hasil operasi file (list, baca, tulis, hapus) di folder bot. */
export async function POST(req: NextRequest) {
  return handle(
    req,
    async () => {
      const id = await authAgent(req);
      const body = await readJson<Record<string, unknown>>(req);
      touchAgent(id);
      fsResolve(id, body);
      return { ok: true };
    },
    { public: true }
  );
}
