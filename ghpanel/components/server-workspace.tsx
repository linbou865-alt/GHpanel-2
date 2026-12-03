'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { runtimeLabel } from '@/lib/format';
import type { ServerView } from '@/lib/types';
import { usePanel, type ServerTab } from './panel-shell';
import ServerConsoleTab from './server-console';
import ServerFilesTab from './server-files';
import ServerSettingsTab from './server-settings';
import { ServerWorkspaceSkeleton } from './skeletons';

interface Props {
  serverId: string;
  activeTab: ServerTab;
}

export default function ServerWorkspaceView({ serverId, activeTab }: Props) {
  const { servers, loadingData, upsertServer } = usePanel();
  const server = servers.find((s) => s.id === serverId) || null;
  const [lookup, setLookup] = useState<{ id: string; missing: boolean } | null>(null);

  useEffect(() => {
    if (server || loadingData || lookup?.id === serverId) return;
    let active = true;
    apiFetch<{ server: ServerView }>(`/api/servers/${encodeURIComponent(serverId)}`)
      .then((res) => {
        if (!active) return;
        upsertServer(res.server);
        setLookup({ id: serverId, missing: false });
      })
      .catch(() => {
        if (active) setLookup({ id: serverId, missing: true });
      });
    return () => {
      active = false;
    };
  }, [server, loadingData, lookup, serverId, upsertServer]);

  if (!server) {
    if (loadingData || lookup?.id !== serverId) return <ServerWorkspaceSkeleton />;
    return (
      <div className="py-16 px-4 rounded-item border border-border-alpha-14 text-center space-y-3 bg-fill-subtle max-w-xl mx-auto mt-8">
        <div className="text-sm font-semibold text-text-primary">Server tidak ditemukan</div>
        <p className="text-xs text-text-tertiary">Server mungkin sudah dihapus dari panel.</p>
        <div className="pt-2">
          <Link
            href="/"
            className="h-8 px-4 rounded-control bg-btn-primary-bg text-btn-primary-text text-xs font-medium inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Daftar Server</span>
          </Link>
        </div>
      </div>
    );
  }

  const encodedId = encodeURIComponent(server.id);
  const mobileTabs: { id: ServerTab; href: string; label: string }[] = [
    { id: 'console', href: `/server/${encodedId}`, label: 'Console' },
    { id: 'files', href: `/server/${encodedId}/files`, label: 'File Manager' },
    { id: 'settings', href: `/server/${encodedId}/settings`, label: 'Pengaturan' },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-border-alpha-14">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-mono text-text-tertiary">
            <span className="uppercase">{runtimeLabel(server.runtime, server.language)}</span>
            <span>·</span>
            <span className="truncate">{server.localOnly ? 'komputer sendiri' : server.repo}</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight mt-0.5 text-text-primary truncate">
            {server.name}
          </h1>
        </div>

        <div className="flex lg:hidden items-center gap-1 overflow-x-auto pb-1">
          {mobileTabs.map((tab) => (
            <Link
              key={tab.id}
              href={tab.href}
              className={`h-7 px-3 rounded-control text-xs font-medium whitespace-nowrap shrink-0 inline-flex items-center ${
                activeTab === tab.id
                  ? 'bg-btn-primary-bg text-btn-primary-text'
                  : 'text-text-secondary hover:bg-fill-hover'
              }`}
            >
              {tab.label}
            </Link>
          ))}
        </div>
      </div>

      {activeTab === 'console' && <ServerConsoleTab key={server.id} server={server} />}
      {activeTab === 'files' && <ServerFilesTab key={server.id} server={server} />}
      {activeTab === 'settings' && <ServerSettingsTab key={server.id} server={server} />}
    </div>
  );
}
