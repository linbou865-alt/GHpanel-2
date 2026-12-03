'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Pencil, RotateCcw, Terminal, Trash2 } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { confirmDialog, showErrorToast, showSuccessToast } from '@/lib/toast';
import type { SecretInfo, ServerView } from '@/lib/types';
import { usePanel } from './panel-shell';
import ServerAgentCard from './server-agent';
import ServerRunnerCard from './server-runner';

const sectionClass = 'bg-fill-subtle/55 border border-border-alpha-14 rounded-item';
const inputClass =
  'w-full h-9 px-3 rounded-control bg-fill border border-transparent text-sm text-text-primary placeholder:text-text-tertiary transition-colors duration-200 focus:outline-none focus:bg-fill-hover';
const labelClass = 'block text-xs font-medium text-text-secondary';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export default function ServerSettingsTab({ server }: { server: ServerView }) {
  const router = useRouter();
  const { upsertServer, removeServer } = usePanel();
  const base = `/api/servers/${encodeURIComponent(server.id)}`;

  const [name, setName] = useState(server.name);
  const [repo, setRepo] = useState(server.repo);
  const [workflow, setWorkflow] = useState(server.workflow);
  const [ref, setRef] = useState(server.ref);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const firstRender = useRef(true);
  const saved = useRef({ name: server.name, repo: server.repo, workflow: server.workflow, ref: server.ref });

  // simpan otomatis (debounce)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const patch: Record<string, string> = {};
    if (name.trim() !== saved.current.name) patch.name = name.trim();
    if (repo.trim() !== saved.current.repo) patch.repo = repo.trim();
    if (workflow.trim() !== saved.current.workflow) patch.workflow = workflow.trim();
    if (ref.trim() !== saved.current.ref) patch.ref = ref.trim();
    if (Object.keys(patch).length === 0) return;
    if (!name.trim() || !repo.trim() || !workflow.trim() || !ref.trim()) return;

    setSaveState('saving');
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch<{ server: ServerView }>(base, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        saved.current = {
          name: res.server.name,
          repo: res.server.repo,
          workflow: res.server.workflow,
          ref: res.server.ref,
        };
        upsertServer(res.server);
        setSaveError(null);
        setSaveState('saved');
      } catch (err) {
        setSaveError(errorMessage(err));
        setSaveState('error');
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [name, repo, workflow, ref, base, upsertServer]);

  // startup command
  const [startCmd, setStartCmd] = useState<string | null>(server.startCmd ?? null);
  const [cmdEditing, setCmdEditing] = useState(false);
  const [cmdDraft, setCmdDraft] = useState('');
  const [cmdBusy, setCmdBusy] = useState(false);

  async function saveStartup(command: string) {
    setCmdBusy(true);
    try {
      const res = await apiFetch<{ startCmd: string | null }>(`${base}/startup`, {
        method: 'PUT',
        body: JSON.stringify({ command }),
      });
      setStartCmd(res.startCmd);
      setCmdEditing(false);
      showSuccessToast(res.startCmd ? 'Startup command disimpan' : 'Kembali ke default', 'Berlaku saat Start berikutnya.');
      void loadSecrets();
    } catch (err) {
      showErrorToast('Gagal menyimpan startup command', errorMessage(err));
    } finally {
      setCmdBusy(false);
    }
  }

  // secrets
  const [secrets, setSecrets] = useState<SecretInfo[] | null>(null);
  const [secretsError, setSecretsError] = useState<string | null>(null);
  const [secretName, setSecretName] = useState('TOKEN');
  const [secretValue, setSecretValue] = useState('');
  const [secretBusy, setSecretBusy] = useState(false);

  const loadSecrets = useCallback(async () => {
    try {
      const res = await apiFetch<{ secrets: SecretInfo[] }>(`${base}/secrets`);
      setSecrets(res.secrets);
      setSecretsError(null);
    } catch (err) {
      setSecrets([]);
      setSecretsError(errorMessage(err));
    }
  }, [base]);

  useEffect(() => {
    void loadSecrets();
  }, [loadSecrets]);

  async function addSecret(e: React.FormEvent) {
    e.preventDefault();
    setSecretBusy(true);
    try {
      await apiFetch(`${base}/secrets`, {
        method: 'PUT',
        body: JSON.stringify({ name: secretName, value: secretValue }),
      });
      showSuccessToast('Secret disimpan', secretName.toUpperCase());
      if (secretName.trim().toUpperCase() === 'START_CMD') setStartCmd(secretValue.slice(0, 1000));
      setSecretValue('');
      await loadSecrets();
    } catch (err) {
      showErrorToast('Gagal menyimpan secret', errorMessage(err));
    } finally {
      setSecretBusy(false);
    }
  }

  async function removeSecret(secret: SecretInfo) {
    const ok = await confirmDialog({
      title: `Hapus secret ${secret.name}?`,
      text: 'Bot yang membaca secret ini akan gagal jalan sampai secret dibuat lagi.',
      confirmText: 'Hapus',
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(`${base}/secrets`, { method: 'DELETE', body: JSON.stringify({ name: secret.name }) });
      showSuccessToast('Secret dihapus', secret.name);
      if (secret.name === 'START_CMD') setStartCmd(null);
      await loadSecrets();
    } catch (err) {
      showErrorToast('Gagal menghapus secret', errorMessage(err));
    }
  }

  async function deleteServer() {
    const ok = await confirmDialog({
      title: `Hapus ${server.name} dari panel?`,
      text: 'Hanya entri di panel yang dihapus. Repo, workflow, dan secret di GitHub tetap ada.',
      confirmText: 'Hapus dari Panel',
      destructive: true,
    });
    if (!ok) return;
    try {
      await apiFetch(base, { method: 'DELETE' });
      removeServer(server.id);
      showSuccessToast('Server dihapus dari panel');
      router.replace('/');
    } catch (err) {
      showErrorToast('Gagal menghapus', errorMessage(err));
    }
  }

  return (
    <div className="space-y-5 pb-10">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <section className={sectionClass}>
            <div className="px-4 sm:px-5 h-12 flex items-center justify-between border-b border-border-alpha-14">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">Umum</h2>
              <span
                className={`text-[11px] font-mono ${
                  saveState === 'error' ? 'text-red-500' : saveState === 'saved' ? 'text-emerald-500' : 'text-text-tertiary'
                }`}
              >
                {saveState === 'saving'
                  ? 'Menyimpan...'
                  : saveState === 'saved'
                  ? 'Tersimpan otomatis'
                  : saveState === 'error'
                  ? 'Gagal menyimpan'
                  : 'Simpan otomatis aktif'}
              </span>
            </div>
            <div className="p-4 sm:p-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="set-name" className={labelClass}>
                  Nama Server
                </label>
                <input id="set-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={inputClass} />
              </div>
              {!server.localOnly && (
                <>
                  <div className="space-y-1.5">
                    <label htmlFor="set-repo" className={labelClass}>
                      Repo
                    </label>
                    <input
                      id="set-repo"
                      value={repo}
                      onChange={(e) => setRepo(e.target.value)}
                      spellCheck={false}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="set-workflow" className={labelClass}>
                        File Workflow
                      </label>
                      <input
                        id="set-workflow"
                        value={workflow}
                        onChange={(e) => setWorkflow(e.target.value)}
                        spellCheck={false}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="set-ref" className={labelClass}>
                        Branch
                      </label>
                      <input
                        id="set-ref"
                        value={ref}
                        onChange={(e) => setRef(e.target.value)}
                        spellCheck={false}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                  </div>
                </>
              )}
              {saveError && <p className="text-xs text-red-500">{saveError}</p>}
            </div>
          </section>

          <section className={sectionClass}>
            <div className="px-4 sm:px-5 min-h-12 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-border-alpha-14">
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  Startup Command
                </h2>
                <p className="text-[11px] text-text-tertiary">Dijalankan saat tombol Start ditekan.</p>
              </div>
              {!cmdEditing && (
                <div className="flex items-center gap-2">
                  {startCmd && (
                    <button
                      type="button"
                      disabled={cmdBusy}
                      onClick={() => void saveStartup('')}
                      className="h-8 px-3 rounded-control border border-border-alpha-33 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-fill-hover cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Default</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCmdDraft(startCmd ?? '');
                      setCmdEditing(true);
                    }}
                    className="h-8 px-3 rounded-control border border-border-alpha-33 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-fill-hover cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>
              )}
            </div>
            <div className="p-4 sm:p-5 space-y-3">
              {cmdEditing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveStartup(cmdDraft);
                  }}
                  className="space-y-3"
                >
                  <input
                    value={cmdDraft}
                    onChange={(e) => setCmdDraft(e.target.value)}
                    maxLength={1000}
                    autoFocus
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="contoh: npm install && npm start"
                    aria-label="Startup command"
                    className={`${inputClass} font-mono`}
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCmdEditing(false)}
                      className="h-8 px-3 rounded-control bg-border-alpha-14 text-text-primary text-xs font-medium hover:bg-border-alpha-33 active:scale-[0.96] transition-[background-color,transform] cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={cmdBusy}
                      className="h-8 px-3.5 rounded-control bg-btn-primary-bg text-btn-primary-text text-xs font-medium disabled:opacity-50 cursor-pointer"
                    >
                      {cmdBusy ? 'Menyimpan...' : 'Simpan'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="rounded-control bg-[#09090B] border border-zinc-800 px-3 py-2.5 flex items-center gap-2 font-mono text-xs text-zinc-100 overflow-x-auto">
                  <Terminal className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                  {startCmd ? (
                    <span className="whitespace-pre">{startCmd}</span>
                  ) : (
                    <span className="text-text-tertiary whitespace-pre">Default: cari file bot otomatis (main.py, index.js, npm start)</span>
                  )}
                </div>
              )}
              <p className="text-[11px] leading-relaxed text-text-tertiary">
                Satu baris. Sambung beberapa perintah dengan <span className="font-mono">&amp;&amp;</span>. Dijalankan dari folder repo
                setelah runtime dan paket terpasang. Kosong atau Default = deteksi otomatis. Disimpan sebagai secret{' '}
                <span className="font-mono">START_CMD</span>.
              </p>
            </div>
          </section>

          {!server.localOnly && (
            <section className={sectionClass}>
              <div className="px-4 sm:px-5 h-12 flex items-center border-b border-border-alpha-14">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                  Secrets (Environment Bot)
                </h2>
              </div>
              <div className="p-4 sm:p-5 space-y-4">
                <p className="text-xs leading-relaxed text-text-tertiary">
                  Secret dienkripsi sebelum dikirim ke GitHub dan tidak bisa dibaca lagi. Workflow bawaan membaca secret{' '}
                  <span className="font-mono">TOKEN</span> sebagai environment <span className="font-mono">TOKEN</span>.
                </p>

                {secretsError ? (
                  <div className="text-xs text-red-500">{secretsError}</div>
                ) : secrets === null ? (
                  <div className="text-xs text-text-tertiary">Memuat...</div>
                ) : secrets.length === 0 ? (
                  <div className="py-4 text-center text-xs text-text-tertiary rounded-control border border-dashed border-border-alpha-33">
                    Belum ada secret.
                  </div>
                ) : (
                  <ul className="rounded-control border border-border-alpha-14 divide-y divide-border-alpha-14">
                    {secrets.map((s) => (
                      <li key={s.name} className="h-11 px-3 flex items-center gap-3 text-xs">
                        <KeyRound className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                        <span className="font-mono font-medium flex-1 truncate">{s.name}</span>
                        <span className="text-[11px] text-text-tertiary hidden sm:inline">{formatDateTime(s.updatedAt)}</span>
                        <button
                          type="button"
                          onClick={() => void removeSecret(s)}
                          aria-label={`Hapus ${s.name}`}
                          className="w-7 h-7 rounded-control flex items-center justify-center text-text-tertiary hover:text-red-500 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <form onSubmit={addSecret} className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2 items-end">
                  <div className="space-y-1.5">
                    <label htmlFor="sec-name" className={labelClass}>
                      Nama
                    </label>
                    <input
                      id="sec-name"
                      value={secretName}
                      onChange={(e) => setSecretName(e.target.value)}
                      required
                      spellCheck={false}
                      className={`${inputClass} font-mono uppercase`}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="sec-value" className={labelClass}>
                      Nilai
                    </label>
                    <input
                      id="sec-value"
                      type="password"
                      value={secretValue}
                      onChange={(e) => setSecretValue(e.target.value)}
                      required
                      autoComplete="off"
                      placeholder="nilai rahasia"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={secretBusy}
                    className="h-9 px-4 rounded-control bg-btn-primary-bg text-btn-primary-text text-xs font-medium disabled:opacity-50 cursor-pointer"
                  >
                    {secretBusy ? 'Menyimpan...' : 'Simpan Secret'}
                  </button>
                </form>
              </div>
            </section>
          )}
        </div>
        <div className="space-y-5 min-w-0">
          <ServerAgentCard server={server} />
          {server.mode !== 'agent' && <ServerRunnerCard server={server} />}
        </div>
      </div>

      <section className="border border-red-500/30 rounded-item bg-red-500/[0.04]">
        <div className="px-4 sm:px-5 h-12 flex items-center border-b border-red-500/20">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-red-500">Zona Bahaya</h2>
        </div>
        <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs leading-relaxed text-text-tertiary max-w-md">
            Hapus server dari panel. Repo dan workflow di GitHub tidak ikut terhapus.
          </p>
          <button
            type="button"
            onClick={deleteServer}
            className="h-8 px-4 rounded-control bg-accent-primary hover:opacity-90 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Hapus dari Panel</span>
          </button>
        </div>
      </section>
    </div>
  );
}
