import { blake2b } from 'blakejs';
import nacl from 'tweetnacl';
import { cfg } from './config';
import { actor } from './ctx';
import { ACTIVE_RUN_STATUSES } from './status';
import type { RunSummary } from './types';
import { encodePath } from './validate';

export class GitHubError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

interface RawResponse<T> {
  status: number;
  headers: Headers;
  data: T;
}

async function ghRaw<T>(path: string, opts: RequestOptions = {}): Promise<RawResponse<T>> {
  const token = actor().token;
  let res: Response;
  try {
    res = await fetch(`${cfg.apiBase()}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'ghpanel',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new GitHubError('Tidak bisa terhubung ke GitHub API.', 502);
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const apiMessage =
      data && typeof data === 'object' && 'message' in data
        ? String((data as { message: unknown }).message)
        : '';
    let message = apiMessage || `GitHub membalas HTTP ${res.status}`;
    if (res.status === 401) message = 'Akses GitHub dicabut atau kedaluwarsa. Keluar lalu masuk lagi.';
    else if (res.status === 404) message = 'Tidak ditemukan. Cek nama repo dan izin token.';
    else if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
      message = 'Rate limit GitHub habis. Coba lagi nanti.';
    } else if (res.status === 403) {
      message = `Ditolak GitHub: ${apiMessage || 'izin token kurang'}.`;
    }
    throw new GitHubError(message, res.status);
  }

  return { status: res.status, headers: res.headers, data: data as T };
}

async function gh<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  return (await ghRaw<T>(path, opts)).data;
}

// ---------- cache kecil ----------

const cache = new Map<string, { exp: number; value: unknown }>();

async function cached<T>(rawKey: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const key = `${actor().id}|${rawKey}`;
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.value as T;
  const value = await fn();
  cache.set(key, { exp: Date.now() + ttlMs, value });
  if (cache.size > 500) {
    const now = Date.now();
    for (const [k, v] of cache) if (v.exp < now) cache.delete(k);
  }
  return value;
}

export function invalidateRepo(repo: string): void {
  for (const key of cache.keys()) {
    if (key.startsWith(`${actor().id}|`) && key.includes(`|${repo}|`)) cache.delete(key);
  }
}

// ---------- repo ----------

export interface RepoInfo {
  fullName: string;
  language: string | null;
  isPrivate: boolean;
  defaultBranch: string;
  htmlUrl: string;
}

interface ApiRepo {
  full_name: string;
  language: string | null;
  private: boolean;
  default_branch: string;
  html_url: string;
}

function mapRepo(r: ApiRepo): RepoInfo {
  return {
    fullName: r.full_name,
    language: r.language,
    isPrivate: r.private,
    defaultBranch: r.default_branch,
    htmlUrl: r.html_url,
  };
}

export function getRepo(repo: string): Promise<RepoInfo> {
  return cached(`repo|${repo}|`, 60_000, async () => mapRepo(await gh<ApiRepo>(`/repos/${repo}`)));
}

export async function createRepo(input: {
  name: string;
  isPrivate: boolean;
  description?: string;
}): Promise<RepoInfo> {
  const created = await gh<ApiRepo>('/user/repos', {
    method: 'POST',
    body: {
      name: input.name,
      private: input.isPrivate,
      description: input.description ?? '',
      auto_init: true,
    },
  });
  return mapRepo(created);
}

export async function getWorkflow(repo: string, workflow: string): Promise<{ id: number; name: string; state: string }> {
  return gh(`/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}`);
}

// ---------- runs ----------

interface ApiRun {
  id: number;
  run_number: number;
  status: string;
  conclusion: string | null;
  event: string;
  display_title?: string;
  name?: string;
  created_at: string;
  run_started_at?: string | null;
  updated_at: string | null;
  html_url: string;
}

function mapRun(r: ApiRun, now = Date.now()): RunSummary {
  const startedAt = r.run_started_at ?? r.created_at ?? null;
  const active = ACTIVE_RUN_STATUSES.has(r.status);
  let durationSeconds: number | null = null;
  if (startedAt) {
    const start = Date.parse(startedAt);
    const end = active ? now : r.updated_at ? Date.parse(r.updated_at) : now;
    if (Number.isFinite(start) && Number.isFinite(end)) {
      durationSeconds = Math.max(0, Math.floor((end - start) / 1000));
    }
  }
  return {
    id: r.id,
    number: r.run_number,
    status: r.status,
    conclusion: r.conclusion,
    event: r.event,
    title: r.display_title || r.name || `Run #${r.run_number}`,
    createdAt: r.created_at,
    startedAt,
    updatedAt: r.updated_at,
    url: r.html_url,
    durationSeconds,
  };
}

