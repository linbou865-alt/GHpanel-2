import { NextRequest } from 'next/server';
import { roleOf } from '@/lib/auth';
import { actor } from '@/lib/ctx';
import { deleteUser, listUsers, setBanned } from '@/lib/db';
import { handle, HttpError, readJson } from '@/lib/guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return handle(
    req,
    async () => {
      const rows = await listUsers();
      return {
        users: rows.map(({ user, servers }) => ({
          id: user.id,
          login: user.login,
          name: user.name,
          avatar: user.avatar,
          role: roleOf(user),
          banned: user.banned,
          servers,
          createdAt: user.createdAt,
          lastLoginAt: user.lastLoginAt,
        })),
      };
    },
    { admin: true }
  );
}

export async function PATCH(req: NextRequest) {
  return handle(
    req,
    async () => {
      const body = await readJson<{ id?: unknown; banned?: unknown }>(req);
      const id = typeof body.id === 'string' ? body.id : '';
      if (!id || typeof body.banned !== 'boolean') throw new HttpError(400, 'Data tidak valid.');
      if (id === actor().id) throw new HttpError(400, 'Tidak bisa memblokir diri sendiri.');
      if (!(await setBanned(id, body.banned))) throw new HttpError(404, 'User tidak ditemukan.');
      return { ok: true };
    },
    { admin: true }
  );
}

export async function DELETE(req: NextRequest) {
  return handle(
    req,
    async () => {
      const id = req.nextUrl.searchParams.get('id') || '';
      if (!id) throw new HttpError(400, 'ID wajib.');
      if (id === actor().id) throw new HttpError(400, 'Tidak bisa menghapus diri sendiri.');
      if (!(await deleteUser(id))) throw new HttpError(404, 'User tidak ditemukan.');
      return { ok: true };
    },
    { admin: true }
  );
}
