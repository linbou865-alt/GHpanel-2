'use client';

import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ChevronsRight, ExternalLink, Play, RotateCw, Skull, Square, Trash2 } from 'lucide-react';
import { ApiError, apiFetch, errorMessage } from '@/lib/api';
import { parseLogLine } from '@/lib/console-format';
import { formatDuration, formatShortDuration, timeAgo } from '@/lib/format';
import { statusLabel } from '@/lib/status';
import { confirmDialog, showErrorToast, showInfoToast, showSuccessToast } from '@/lib/toast';
import type { ConsoleSnapshot, PowerAction, RunSummary, ServerStatus, ServerView } from '@/lib/types';
import { usePanel } from './panel-shell';
import ResourceStrip from './resource-strip';
import { Skeleton } from './skeletons';
import { Badge, Button, Panel, SectionTitle, TextInput, type BadgeTone } from './ui';

const LogLine = memo(function LogLine({ raw }: { raw: string }) {
  const parsed = useMemo(() => parseLogLine(raw), [raw]);
  if (parsed.kind === 'hidden') return null;
  return (
    <div className="font-mono whitespace-pre-wrap break-words min-h-5 text-text-primary">
      {parsed.time && <span className="text-text-tertiary select-none">[{parsed.time}] </span>}
      {parsed.segments.map((seg, i) => (
        <span key={i} className={seg.className}>
          {seg.text}
        </span>
      ))}
    </div>
  );
});

function useNow(intervalMs: number, enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs, enabled]);
  return now;
}

function runDotClass(run: RunSummary): string {
  if (run.status !== 'completed') return 'bg-cyan-400';
  if (run.conclusion === 'success') return 'bg-emerald-500';
  if (run.conclusion === 'failure' || run.conclusion === 'timed_out') return 'bg-red-500';
  return 'bg-text-tertiary';
}

function runLabel(run: RunSummary): string {
  if (run.status === 'in_progress') return 'berjalan';
  if (run.status !== 'completed') return 'antre';
  switch (run.conclusion) {
    case 'success':
      return 'selesai';
    case 'failure':
      return 'gagal';
    case 'cancelled':
      return 'dibatalkan';
    case 'timed_out':
      return 'timeout';
    default:
      return run.conclusion ?? 'selesai';
  }
}


function StatCard({ label, index, children }: { label: string; index: number; children: React.ReactNode }) {
  return (
    <Panel variant="card" className="stagger-in px-3.5 py-2.5 min-w-0" style={{ '--i': index } as React.CSSProperties}>
      <div className="text-[11px] font-medium text-text-tertiary truncate">{label}</div>
      <div className="text-sm sm:text-[15px] font-mono font-semibold text-text-primary tabular-nums mt-0.5 truncate">
        {children}
      </div>
    </Panel>
  );
}