export function listWorkflowRuns(repo: string, workflow: string, perPage = 10): Promise<RunSummary[]> {
  return cached(`runs|${repo}|${workflow}|${perPage}`, 3_000, async () => {
    const data = await gh<{ workflow_runs: ApiRun[] }>(
      `/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/runs?per_page=${perPage}`
    );
    const now = Date.now();
    return (data.workflow_runs ?? []).map((r) => mapRun(r, now));
  });
}

export async function dispatchWorkflow(repo: string, workflow: string, ref: string): Promise<void> {
  await gh(`/repos/${repo}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`, {
    method: 'POST',
    body: { ref },
  });
  invalidateRepo(repo);
}

export async function cancelRun(repo: string, runId: number): Promise<void> {
  await gh(`/repos/${repo}/actions/runs/${runId}/cancel`, { method: 'POST' });
  invalidateRepo(repo);
}

export async function forceCancelRun(repo: string, runId: number): Promise<void> {
  await gh(`/repos/${repo}/actions/runs/${runId}/force-cancel`, { method: 'POST' });
  invalidateRepo(repo);
}

export interface JobInfo {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
}

export async function listRunJobs(repo: string, runId: number): Promise<JobInfo[]> {
  const data = await gh<{ jobs: JobInfo[] }>(`/repos/${repo}/actions/runs/${runId}/jobs?per_page=10`);
  return (data.jobs ?? []).map((j) => ({
    id: j.id,
    name: j.name,
    status: j.status,
    conclusion: j.conclusion,
  }));
}

/** Log job sebagai teks. null kalau belum tersedia. */
export async function getJobLogs(repo: string, jobId: number): Promise<string | null> {
  const token = actor().token;
  let res: Response;
  try {
    res = await fetch(`${cfg.apiBase()}/repos/${repo}/actions/jobs/${jobId}/logs`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'ghpanel',
      },
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    return null;
  }
  if (res.status === 404 || res.status === 410) return null;
  if (res.status === 401) throw new GitHubError('Akses GitHub dicabut atau kedaluwarsa. Keluar lalu masuk lagi.', 401);
  if (res.status === 403) throw new GitHubError('Token tidak punya izin membaca log (Actions: read).', 403);
  if (!res.ok) return null;
  const text = await res.text();
  return text.length > 2_000_000 ? text.slice(-2_000_000) : text;
}

/**
 * Log langsung dari branch `ghpanel-logs` (diisi workflow tiap beberapa detik).
 * Hanya dipakai kalau baris pertama menyebut run yang sama. null kalau tidak ada.
 */
export async function getLiveLog(repo: string, runId: number): Promise<string | null> {
  try {
    const data = await gh<{ content?: string; encoding?: string }>(
      `/repos/${repo}/contents/console.log?ref=ghpanel-logs`
    );
    if (typeof data.content !== 'string' || data.encoding !== 'base64') return null;
    const text = Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
    const nl = text.indexOf('\n');
    const head = nl === -1 ? text : text.slice(0, nl);
    if (head.trim() !== `# run=${runId}`) return null;
    return nl === -1 ? '' : text.slice(nl + 1);
  } catch {
    return null;
  }
}

// ---------- isi repo ----------

interface ApiContent {
  name: string;
  path: string;
  type: string;
  size: number;
  sha: string;
  html_url: string;
  encoding?: string;
  content?: string;
}

export async function listContents(
  repo: string,
  path: string,
  ref: string
): Promise<{ kind: 'dir'; entries: ApiContent[] } | { kind: 'file'; file: ApiContent }> {
  const data = await gh<ApiContent[] | ApiContent>(
    `/repos/${repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`
  );
  if (Array.isArray(data)) return { kind: 'dir', entries: data };
  return { kind: 'file', file: data };
}

