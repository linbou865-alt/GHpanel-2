import { NextRequest } from 'next/server';
import { actor } from '@/lib/ctx';
import { updateServer } from '@/lib/db';
import { handle, HttpError, readJson } from '@/lib/guards';
import { deleteSecret, GitHubError, setSecret } from '@/lib/github';
import { requireServer } from '@/lib/servers';
import { isLocalOnly } from '@/lib/local-files';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const MAX_LEN = 1000;

/**
 * Ubah startup command. Disimpan sebagai secret START_CMD di repo
 * (dibaca workflow saat Start) dan disalin ke panel supaya bisa ditampilkan.
 * Kosong = kembali ke default (workflow cari file bot sendiri).
 */
export async function PUT(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const body = await readJson<{ command?: unknown }>(req);
    if (typeof body.command !== 'string') throw new HttpError(400, 'Command wajib berupa teks.');
    const command = body.command.trim();
    if (command.length > MAX_LEN) throw new HttpError(400, `Command terlalu panjang (maks ${MAX_LEN} karakter).`);
    if (/[\u0000-\u001f\u007f]/.test(command)) {
      throw new HttpError(400, 'Command harus satu baris. Pakai && untuk menyambung beberapa perintah.');
    }

    if (isLocalOnly(rec)) {
      await updateServer(rec.id, actor().id, { startCmd: command });
      return { ok: true, startCmd: command || null };
    }

    if (command === '') {
      try {
        await deleteSecret(rec.repo, 'START_CMD');
      } catch (err) {
        if (!(err instanceof GitHubError && err.status === 404)) throw err;
      }
      await updateServer(rec.id, actor().id, { startCmd: '' });
      return { ok: true, startCmd: null };
    }

    await setSecret(rec.repo, 'START_CMD', command);
    await updateServer(rec.id, actor().id, { startCmd: command });
    return { ok: true, startCmd: command };
  });
}
