'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { confirmDialog, showErrorToast, showInfoToast } from '@/lib/toast';
import { Skeleton } from './skeletons';
import { usePanel } from './panel-shell';

interface AdminUser {
  id: string;
  login: string;
  name: string | null;
  avatar: string;
  role: 'admin' | 'user';
  banned: boolean;
  servers: number;
  createdAt: string;
  lastLoginAt: string;
}

const btn =
  'h-7 px-2.5 rounded-control border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50';

export default function AdminUsers() {
  const { user: me } = usePanel();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ users: AdminUser[] }>('/api/admin/users');
      setUsers(res.users);
    } catch (err) {
      showErrorToast('Gagal memuat user', errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleBan(u: AdminUser) {
    setBusy(u.id);
    try {
      await apiFetch('/api/admin/users', { method: 'PATCH', body: JSON.stringify({ id: u.id, banned: !u.banned }) });
      showInfoToast(u.banned ? 'User dibuka blokirnya' : 'User diblokir', u.login);
      await load();
    } catch (err) {
      showErrorToast('Gagal', errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function remove(u: AdminUser) {
    const ok = await confirmDialog({
      title: `Hapus ${u.login}?`,
      text: 'Akun dan daftar servernya dihapus dari panel. Repo di GitHub tidak disentuh.',
      confirmText: 'Hapus',
      destructive: true,
    });
    if (!ok) return;
    setBusy(u.id);
    try {
      await apiFetch(`/api/admin/users?id=${encodeURIComponent(u.id)}`, { method: 'DELETE' });
      showInfoToast('User dihapus', u.login);
      await load();
    } catch (err) {
      showErrorToast('Gagal', errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5 max-w-5xl mx-auto pb-10">
      <div className="flex items-end justify-between gap-3 pb-4 border-b border-border-alpha-14">
        <div>
          <div className="text-xs font-mono text-text-tertiary uppercase">Admin</div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight mt-0.5">Kelola User</h1>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className={`${btn} border-border-alpha-14 hover:bg-fill inline-flex items-center gap-1.5`}
        >
          <RefreshCw className="w-3 h-3" /> Muat ulang
        </button>
      </div>

      <div className="bg-fill-subtle/55 border border-border-alpha-14 rounded-item divide-y divide-border-alpha-14">
        {users === null ? (
          <div className="p-4 space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : users.length === 0 ? (
          <div className="p-6 text-xs text-text-tertiary">Belum ada user.</div>
        ) : (
          users.map((u) => (
            <div key={u.id} className="p-3.5 flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u.avatar} alt="" className="w-8 h-8 rounded-full bg-fill-hover shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                  <span className="truncate">{u.name || u.login}</span>
                  {u.role === 'admin' && (
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded-control bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                      admin
                    </span>
                  )}
                  {u.banned && (
                    <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded-control bg-red-500/15 text-red-500 border border-red-500/30">
                      diblokir
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-text-tertiary font-mono truncate">
                  @{u.login} · {u.servers} server · masuk {formatDateTime(u.lastLoginAt)}
                </div>
              </div>
              {u.login !== me.login && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy === u.id}
                    onClick={() => void toggleBan(u)}
                    className={`${btn} border-border-alpha-33 hover:bg-fill-hover`}
                  >
                    {u.banned ? 'Buka blokir' : 'Blokir'}
                  </button>
                  <button
                    type="button"
                    disabled={busy === u.id}
                    onClick={() => void remove(u)}
                    className={`${btn} border-red-500/30 text-red-500 hover:bg-red-500/10`}
                  >
                    Hapus
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
