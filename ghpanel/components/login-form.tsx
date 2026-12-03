'use client';

import React, { useEffect } from 'react';
import { PANEL_NAME } from '@/lib/brand';
import { useThemeMode } from '@/lib/theme';
import { showErrorToast, Toaster } from '@/lib/toast';
import { buttonClass } from './ui';

function GithubMark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export default function LoginForm({
  configured,
  error,
  next,
}: {
  configured: boolean;
  error: string | null;
  next: string;
}) {
  useThemeMode();

  useEffect(() => {
    if (error) showErrorToast('Gagal masuk', error);
  }, [error]);

  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/';

  return (
    <div className="relative min-h-screen overflow-hidden bg-login-backdrop text-white flex flex-col justify-between px-4 py-8">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-login-glow opacity-50 blur-[120px]" />
        <div className="absolute -bottom-48 -right-24 h-[460px] w-[460px] rounded-full bg-login-glow-secondary opacity-40 blur-[120px]" />
      </div>

      <header className="relative max-w-sm w-full mx-auto pt-4 flex items-center justify-between app-shell-enter">
        <span className="flex items-center gap-2 text-[15px] font-bold tracking-tight">
          <span className="h-2.5 w-2.5 rounded-full bg-accent-brand" aria-hidden />
          {PANEL_NAME}
        </span>
        <span className="text-xs font-mono text-white/45">github · actions</span>
      </header>

      <main className="page-transition relative max-w-sm w-full mx-auto my-auto py-12">
        <div className="glass dark rounded-panel p-6 shadow-pop">
          <div className="mb-6">
            <h1 className="text-[22px] font-semibold tracking-tight text-text-primary">Masuk ke panel</h1>
            <p className="text-[13px] text-text-secondary mt-1.5 leading-relaxed">
              Pakai akun GitHub kamu. Repo dan Actions di akun itu jadi server-mu.
            </p>
          </div>

          {!configured && (
            <div className="mb-4 rounded-item bg-amber-500/10 px-3 py-2.5 text-xs leading-relaxed text-accent-warning">
              Isi <span className="font-mono">GITHUB_CLIENT_ID</span>, <span className="font-mono">GITHUB_CLIENT_SECRET</span>{' '}
              dan <span className="font-mono">SESSION_SECRET</span> (min 16 karakter) di environment, lalu jalankan ulang
              panel.
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-item bg-accent-primary/10 px-3 py-2.5 text-xs leading-relaxed text-accent-secondary">
              {error}
            </div>
          )}

          <a
            href={configured ? `/api/auth/github?next=${encodeURIComponent(safeNext)}` : undefined}
            aria-disabled={!configured}
            className={buttonClass('primary', 'lg', `w-full ${configured ? '' : 'opacity-50 pointer-events-none'}`)}
          >
            <GithubMark className="w-4 h-4" />
            Masuk dengan GitHub
          </a>

          <p className="mt-4 text-[11.5px] leading-relaxed text-text-tertiary">
            Panel minta izin <span className="font-mono">repo</span> dan <span className="font-mono">workflow</span> untuk
            membuat repo, menulis file, dan menjalankan workflow atas namamu. Token disimpan terenkripsi di server panel.
          </p>
        </div>
      </main>

      <footer className="relative max-w-sm w-full mx-auto pb-2 text-[11px] text-white/45 font-mono">Self-hosted Server</footer>
      <Toaster />
    </div>
  );
}
