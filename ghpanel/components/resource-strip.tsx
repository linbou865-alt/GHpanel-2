'use client';

import React, { useId } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp, Cpu, MemoryStick } from 'lucide-react';
import type { AgentMetrics, MetricSample } from '@/lib/types';
import { Panel } from './ui';

function fmtBytes(n: number | null): string {
  if (n === null) return '—';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 ** 3) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

function fmtRate(n: number | null): string {
  return n === null ? '—' : `${fmtBytes(n)}/s`;
}

const W = 100;
const H = 32;

/** Grafik kecil. `max` tetap (CPU, memori) atau otomatis (jaringan). */
function Sparkline({ values, max, color }: { values: Array<number | null>; max: number; color: string }) {
  const gid = useId();
  const pts = values.map((v, i) => ({ i, v }));
  const n = Math.max(1, values.length - 1);
  const x = (i: number) => (i / n) * W;
  const y = (v: number) => H - 2 - (Math.min(v, max) / max) * (H - 4);

  // putus garis di titik yang datanya tidak ada
  const segs: Array<Array<{ i: number; v: number }>> = [];
  let cur: Array<{ i: number; v: number }> = [];
  for (const p of pts) {
    if (p.v === null) {
      if (cur.length) segs.push(cur);
      cur = [];
    } else cur.push({ i: p.i, v: p.v });
  }
  if (cur.length) segs.push(cur);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <line x1="0" x2={W} y1={H - 1} y2={H - 1} stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      {segs.map((seg, k) => {
        const line = seg.map((p) => `${x(p.i).toFixed(2)},${y(p.v).toFixed(2)}`).join(' ');
        const area = `${x(seg[0].i).toFixed(2)},${H} ${line} ${x(seg[seg.length - 1].i).toFixed(2)},${H}`;
        return (
          <g key={k}>
            {seg.length > 1 && <polygon points={area} fill={`url(#${gid})`} />}
            <polyline
              points={line}
              fill="none"
              stroke={color}
              strokeWidth="1.6"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        );
      })}
    </svg>
  );
}

function Cell({
  icon,
  label,
  value,
  sub,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-text-secondary">
          {icon}
          <span>{label}</span>
        </div>
        <div className="mt-1 text-[19px] font-semibold leading-none tracking-tight text-text-primary tabular-nums truncate">
          {value}
        </div>
        <div className="mt-1.5 text-[11px] text-text-tertiary tabular-nums truncate">{sub}</div>
      </div>
      <div className="h-10 w-[42%] min-w-[84px] shrink-0 text-text-primary">{children}</div>
    </div>
  );
}

const last = (s: MetricSample[]) => s[s.length - 1];

/**
 * CPU, memori, dan jaringan komputer/HP yang jadi server (mode agent).
 * Angka milik seluruh perangkat, bukan hanya proses bot.
 */
export default function ResourceStrip({ metrics, online }: { metrics: AgentMetrics | undefined; online: boolean }) {
  const samples = metrics?.samples ?? [];
  const now = samples.length ? last(samples) : null;

  const cpu = now?.cpu ?? null;
  const mem = now?.mem ?? null;
  const memTotal = metrics?.memTotal ?? null;
  const rx = now?.rx ?? null;
  const tx = now?.tx ?? null;
  const net = rx === null && tx === null ? null : (rx ?? 0) + (tx ?? 0);

  const netSeries = samples.map((s) => (s.rx === null && s.tx === null ? null : (s.rx ?? 0) + (s.tx ?? 0)));
  const netMax = Math.max(1024, ...netSeries.map((v) => v ?? 0));

  const waiting = !now;
  const placeholder = waiting ? (online ? 'Mengumpulkan data...' : 'Agent offline') : null;

  return (
    <Panel
      variant="card"
      aria-label="Resource komputer"
      className={`stagger-in grid grid-cols-1 divide-y divide-border-alpha-14 sm:grid-cols-3 sm:divide-x sm:divide-y-0 ${
        online ? '' : 'opacity-60'
      }`}
    >
      <Cell
        icon={<Cpu className="h-3.5 w-3.5" />}
        label="CPU"
        value={cpu === null ? '—' : `${cpu.toFixed(1)}%`}
        sub={
          placeholder ??
          (cpu === null
            ? 'tidak tersedia di perangkat ini'
            : `${metrics?.cores ? `${metrics.cores} core` : ''}${metrics?.cpuScope === 'processes' ? ' · hanya proses di perangkat ini' : ''}`.replace(/^ · /, ''))
        }
      >
        <Sparkline values={samples.map((s) => s.cpu)} max={100} color="var(--accent-brand-text)" />
      </Cell>
      <Cell
        icon={<MemoryStick className="h-3.5 w-3.5" />}
        label="Memory"
        value={fmtBytes(mem)}
        sub={placeholder ?? (memTotal ? `dari ${fmtBytes(memTotal)}` : 'tidak tersedia')}
      >
        <Sparkline values={samples.map((s) => s.mem)} max={memTotal ?? Math.max(1, ...samples.map((s) => s.mem ?? 0))} color="#38bdf8" />
      </Cell>
      <Cell
        icon={<ArrowDownUp className="h-3.5 w-3.5" />}
        label="Network"
        value={fmtRate(net)}
        sub={
          placeholder ??
          (net === null ? (
            'tidak tersedia di perangkat ini'
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-flex items-center"><ArrowDown className="h-3 w-3" />{fmtRate(rx)}</span>
              <span className="inline-flex items-center"><ArrowUp className="h-3 w-3" />{fmtRate(tx)}</span>
              {metrics?.netScope === 'agent' && <span>· hanya trafik agent</span>}
            </span>
          ))
        }
      >
        <Sparkline values={netSeries} max={netMax} color="#f59e0b" />
      </Cell>
    </Panel>
  );
}
