'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Laptop, RefreshCw } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import { confirmDialog, showErrorToast, showSuccessToast } from '@/lib/toast';
import type { ServerView } from '@/lib/types';

const sectionClass = 'bg-fill-subtle/55 border border-border-alpha-14 rounded-item';

interface RunnerInfo {
  id: number;
  name: string;
  status: string;
  busy: boolean;
  os: string;
  labels: string[];
}

interface Info {
  target: 'local' | 'github' | 'unknown';
  runners: RunnerInfo[] | null;
  runnersError: string | null;
}

interface TokenResult {
  expiresAt: string;
  version: string;
  commands: { linux: string; macArm: string; macIntel: string; windows: string };
}

type Os = 'linux' | 'macArm' | 'macIntel' | 'windows';
const OS_LABEL: Record<Os, string> = {
  linux: 'Linux',
  macArm: 'macOS (M1/M2/M3)',
  macIntel: 'macOS (Intel)',
  windows: 'Windows',
};

export default function ServerRunnerCard({ server }: { server: ServerView }) {
  const base = `/api/servers/${encodeURIComponent(server.id)}/runner`;
  const [info, setInfo] = useState<Info | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [runtime, setRuntime] = useState<'python' | 'nodejs' | 'rust'>(
    server.runtime === 'nodejs' ? 'nodejs' : server.runtime === 'rust' ? 'rust' : 'python'
  );
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<TokenResult | null>(null);
  const [os, setOs] = useState<Os>('windows');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      setInfo(await apiFetch<Info>(base));
      setLoadError(null);
    } catch (err) {
      setLoadError(errorMessage(err));
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  async function switchTarget(target: 'local' | 'github') {
    const ok = await confirmDialog({
      title: target === 'local' ? 'Pakai komputer sendiri?' : 'Kembali ke GitHub?',
      text:
        target === 'local'
          ? 'Isi file workflow diganti supaya job jalan di runner komputermu. Runner harus sudah terpasang dan menyala, kalau tidak job menunggu terus.'
          : 'Isi file workflow diganti ke versi GitHub (ubuntu-latest, batas 6 jam per run).',
      confirmText: 'Ganti Workflow',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await apiFetch(base, { method: 'POST', body: JSON.stringify({ action: 'workflow', target, runtime }) });
      showSuccessToast('Workflow diganti', target === 'local' ? 'Sekarang jalan di komputer sendiri.' : 'Sekarang jalan di GitHub.');
      await load();
    } catch (err) {
      showErrorToast('Gagal mengganti workflow', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function makeToken() {
    setBusy(true);
    try {
      setToken(await apiFetch<TokenResult>(base, { method: 'POST', body: JSON.stringify({ action: 'token' }) }));
    } catch (err) {
      showErrorToast('Gagal membuat token runner', errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      showErrorToast('Tidak bisa menyalin', 'Salin manual dari kotak.');
    }
  }

  const btn =
    'h-8 px-3 rounded-control border border-border-alpha-33 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-fill-hover cursor-pointer disabled:opacity-50';

  return (
    <section className={sectionClass}>
      <div className="px-4 sm:px-5 min-h-12 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-border-alpha-14">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
            Jalankan di Komputer Sendiri
          </h2>
          <p className="text-[11px] text-text-tertiary">Bot jalan di komputermu lewat runner GitHub. Tanpa batas 6 jam.</p>
        </div>
        <button type="button" onClick={() => void load()} aria-label="Muat ulang" className={btn}>
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {loadError ? (
          <p className="text-xs text-red-500">{loadError}</p>
        ) : info === null ? (
          <p className="text-xs text-text-tertiary">Memuat...</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Laptop className="w-3.5 h-3.5 text-text-tertiary" />
              <span className="text-text-tertiary">Workflow sekarang:</span>
              <span className="font-mono font-medium">
                {info.target === 'local' ? 'komputer sendiri (self-hosted)' : info.target === 'github' ? 'GitHub (ubuntu-latest)' : 'tidak diketahui'}
              </span>
            </div>

            <div className="rounded-control border border-border-alpha-14 divide-y divide-border-alpha-14">
              {info.runnersError ? (
                <div className="px-3 py-2.5 text-xs text-red-500">{info.runnersError}</div>
              ) : info.runners && info.runners.length > 0 ? (
                info.runners.map((r) => (
                  <div key={r.id} className="h-10 px-3 flex items-center gap-3 text-xs">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${r.status === 'online' ? 'bg-emerald-500' : 'bg-text-tertiary'}`}
                    />
                    <span className="font-mono font-medium truncate flex-1">{r.name}</span>
                    <span className="text-[11px] text-text-tertiary">{r.os}</span>
                    <span className="text-[11px] text-text-tertiary">{r.busy ? 'sibuk' : r.status}</span>
                  </div>
                ))
              ) : (
                <div className="px-3 py-3 text-center text-xs text-text-tertiary">Belum ada runner terpasang.</div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={runtime}
                onChange={(e) => setRuntime(e.target.value as 'python' | 'nodejs' | 'rust')}
                aria-label="Bahasa bot"
                className="h-8 px-2 rounded-control border border-border-alpha-33 bg-transparent text-xs"
              >
                <option value="python">Bot Python</option>
                <option value="nodejs">Bot Node.js</option>
                <option value="rust">Bot Rust</option>
              </select>
              <button type="button" disabled={busy || info.target === 'local'} onClick={() => void switchTarget('local')} className={btn}>
                Pakai komputer sendiri
              </button>
              <button type="button" disabled={busy || info.target === 'github'} onClick={() => void switchTarget('github')} className={btn}>
                Kembali ke GitHub
              </button>
              <button type="button" disabled={busy} onClick={() => void makeToken()} className={btn}>
                Pasang runner baru
              </button>
            </div>

            {token && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(Object.keys(OS_LABEL) as Os[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setOs(k)}
                      className={`h-7 px-2.5 rounded-control text-[11px] font-medium cursor-pointer ${
                        os === k
                          ? 'bg-btn-primary-bg text-btn-primary-text'
                          : 'border border-border-alpha-33 hover:bg-fill-hover'
                      }`}
                    >
                      {OS_LABEL[k]}
                    </button>
                  ))}
                </div>
                <div className="relative">
                  <pre className="rounded-control bg-[#09090B] border border-zinc-800 p-3 pr-10 text-[11px] leading-5 font-mono text-zinc-100 overflow-x-auto whitespace-pre">
                    {token.commands[os]}
                  </pre>
                  <button
                    type="button"
                    onClick={() => void copy(token.commands[os])}
                    aria-label="Salin perintah"
                    className="absolute top-2 right-2 w-7 h-7 rounded-control flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <p className="text-[11px] text-text-tertiary">
                  Token berlaku 1 jam. Windows: jalankan di PowerShell. Runner v{token.version}.
                </p>
              </div>
            )}

            <ul className="text-[11px] leading-relaxed text-text-tertiary list-disc pl-4 space-y-1">
              <li>Komputer harus menyala dan perintah <span className="font-mono">run</span> tetap jalan. Komputer mati = bot berhenti.</li>
              <li>Windows butuh Git for Windows (workflow memakai bash). Python/Node/Rust dipasang otomatis oleh workflow.</li>
              <li>Pakai repo <b>private</b>. Runner di repo public bisa menjalankan kode dari fork orang lain.</li>
              <li>Agar runner jalan terus: pasang sebagai service (Linux <span className="font-mono">sudo ./svc.sh install &amp;&amp; sudo ./svc.sh start</span>).</li>
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
