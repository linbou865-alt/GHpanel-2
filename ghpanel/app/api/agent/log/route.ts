import { NextRequest } from 'next/server';
import { authAgent, pushLines, reportAgent } from '@/lib/agents';
import { handle, readJson } from '@/lib/guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Agent kirim baris log + status + penanda run mulai/selesai. */
export async function POST(req: NextRequest) {
  return handle(
    req,
    async () => {
      const id = await authAgent(req);
      const body = await readJson<Record<string, unknown>>(req);
      reportAgent(id, body);
      if (Array.isArray(body.lines)) pushLines(id, body.lines);
      return { ok: true };
    },
    { public: true }
  );
}
