'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  Archive,
  FileArchive,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  Lock,
  MoreHorizontal,
  PackageOpen,
  Pencil,
  TextCursorInput,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import { formatBytes } from '@/lib/format';
import { isProtectedPath } from '@/lib/protect';
import { confirmDialog, promptDialog, showErrorToast, showInfoToast, showSuccessToast } from '@/lib/toast';
import type { FileContent, FileEntry, ServerView } from '@/lib/types';
import { Skeleton } from './skeletons';

type DirResponse = { kind: 'dir'; path: string; entries: FileEntry[] };
type FileResponse = { kind: 'file'; file: FileContent };

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const isZip = (name: string) => /\.zip$/i.test(name);

function joinPath(base: string, name: string): string {
  const clean = name.replace(/^\/+|\/+$/g, '');
  return base ? `${base}/${clean}` : clean;
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(file);
  });
}

function RowMenu({
  entry,
  locked,
  onOpen,
  onExtract,
  onCompress,
  onDownload,
  onRename,
  onDelete,
}: {
  entry: FileEntry;
  locked: boolean;
  onOpen: () => void;
  onExtract: () => void;
  onCompress: () => void;
  onDownload: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const itemClass =
    'w-full h-8 px-3 text-xs text-left flex items-center gap-2 hover:bg-fill-hover cursor-pointer';

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label={`Menu ${entry.name}`}
        onClick={() => setOpen((v) => !v)}
        className="w-7 h-7 rounded-control flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-fill-hover cursor-pointer"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-20 w-44 rounded-item glass shadow-pop dialog-in p-1">
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              setOpen(false);
              onOpen();
            }}
          >
            {entry.type === 'dir' ? <Folder className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
            <span>{entry.type === 'dir' ? 'Buka' : 'Edit'}</span>
          </button>
          {!locked && (
            <button
              type="button"
              className={itemClass}
              onClick={() => {
                setOpen(false);
                onRename();
              }}
            >
              <TextCursorInput className="w-3.5 h-3.5" />
              <span>Rename</span>
            </button>
          )}
          {entry.type === 'file' && isZip(entry.name) && (
            <button
              type="button"
              className={itemClass}
              onClick={() => {
                setOpen(false);
                onExtract();
              }}
            >
              <PackageOpen className="w-3.5 h-3.5" />
              <span>Extract</span>
            </button>
          )}
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              setOpen(false);
              onCompress();
            }}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Compress .tar.gz</span>
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              setOpen(false);
              onDownload();
            }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{entry.type === 'dir' ? 'Download .tar.gz' : 'Download'}</span>
          </button>
          {entry.url && (
            <a href={entry.url} target="_blank" rel="noreferrer" className={itemClass} onClick={() => setOpen(false)}>
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Buka di GitHub</span>
            </a>
          )}
          {locked ? (
            <div
              className="w-full h-8 px-3 text-xs flex items-center gap-2 text-text-tertiary opacity-60 cursor-not-allowed select-none"
              title="Dilindungi: dipakai untuk menjalankan server"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Hapus (dikunci)</span>
            </div>
          ) : (
            <button
              type="button"
              className={`${itemClass} text-red-500`}
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Hapus</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface EditorState {
  file: FileContent;
  draft: string;
  saving: boolean;
  restart: boolean;
}

export default function ServerFilesTab({ server }: { server: ServerView }) {
  const base = `/api/servers/${encodeURIComponent(server.id)}`;
  // File lokal tidak pakai workflow GitHub, jadi tidak ada yang perlu dikunci.
  const isLocked = (p: string) => !server.localFiles && isProtectedPath(p);
  const [path, setPath] = useState('');
  const [entries, setEntries] = useState<FileEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyText, setBusyText] = useState('');
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const uploadRef = useRef<HTMLInputElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const loadDir = useCallback(
    async (p: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch<DirResponse | FileResponse>(`${base}/files?path=${encodeURIComponent(p)}`);
        if (res.kind === 'dir') {
          setEntries(res.entries);
          setPath(res.path);
          setSelected(new Set());
        } else {
          setEditor({ file: res.file, draft: res.file.content, saving: false, restart: false });
        }
      } catch (err) {
        setError(errorMessage(err));
        setEntries([]);
      } finally {
        setLoading(false);
      }
    },
    [base]
  );

  useEffect(() => {
    void loadDir('');
  }, [loadDir]);

  async function openEntry(entry: FileEntry) {
    if (entry.type === 'dir') {
      await loadDir(entry.path);
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<FileResponse>(`${base}/files?path=${encodeURIComponent(entry.path)}`);
      setEditor({ file: res.file, draft: res.file.content, saving: false, restart: false });
    } catch (err) {
      showErrorToast('Gagal membuka file', errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function closeEditor() {
    if (editor && editor.draft !== editor.file.content) {
      const ok = await confirmDialog({
        title: 'Buang perubahan?',
        text: 'Perubahan yang belum disimpan akan hilang.',
        confirmText: 'Buang',
        destructive: true,
      });
      if (!ok) return;
    }
    setEditor(null);
  }

  async function saveEditor() {
    if (!editor || editor.saving) return;
    setEditor({ ...editor, saving: true });
    try {
      const res = await apiFetch<{ sha: string }>(`${base}/files`, {
        method: 'PUT',
        body: JSON.stringify({ path: editor.file.path, content: editor.draft, sha: editor.file.sha }),
      });
      const updated: FileContent = {
        ...editor.file,
        content: editor.draft,
        sha: res.sha,
        size: new Blob([editor.draft]).size,
      };
      setEditor((cur) => (cur ? { ...cur, file: updated, saving: false } : cur));
      showSuccessToast('File disimpan', 'Commit dibuat di GitHub.');
      if (editor.restart) {
        try {
          await apiFetch(`${base}/power`, { method: 'POST', body: JSON.stringify({ action: 'restart' }) });
          showSuccessToast('Restart dikirim');
        } catch (err) {
          showErrorToast('Restart gagal', errorMessage(err));
        }
      }
    } catch (err) {
      setEditor((cur) => (cur ? { ...cur, saving: false } : cur));
      showErrorToast('Gagal menyimpan', errorMessage(err));
    }
  }

  async function createFile() {
    const name = await promptDialog({
      title: 'File Baru',
      label: 'Nama file',
      placeholder: 'contoh: config.json',
    });
    if (!name) return;
    setBusy(true);
    try {
      await apiFetch(`${base}/files`, {
        method: 'POST',
        body: JSON.stringify({ kind: 'file', path: joinPath(path, name), content: '' }),
      });
      showSuccessToast('File dibuat', name);
      await loadDir(path);
    } catch (err) {
      showErrorToast('Gagal membuat file', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function createFolder() {
    const name = await promptDialog({
      title: 'Folder Baru',
      label: 'Nama folder',
      placeholder: 'contoh: src',
    });
    if (!name) return;
    setBusy(true);
    try {
      await apiFetch(`${base}/files`, {
        method: 'POST',
        body: JSON.stringify({ kind: 'folder', path: joinPath(path, name) }),
      });
      showSuccessToast('Folder dibuat', 'GitHub menyimpan folder lewat file .gitkeep.');
      await loadDir(path);
    } catch (err) {
      showErrorToast('Gagal membuat folder', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function uploadFiles(files: File[]) {
    if (files.length === 0) return;
    setBusy(true);
    setBusyText('Upload...');
    let ok = 0;
    const uploadedZips: string[] = [];
    for (const file of files) {
      if (file.size > MAX_UPLOAD_BYTES) {
        showErrorToast('File terlalu besar', `${file.name} (maks 20 MB)`);
        continue;
      }
      try {
        setBusyText(`Upload ${file.name}...`);
        const contentBase64 = await readAsBase64(file);
        const target = joinPath(path, file.name);
        await apiFetch(`${base}/files`, {
          method: 'POST',
          body: JSON.stringify({ kind: 'upload', path: target, contentBase64 }),
        });
        ok += 1;
        if (isZip(file.name)) uploadedZips.push(target);
      } catch (err) {
        showErrorToast(`Gagal upload ${file.name}`, errorMessage(err));
      }
    }
    if (ok > 0) showSuccessToast('Upload selesai', `${ok} file`);
    await loadDir(path);
    setBusy(false);
    setBusyText('');

    if (uploadedZips.length === 1) {
      const zipPath = uploadedZips[0];
      const go = await confirmDialog({
        title: 'Extract zip sekarang?',
        text: `${zipPath.split('/').pop()} sudah terupload. Isinya bisa langsung di-extract ke repo.`,
        confirmText: 'Extract',
        cancelText: 'Nanti',
      });
      if (go) await extractZip(zipPath);
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    await uploadFiles(files);
  }

  async function extractZip(zipPath: string) {
    const name = zipPath.split('/').pop() ?? zipPath;
    const dest = await promptDialog({
      title: `Extract ${name}`,
      label: 'Folder tujuan (. = folder ini). File yang sama akan ditimpa.',
      placeholder: 'contoh: . atau bot',
      initial: '.',
      confirmText: 'Extract',
    });
    if (dest === null) return;
    setBusy(true);
    setBusyText(`Extract ${name}... bisa butuh beberapa detik`);
    try {
      const res = await apiFetch<{ extracted: number; skipped: number }>(`${base}/files`, {
        method: 'POST',
        body: JSON.stringify({ kind: 'extract', path: zipPath, dest }),
      });
      const note = res.skipped > 0 ? `, ${res.skipped} dilewati (.github, __MACOSX, dll)` : '';
      showSuccessToast('Extract selesai', `${res.extracted} file${note}`);
      await loadDir(path);
    } catch (err) {
      showErrorToast('Gagal extract', errorMessage(err));
    } finally {
      setBusy(false);
      setBusyText('');
    }
  }

  function onDragEnter(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  }

  function onDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }

  function onDragLeave(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }

  function onDrop(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (busy) return;
    const dirNames = new Set<string>();
    for (const item of Array.from(e.dataTransfer.items ?? [])) {
      const entry = item.webkitGetAsEntry?.();
      if (entry?.isDirectory) dirNames.add(entry.name);
    }
    if (dirNames.size > 0) {
      showInfoToast('Folder tidak didukung', 'Jadikan zip dulu, lalu drag zip-nya. Nanti bisa di-extract.');
    }
    const files = Array.from(e.dataTransfer.files).filter((f) => !dirNames.has(f.name));
    void uploadFiles(files);
  }

  async function compressEntries(items: FileEntry[]) {
    if (items.length === 0) return;
    const first = items[0].name.replace(/\.tar\.gz$/i, '');
    const name = await promptDialog({
      title: 'Compress ke .tar.gz',
      label: 'Nama arsip',
      initial: items.length === 1 ? `${first}.tar.gz` : 'archive.tar.gz',
      confirmText: 'Compress',
    });
    if (!name) return;
    const file = /\.tar\.gz$/i.test(name.trim()) ? name.trim() : `${name.trim()}.tar.gz`;
    setBusy(true);
    setBusyText('Mengompres...');
    try {
      const res = await apiFetch<{ files: number; size: number }>(`${base}/files`, {
        method: 'POST',
        body: JSON.stringify({
          kind: 'compress',
          path: joinPath(path, file),
          items: items.map((i) => ({ path: i.path, type: i.type })),
        }),
      });
      showSuccessToast('Arsip dibuat', `${file}: ${res.files} file, ${formatBytes(res.size)}`);
      setSelected(new Set());
      await loadDir(path);
    } catch (err) {
      showErrorToast('Gagal compress', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function renameEntry(entry: FileEntry) {
    const input = await promptDialog({
      title: `Rename ${entry.type === 'dir' ? 'folder' : 'file'}`,
      label: 'Nama baru',
      initial: entry.name,
      confirmText: 'Rename',
    });
    const next = input?.trim().replace(/^\/+|\/+$/g, '');
    if (!next || next === entry.name) return;
    const dest = joinPath(path, next);
    setBusy(true);
    setBusyText('Mengganti nama...');
    try {
      await apiFetch(`${base}/files`, {
        method: 'POST',
        body: JSON.stringify({ kind: 'rename', path: entry.path, dest }),
      });
      showSuccessToast('Nama diganti', `${entry.name} → ${next}`);
      setSelected(new Set());
      await loadDir(path);
    } catch (err) {
      showErrorToast('Gagal rename', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function downloadEntry(entry: FileEntry) {
    setBusy(true);
    setBusyText(entry.type === 'dir' ? 'Menyiapkan arsip...' : 'Mengunduh...');
    try {
      const res = await fetch(`${base}/files?path=${encodeURIComponent(entry.path)}&download=1`, {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        let msg = `Gagal (${res.status}).`;
        try {
          const j = (await res.json()) as { error?: string };
          if (j.error) msg = j.error;
        } catch {
          // body bukan JSON
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const fallback = entry.type === 'dir' ? `${entry.name}.tar.gz` : entry.name;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fallback;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      showSuccessToast('Download dimulai', `${fallback} (${formatBytes(blob.size)})`);
    } catch (err) {
      showErrorToast('Gagal download', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteEntries(items: FileEntry[]) {
    items = items.filter((i) => !isLocked(i.path));
    if (items.length === 0) return;
    const ok = await confirmDialog({
      title: items.length === 1 ? `Hapus ${items[0].name}?` : `Hapus ${items.length} item?`,
      text: server.localFiles
        ? 'File dihapus dari folder bot di komputer/HP kamu. Folder dihapus beserta isinya.'
        : 'Setiap file dihapus lewat commit di GitHub. Folder dihapus beserta isinya (maks 50 file).',
      confirmText: 'Hapus',
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ deleted: number }>(`${base}/files`, {
        method: 'DELETE',
        body: JSON.stringify({ items: items.map((i) => ({ path: i.path, type: i.type, sha: i.sha })) }),
      });
      showSuccessToast('Terhapus', `${res.deleted} file`);
      await loadDir(path);
    } catch (err) {
      showErrorToast('Gagal menghapus', errorMessage(err));
      await loadDir(path);
    } finally {
      setBusy(false);
    }
  }

  function toggle(p: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  }

  const segments = path ? path.split('/') : [];

  // ---------- editor ----------
  if (editor) {
    const { file, draft } = editor;
    const dirty = draft !== file.content;
    const lineCount = Math.max(1, draft.split('\n').length);
    const unsupported = file.binary || file.tooLarge;

    return (
      <div className="space-y-3 max-w-5xl mx-auto pb-10">
        <div className="bg-fill-subtle/55 border border-border-alpha-14 rounded-item px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2">
            <FileText className="w-4 h-4 text-text-tertiary shrink-0" />
            <span className="font-mono text-xs truncate">{file.path}</span>
            {dirty && <span className="text-[10px] font-mono text-amber-500 shrink-0">● belum disimpan</span>}
          </div>
          <div className="flex items-center gap-2">
            {!unsupported && (
              <label className="hidden sm:flex items-center gap-1.5 text-[11px] text-text-tertiary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={editor.restart}
                  onChange={(e) => setEditor({ ...editor, restart: e.target.checked })}
                  className="accent-accent-brand-text"
                />
                Restart setelah simpan
              </label>
            )}
            {!unsupported && (
              <button
                type="button"
                onClick={saveEditor}
                disabled={!dirty || editor.saving}
                className="h-8 px-3 rounded-control bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{editor.saving ? 'Menyimpan...' : 'Simpan'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={closeEditor}
              className="h-8 px-3 rounded-control border border-border-alpha-33 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-fill-hover cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Tutup</span>
            </button>
          </div>
        </div>

        {unsupported ? (
          <div className="py-16 px-4 rounded-item border border-border-alpha-14 text-center space-y-2 bg-fill-subtle">
            <div className="text-sm font-semibold">
              {file.binary ? 'File biner tidak bisa diedit' : 'File terlalu besar untuk diedit'}
            </div>
            <p className="text-xs text-text-tertiary">
              {formatBytes(file.size)} ·{' '}
              {file.url ? (
                <a href={file.url} target="_blank" rel="noreferrer" className="underline">
                  buka di GitHub
                </a>
              ) : (
                'ada di komputermu'
              )}
            </p>
          </div>
        ) : (
          <div className="bg-[#09090B] border border-border-alpha-14 rounded-item overflow-hidden flex">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="select-none overflow-hidden py-3 pl-3 pr-2 text-right font-mono text-[12px] leading-5 text-zinc-600 bg-[#0C0C0E] border-r border-zinc-800 h-[460px]"
            >
              {Array.from({ length: lineCount }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              value={draft}
              spellCheck={false}
              wrap="off"
              onChange={(e) => setEditor({ ...editor, draft: e.target.value })}
              onScroll={(e) => {
                if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  void saveEditor();
                  return;
                }
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const indent = file.name.endsWith('.py') ? '    ' : '  ';
                  const start = el.selectionStart;
                  const end = el.selectionEnd;
                  const next = draft.slice(0, start) + indent + draft.slice(end);
                  setEditor({ ...editor, draft: next });
                  requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = start + indent.length;
                  });
                }
              }}
              className="flex-1 min-w-0 h-[460px] resize-none bg-transparent text-zinc-100 p-3 font-mono text-[12px] leading-5 whitespace-pre overflow-auto focus:outline-none"
            />
          </div>
        )}
        <p className="text-[11px] text-text-tertiary">
          {server.localFiles ? (
            'Menyimpan menulis langsung ke folder bot di komputermu.'
          ) : (
            <>
              Menyimpan membuat commit di branch <span className="font-mono">{server.ref}</span>.
            </>
          )}{' '}
          Ctrl+S untuk simpan.
        </p>
      </div>
    );
  }

  // ---------- daftar ----------
  const selectable = entries ? entries.filter((e) => !isLocked(e.path)) : [];
  const allSelected = selectable.length > 0 && selected.size === selectable.length;

  return (
    <div
      className="space-y-4 max-w-5xl mx-auto pb-24 relative"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {server.localFiles && (
        <div className="rounded-item border border-border-alpha-14 bg-fill-subtle/55 px-4 py-2.5 text-[11px] text-text-secondary">
          File lokal aktif. Semua file dikirim ke folder <span className="font-mono">bot</span> di komputer atau Termux
          lewat agent. Tidak ada yang ditulis ke GitHub. Agent harus online.
        </div>
      )}
      {dragging && (
        <div className="absolute inset-0 z-40 rounded-item border-2 border-dashed border-emerald-500 bg-emerald-500/10 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
          <div className="flex flex-col items-center gap-2 text-emerald-600 dark:text-emerald-400">
            <Upload className="w-7 h-7" />
            <span className="text-sm font-semibold">Lepas file di sini untuk upload</span>
            <span className="text-xs">Ke folder /{path}. Zip bisa langsung di-extract.</span>
          </div>
        </div>
      )}
      {busy && busyText && (
        <div className="rounded-item border border-border-alpha-14 bg-fill-subtle/55 px-3 py-2 text-xs text-text-secondary flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span className="truncate">{busyText}</span>
        </div>
      )}
      <div className="bg-fill-subtle/55 border border-border-alpha-14 rounded-item px-3 sm:px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 min-w-0 font-mono text-xs">
          {path && (
            <button
              type="button"
              aria-label="Naik satu folder"
              onClick={() => void loadDir(segments.slice(0, -1).join('/'))}
              className="w-6 h-6 mr-1 rounded-control flex items-center justify-center text-text-tertiary hover:bg-fill-hover cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadDir('')}
            className={`hover:underline cursor-pointer ${path ? 'text-text-tertiary' : 'font-semibold'}`}
          >
            /
          </button>
          {segments.map((seg, i) => (
            <React.Fragment key={i}>
              <button
                type="button"
                onClick={() => void loadDir(segments.slice(0, i + 1).join('/'))}
                className={`hover:underline cursor-pointer truncate ${
                  i === segments.length - 1 ? 'font-semibold' : 'text-text-tertiary'
                }`}
              >
                {seg}
              </button>
              {i < segments.length - 1 && <span className="text-text-tertiary">/</span>}
            </React.Fragment>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void loadDir(path)}
            disabled={loading}
            aria-label="Muat ulang"
            className="h-8 w-8 rounded-control border border-border-alpha-33 flex items-center justify-center hover:bg-fill-hover cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={createFile}
            disabled={busy}
            className="h-8 px-3 rounded-control border border-border-alpha-33 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-fill-hover cursor-pointer disabled:opacity-50"
          >
            <FilePlus className="w-3.5 h-3.5" />
            <span>File Baru</span>
          </button>
          <button
            type="button"
            onClick={createFolder}
            disabled={busy}
            className="h-8 px-3 rounded-control border border-border-alpha-33 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-fill-hover cursor-pointer disabled:opacity-50"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>Folder Baru</span>
          </button>
          <button
            type="button"
            onClick={() => uploadRef.current?.click()}
            disabled={busy}
            className="h-8 px-3 rounded-control border border-border-alpha-33 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-fill-hover cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload / Import</span>
          </button>
          <input ref={uploadRef} type="file" multiple onChange={handleUpload} className="hidden" />
        </div>
      </div>

      <div className="bg-fill-subtle/55 border border-border-alpha-14 rounded-item">
        <div className="h-10 px-4 flex items-center gap-3 border-b border-border-alpha-14 text-[11px] text-text-tertiary">
          <input
            type="checkbox"
            aria-label="Pilih semua"
            checked={allSelected}
            disabled={selectable.length === 0}
            onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((e) => e.path)))}
            className="w-3.5 h-3.5 accent-accent-brand-text"
          />
          <span>{entries ? `${entries.length} item` : 'Memuat...'}</span>
        </div>

        {loading && entries === null ? (
          <div className="p-4 space-y-3">
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-5 w-full" />
          </div>
        ) : error ? (
          <div className="py-10 px-4 text-center text-xs text-red-500">{error}</div>
        ) : entries && entries.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-text-tertiary">Folder kosong.</div>
        ) : (
          entries?.map((entry) => {
            const locked = isLocked(entry.path);
            const zip = entry.type === 'file' && isZip(entry.name);
            return (
              <div
                key={entry.path}
                className={`h-[53px] px-4 flex items-center gap-3 border-b last:border-b-0 border-border-alpha-14 ${
                  locked
                    ? 'bg-fill opacity-60'
                    : 'hover:bg-fill-subtle'
                }`}
                title={locked ? 'Dilindungi: dipakai untuk menjalankan server' : undefined}
              >
                <input
                  type="checkbox"
                  aria-label={`Pilih ${entry.name}`}
                  checked={selected.has(entry.path)}
                  disabled={locked}
                  onChange={() => toggle(entry.path)}
                  className="w-3.5 h-3.5 accent-accent-brand-text disabled:cursor-not-allowed"
                />
                {entry.type === 'dir' ? (
                  <Folder className="w-4 h-4 text-text-tertiary shrink-0" />
                ) : zip ? (
                  <FileArchive className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <FileText className="w-4 h-4 text-text-tertiary shrink-0" />
                )}
                <button
                  type="button"
                  onClick={() => void openEntry(entry)}
                  className="font-mono text-xs flex-1 min-w-0 text-left truncate hover:underline cursor-pointer"
                >
                  {entry.name}
                </button>
                {locked && (
                  <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-mono text-text-tertiary">
                    <Lock className="w-3 h-3" />
                    <span className="hidden sm:inline">dilindungi</span>
                  </span>
                )}
                {zip && (
                  <button
                    type="button"
                    onClick={() => void extractZip(entry.path)}
                    disabled={busy}
                    className="shrink-0 h-7 px-2.5 rounded-control border border-amber-500/60 text-amber-600 dark:text-amber-400 text-[11px] font-medium inline-flex items-center gap-1 hover:bg-amber-500/10 cursor-pointer disabled:opacity-50"
                  >
                    <PackageOpen className="w-3.5 h-3.5" />
                    <span>Extract</span>
                  </button>
                )}
                {entry.type === 'file' && (
                  <span className="text-[11px] font-mono text-text-tertiary shrink-0">{formatBytes(entry.size)}</span>
                )}
                <RowMenu
                  entry={entry}
                  locked={locked}
                  onOpen={() => void openEntry(entry)}
                  onExtract={() => void extractZip(entry.path)}
                  onCompress={() => void compressEntries([entry])}
                  onDownload={() => void downloadEntry(entry)}
                  onRename={() => void renameEntry(entry)}
                  onDelete={() => void deleteEntries([entry])}
                />
              </div>
            );
          })
        )}
      </div>

      {selected.size > 0 && entries && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-3 px-4 h-11 rounded-item text-xs dialog-in glass shadow-pop">
          <span className="font-medium">{selected.size} dipilih</span>
          <button
            type="button"
            onClick={() => void compressEntries(entries.filter((e) => selected.has(e.path)))}
            className="h-7 px-3 rounded-control border border-border-alpha-33 hover:bg-fill-hover font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Compress</span>
          </button>
          <button
            type="button"
            onClick={() => void deleteEntries(entries.filter((e) => selected.has(e.path)))}
            className="h-7 px-3 rounded-control bg-accent-primary hover:opacity-90 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus</span>
          </button>
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="h-7 px-2 rounded-control text-text-tertiary hover:text-text-primary cursor-pointer"
          >
            Batal
          </button>
        </div>
      )}
    </div>
  );
}