export async function putFile(
  repo: string,
  path: string,
  input: { message: string; contentBase64: string; sha?: string; branch: string }
): Promise<{ sha: string }> {
  try {
    const data = await gh<{ content: { sha: string } }>(`/repos/${repo}/contents/${encodePath(path)}`, {
      method: 'PUT',
      body: {
        message: input.message,
        content: input.contentBase64,
        branch: input.branch,
        ...(input.sha ? { sha: input.sha } : {}),
      },
    });
    return { sha: data.content.sha };
  } catch (err) {
    if (err instanceof GitHubError && err.status === 422 && /sha/i.test(err.message) && !input.sha) {
      throw new GitHubError('File sudah ada.', 409);
    }
    if (err instanceof GitHubError && err.status === 409) {
      throw new GitHubError('File berubah di GitHub. Muat ulang lalu simpan lagi.', 409);
    }
    throw err;
  }
}

export async function deleteFile(
  repo: string,
  path: string,
  input: { message: string; sha: string; branch: string }
): Promise<void> {
  await gh(`/repos/${repo}/contents/${encodePath(path)}`, {
    method: 'DELETE',
    body: { message: input.message, sha: input.sha, branch: input.branch },
  });
}

/** Ambil isi file (byte) lewat git blob API. Mendukung file sampai 100 MB. */
export async function getBlob(repo: string, sha: string): Promise<Buffer> {
  const data = await gh<{ content: string; encoding: string }>(`/repos/${repo}/git/blobs/${encodeURIComponent(sha)}`);
  if (data.encoding !== 'base64') throw new GitHubError('Format blob tidak didukung.', 502);
  return Buffer.from(data.content.replace(/\n/g, ''), 'base64');
}

/**
 * Commit banyak file sekaligus (satu commit) lewat Git Data API.
 * File yang sudah ada ditimpa.
 */
export async function commitFiles(
  repo: string,
  branch: string,
  files: { path: string; data: Uint8Array }[],
  message: string
): Promise<{ commit: string }> {
  const refPath = `heads/${encodePath(branch)}`;
  const ref = await gh<{ object: { sha: string } }>(`/repos/${repo}/git/ref/${refPath}`);
  const parent = ref.object.sha;
  const parentCommit = await gh<{ tree: { sha: string } }>(`/repos/${repo}/git/commits/${parent}`);

  const tree: { path: string; mode: '100644'; type: 'blob'; sha: string }[] = [];
  let next = 0;
  async function worker(): Promise<void> {
    while (next < files.length) {
      const f = files[next++];
      const blob = await gh<{ sha: string }>(`/repos/${repo}/git/blobs`, {
        method: 'POST',
        body: { content: Buffer.from(f.data).toString('base64'), encoding: 'base64' },
      });
      tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, files.length) }, worker));

  const newTree = await gh<{ sha: string }>(`/repos/${repo}/git/trees`, {
    method: 'POST',
    body: { base_tree: parentCommit.tree.sha, tree },
  });
  const commit = await gh<{ sha: string }>(`/repos/${repo}/git/commits`, {
    method: 'POST',
    body: { message, tree: newTree.sha, parents: [parent] },
  });
  try {
    await gh(`/repos/${repo}/git/refs/${refPath}`, { method: 'PATCH', body: { sha: commit.sha } });
  } catch (err) {
    if (err instanceof GitHubError && err.status === 422) {
      throw new GitHubError('Branch berubah di GitHub saat extract. Coba lagi.', 409);
    }
    throw err;
  }
  invalidateRepo(repo);
  return { commit: commit.sha };
}

/**
 * Pindahkan/ganti nama file dalam satu commit. Blob lama dipakai ulang (tanpa unduh isi),
 * jadi cepat dan aman untuk file besar.
 */
export async function renamePaths(
  repo: string,
  branch: string,
  moves: { from: string; to: string; sha: string }[],
  message: string
): Promise<{ commit: string }> {
  const refPath = `heads/${encodePath(branch)}`;
  const ref = await gh<{ object: { sha: string } }>(`/repos/${repo}/git/ref/${refPath}`);
  const parent = ref.object.sha;
  const parentCommit = await gh<{ tree: { sha: string } }>(`/repos/${repo}/git/commits/${parent}`);

  const tree: { path: string; mode: '100644'; type: 'blob'; sha: string | null }[] = [];
  for (const m of moves) {
    tree.push({ path: m.to, mode: '100644', type: 'blob', sha: m.sha });
    tree.push({ path: m.from, mode: '100644', type: 'blob', sha: null });
  }
  const newTree = await gh<{ sha: string }>(`/repos/${repo}/git/trees`, {
    method: 'POST',
    body: { base_tree: parentCommit.tree.sha, tree },
  });
  const commit = await gh<{ sha: string }>(`/repos/${repo}/git/commits`, {
    method: 'POST',
    body: { message, tree: newTree.sha, parents: [parent] },
  });
  try {
    await gh(`/repos/${repo}/git/refs/${refPath}`, { method: 'PATCH', body: { sha: commit.sha } });
  } catch (err) {
    if (err instanceof GitHubError && err.status === 422) {
      throw new GitHubError('Branch berubah di GitHub saat rename. Coba lagi.', 409);
    }
    throw err;
  }
  invalidateRepo(repo);
  return { commit: commit.sha };
}

