import { agentInfo, agentRuns, agentStatus, agentUptime, readAgentConsole } from './agents';
import type { ServerRecord } from './db';
import { isLocalOnly } from './local-files';
import { getRepo, listWorkflowRuns, listRunJobs, getJobLogs, getLiveLog } from './github';
import { deriveStatus, isActiveRun, JOB_LIMIT_SECONDS } from './status';
import type { ConsoleSnapshot, Runtime, RunSummary, ServerView } from './types';

function runtimeFromLanguage(language: string | null): Runtime {
  if (!language) return 'other';
  const l = language.toLowerCase();
  if (l === 'python') return 'python';
  if (l === 'javascript' || l === 'typescript') return 'nodejs';
  if (l === 'rust') return 'rust';
  return 'other';
}

export async function buildServerView(rec: ServerRecord): Promise<ServerView> {
  const base: ServerView = {
    id: rec.id,
    name: rec.name,
    repo: rec.repo,
    workflow: rec.workflow,
    ref: rec.ref,
    startCmd: rec.startCmd ?? null,
    runtime: 'other',
    language: null,
    isPrivate: null,
    repoUrl: `https://github.com/${rec.repo}`,
    status: 'offline',
    run: null,
    runs: [],
    uptimeSeconds: 0,
    remainingSeconds: null,
    error: null,
    mode: rec.mode === 'agent' ? 'agent' : 'actions',
    agent: null,
    localFiles: rec.mode === 'agent' && rec.localFiles === true,
    localOnly: isLocalOnly(rec),
  };
  if (base.localOnly) {
    base.repoUrl = '';
    if (rec.runtime) base.runtime = rec.runtime;
  }

  if (rec.mode === 'agent') {
    const runs = agentRuns(rec);
    base.agent = agentInfo(rec);
    base.runs = runs;
    base.run = runs[0] ?? null;
    base.status = agentStatus(rec.id);
    base.uptimeSeconds = agentUptime(rec.id);
    if (base.localFiles) return base; // file lokal: tidak perlu baca GitHub
    try {
      const repo = await getRepo(rec.repo);
      base.runtime = runtimeFromLanguage(repo.language);
      base.language = repo.language;
      base.isPrivate = repo.isPrivate;
      base.repoUrl = repo.htmlUrl;
    } catch (err) {
      base.error = err instanceof Error ? err.message : 'Gagal membaca repo.';
    }
    return base;
  }

  const [repoRes, runsRes] = await Promise.allSettled([
    getRepo(rec.repo),
    listWorkflowRuns(rec.repo, rec.workflow, 10),
  ]);

  if (repoRes.status === 'fulfilled') {
    base.runtime = runtimeFromLanguage(repoRes.value.language);
    base.language = repoRes.value.language;
    base.isPrivate = repoRes.value.isPrivate;
    base.repoUrl = repoRes.value.htmlUrl;
  }

  if (runsRes.status === 'fulfilled') {
    const runs = runsRes.value;
    const latest = runs[0] ?? null;
    base.runs = runs;
    base.run = latest;
    base.status = deriveStatus(latest);
    if (latest && latest.status === 'in_progress') {
      base.uptimeSeconds = latest.durationSeconds ?? 0;
      base.remainingSeconds = Math.max(0, JOB_LIMIT_SECONDS - base.uptimeSeconds);
    }
  } else {
    base.status = 'error';
    base.error = runsRes.reason instanceof Error ? runsRes.reason.message : 'Gagal membaca status.';
  }

  if (repoRes.status === 'rejected' && !base.error) {
    base.error =
      repoRes.reason instanceof Error ? repoRes.reason.message : 'Gagal membaca repo.';
  }

  return base;
}

const MAX_LINES = 2000;

export async function readConsole(
  rec: ServerRecord,
  agentQuery?: { after: number | null; gen: number | null }
): Promise<ConsoleSnapshot> {
  if (rec.mode === 'agent') return readAgentConsole(rec, agentQuery?.after ?? null, agentQuery?.gen ?? null);
  const runs = await listWorkflowRuns(rec.repo, rec.workflow, 10);
  const run: RunSummary | null = runs[0] ?? null;
  const status = deriveStatus(run);

  if (!run) {
    return {
      status,
      run: null,
      lines: [],
      note: 'Belum pernah dijalankan. Set secret TOKEN di Pengaturan, lalu klik Start.',
    };
  }

  const jobs = await listRunJobs(rec.repo, run.id);
  const job = jobs[0];
  if (!job) {
    return {
      status,
      run,
      lines: [],
      note: isActiveRun(run) ? 'Menunggu runner GitHub...' : 'Run ini tidak punya job.',
    };
  }

  if (isActiveRun(run)) {
    const live = await getLiveLog(rec.repo, run.id);
    if (live !== null) {
      const liveLines = live.split(/\r?\n/);
      if (liveLines.length > 0 && liveLines[liveLines.length - 1] === '') liveLines.pop();
      return {
        status,
        run,
        lines: liveLines.length > MAX_LINES ? liveLines.slice(-MAX_LINES) : liveLines,
        note: null,
      };
    }
  }

  const text = await getJobLogs(rec.repo, job.id);
  if (text === null) {
    return {
      status,
      run,
      lines: [],
      note:
        job.status === 'completed'
          ? 'Log tidak tersedia (mungkin sudah kedaluwarsa).'
          : 'Log belum tersedia. Biasanya muncul beberapa detik setelah bot mulai jalan.',
    };
  }

  const all = text.replace(/^﻿/, '').split(/\r?\n/);
  if (all.length > 0 && all[all.length - 1] === '') all.pop();
  const lines = all.length > MAX_LINES ? all.slice(-MAX_LINES) : all;
  return { status, run, lines, note: null };
}
