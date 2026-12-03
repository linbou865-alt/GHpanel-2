import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { decryptToken, encryptToken } from './crypto';
import { findServerById, type ServerRecord } from './db';
import { HttpError } from './guards';
import type { AgentInfo, AgentMetrics, ConsoleSnapshot, MetricSample, RunSummary, ServerStatus } from './types';

// State agent hanya di memori panel. Panel restart = log kosong, agent tersambung lagi sendiri.

const MAX_LINES = 2000;
const MAX_LINE_LEN = 2000;
const MAX_QUEUE = 50;
const CMD_TTL_MS = 60_000;
const ONLINE_MS = 45_000;
const AUTH_TTL_MS = 30_000;
const MAX_SAMPLES = 40;

export type AgentCmdType = 'start' | 'stop' | 'kill' | 'restart' | 'stdin' | 'shutdown' | 'fs';

export interface AgentCmd {
  id: number;
  type: AgentCmdType;
  at: number;
  data?: string;
  repo?: string;
  ref?: string;
  startCmd?: string | null;
  local?: boolean;
  reqId?: string;
  op?: string;
  args?: Record<string, unknown>;
}

interface AgentRun {
  id: number;
  startedAt: number;
  endedAt: number | null;
  code: number | null;
  stopped: boolean;
}

interface State {
  gen: number;
  base: number;
  lines: string[];
  status: ServerStatus;
  lastSeen: number;
  host: string | null;
  platform: string | null;
  version: string | null;
  queue: AgentCmd[];
  nextCmd: number;
  waiters: Set<() => void>;
  runs: AgentRun[];
  runCounter: number;
  startedAt: number | null;
  cores: number | null;
  cpuScope: 'device' | 'processes' | null;
  netScope: 'device' | 'agent' | null;
  memTotal: number | null;
  samples: MetricSample[];
}

const g = globalThis as unknown as {
  __ghpAgents?: Map<string, State>;
  __ghpAgentAuth?: Map<string, { id: string; exp: number }>;
};
const states: Map<string, State> = (g.__ghpAgents ??= new Map());
const authCache: Map<string, { id: string; exp: number }> = (g.__ghpAgentAuth ??= new Map());

function st(id: string): State {
  let s = states.get(id);
  if (!s) {
    s = {
      gen: 1,
      base: 0,
      lines: [],
      status: 'offline',
      lastSeen: 0,
      host: null,
      platform: null,
      version: null,
      queue: [],
      nextCmd: 1,
      waiters: new Set(),
      runs: [],
      runCounter: 0,
      startedAt: null,
      cores: null,
      cpuScope: null,
      netScope: null,
      memTotal: null,
      samples: [],
    };
    states.set(id, s);
  }
  return s;
}

// ---------- token ----------

/** Token = <idServer>.<acak>. Id server tidak pernah berisi titik. */
export function newAgentToken(serverId: string): { token: string; enc: string } {
  const token = `${serverId}.${crypto.randomBytes(32).toString('base64url')}`;
  return { token, enc: encryptToken(token) };
}

export function readAgentToken(rec: ServerRecord): string | null {
  return rec.agentTokenEnc ? decryptToken(rec.agentTokenEnc) : null;
}

export function dropAgentAuth(): void {
  authCache.clear();
}

/** Cek header Authorization: Bearer <token>. Return id server. */
export async function authAgent(req: NextRequest): Promise<string> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const dot = token.indexOf('.');
  if (dot < 1 || token.length > 200) throw new HttpError(401, 'Token agent tidak valid.');

  const hit = authCache.get(token);
  if (hit && hit.exp > Date.now()) return hit.id;

  const id = token.slice(0, dot);
  const rec = await findServerById(id);
  const real = rec && rec.mode === 'agent' ? readAgentToken(rec) : null;
  if (!rec || !real) throw new HttpError(401, 'Token agent tidak valid.');
  const a = Buffer.from(token);
  const b = Buffer.from(real);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(401, 'Token agent tidak valid.');
  authCache.set(token, { id, exp: Date.now() + AUTH_TTL_MS });
  return id;
}

// ---------- status ----------

function isOnline(s: State): boolean {
  return Date.now() - s.lastSeen < ONLINE_MS;
}

export function agentOnline(id: string): boolean {
  return isOnline(st(id));
}

export function agentStatus(id: string): ServerStatus {
  const s = st(id);
  return isOnline(s) ? s.status : 'offline';
}

export function agentInfo(rec: ServerRecord): AgentInfo {
  const s = st(rec.id);
  return {
    hasToken: Boolean(rec.agentTokenEnc),
    online: isOnline(s),
    lastSeenAt: s.lastSeen ? new Date(s.lastSeen).toISOString() : null,
    host: s.host,
    platform: s.platform,
    version: s.version,
  };
}