// ---------- self-hosted runner ----------

export interface RunnerInfo {
  id: number;
  name: string;
  status: string;
  busy: boolean;
  os: string;
  labels: string[];
}

export async function listRunners(repo: string): Promise<RunnerInfo[]> {
  const data = await gh<{
    runners: { id: number; name: string; status: string; busy: boolean; os: string; labels: { name: string }[] }[];
  }>(`/repos/${repo}/actions/runners?per_page=30`);
  return (data.runners ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    status: r.status,
    busy: r.busy,
    os: r.os,
    labels: (r.labels ?? []).map((l) => l.name),
  }));
}

export async function createRunnerToken(repo: string): Promise<{ token: string; expiresAt: string }> {
  const data = await gh<{ token: string; expires_at: string }>(
    `/repos/${repo}/actions/runners/registration-token`,
    { method: 'POST' }
  );
  return { token: data.token, expiresAt: data.expires_at };
}

// ---------- secrets ----------

export async function listSecrets(repo: string): Promise<{ name: string; updatedAt: string }[]> {
  const data = await gh<{ secrets: { name: string; updated_at: string }[] }>(
    `/repos/${repo}/actions/secrets?per_page=100`
  );
  return (data.secrets ?? []).map((s) => ({ name: s.name, updatedAt: s.updated_at }));
}

/**
 * Sealed box ala libsodium (crypto_box_seal), dibuat dengan tweetnacl + blake2b:
 * hasil = epk || box(m, nonce = blake2b(epk || pk, 24 byte), pk, esk)
 */
export async function encryptSecret(value: string, publicKeyBase64: string): Promise<string> {
  const pk = new Uint8Array(Buffer.from(publicKeyBase64, 'base64'));
  if (pk.length !== nacl.box.publicKeyLength) {
    throw new GitHubError('Public key secret dari GitHub tidak valid.', 502);
  }
  const eph = nacl.box.keyPair();
  const nonceInput = new Uint8Array(eph.publicKey.length + pk.length);
  nonceInput.set(eph.publicKey, 0);
  nonceInput.set(pk, eph.publicKey.length);
  const nonce = blake2b(nonceInput, undefined, nacl.box.nonceLength);
  const boxed = nacl.box(new Uint8Array(Buffer.from(value, 'utf8')), nonce, pk, eph.secretKey);
  return Buffer.concat([Buffer.from(eph.publicKey), Buffer.from(boxed)]).toString('base64');
}

export async function setSecret(repo: string, name: string, value: string): Promise<void> {
  const key = await gh<{ key_id: string; key: string }>(`/repos/${repo}/actions/secrets/public-key`);
  const encrypted = await encryptSecret(value, key.key);
  await gh(`/repos/${repo}/actions/secrets/${encodeURIComponent(name)}`, {
    method: 'PUT',
    body: { encrypted_value: encrypted, key_id: key.key_id },
  });
}

export async function deleteSecret(repo: string, name: string): Promise<void> {
  await gh(`/repos/${repo}/actions/secrets/${encodeURIComponent(name)}`, { method: 'DELETE' });
}

// ---------- akun ----------

export async function getViewer(): Promise<{
  login: string;
  name: string | null;
  url: string;
  scopes: string[] | null;
}> {
  const res = await ghRaw<{ login: string; name: string | null; html_url: string }>('/user');
  const scopeHeader = res.headers.get('x-oauth-scopes');
  return {
    login: res.data.login,
    name: res.data.name,
    url: res.data.html_url,
    scopes: scopeHeader === null ? null : scopeHeader.split(',').map((s) => s.trim()).filter(Boolean),
  };
}

export async function getRateLimit(): Promise<{ limit: number; remaining: number; resetAt: string }> {
  const data = await gh<{ resources: { core: { limit: number; remaining: number; reset: number } } }>(
    '/rate_limit'
  );
  const core = data.resources.core;
  return {
    limit: core.limit,
    remaining: core.remaining,
    resetAt: new Date(core.reset * 1000).toISOString(),
  };
}
