'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Plus, Search } from 'lucide-react';
import { usePanel } from './panel-shell';
import { Badge, Button, Panel, SegmentedControl, TextInput, type BadgeTone } from './ui';
import { DashboardContentSkeleton } from './skeletons';
import { formatDuration, runtimeLabel, timeAgo } from '@/lib/format';
import { statusLabel } from '@/lib/status';
import type { ServerStatus } from '@/lib/types';

export function statusBadgeClass(status: ServerStatus): string {
  switch (status) {
    case 'running':
      return 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400';
    case 'error':
      return 'bg-accent-primary/12 text-accent-primary';
    case 'starting':
      return 'bg-amber-500/14 text-amber-600 dark:text-amber-400';
    default:
      return 'bg-fill text-text-secondary';
  }
}

function statusTone(status: ServerStatus): BadgeTone {
  return status === 'running' ? 'success' : status === 'error' ? 'danger' : status === 'starting' ? 'warning' : 'neutral';
}

export default function ServersDashboardView() {
  const { servers, loadingData, openCreateModal } = usePanel();
  const [searchQuery, setSearchQuery] = useState('');
  const [runtimeFilter, setRuntimeFilter] = useState<'all' | 'nodejs' | 'python' | 'rust'>('all');

  const filteredServers = useMemo(() => {
    return servers.filter((srv) => {
      if (runtimeFilter !== 'all' && srv.runtime !== runtimeFilter) return false;
      const q = searchQuery.trim().toLowerCase();
      if (q) {
        return srv.name.toLowerCase().includes(q) || srv.repo.toLowerCase().includes(q);
      }
      return true;
    });
  }, [servers, runtimeFilter, searchQuery]);

  if (loadingData && servers.length === 0) return <DashboardContentSkeleton />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <TextInput
          type="search"
          aria-label="Cari server"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Cari nama atau repo server..."
          icon={<Search className="w-3.5 h-3.5" />}
          size="sm"
          wrapperClassName="flex-1 sm:max-w-sm"
        />
        <SegmentedControl
          ariaLabel="Filter runtime server"
          value={runtimeFilter}
          onChange={setRuntimeFilter}
          options={[
            { value: 'all', label: 'Semua Runtime' },
            { value: 'nodejs', label: 'Node.js' },
            { value: 'python', label: 'Python' },
            { value: 'rust', label: 'Rust' },
          ]}
        />
      </div>

      {filteredServers.length === 0 ? (
        servers.length === 0 ? (
          <section aria-label="Server kamu" className="space-y-3 page-transition">
            <h2 className="text-[13px] font-semibold text-text-primary">Server kamu</h2>
            <Panel variant="card" className="py-16 px-4 flex flex-col items-center text-center">
              <div className="w-10 h-10 rounded-item border border-border-alpha-33 flex items-center justify-center text-text-secondary">
                <Plus className="w-4 h-4" />
              </div>
              <div className="mt-4 text-[13px] font-semibold text-text-primary">Belum ada server</div>
              <p className="mt-1 text-[13px] text-text-secondary">Deploy server gratis dalam hitungan menit.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-1.5 max-w-md">
                {['Node.js', 'Python', 'Rust'].map((lang) => (
                  <span
                    key={lang}
                    className="h-6 px-2.5 rounded-full border border-border-alpha-14 bg-fill-subtle text-[10px] font-semibold text-text-secondary inline-flex items-center"
                  >
                    {lang}
                  </span>
                ))}
              </div>
              <div className="mt-6">
                <Button onClick={openCreateModal}>
                  <span>Buat server pertamamu</span>
                </Button>
              </div>
            </Panel>
          </section>
        ) : (
          <Panel variant="card" className="py-16 px-4 text-center space-y-3 page-transition">
            <div className="text-[15px] font-semibold text-text-primary">Tidak ada server yang cocok</div>
            <p className="text-[13px] text-text-secondary max-w-sm mx-auto">Coba ubah kata kunci atau filter runtime.</p>
          </Panel>
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredServers.map((srv, i) => (
            <Link
              key={srv.id}
              href={`/server/${encodeURIComponent(srv.id)}`}
              style={{ '--i': Math.min(i, 12) } as React.CSSProperties}
              className="stagger-in group bg-fill-subtle hover:bg-fill border border-border-alpha-14 rounded-item p-4 flex flex-col justify-between transition-[background-color,transform] duration-200 active:scale-[0.985]"
            >
              <div className="space-y-3 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono text-text-tertiary uppercase truncate">
                      {runtimeLabel(srv.runtime, srv.language)} · {srv.localOnly ? 'komputer sendiri' : srv.repo}
                    </div>
                    <h3 className="text-sm font-bold text-text-primary mt-0.5 truncate">
                      {srv.name}
                    </h3>
                  </div>
                  <Badge tone={statusTone(srv.status)} dot pulse={srv.status === 'starting'} className="shrink-0">
                    {statusLabel(srv.status)}
                  </Badge>
                </div>

                <div className="p-2 rounded-control bg-fill font-mono text-[11px] text-text-secondary truncate">
                  {srv.error ? srv.error : srv.localOnly ? 'File lokal di komputermu' : `.github/workflows/${srv.workflow} · ${srv.ref}`}
                </div>
              </div>

              <div className="pt-4 mt-4 border-t border-border-alpha-14 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-mono text-text-tertiary text-[11px] flex items-center gap-2 min-w-0">
                  {srv.status === 'running' ? (
                    <>
                      <span>UP: {formatDuration(srv.uptimeSeconds)}</span>
                      <span>·</span>
                      <span>RUN: #{srv.run?.number ?? '-'}</span>
                    </>
                  ) : srv.run ? (
                    <>
                      <span>RUN: #{srv.run.number}</span>
                      <span>·</span>
                      <span>{timeAgo(srv.run.updatedAt)}</span>
                    </>
                  ) : (
                    <span>Belum pernah jalan</span>
                  )}
                </div>
                <span className="font-medium text-text-primary text-xs shrink-0 transition-transform duration-200 group-hover:translate-x-0.5">
                  Kelola &rarr;
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