export function agentUptime(id: string): number {
  const s = st(id);
  return s.status === 'running' && isOnline(s) && s.startedAt ? Math.max(0, (Date.now() - s.startedAt) / 1000) : 0;
}

export function agentRuns(rec: ServerRecord): RunSummary[] {
  const s = st(rec.id);
  const iso = (t: number) => new Date(t).toISOString();
  return s.runs
    .slice()
    .reverse()
    .map((r) => ({
      id: r.id,
      number: r.id,
      status: r.endedAt ? 'completed' : 'in_progress',
      conclusion: r.endedAt ? (r.stopped ? 'cancelled' : r.code === 0 ? 'success' : 'failure') : null,
      event: 'agent',
      title: 'Agent run',
      createdAt: iso(r.startedAt),
      startedAt: iso(r.startedAt),
      updatedAt: iso(r.endedAt ?? s.lastSeen ?? r.startedAt),
      url: `https://github.com/${rec.repo}`,
      durationSeconds: Math.max(0, Math.round(((r.endedAt ?? Date.now()) - r.startedAt) / 1000)),
    }));
}

const STATUSES = new Set<ServerStatus>(['running', 'starting', 'offline', 'error']);

function short(v: unknown, max = 80): string | null {
  return typeof v === 'string' && v ? v.slice(0, max) : null;
}

function num(v: unknown, max: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : null;
}

/** Contoh resource dari agent. Nilai dijepit supaya data aneh tidak merusak grafik. */
function recordStats(s: State, raw: unknown, now: number): void {
  if (!raw || typeof raw !== 'object') return;
  const b = raw as Record<string, unknown>;
  s.cores = num(b.cores, 4096) ?? s.cores;
  s.memTotal = num(b.memTotal, 1e15) ?? s.memTotal;
  if (b.cpuScope === 'device' || b.cpuScope === 'processes') s.cpuScope = b.cpuScope;
  if (b.netScope === 'device' || b.netScope === 'agent') s.netScope = b.netScope;
  s.samples.push({
    t: now,
    cpu: num(b.cpu, 100),
    mem: num(b.mem, 1e15),
    rx: num(b.rx, 1e12),
    tx: num(b.tx, 1e12),
  });
  if (s.samples.length > MAX_SAMPLES) s.samples.splice(0, s.samples.length - MAX_SAMPLES);
}

function agentMetrics(s: State): AgentMetrics | undefined {
  if (!isOnline(s) || s.samples.length === 0) return undefined;
  return { cores: s.cores, cpuScope: s.cpuScope, netScope: s.netScope, memTotal: s.memTotal, samples: s.samples.slice() };
}

/** Laporan dari agent (poll atau log). */
export function reportAgent(id: string, body: Record<string, unknown>): void {
  const s = st(id);
  const now = Date.now();
  s.lastSeen = now;
  s.host = short(body.host) ?? s.host;
  s.platform = short(body.platform) ?? s.platform;
  s.version = short(body.version, 20) ?? s.version;

  recordStats(s, body.stats, now);

  const run = body.run as { phase?: unknown; code?: unknown; stopped?: unknown } | undefined;
  if (run && run.phase === 'start') {
    s.runCounter += 1;
    s.runs.push({ id: s.runCounter, startedAt: now, endedAt: null, code: null, stopped: false });
    if (s.runs.length > 10) s.runs.shift();
    s.startedAt = now;
  } else if (run && run.phase === 'end') {
    const last = s.runs[s.runs.length - 1];
    if (last && last.endedAt === null) {
      last.endedAt = now;
      last.code = typeof run.code === 'number' ? run.code : null;
      last.stopped = run.stopped === true;
    }
    s.startedAt = null;
  }

  if (typeof body.status === 'string' && STATUSES.has(body.status as ServerStatus)) {
    s.status = body.status as ServerStatus;
    if (s.status === 'running' && s.startedAt === null) s.startedAt = now;
    if (s.status === 'offline' || s.status === 'error') {
      const last = s.runs[s.runs.length - 1];
      if (last && last.endedAt === null) last.endedAt = now;
      s.startedAt = null;
    }
  }
}

// ---------- log ----------

export function pushLines(id: string, raw: unknown[]): void {
  const s = st(id);
  for (const l of raw.slice(0, 500)) {
    if (typeof l === 'string') s.lines.push(l.slice(0, MAX_LINE_LEN));
  }
  const over = s.lines.length - MAX_LINES;
  if (over > 0) {
    s.lines.splice(0, over);
    s.base += over;
  }
}

/** Log baru untuk run baru. Browser yang masih pegang log lama akan di-reset (gen berubah). */
export function resetLog(id: string): void {
  const s = st(id);
  s.gen += 1;
  s.base = 0;
  s.lines = [];
}

