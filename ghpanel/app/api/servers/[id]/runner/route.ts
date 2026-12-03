import { NextRequest } from 'next/server';
import { handle, HttpError, readJson } from '@/lib/guards';
import { createRunnerToken, GitHubError, listContents, listRunners, putFile, type RunnerInfo } from '@/lib/github';
import { requireServer } from '@/lib/servers';
import { workflowYaml, type RunTarget, type TemplateRuntime } from '@/lib/templates';
import { encodePath } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const FALLBACK_VERSION = '2.338.2';
let versionCache: { v: string; exp: number } | null = null;

async function runnerVersion(): Promise<string> {
  if (versionCache && versionCache.exp > Date.now()) return versionCache.v;
  let v = FALLBACK_VERSION;
  try {
    const res = await fetch('https://api.github.com/repos/actions/runner/releases/latest', {
      headers: { 'User-Agent': 'ghpanel', Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    });
    if (res.ok) {
      const tag = String(((await res.json()) as { tag_name?: string }).tag_name ?? '').replace(/^v/, '');
      if (/^\d+\.\d+\.\d+$/.test(tag)) v = tag;
    }
  } catch {
    // pakai versi cadangan
  }
  versionCache = { v, exp: Date.now() + 3_600_000 };
  return v;
}

function buildCommands(repo: string, token: string, version: string) {
  const url = `https://github.com/${repo}`;
  const base = `https://github.com/actions/runner/releases/download/v${version}`;
  const unix = (pkg: string) =>
    [
      'mkdir -p actions-runner && cd actions-runner',
      `curl -L -o runner.tar.gz ${base}/actions-runner-${pkg}-${version}.tar.gz`,
      'tar xzf runner.tar.gz',
      `./config.sh --url ${url} --token ${token} --name ghpanel-local --unattended --replace`,
      './run.sh',
    ].join('\n');
  const win = [
    'mkdir actions-runner; cd actions-runner',
    `Invoke-WebRequest -Uri ${base}/actions-runner-win-x64-${version}.zip -OutFile runner.zip`,
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '[System.IO.Compression.ZipFile]::ExtractToDirectory("$PWD/runner.zip", "$PWD")',
    `./config.cmd --url ${url} --token ${token} --name ghpanel-local --unattended --replace`,
    './run.cmd',
  ].join('\n');
  return { linux: unix('linux-x64'), macArm: unix('osx-arm64'), macIntel: unix('osx-x64'), windows: win };
}

export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);

    let target: 'local' | 'github' | 'unknown' = 'unknown';
    try {
      const r = await listContents(rec.repo, `.github/workflows/${rec.workflow}`, rec.ref);
      if (r.kind === 'file' && typeof r.file.content === 'string') {
        const text = Buffer.from(r.file.content.replace(/\n/g, ''), 'base64').toString('utf8');
        const m = text.match(/^\s*runs-on:\s*(.+)$/m);
        if (m) target = /self-hosted/.test(m[1]) ? 'local' : 'github';
      }
    } catch {
      // file workflow tidak terbaca
    }

    let runners: RunnerInfo[] | null = null;
    let runnersError: string | null = null;
    try {
      runners = await listRunners(rec.repo);
    } catch (err) {
      runnersError = err instanceof Error ? err.message : 'Gagal membaca runner.';
    }
    return { target, runners, runnersError };
  });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const body = await readJson<{ action?: unknown; target?: unknown; runtime?: unknown }>(req);

    if (body.action === 'token') {
      const [{ token, expiresAt }, version] = await Promise.all([createRunnerToken(rec.repo), runnerVersion()]);
      return { expiresAt, version, commands: buildCommands(rec.repo, token, version) };
    }

    if (body.action === 'workflow') {
      const target = body.target as RunTarget;
      const rt = body.runtime as TemplateRuntime;
      if (target !== 'github' && target !== 'local') throw new HttpError(400, 'Target tidak dikenal.');
      if (rt !== 'python' && rt !== 'nodejs' && rt !== 'rust') throw new HttpError(400, 'Runtime harus python, nodejs, atau rust.');
      const path = `.github/workflows/${rec.workflow}`;
      let sha: string | undefined;
      try {
        const cur = await listContents(rec.repo, path, rec.ref);
        if (cur.kind === 'file') sha = cur.file.sha;
      } catch (err) {
        if (!(err instanceof GitHubError && err.status === 404)) throw err;
      }
      const content = workflowYaml(rt, target, rec.workflow);
      await putFile(rec.repo, path, {
        message: `panel: workflow jalan di ${target === 'local' ? 'komputer sendiri' : 'GitHub'}`,
        contentBase64: Buffer.from(content, 'utf8').toString('base64'),
        sha,
        branch: rec.ref,
      });
      return { ok: true, target, path: encodePath(path) };
    }

    throw new HttpError(400, 'Aksi tidak dikenal.');
  });
}
