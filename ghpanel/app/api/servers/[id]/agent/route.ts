import { NextRequest } from 'next/server';
import { agentInfo, agentOnline, dropAgentAuth, enqueue, forgetAgent, newAgentToken, readAgentToken } from '@/lib/agents';
import { actor } from '@/lib/ctx';
import { updateServer } from '@/lib/db';
import { handle, HttpError, readJson } from '@/lib/guards';
import { requireServer } from '@/lib/servers';
import { isLocalOnly } from '@/lib/local-files';
import { buildServerView } from '@/lib/views';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Status agent + token (hanya pemilik server). */
export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    return {
      mode: rec.mode === 'agent' ? 'agent' : 'actions',
      agent: agentInfo(rec),
      token: rec.mode === 'agent' ? readAgentToken(rec) : null,
      localFiles: rec.mode === 'agent' && rec.localFiles === true,
      localOnly: isLocalOnly(rec),
    };
  });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const body = await readJson<{ action?: unknown }>(req);
    const action = body.action;

    if (action === 'enable') {
      const patch: { mode: 'agent'; agentTokenEnc?: string } = { mode: 'agent' };
      if (!rec.agentTokenEnc || !readAgentToken(rec)) patch.agentTokenEnc = newAgentToken(rec.id).enc;
      const updated = await updateServer(rec.id, actor().id, patch);
      if (!updated) throw new HttpError(404, 'Server tidak ditemukan.');
      dropAgentAuth();
      return { server: await buildServerView(updated), token: readAgentToken(updated) };
    }

    if (action === 'token') {
      if (rec.mode !== 'agent') throw new HttpError(409, 'Aktifkan mode Komputer Sendiri dulu.');
      const updated = await updateServer(rec.id, actor().id, { agentTokenEnc: newAgentToken(rec.id).enc });
      if (!updated) throw new HttpError(404, 'Server tidak ditemukan.');
      forgetAgent(rec.id); // agent lama tidak bisa masuk lagi
      return { server: await buildServerView(updated), token: readAgentToken(updated) };
    }

    if ((action === 'disable' || action === 'files-github') && isLocalOnly(rec)) {
      throw new HttpError(409, 'Server ini tidak punya repo GitHub. Buat server baru kalau mau pakai GitHub.');
    }

    if (action === 'disable') {
      const updated = await updateServer(rec.id, actor().id, { mode: 'actions', localFiles: false });
      if (!updated) throw new HttpError(404, 'Server tidak ditemukan.');
      forgetAgent(rec.id);
      return { server: await buildServerView(updated), token: null };
    }

    if (action === 'files-local' || action === 'files-github') {
      if (rec.mode !== 'agent') throw new HttpError(409, 'Aktifkan mode Komputer Sendiri dulu.');
      const updated = await updateServer(rec.id, actor().id, { localFiles: action === 'files-local' });
      if (!updated) throw new HttpError(404, 'Server tidak ditemukan.');
      return { server: await buildServerView(updated), token: readAgentToken(updated) };
    }

    if (action === 'shutdown') {
      if (rec.mode !== 'agent') throw new HttpError(409, 'Aktifkan mode Komputer Sendiri dulu.');
      if (!agentOnline(rec.id)) throw new HttpError(409, 'Agent tidak sedang tersambung.');
      enqueue(rec.id, { type: 'shutdown' });
      return { server: await buildServerView(rec), token: readAgentToken(rec) };
    }

    throw new HttpError(400, 'Aksi tidak dikenal.');
  });
}