export function readAgentConsole(rec: ServerRecord, after: number | null, gen: number | null): ConsoleSnapshot {
  const s = st(rec.id);
  const online = isOnline(s);
  const cursor = s.base + s.lines.length;
  const reset = gen !== s.gen || after === null || after < s.base || after > cursor;
  const lines = reset ? s.lines.slice() : s.lines.slice(after - s.base);
  const status = online ? s.status : 'offline';
  const note = !rec.agentTokenEnc
    ? 'Token agent belum dibuat. Buka Pengaturan > Agent Komputer Sendiri.'
    : !online
    ? 'Agent belum tersambung. Jalankan agent di komputermu (perintah ada di Pengaturan).'
    : status === 'running'
    ? 'Server berjalan, menunggu output...'
    : status === 'starting'
    ? 'Agent menyiapkan server...'
    : 'Server offline. Klik Start.';
  return { status, run: null, lines, note, cursor, gen: s.gen, reset, agentOnline: online, metrics: agentMetrics(s) };
}

// ---------- antrean perintah ----------

export function enqueue(
  id: string,
  cmd: Omit<AgentCmd, 'id' | 'at'>
): void {
  const s = st(id);
  const now = Date.now();
  s.queue = s.queue.filter((c) => now - c.at <= CMD_TTL_MS);
  if (s.queue.length >= MAX_QUEUE) throw new HttpError(429, 'Antrean agent penuh. Tunggu sebentar.');
  s.queue.push({ id: s.nextCmd++, at: now, ...cmd });
  if (cmd.type === 'start' || cmd.type === 'restart') s.status = 'starting';
  for (const wake of [...s.waiters]) wake();
}

export function takeCommands(id: string): AgentCmd[] {
  const s = st(id);
  const now = Date.now();
  const out = s.queue.filter((c) => now - c.at <= CMD_TTL_MS);
  s.queue = [];
  return out;
}

export function waitForCommands(id: string, ms: number, signal?: AbortSignal): Promise<void> {
  const s = st(id);
  if (s.queue.length > 0) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      s.waiters.delete(finish);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    s.waiters.add(finish);
    signal?.addEventListener('abort', finish, { once: true });
  });
}

export function touchAgent(id: string): void {
  st(id).lastSeen = Date.now();
}

export function forgetAgent(id: string): void {
  const s = states.get(id);
  if (s) for (const wake of [...s.waiters]) wake();
  states.delete(id);
  dropAgentAuth();
}

// ---------- file lokal: panel minta, agent jawab ----------

interface FsWait {
  serverId: string;
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const gfs = globalThis as unknown as { __ghpFs?: Map<string, FsWait> };
const fsWaits = (gfs.__ghpFs ??= new Map<string, FsWait>());

const FS_MIN_VERSION = [1, 3, 0];

function versionOk(v: string | null, min: number[] = FS_MIN_VERSION): boolean {
  if (!v) return false;
  const p = v.split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) {
    if ((p[i] ?? 0) !== min[i]) return (p[i] ?? 0) > min[i];
  }
  return true;
}

/** Suruh agent mengerjakan operasi file di folder bot, lalu tunggu hasilnya. */
export function fsCall<T = unknown>(
  id: string,
  op: string,
  args: Record<string, unknown>,
  timeoutMs = 30_000,
  minVersion?: number[]
): Promise<T> {
  const s = st(id);
  if (!isOnline(s)) {
    throw new HttpError(409, 'Agent belum tersambung. Jalankan agent di komputer atau Termux dulu.');
  }
  if (!versionOk(s.version, minVersion)) {
    const need = (minVersion ?? FS_MIN_VERSION).join('.');
    throw new HttpError(409, `Agent terlalu lama. Unduh agent.mjs terbaru (v${need} atau lebih baru), lalu jalankan ulang.`);
  }
  const reqId = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      fsWaits.delete(reqId);
      reject(new HttpError(504, 'Agent tidak menjawab. Cek agent masih jalan.'));
    }, timeoutMs);
    fsWaits.set(reqId, { serverId: id, resolve: resolve as (v: unknown) => void, reject, timer });
    try {
      enqueue(id, { type: 'fs', reqId, op, args });
    } catch (err) {
      clearTimeout(timer);
      fsWaits.delete(reqId);
      reject(err instanceof Error ? err : new Error('Gagal mengirim ke agent.'));
    }
  });
}

/** Agent kirim hasil operasi file. */
export function fsResolve(id: string, body: Record<string, unknown>): void {
  const reqId = typeof body.reqId === 'string' ? body.reqId : '';
  const w = fsWaits.get(reqId);
  if (!w || w.serverId !== id) return;
  fsWaits.delete(reqId);
  clearTimeout(w.timer);
  if (body.ok === true) w.resolve(body.data);
  else w.reject(new HttpError(400, typeof body.error === 'string' && body.error ? body.error.slice(0, 300) : 'Operasi file gagal.'));
}
