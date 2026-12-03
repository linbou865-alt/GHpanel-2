import { NextRequest } from 'next/server';
import { handle, HttpError, readJson } from '@/lib/guards';
import { unzipSync } from 'fflate';
import { commitFiles, deleteFile, getBlob, GitHubError, listContents, putFile, renamePaths } from '@/lib/github';
import { isInsideGithubDir, isProtectedPath, PROTECTED_REASON } from '@/lib/protect';
import { requireServer } from '@/lib/servers';
import type { ServerRecord } from '@/lib/db';
import type { FileContent, FileEntry } from '@/lib/types';
import { cleanRepoPath } from '@/lib/validate';
import { cleanItems, isLocal, localDelete, localGet, localPost, localPut } from '@/lib/local-files';
import { makeTarGz } from '@/lib/tar';
import { fsCall } from '@/lib/agents';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const MAX_UPLOAD_BASE64 = 28 * 1024 * 1024;
const MAX_ZIP_BYTES = 25 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 80 * 1024 * 1024;
const MAX_ZIP_FILES = 1000;
const MAX_DELETE_FILES = 50;

function safePath(input: unknown, opts: { allowRoot: boolean }): string {
  const p = cleanRepoPath(input);
  if (p === null) throw new HttpError(400, 'Path tidak valid.');
  if (!opts.allowRoot && p === '') throw new HttpError(400, 'Path wajib diisi.');
  return p;
}

function message(input: unknown, fallback: string): string {
  if (typeof input === 'string' && input.trim()) return input.trim().slice(0, 200);
  return fallback;
}

/** Kumpulkan semua file (rekursif) dari daftar path di repo GitHub. */
async function gatherRepoFiles(
  rec: ServerRecord,
  roots: string[],
  opts: { maxFiles?: number; maxBytes?: number } = {}
) {
  const maxFiles = opts.maxFiles ?? 300;
  const maxBytes = opts.maxBytes ?? MAX_ZIP_BYTES;
  const picked: { path: string; sha: string; size: number }[] = [];
  let bytes = 0;
  const walk = async (p: string) => {
    const r = await listContents(rec.repo, p, rec.ref);
    const list = r.kind === 'file' ? [{ type: 'file', path: r.file.path, sha: r.file.sha, size: r.file.size }] : r.entries;
    for (const e of list) {
      if (e.type === 'dir') {
        await walk(e.path);
      } else {
        bytes += e.size;
        if (picked.length >= maxFiles) throw new HttpError(413, `Terlalu banyak file (maks ${maxFiles}). Pakai mode lokal untuk yang besar.`);
        if (bytes > maxBytes) throw new HttpError(413, 'Isi terlalu besar (maks 25 MB).');
        picked.push({ path: e.path, sha: e.sha, size: e.size });
      }
    }
  };
  for (const p of roots) await walk(p);
  return picked;
}

