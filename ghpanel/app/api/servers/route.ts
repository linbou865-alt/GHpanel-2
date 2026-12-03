import { NextRequest } from 'next/server';
import { newAgentToken } from '@/lib/agents';
import { actor } from '@/lib/ctx';
import { addServer, listServers, updateServer, type ServerRecord } from '@/lib/db';
import { handle, HttpError, readJson } from '@/lib/guards';
import { LOCAL_REPO_PREFIX } from '@/lib/local-files';
import { createRepo, getRepo, getWorkflow, GitHubError, putFile } from '@/lib/github';
import { templateFiles, type TemplateRuntime } from '@/lib/templates';
import { buildServerView } from '@/lib/views';
import { cleanName, REF_RE, REPO_NAME_RE, REPO_RE, slugify, WORKFLOW_RE } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return handle(req, async () => {
    const list = await listServers(actor().id);
    const servers = await Promise.all(list.map((rec) => buildServerView(rec)));
    return { servers };
  });
}

interface CreateBody {
  mode?: unknown;
  name?: unknown;
  repo?: unknown;
  repoName?: unknown;
  runtime?: unknown;
  isPrivate?: unknown;
  workflow?: unknown;
  ref?: unknown;
  /** 'agent' = jalan di komputer sendiri (stdin tersedia). Lainnya = GitHub Actions. */
  runOn?: unknown;
}

/** Simpan server baru. Mode agent: token dibuat sekarang, ditampilkan di Pengaturan. */
async function saveServer(
  input: Omit<ServerRecord, 'id' | 'createdAt'>,
  agent: boolean
): Promise<ServerRecord> {
  const record = await addServer(agent ? { ...input, mode: 'agent' } : input);
  if (!agent) return record;
  const updated = await updateServer(record.id, input.ownerId, { agentTokenEnc: newAgentToken(record.id).enc });
  return updated ?? record;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function putWithRetry(
  repo: string,
  path: string,
  content: string,
  branch: string
): Promise<void> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await putFile(repo, path, {
        message: 'panel: init',
        contentBase64: Buffer.from(content, 'utf8').toString('base64'),
        branch,
      });
      return;
    } catch (err) {
      lastErr = err;
      const retryable = err instanceof GitHubError && (err.status === 404 || err.status === 409);
      if (!retryable) throw err;
      await sleep(1200);
    }
  }
  throw lastErr;
}

export async function POST(req: NextRequest) {
  return handle(req, async () => {
    const body = await readJson<CreateBody>(req);
    const name = cleanName(body.name);
    if (!name) throw new HttpError(400, 'Nama server wajib diisi (maks 60 karakter).');

    const existing = await listServers(actor().id);
    const agent = body.runOn === 'agent';

    if (body.mode === 'local') {
      if (!agent) throw new HttpError(400, 'Server lokal harus jalan di komputer sendiri.');
      const runtimeValue =
        body.runtime === 'nodejs' || body.runtime === 'python' || body.runtime === 'rust' ? body.runtime : undefined;
      // Tanpa repo GitHub dan tanpa file awal: folder bot kosong.
      const record = await saveServer(
        {
          ownerId: actor().id,
          name,
          repo: `${LOCAL_REPO_PREFIX}${slugify(name)}`,
          workflow: 'vps.yml',
          ref: 'main',
          localFiles: true,
          runtime: runtimeValue,
        },
        true
      );
      return { server: await buildServerView(record) };
    }

    if (body.mode === 'create') {
      const runtimeValue =
        body.runtime === 'nodejs' || body.runtime === 'python' || body.runtime === 'rust' ? body.runtime : null;
      if (!runtimeValue) throw new HttpError(400, 'Pilih runtime Python, Node.js, atau Rust.');
      const repoName =
        typeof body.repoName === 'string' && body.repoName.trim() ? body.repoName.trim() : slugify(name);
      if (!REPO_NAME_RE.test(repoName)) throw new HttpError(400, 'Nama repo tidak valid.');

      const created = await createRepo({
        name: repoName,
        isPrivate: body.isPrivate !== false,
        description: `Server ${name} (dikelola lewat panel)`,
      });

      try {
        for (const file of templateFiles(runtimeValue as TemplateRuntime)) {
          await putWithRetry(created.fullName, file.path, file.content, created.defaultBranch);
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : 'tidak diketahui';
        throw new HttpError(
          502,
          `Repo ${created.fullName} sudah dibuat, tapi gagal menulis file awal: ${reason} (token perlu izin workflow). Hubungkan repo ini secara manual setelah dibereskan.`
        );
      }

      const record = await saveServer(
        {
          ownerId: actor().id,
          name,
          repo: created.fullName,
          workflow: 'vps.yml',
          ref: created.defaultBranch,
        },
        agent
      );
      return { server: await buildServerView(record) };
    }

    if (body.mode === 'link') {
      const repo = typeof body.repo === 'string' ? body.repo.trim() : '';
      if (!REPO_RE.test(repo)) throw new HttpError(400, 'Repo harus berformat owner/nama.');
      const workflow = typeof body.workflow === 'string' && body.workflow.trim() ? body.workflow.trim() : 'vps.yml';
      if (!WORKFLOW_RE.test(workflow)) throw new HttpError(400, 'Nama file workflow harus berakhiran .yml atau .yaml.');
      if (existing.some((s) => s.repo.toLowerCase() === repo.toLowerCase() && s.workflow === workflow)) {
        throw new HttpError(409, 'Repo dan workflow ini sudah ada di panel.');
      }

      const info = await getRepo(repo);
      const ref = typeof body.ref === 'string' && body.ref.trim() ? body.ref.trim() : info.defaultBranch;
      if (!REF_RE.test(ref)) throw new HttpError(400, 'Nama branch tidak valid.');

      if (!agent) {
        try {
          await getWorkflow(repo, workflow);
        } catch (err) {
          if (err instanceof GitHubError && err.status === 404) {
            throw new HttpError(404, `Workflow ${workflow} tidak ditemukan di ${repo}. Pastikan file ada di branch utama.`);
          }
          throw err;
        }
      }

      const record = await saveServer({ ownerId: actor().id, name, repo: info.fullName, workflow, ref }, agent);
      return { server: await buildServerView(record) };
    }

    throw new HttpError(400, 'Mode tidak dikenal.');
  });
}
