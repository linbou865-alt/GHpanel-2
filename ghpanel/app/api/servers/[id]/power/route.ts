import { NextRequest } from 'next/server';
import { handle, HttpError, readJson } from '@/lib/guards';
import {
  cancelRun,
  dispatchWorkflow,
  forceCancelRun,
  GitHubError,
  invalidateRepo,
  listWorkflowRuns,
} from '@/lib/github';
import { agentOnline, agentStatus, enqueue, resetLog } from '@/lib/agents';
import { requireServer } from '@/lib/servers';
import { isActiveRun } from '@/lib/status';
import { buildServerView } from '@/lib/views';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const body = await readJson<{ action?: unknown }>(req);
    const action = body.action;
    if (action !== 'start' && action !== 'restart' && action !== 'stop' && action !== 'kill') {
      throw new HttpError(400, 'Aksi tidak dikenal.');
    }

    if (rec.mode === 'agent') {
      if (!agentOnline(rec.id)) {
        throw new HttpError(409, 'Agent belum tersambung. Jalankan agent di komputermu (Pengaturan > Agent Komputer Sendiri).');
      }
      const state = agentStatus(rec.id);
      const running = state === 'running' || state === 'starting';
      const launch = { repo: rec.repo, ref: rec.ref, startCmd: rec.startCmd || null, local: rec.localFiles === true };
      if (action === 'start') {
        if (running) throw new HttpError(409, 'Server sudah berjalan atau sedang dimulai.');
        resetLog(rec.id);
        enqueue(rec.id, { type: 'start', ...launch });
      } else if (action === 'restart') {
        resetLog(rec.id);
        enqueue(rec.id, { type: 'restart', ...launch });
      } else {
        if (!running) throw new HttpError(409, 'Server tidak sedang berjalan.');
        enqueue(rec.id, { type: action });
      }
      return { ok: true, server: await buildServerView(rec) };
    }

    invalidateRepo(rec.repo);
    const runs = await listWorkflowRuns(rec.repo, rec.workflow, 10);
    const active = runs.filter((r) => isActiveRun(r)).slice(0, 3);

    if (action === 'start') {
      if (active.length > 0) throw new HttpError(409, 'Server sudah berjalan atau sedang dimulai.');
      await dispatchWorkflow(rec.repo, rec.workflow, rec.ref);
    } else if (action === 'stop') {
      if (active.length === 0) throw new HttpError(409, 'Server tidak sedang berjalan.');
      for (const run of active) await cancelRun(rec.repo, run.id);
    } else if (action === 'kill') {
      if (active.length === 0) throw new HttpError(409, 'Server tidak sedang berjalan.');
      for (const run of active) {
        try {
          await forceCancelRun(rec.repo, run.id);
        } catch (err) {
          if (err instanceof GitHubError && (err.status === 409 || err.status === 404)) {
            await cancelRun(rec.repo, run.id);
          } else {
            throw err;
          }
        }
      }
    } else {
      for (const run of active) {
        try {
          await cancelRun(rec.repo, run.id);
        } catch (err) {
          if (!(err instanceof GitHubError && err.status === 409)) throw err;
        }
      }
      await dispatchWorkflow(rec.repo, rec.workflow, rec.ref);
    }

    invalidateRepo(rec.repo);
    return { ok: true, server: await buildServerView(rec) };
  });
}
