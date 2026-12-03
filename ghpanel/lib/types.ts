export type ServerStatus = 'running' | 'starting' | 'offline' | 'error';
export type Runtime = 'python' | 'nodejs' | 'rust' | 'other';
export type PowerAction = 'start' | 'restart' | 'stop' | 'kill';
export type ServerMode = 'actions' | 'agent';

export interface AgentInfo {
  hasToken: boolean;
  online: boolean;
  lastSeenAt: string | null;
  host: string | null;
  platform: string | null;
  version: string | null;
}

export interface RunSummary {
  id: number;
  number: number;
  status: string;
  conclusion: string | null;
  event: string;
  title: string;
  createdAt: string;
  startedAt: string | null;
  updatedAt: string | null;
  url: string;
  durationSeconds: number | null;
}

export interface ServerView {
  id: string;
  name: string;
  repo: string;
  workflow: string;
  ref: string;
  startCmd: string | null;
  runtime: Runtime;
  language: string | null;
  isPrivate: boolean | null;
  repoUrl: string;
  status: ServerStatus;
  run: RunSummary | null;
  runs: RunSummary[];
  uptimeSeconds: number;
  remainingSeconds: number | null;
  error: string | null;
  mode: ServerMode;
  agent: AgentInfo | null;
  /** Mode agent: file ada di komputer/HP sendiri, bukan di GitHub. */
  localFiles: boolean;
  /** Server lokal murni: tidak ada repo GitHub sama sekali. */
  localOnly: boolean;
}

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'dir';
  size: number;
  sha: string;
  url: string;
}

export interface FileContent {
  path: string;
  name: string;
  sha: string;
  size: number;
  content: string;
  binary: boolean;
  tooLarge: boolean;
  url: string;
}

/** Satu titik data resource dari agent. null = tidak tersedia di perangkat itu. */
export interface MetricSample {
  t: number;
  cpu: number | null; // persen 0-100 (seluruh CPU)
  mem: number | null; // byte terpakai
  rx: number | null; // byte per detik
  tx: number | null;
}

export interface AgentMetrics {
  cores: number | null;
  /** device = seluruh perangkat; processes = hanya proses yang boleh dibaca (Android). */
  cpuScope: 'device' | 'processes' | null;
  /** device = seluruh perangkat; agent = hanya trafik agent ke panel (Android). */
  netScope?: 'device' | 'agent' | null;
  memTotal: number | null;
  samples: MetricSample[];
}

export interface ConsoleSnapshot {
  status: ServerStatus;
  run: RunSummary | null;
  lines: string[];
  note: string | null;
  /** Hanya mode agent: log dikirim bertahap. */
  cursor?: number;
  gen?: number;
  reset?: boolean;
  agentOnline?: boolean;
  /** Hanya mode agent: grafik CPU, memori, jaringan dari komputer/HP. */
  metrics?: AgentMetrics;
}

export interface SecretInfo {
  name: string;
  updatedAt: string;
}

export interface HostInfo {
  viewer: { login: string; name: string | null; url: string } | null;
  scopes: string[] | null;
  rate: { limit: number; remaining: number; resetAt: string } | null;
  apiBase: string;
  serverCount: number;
  error: string | null;
}

export interface PanelUser {
  name: string;
  login: string;
  avatar: string;
  role: 'admin' | 'user';
}
