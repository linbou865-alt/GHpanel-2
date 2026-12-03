import { NextRequest } from 'next/server';
import { handle, HttpError, readJson } from '@/lib/guards';
import { actor } from '@/lib/ctx';
import { updateServer } from '@/lib/db';
import { deleteSecret, listSecrets, setSecret } from '@/lib/github';
import { requireServer } from '@/lib/servers';
import { isLocalOnly } from '@/lib/local-files';
import { SECRET_RE } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

function secretName(input: unknown): string {
  if (typeof input !== 'string') throw new HttpError(400, 'Nama secret wajib diisi.');
  const name = input.trim().toUpperCase();
  if (!SECRET_RE.test(name)) {
    throw new HttpError(400, 'Nama secret hanya huruf, angka, underscore, dan tidak diawali angka.');
  }
  if (name.startsWith('GITHUB_')) throw new HttpError(400, 'Nama secret tidak boleh diawali GITHUB_.');
  return name;
}

export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    if (isLocalOnly(rec)) return { secrets: [] };
    return { secrets: await listSecrets(rec.repo) };
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    if (isLocalOnly(rec)) throw new HttpError(409, 'Server lokal tidak punya secret GitHub. Pakai file agent.env di komputermu.');
    const body = await readJson<{ name?: unknown; value?: unknown }>(req);
    const name = secretName(body.name);
    if (typeof body.value !== 'string' || body.value.length === 0) {
      throw new HttpError(400, 'Nilai secret wajib diisi.');
    }
    if (body.value.length > 48 * 1024) throw new HttpError(413, 'Nilai secret terlalu besar (maks 48 KB).');
    await setSecret(rec.repo, name, body.value);
    if (name === 'START_CMD') await updateServer(rec.id, actor().id, { startCmd: body.value.slice(0, 1000) });
    return { ok: true, name };
  });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    if (isLocalOnly(rec)) throw new HttpError(409, 'Server lokal tidak punya secret GitHub.');
    const body = await readJson<{ name?: unknown }>(req);
    const name = secretName(body.name);
    await deleteSecret(rec.repo, name);
    if (name === 'START_CMD') await updateServer(rec.id, actor().id, { startCmd: '' });
    return { ok: true };
  });
}
