import { NextRequest } from 'next/server';
import { authAgent, reportAgent, takeCommands, touchAgent, waitForCommands } from '@/lib/agents';
import { handle, readJson } from '@/lib/guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HOLD_MS = 20_000;

/**
 * Agent minta perintah. Kalau belum ada, panel menahan request sampai ada perintah
 * (atau 20 detik). Jadi stdin dari browser sampai ke agent hampir seketika.
 */
export async function POST(req: NextRequest) {
  return handle(
    req,
    async () => {
      const id = await authAgent(req);
      const body = await readJson(req);
      reportAgent(id, body);
      let commands = takeCommands(id);
      if (commands.length === 0) {
        await waitForCommands(id, HOLD_MS, req.signal);
        touchAgent(id);
        commands = takeCommands(id);
      }
      return { commands };
    },
    { public: true }
  );
}
