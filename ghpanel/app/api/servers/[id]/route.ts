import { NextRequest } from 'next/server';
import { actor } from '@/lib/ctx';
import { listServers, removeServer, updateServer } from '@/lib/db';
import { handle, HttpError, readJson } from '@/lib/guards';
import { invalidateRepo } from '@/lib/github';
import { requireServer } from '@/lib/servers';
import { forgetAgent } from '@/lib/agents';
import { buildServerView } from '@/lib/views';
import { cleanName, REF_RE, REPO_RE, WORKFLOW_RE } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    return { server: await buildServerView(rec) };
  });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const body = await readJson<{ name?: unknown; repo?: unknown; workflow?: unknown; ref?: unknown }>(req);
    const patch: { name?: string; repo?: string; workflow?: string; ref?: string } = {};

    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (!name) throw new HttpError(400, 'Nama server tidak valid.');
      patch.name = name;
    }
    if (body.repo !== undefined) {
      if (typeof body.repo !== 'string' || !REPO_RE.test(body.repo.trim())) {
        throw new HttpError(400, 'Repo harus berformat owner/nama.');
      }
      patch.repo = body.repo.trim();
    }
    if (body.workflow !== undefined) {
      if (typeof body.workflow !== 'string' || !WORKFLOW_RE.test(body.workflow.trim())) {
        throw new HttpError(400, 'Nama file workflow harus berakhiran .yml atau .yaml.');
      }
      patch.workflow = body.workflow.trim();
    }
    if (body.ref !== undefined) {
      if (typeof body.ref !== 'string' || !REF_RE.test(body.ref.trim())) {
        throw new HttpError(400, 'Nama branch tidak valid.');
      }
      patch.ref = body.ref.trim();
    }

    if (patch.repo || patch.workflow) {
      const repo = patch.repo ?? rec.repo;
      const workflow = patch.workflow ?? rec.workflow;
      const list = await listServers(actor().id);
      if (list.some((s) => s.id !== rec.id && s.repo.toLowerCase() === repo.toLowerCase() && s.workflow === workflow)) {
        throw new HttpError(409, 'Repo dan workflow ini sudah dipakai server lain.');
      }
    }

    const updated = await updateServer(id, actor().id, patch);
    if (!updated) throw new HttpError(404, 'Server tidak ditemukan.');
    invalidateRepo(rec.repo);
    invalidateRepo(updated.repo);
    return { server: await buildServerView(updated) };
  });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    await requireServer(id);
    await removeServer(id, actor().id);
    forgetAgent(id);
    return { ok: true };
  });
}
