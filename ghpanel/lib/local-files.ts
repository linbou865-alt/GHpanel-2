import { unzipSync } from 'fflate';
import { fsCall } from './agents';
import type { ServerRecord } from './db';
import { HttpError } from './guards';
import type { FileContent, FileEntry } from './types';
import { cleanRepoPath } from './validate';

/**
 * File lokal: isi folder bot di komputer / HP (Termux) lewat agent.
 * Tidak ada yang ditulis ke GitHub, jadi token dan rahasia tidak ikut terlihat di repo.
 */

const MAX_UPLOAD_BASE64 = 28 * 1024 * 1024;
const MAX_ZIP_BYTES = 25 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 80 * 1024 * 1024;
const MAX_ZIP_FILES = 1000;
const BATCH_BYTES = 6 * 1024 * 1024;

/** Server lokal murni dipakai `local/<nama>` sebagai repo palsu (tidak ada di GitHub). */
export const LOCAL_REPO_PREFIX = 'local/';
export const isLocalOnly = (rec: ServerRecord): boolean =>
  rec.mode === 'agent' && rec.localFiles === true && rec.repo.startsWith(LOCAL_REPO_PREFIX);

export const isLocal = (rec: ServerRecord): boolean => rec.mode === 'agent' && rec.localFiles === true;

interface ListDir {
  kind: 'dir';
  entries: { name: string; type: 'file' | 'dir'; size: number; mtimeMs: number }[];
}
interface ListFile {
  kind: 'file';
  size: number;
  mtimeMs: number;
  base64: string | null;
}

const sha = (size: number, mtimeMs: number) => `${Math.round(mtimeMs)}-${size}`;
const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

export async function localGet(rec: ServerRecord, path: string) {
  const res = await fsCall<ListDir | ListFile>(rec.id, 'list', { path });
  if (res.kind === 'dir') {
    const entries: FileEntry[] = res.entries
      .map((e) => ({
        name: e.name,
        path: join(path, e.name),
        type: e.type,
        size: e.size,
        sha: sha(e.size, e.mtimeMs),
        url: '',
      }))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
    return { kind: 'dir' as const, path, entries };
  }
  const hasContent = typeof res.base64 === 'string' && res.base64.length > 0;
  let content = '';
  let binary = false;
  if (hasContent) {
    const buf = Buffer.from(res.base64 as string, 'base64');
    binary = buf.subarray(0, 8000).includes(0);
    content = binary ? '' : buf.toString('utf8');
  }
  const name = path.split('/').pop() ?? path;
  const file: FileContent = {
    path,
    name,
    sha: sha(res.size, res.mtimeMs),
    size: res.size,
    content,
    binary,
    tooLarge: !hasContent && res.size > 0,
    url: '',
  };
  return { kind: 'file' as const, file };
}

async function write(rec: ServerRecord, path: string, base64: string) {
  const res = await fsCall<{ size: number; mtimeMs: number }>(rec.id, 'write', { path, base64 }, 60_000);
  return { ok: true, sha: sha(res.size, res.mtimeMs) };
}

export async function localPost(
  rec: ServerRecord,
  path: string,
  body: { kind?: unknown; content?: unknown; contentBase64?: unknown; dest?: unknown; items?: unknown }
) {
  if (body.kind === 'compress') {
    const paths = cleanItems(body.items);
    const res = await fsCall<{ out: string; files: number; size: number }>(rec.id, 'compress', { paths, out: path }, 240_000);
    return { ok: true, ...res };
  }

  if (body.kind === 'rename') {
    const dest = cleanRepoPath(body.dest);
    if (!dest) throw new HttpError(400, 'Nama tujuan tidak valid.');
    await fsCall(rec.id, 'rename', { from: path, to: dest }, 60_000, [1, 3, 2]);
    return { ok: true };
  }

  if (body.kind === 'folder') {
    await fsCall(rec.id, 'mkdir', { path });
    return { ok: true };
  }

  if (body.kind === 'upload') {
    if (typeof body.contentBase64 !== 'string' || body.contentBase64.length === 0) {
      throw new HttpError(400, 'Isi file kosong.');
    }
    if (body.contentBase64.length > MAX_UPLOAD_BASE64) throw new HttpError(413, 'File terlalu besar (maks 20 MB).');
    return write(rec, path, body.contentBase64);
  }

  if (body.kind === 'file') {
    const content = typeof body.content === 'string' ? body.content : '';
    return write(rec, path, Buffer.from(content, 'utf8').toString('base64'));
  }

  if (body.kind === 'extract') {
    if (!/\.zip$/i.test(path)) throw new HttpError(400, 'Hanya file .zip yang bisa di-extract.');
    const destRaw = typeof body.dest === 'string' ? body.dest.trim() : '';
    const destClean = destRaw === '' || destRaw === '.' || destRaw === './' ? '' : cleanRepoPath(destRaw);
    if (destClean === null) throw new HttpError(400, 'Folder tujuan tidak valid.');

    const got = await fsCall<{ size: number; base64: string | null }>(
      rec.id,
      'read',
      { path, maxBytes: MAX_ZIP_BYTES },
      60_000
    );
    if (!got.base64) throw new HttpError(413, 'Zip terlalu besar (maks 25 MB).');
    const zipBytes = Buffer.from(got.base64, 'base64');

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

    const files: { path: string; base64: string }[] = [];
    const seen = new Set<string>();
    let skipped = 0;
    for (const [name, data] of Object.entries(entries)) {
      const rel = cleanRepoPath(name);
      const base = rel ? rel.split('/').pop() ?? '' : '';
      if (!rel || rel.startsWith('__MACOSX/') || base === '.DS_Store' || base === 'Thumbs.db') {
        skipped += 1;
        continue;
      }
      const full = destClean ? `${destClean}/${rel}` : rel;
      if (full.length > 300 || seen.has(full)) {
        skipped += 1;
        continue;
      }
      seen.add(full);
      files.push({ path: full, base64: Buffer.from(data).toString('base64') });
    }
    if (files.length === 0) throw new HttpError(400, 'Tidak ada file yang bisa di-extract dari zip ini.');

    let batch: typeof files = [];
    let size = 0;
    const flush = async () => {
      if (batch.length) await fsCall(rec.id, 'writeMany', { files: batch }, 90_000);
      batch = [];
      size = 0;
    };
    for (const f of files) {
      if (size + f.base64.length > BATCH_BYTES && batch.length) await flush();
      batch.push(f);
      size += f.base64.length;
    }
    await flush();
    return { ok: true, extracted: files.length, skipped };
  }

  throw new HttpError(400, 'Jenis tidak dikenal.');
}

export function cleanItems(items: unknown): string[] {
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) throw new HttpError(400, 'Daftar item tidak valid.');
  return items.map((i) => {
    const p = cleanRepoPath((i as { path?: unknown })?.path);
    if (!p) throw new HttpError(400, 'Path tidak valid.');
    return p;
  });
}

export async function localPut(rec: ServerRecord, path: string, content: string) {
  return write(rec, path, Buffer.from(content, 'utf8').toString('base64'));
}

export async function localDelete(rec: ServerRecord, paths: string[]) {
  const res = await fsCall<{ deleted: number }>(rec.id, 'delete', { paths }, 60_000);
  return { ok: true, deleted: res.deleted };
}