function runTone(run: RunSummary): BadgeTone {
  if (run.status !== 'completed') return 'warning';
  if (run.conclusion === 'success') return 'success';
  if (run.conclusion === 'failure' || run.conclusion === 'timed_out') return 'danger';
  return 'neutral';
}
export default function ServerConsoleTab({ server }: { server: ServerView }) {
  const { upsertServer, refresh } = usePanel();
  const [snap, setSnap] = useState<ConsoleSnapshot | null>(null);
  const [cleared, setCleared] = useState<{ runId: number; count: number } | null>(null);
  const [power, setPower] = useState<PowerAction | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const terminalRef = useRef<HTMLDivElement>(null);
  const fetchNowRef = useRef<() => void>(() => undefined);
  const statusRef = useRef<ServerStatus>(server.status);
  const isAgent = server.mode === 'agent';
  const cursorRef = useRef<{ after: number | null; gen: number | null }>({ after: null, gen: null });
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const historyRef = useRef<{ items: string[]; idx: number }>({ items: [], idx: 0 });

  const status: ServerStatus = power ? (power === 'stop' || power === 'kill' ? 'offline' : 'starting') : (snap?.status ?? server.status);
  statusRef.current = snap?.status ?? server.status;

  // polling console
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    cursorRef.current = { after: null, gen: null };

    async function tick() {
      if (!active) return;
      if (!document.hidden) {
        try {
          const url = `/api/servers/${encodeURIComponent(server.id)}/console`;
          if (isAgent) {
            // agent: log dikirim bertahap (hanya baris baru)
            const c = cursorRef.current;
            const qs = c.after !== null && c.gen !== null ? `?after=${c.after}&gen=${c.gen}` : '';
            const data = await apiFetch<ConsoleSnapshot>(url + qs);
            cursorRef.current = { after: data.cursor ?? null, gen: data.gen ?? null };
            if (active) {
              setSnap((prev) =>
                !prev || data.reset ? data : { ...data, lines: [...prev.lines, ...data.lines].slice(-2000) }
              );
            }
          } else {
            const data = await apiFetch<ConsoleSnapshot>(url);
            if (active) setSnap(data);
          }
        } catch (err) {
          if (active && err instanceof ApiError && err.status !== 401) {
            setSnap((prev) =>
              prev
                ? { ...prev, note: err.message }
                : { status: 'error', run: null, lines: [], note: err.message }
            );
          }
        }
      }
      if (!active) return;
      const busy = statusRef.current === 'running' || statusRef.current === 'starting';
      timer = setTimeout(tick, isAgent ? (busy ? 1000 : 3000) : busy ? 5000 : 15000);
    }

    fetchNowRef.current = () => {
      if (timer) clearTimeout(timer);
      void tick();
    };
    void tick();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [server.id, isAgent]);

  const lines = useMemo(() => {
    if (!snap) return [];
    if (cleared && snap.run && cleared.runId === snap.run.id) return snap.lines.slice(cleared.count);
    return snap.lines;
  }, [snap, cleared]);

  useEffect(() => {
    if (autoScroll && terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [lines, autoScroll]);

  function handleScroll() {
    const el = terminalRef.current;
    if (!el) return;
    setAutoScroll(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  }

  function jumpToBottom() {
    setAutoScroll(true);
    if (terminalRef.current) terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
  }

  const runPower = useCallback(
    async (action: PowerAction) => {
      if (action === 'kill' || action === 'stop') {
        const ok = await confirmDialog({
          title: action === 'kill' ? 'Kill paksa server?' : 'Hentikan server?',
          text: isAgent
            ? action === 'kill'
              ? 'Proses di komputermu dimatikan paksa. Gunakan hanya kalau Stop tidak berhasil.'
              : 'Proses di komputermu dihentikan. Bot berhenti sampai kamu Start lagi.'
            : action === 'kill'
            ? 'Run di GitHub Actions akan dibatalkan paksa. Gunakan hanya kalau Stop tidak berhasil.'
            : 'Run di GitHub Actions akan dibatalkan. Bot berhenti sampai kamu Start lagi atau cron jalan.',
          confirmText: action === 'kill' ? 'Kill' : 'Stop',
          destructive: true,
        });
        if (!ok) return;
      }
      setPower(action);
      try {
        const res = await apiFetch<{ server: ServerView }>(
          `/api/servers/${encodeURIComponent(server.id)}/power`,
          { method: 'POST', body: JSON.stringify({ action }) }
        );
        upsertServer(res.server);
        showSuccessToast(
          action === 'start' ? 'Start dikirim' : action === 'restart' ? 'Restart dikirim' : 'Stop dikirim',
          action === 'stop' || action === 'kill'
            ? undefined
            : isAgent
            ? 'Agent menyiapkan server di komputermu.'
            : 'Runner GitHub butuh beberapa detik untuk mulai.'
        );
        setTimeout(() => fetchNowRef.current(), isAgent ? 500 : 2500);
      } catch (err) {
        showErrorToast('Aksi gagal', errorMessage(err));
        void refresh();
      } finally {
        setPower(null);
      }
    },
    [server.id, upsertServer, refresh, isAgent]
  );

  async function sendInput(e: React.FormEvent) {
    e.preventDefault();
    if (!isAgent || status !== 'running' || sending) return;
    const text = input;
    setSending(true);
    try {
      await apiFetch(`/api/servers/${encodeURIComponent(server.id)}/stdin`, {
        method: 'POST',
        body: JSON.stringify({ data: text }),
      });
      const h = historyRef.current;
      if (text && h.items[h.items.length - 1] !== text) h.items.push(text);
      h.idx = h.items.length;
      setInput('');
      fetchNowRef.current();
    } catch (err) {
      showErrorToast('Input gagal', errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  function onInputKey(e: React.KeyboardEvent<HTMLInputElement>) {
    const h = historyRef.current;
    if (e.key === 'ArrowUp' && h.items.length > 0) {
      e.preventDefault();
      h.idx = Math.max(0, h.idx - 1);
      setInput(h.items[h.idx] ?? '');
    } else if (e.key === 'ArrowDown' && h.items.length > 0) {
      e.preventDefault();
      h.idx = Math.min(h.items.length, h.idx + 1);
      setInput(h.items[h.idx] ?? '');
    }
  }

  const active = status === 'running' || status === 'starting';
  const canType = isAgent && status === 'running';
  const canStart = !power && !active;
  const canRestart = !power;
  const canStop = !power && active;
  const canKill = !power && active;

  const run = snap?.run ?? server.run;
  const receivedAtRef = useRef(Date.now());
  const lastServerRef = useRef(server);
  if (lastServerRef.current !== server) {
    lastServerRef.current = server;
    receivedAtRef.current = Date.now();
  }
  // agent: status live dari console, jadi uptime dihitung dari saat status running terlihat
  const liveRunning = isAgent ? status === 'running' : server.status === 'running';
  const now = useNow(1000, liveRunning);
  const runningSinceRef = useRef<number | null>(null);
  if (isAgent) {
    if (!liveRunning) runningSinceRef.current = null;
    else if (runningSinceRef.current === null) {
      runningSinceRef.current = Date.now() - (server.status === 'running' ? server.uptimeSeconds * 1000 : 0);
    }
  }
  const elapsed = server.status === 'running' ? Math.max(0, (now - receivedAtRef.current) / 1000) : 0;
  const uptime = isAgent
    ? runningSinceRef.current === null
      ? 0
      : Math.max(0, (now - runningSinceRef.current) / 1000)
    : server.status === 'running'
    ? server.uptimeSeconds + elapsed
    : 0;
  const remaining =
    server.status === 'running' && server.remainingSeconds !== null
      ? Math.max(0, server.remainingSeconds - elapsed)
      : null;

  const statusTone: BadgeTone =
    status === 'running' ? 'success' : status === 'error' ? 'danger' : status === 'starting' ? 'warning' : 'neutral';

  const runs = server.runs;
  const maxDuration = Math.max(1, ...runs.map((r) => r.durationSeconds ?? 0));
  const chartRuns = [...runs].reverse();

  return (
    <div className="space-y-4 max-w-5xl mx-auto pb-10">
      <Panel variant="card" className="p-2.5 sm:p-3 grid grid-cols-4 gap-1.5 sm:gap-2">
        <Button variant="primary" size="sm" className="w-full" disabled={!canStart} onClick={() => runPower('start')}>
          <Play className="w-3 h-3 fill-current" />
          <span>Start</span>
        </Button>
        <Button variant="secondary" size="sm" className="w-full" disabled={!canRestart} onClick={() => runPower('restart')}>
          <RotateCw className="w-3 h-3" />
          <span>Restart</span>
        </Button>
        <Button variant="secondary" size="sm" className="w-full" disabled={!canStop} onClick={() => runPower('stop')}>
          <Square className="w-3 h-3" />
          <span>Stop</span>
        </Button>
        <Button
          variant="danger"
          size="sm"
          className="w-full"
          disabled={!canKill}
          onClick={() => runPower('kill')}
          title={isAgent ? 'Matikan paksa proses di komputermu' : 'Batalkan paksa run di GitHub Actions'}
        >
          <Skull className="w-3 h-3" />
          <span>Kill</span>
        </Button>
      </Panel>

      <div className="dark bg-[#0b0c0d] text-text-primary border border-border-alpha-14 rounded-panel overflow-hidden flex flex-col shadow-[0_1px_0_rgba(255,255,255,0.03)_inset]">
        <div className="px-3 sm:px-4 h-10 bg-[#0f1011] border-b border-border-alpha-14 flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 text-xs font-mono">
            <Badge tone={statusTone} dot pulse={status === 'starting'} className="uppercase tracking-wide">
              {statusLabel(status)}
            </Badge>
            {isAgent && (
              <span
                className={`inline-flex items-center gap-1 text-[11px] ${
                  snap?.agentOnline ? 'text-emerald-400' : 'text-text-tertiary'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${snap?.agentOnline ? 'bg-emerald-500' : 'bg-text-tertiary'}`} />
                agent {snap?.agentOnline ? 'online' : 'offline'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 sm:gap-4 text-xs">
            {run && !isAgent && (
              <a
                href={run.url}
                target="_blank"
                rel="noreferrer"
                className="text-text-secondary hover:text-text-primary inline-flex items-center gap-1 transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                <span>GitHub</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                if (isAgent) {
                  setSnap((prev) => (prev ? { ...prev, lines: [] } : prev));
                  showInfoToast('Console dibersihkan');
                  return;
                }
                if (snap?.run) {
                  setCleared({ runId: snap.run.id, count: snap.lines.length });
                  showInfoToast('Console dibersihkan');
                }
              }}
              className="text-text-secondary hover:text-text-primary inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <div
            ref={terminalRef}
            onScroll={handleScroll}
            className="h-[340px] sm:h-[420px] overflow-y-auto overflow-x-hidden p-3 sm:p-4 font-mono text-[12px] leading-5 space-y-0.5 text-text-primary bg-[#0b0c0d]"
          >
            {!snap ? (
              <div className="space-y-2">
                <Skeleton className="h-3.5 w-2/3" />
                <Skeleton className="h-3.5 w-1/2" />
                <Skeleton className="h-3.5 w-3/4" />
              </div>
            ) : lines.length === 0 ? (
              <div className="font-mono whitespace-pre-wrap break-words min-h-5 text-text-tertiary">
                <span className="text-accent-brand-text select-none font-medium">[{isAgent ? 'Agent Daemon' : 'GitHub Daemon'}]: </span>
                <span>
                  {snap.note ??
                    (status === 'running'
                      ? 'Server berjalan, menunggu output...'
                      : status === 'starting'
                      ? 'Menunggu runner GitHub...'
                      : 'Server offline.')}
                </span>
              </div>
            ) : (
              lines.map((raw, i) => <LogLine key={i} raw={raw} />)
            )}
          </div>

          {!autoScroll && lines.length > 0 && (
            <Button
              variant="glass"
              size="sm"
              onClick={jumpToBottom}
              aria-label="Scroll console ke bawah"
              className="absolute bottom-3 right-3 !h-7 !px-2.5 text-[11px]"
            >
              <ArrowDown className="w-3 h-3" />
              <span>Scroll to bottom</span>
            </Button>
          )}
        </div>

        <form onSubmit={(e) => void sendInput(e)}>
          <TextInput
            type="text"
            size="sm"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onInputKey}
            disabled={!canType}
            readOnly={sending}
            maxLength={2000}
            autoComplete="off"
            spellCheck={false}
            aria-label="Input a command"
            icon={<ChevronsRight className={`w-3.5 h-3.5 ${canType ? 'text-accent-brand-text' : 'text-text-tertiary'}`} />}
            placeholder={
              !isAgent
                ? 'stdin tidak tersedia di GitHub Actions. Aktifkan Komputer Sendiri di Pengaturan.'
                : canType
                ? 'Ketik input untuk bot lalu tekan Enter'
                : 'Start server dulu untuk mengirim input'
            }
            className="font-mono text-xs"
            wrapperClassName="h-10 rounded-none border-0 border-t border-border-alpha-14 !bg-[#0f1011] focus-within:!bg-[#0f1011] focus-within:!ring-0 focus-within:!border-transparent px-3.5"
          />
        </form>
      </div>

      {isAgent && <ResourceStrip metrics={snap?.metrics} online={Boolean(snap?.agentOnline)} />}

      <div className="space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
          <StatCard label={server.localOnly ? 'Sumber' : 'Repo'} index={0}>
            {server.localOnly ? (
              'Komputer sendiri'
            ) : (
              <a href={server.repoUrl} target="_blank" rel="noreferrer" className="hover:underline">
                {server.repo}
              </a>
            )}
          </StatCard>
          <StatCard label="Uptime" index={1}>
            {formatDuration(uptime)}
          </StatCard>
          <StatCard label={isAgent ? 'Batas Waktu' : 'Sisa Waktu Job'} index={2}>
            {isAgent ? (
              'Tanpa batas'
            ) : (
              <>
                {remaining === null ? '—' : formatDuration(remaining)}{' '}
                <span className="text-xs font-normal text-text-tertiary">/ 6h</span>
              </>
            )}
          </StatCard>
          <StatCard label="Run Terakhir" index={3}>
            {run ? `#${run.number}` : '—'}{' '}
            <span className="text-xs font-normal text-text-tertiary">{run?.event ?? ''}</span>
          </StatCard>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <Panel variant="card" className="stagger-in p-3.5 sm:p-4 flex flex-col gap-3 min-w-0" style={{ '--i': 4 } as React.CSSProperties}>
            <SectionTitle>Durasi Run</SectionTitle>
            {chartRuns.length === 0 ? (
              <div className="h-28 flex items-center justify-center text-xs text-text-tertiary">Belum ada data</div>
            ) : (
              <div className="h-28 flex items-end gap-1.5 px-3">
                {chartRuns.map((r) => (
                  <div
                    key={r.id}
                    title={`#${r.number} · ${formatShortDuration(r.durationSeconds)} · ${runLabel(r)}`}
                    className="flex-1 h-full flex items-end"
                  >
                    <div
                      className={`w-full rounded-t-[4px] ${runDotClass(r)} opacity-80 hover:opacity-100 transition-opacity`}
                      style={{ height: `${Math.max(6, ((r.durationSeconds ?? 0) / maxDuration) * 100)}%` }}
                    />
                  </div>
                ))}
              </div>
            )}
            <div className="px-3 text-[11px] text-text-tertiary font-mono">maks {formatShortDuration(maxDuration)}</div>
          </Panel>

          <Panel variant="card" className="stagger-in p-3.5 sm:p-4 flex flex-col gap-2 min-w-0 lg:col-span-2" style={{ '--i': 5 } as React.CSSProperties}>
            <SectionTitle>Riwayat Run</SectionTitle>
            {runs.length === 0 ? (
              <div className="py-6 text-center text-xs text-text-tertiary">Belum pernah dijalankan.</div>
            ) : (
              <ul className="space-y-0.5">
                {runs.slice(0, 6).map((r) => (
                  <li key={r.id}>
                    <a
                      href={r.url}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 h-9 rounded-control flex items-center gap-3 text-xs transition-[background-color,transform] duration-150 hover:bg-fill active:scale-[0.99]"
                    >
                      <span className="font-mono font-semibold text-text-primary shrink-0">#{r.number}</span>
                      <Badge tone={runTone(r)} dot pulse={r.status !== 'completed'} className="shrink-0">
                        {runLabel(r)}
                      </Badge>
                      <span className="text-text-tertiary truncate min-w-0 flex-1">{r.event}</span>
                      <span className="font-mono text-text-secondary shrink-0">{formatShortDuration(r.durationSeconds)}</span>
                      <span className="text-text-tertiary shrink-0 hidden sm:inline w-20 text-right">
                        {timeAgo(r.updatedAt ?? r.createdAt)}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