function attachment(data: Uint8Array, name: string, type: string): Response {
  const safe = name.replace(/[^\w.\-]+/g, '_') || 'download';
  return new Response(Buffer.from(data), {
    headers: {
      'Content-Type': type,
      'Content-Length': String(data.length),
      'Content-Disposition': `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'no-store',
    },
  });
}

async function downloadResponse(rec: ServerRecord, path: string): Promise<Response> {
  const name = path.split('/').pop() ?? 'download';

  if (isLocal(rec)) {
    const info = await localGet(rec, path);
    if (info.kind === 'file') {
      const got = await fsCall<{ size: number; base64: string | null }>(rec.id, 'read', { path, maxBytes: MAX_ZIP_BYTES }, 60_000);
      if (!got.base64) throw new HttpError(413, 'File terlalu besar untuk di-download (maks 25 MB).');
      return attachment(Buffer.from(got.base64, 'base64'), name, 'application/octet-stream');
    }
    // folder: kompres sementara di agent, ambil, lalu hapus
    const tmp = `.dl-${Date.now()}.tar.gz`;
    try {
      await fsCall(rec.id, 'compress', { paths: [path], out: tmp }, 240_000);
      const got = await fsCall<{ size: number; base64: string | null }>(rec.id, 'read', { path: tmp, maxBytes: MAX_ZIP_BYTES }, 60_000);
      if (!got.base64) throw new HttpError(413, 'Arsip terlalu besar (maks 25 MB).');
      return attachment(Buffer.from(got.base64, 'base64'), `${name}.tar.gz`, 'application/gzip');
    } finally {
      await fsCall(rec.id, 'delete', { paths: [tmp] }, 60_000).catch(() => undefined);
    }
  }

  const listed = await listContents(rec.repo, path, rec.ref);
  if (listed.kind === 'file') {
    if (listed.file.size > MAX_ZIP_BYTES) throw new HttpError(413, 'File terlalu besar untuk di-download (maks 25 MB).');
    const data = await getBlob(rec.repo, listed.file.sha);
    return attachment(new Uint8Array(data), name, 'application/octet-stream');
  }
  const picked = await gatherRepoFiles(rec, [path]);
  if (picked.length === 0) throw new HttpError(400, 'Folder kosong.');
  const prefix = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
  const files: { path: string; data: Uint8Array }[] = [];
  for (const f of picked) {
    files.push({ path: f.path.slice(prefix.length), data: new Uint8Array(await getBlob(rec.repo, f.sha)) });
  }
  return attachment(makeTarGz(files), `${name}.tar.gz`, 'application/gzip');
}

export async function GET(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const path = safePath(req.nextUrl.searchParams.get('path') ?? '', { allowRoot: true });
    if (req.nextUrl.searchParams.get('download') === '1') {
      if (!path) throw new HttpError(400, 'Path wajib diisi.');
      return downloadResponse(rec, path);
    }
    if (isLocal(rec)) return localGet(rec, path);
    const result = await listContents(rec.repo, path, rec.ref);

    if (result.kind === 'dir') {
      const entries: FileEntry[] = result.entries
        .map((e) => ({
          name: e.name,
          path: e.path,
          type: (e.type === 'dir' ? 'dir' : 'file') as 'dir' | 'file',
          size: e.size,
          sha: e.sha,
          url: e.html_url,
        }))
        .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
      return { kind: 'dir' as const, path, entries };
    }

    const f = result.file;
    const hasContent = typeof f.content === 'string' && f.content.length > 0;
    const tooLarge = !hasContent && f.size > 0;
    let content = '';
    let binary = false;
    if (hasContent) {
      const buf = Buffer.from((f.content as string).replace(/\n/g, ''), 'base64');
      binary = buf.subarray(0, 8000).includes(0);
      content = binary ? '' : buf.toString('utf8');
    }
    const file: FileContent = {
      path: f.path,
      name: f.name,
      sha: f.sha,
      size: f.size,
      content,
      binary,
      tooLarge,
      url: f.html_url,
    };
    return { kind: 'file' as const, file };
  });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const body = await readJson<{
      kind?: unknown;
      path?: unknown;
      content?: unknown;
      contentBase64?: unknown;
      dest?: unknown;
      items?: unknown;
    }>(req);
    const path = safePath(body.path, { allowRoot: false });
    if (isLocal(rec)) return localPost(rec, path, body);

    if (body.kind === 'rename') {
      const dest = safePath(body.dest, { allowRoot: false });
      if (dest === path) throw new HttpError(400, 'Nama tujuan sama dengan nama lama.');
      if (dest.startsWith(`${path}/`)) throw new HttpError(400, 'Tidak bisa dipindah ke dalam dirinya sendiri.');
      if (isProtectedPath(path)) throw new HttpError(403, PROTECTED_REASON);
      if (isProtectedPath(dest) || isInsideGithubDir(dest) || isInsideGithubDir(path)) {
        throw new HttpError(403, 'Tidak bisa mengubah atau memindah ke dalam .github.');
      }
      try {
        await listContents(rec.repo, dest, rec.ref);
        throw new HttpError(409, `${dest.split('/').pop()} sudah ada. Pakai nama lain.`);
      } catch (err) {
        if (err instanceof HttpError) throw err;
        if (!(err instanceof GitHubError && err.status === 404)) throw err;
      }
      const found = await gatherRepoFiles(rec, [path], { maxFiles: 1000, maxBytes: Infinity });
      if (found.length === 0) throw new HttpError(400, 'Tidak ada file untuk diganti namanya.');
      const moves = found.map((f) => ({
        from: f.path,
        to: f.path === path ? dest : `${dest}${f.path.slice(path.length)}`,
        sha: f.sha,
      }));
      await renamePaths(rec.repo, rec.ref, moves, `panel: rename ${path} ke ${dest}`);
      return { ok: true, files: moves.length };
    }

    if (body.kind === 'compress') {
      if (!/\.tar\.gz$/i.test(path)) throw new HttpError(400, 'Nama arsip harus berakhiran .tar.gz.');
      const roots = cleanItems(body.items);
      try {
        await listContents(rec.repo, path, rec.ref);
        throw new HttpError(409, `${path.split('/').pop()} sudah ada. Hapus dulu atau pakai nama lain.`);
      } catch (err) {
        if (err instanceof HttpError) throw err;
        if (!(err instanceof GitHubError && err.status === 404)) throw err;
      }
      const outDir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
      const picked = await gatherRepoFiles(rec, roots);
      if (picked.length === 0) throw new HttpError(400, 'Tidak ada file untuk dikompres.');
      const files: { path: string; data: Uint8Array }[] = [];
      for (const f of picked) {
        const data = new Uint8Array(await getBlob(rec.repo, f.sha));
        const rel = outDir && f.path.startsWith(`${outDir}/`) ? f.path.slice(outDir.length + 1) : f.path;
        files.push({ path: rel, data });
      }
      const gz = makeTarGz(files);
      const b64 = Buffer.from(gz).toString('base64');
      if (b64.length > MAX_UPLOAD_BASE64) throw new HttpError(413, 'Arsip terlalu besar.');
      const res = await putFile(rec.repo, path, {
        message: `panel: kompres ke ${path}`,
        contentBase64: b64,
        branch: rec.ref,
      });
      return { ok: true, files: files.length, size: gz.length, sha: res.sha };
    }

    if (body.kind === 'folder') {
      await putFile(rec.repo, `${path}/.gitkeep`, {
        message: `panel: buat folder ${path}`,
        contentBase64: Buffer.from('\n').toString('base64'),
        branch: rec.ref,
      });
      return { ok: true };
    }

    if (body.kind === 'extract') {
      const zipPath = path;
      if (!/\.zip$/i.test(zipPath)) throw new HttpError(400, 'Hanya file .zip yang bisa di-extract.');
      const destRaw = typeof body.dest === 'string' ? body.dest.trim() : '';
      const destClean = destRaw === '' || destRaw === '.' || destRaw === './' ? '' : cleanRepoPath(destRaw);
      if (destClean === null) throw new HttpError(400, 'Folder tujuan tidak valid.');
      if (destClean !== '' && isProtectedPath(destClean)) throw new HttpError(403, PROTECTED_REASON);
      if (isInsideGithubDir(destClean)) throw new HttpError(403, 'Tidak bisa extract ke dalam .github.');

      const listed = await listContents(rec.repo, zipPath, rec.ref);
      if (listed.kind !== 'file') throw new HttpError(400, 'Path ini folder, bukan file zip.');
      if (listed.file.size > MAX_ZIP_BYTES) throw new HttpError(413, 'Zip terlalu besar (maks 25 MB).');
      const zipBytes = await getBlob(rec.repo, listed.file.sha);

      let total = 0;
      let count = 0;
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(new Uint8Array(zipBytes), {
          filter: (f) => {
            if (f.name.endsWith('/')) return false;
            count += 1;
            total += f.originalSize;
            if (count > MAX_ZIP_FILES) throw new HttpError(413, `Terlalu banyak file di zip (maks ${MAX_ZIP_FILES}).`);
            if (total > MAX_UNZIPPED_BYTES) throw new HttpError(413, 'Isi zip terlalu besar setelah di-extract (maks 80 MB).');
            return true;
          },
        });
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw new HttpError(400, 'Zip rusak, terenkripsi, atau formatnya tidak didukung.');
      }

      const files: { path: string; data: Uint8Array }[] = [];
      const seen = new Set<string>();
      let skipped = 0;
      for (const [name, data] of Object.entries(entries)) {
        const rel = cleanRepoPath(name);
        const base = rel ? rel.split('/').pop() ?? '' : '';
        if (
          !rel ||
          rel.startsWith('__MACOSX/') ||
          base === '.DS_Store' ||
          base === 'Thumbs.db'
        ) {
          skipped += 1;
          continue;
        }
        const full = destClean ? `${destClean}/${rel}` : rel;
        if (full.length > 300 || isInsideGithubDir(full) || seen.has(full)) {
          skipped += 1;
          continue;
        }
        seen.add(full);
        files.push({ path: full, data });
      }
      if (files.length === 0) throw new HttpError(400, 'Tidak ada file yang bisa di-extract dari zip ini.');

      await commitFiles(rec.repo, rec.ref, files, `panel: extract ${zipPath}${destClean ? ` ke ${destClean}` : ''}`);
      return { ok: true, extracted: files.length, skipped };
    }

    if (body.kind === 'upload') {
      if (typeof body.contentBase64 !== 'string' || body.contentBase64.length === 0) {
        throw new HttpError(400, 'Isi file kosong.');
      }
      if (body.contentBase64.length > MAX_UPLOAD_BASE64) {
        throw new HttpError(413, 'File terlalu besar (maks 20 MB).');
      }
      const res = await putFile(rec.repo, path, {
        message: `panel: upload ${path}`,
        contentBase64: body.contentBase64,
        branch: rec.ref,
      });
      return { ok: true, sha: res.sha };
    }

    if (body.kind === 'file') {
      const content = typeof body.content === 'string' ? body.content : '';
      const res = await putFile(rec.repo, path, {
        message: `panel: buat ${path}`,
        contentBase64: Buffer.from(content, 'utf8').toString('base64'),
        branch: rec.ref,
      });
      return { ok: true, sha: res.sha };
    }

    throw new HttpError(400, 'Jenis tidak dikenal.');
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const body = await readJson<{ path?: unknown; content?: unknown; sha?: unknown; message?: unknown }>(req);
    const path = safePath(body.path, { allowRoot: false });
    if (typeof body.content !== 'string') throw new HttpError(400, 'Isi file wajib berupa teks.');
    if (typeof body.sha !== 'string' || !body.sha) throw new HttpError(400, 'sha file wajib ada.');
    if (isLocal(rec)) return localPut(rec, path, body.content);
    const res = await putFile(rec.repo, path, {
      message: message(body.message, `panel: update ${path}`),
      contentBase64: Buffer.from(body.content, 'utf8').toString('base64'),
      sha: body.sha,
      branch: rec.ref,
    });
    return { ok: true, sha: res.sha };
  });
}

interface FileToDelete {
  path: string;
  sha: string;
}

async function collectFiles(rec: ServerRecord, path: string, out: FileToDelete[]): Promise<void> {
  if (out.length > MAX_DELETE_FILES) return;
  const result = await listContents(rec.repo, path, rec.ref);
  if (result.kind === 'file') {
    out.push({ path: result.file.path, sha: result.file.sha });
    return;
  }
  for (const entry of result.entries) {
    if (entry.type === 'dir') await collectFiles(rec, entry.path, out);
    else out.push({ path: entry.path, sha: entry.sha });
    if (out.length > MAX_DELETE_FILES) return;
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  return handle(req, async () => {
    const { id } = await ctx.params;
    const rec = await requireServer(id);
    const body = await readJson<{ items?: unknown }>(req);
    if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 50) {
      throw new HttpError(400, 'Daftar item tidak valid.');
    }

    if (isLocal(rec)) {
      const paths = (body.items as { path?: unknown }[]).map((i) => safePath(i?.path, { allowRoot: false }));
      return localDelete(rec, paths);
    }

    const targets: FileToDelete[] = [];
    for (const raw of body.items as { path?: unknown; type?: unknown; sha?: unknown }[]) {
      const path = safePath(raw?.path, { allowRoot: false });
      if (isProtectedPath(path)) throw new HttpError(403, `${path}: ${PROTECTED_REASON}`);
      if (raw.type === 'dir') {
        await collectFiles(rec, path, targets);
      } else if (typeof raw.sha === 'string' && raw.sha) {
        targets.push({ path, sha: raw.sha });
      } else {
        await collectFiles(rec, path, targets);
      }
    }

    const guarded = targets.find((t) => isProtectedPath(t.path));
    if (guarded) throw new HttpError(403, `${guarded.path}: ${PROTECTED_REASON}`);

    if (targets.length > MAX_DELETE_FILES) {
      throw new HttpError(413, `Terlalu banyak file (maks ${MAX_DELETE_FILES} sekali hapus).`);
    }

    let deleted = 0;
    for (const t of targets) {
      await deleteFile(rec.repo, t.path, {
        message: `panel: hapus ${t.path}`,
        sha: t.sha,
        branch: rec.ref,
      });
      deleted += 1;
    }
    return { ok: true, deleted };
  });
}
