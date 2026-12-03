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
    <div className="login-linear min-h-screen text-[#f7f8f8] flex flex-col items-center justify-center px-4 py-10">
      <main className="page-transition w-full max-w-[340px] flex flex-col items-center text-center">
        <div
          aria-hidden
          className="h-10 w-10 rounded-[10px] bg-accent-brand flex items-center justify-center shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_6px_20px_rgba(94,106,210,0.35)]"
        >
          <span className="h-3 w-3 rounded-[3px] bg-white/95 rotate-45" />
        </div>

        <h1 className="mt-6 text-[22px] font-semibold tracking-[-0.03em] text-[#f7f8f8]">Masuk ke {PANEL_NAME}</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-[#8a8f98]">
          Pakai akun GitHub kamu. Repo dan Actions di akun itu jadi server-mu.
        </p>

        <div className="dark mt-7 w-full space-y-3 text-left">
          {!configured && (
            <div className="rounded-item border border-accent-warning/25 bg-accent-warning/10 px-3 py-2.5 text-xs leading-relaxed text-accent-warning">
              Isi <span className="font-mono">GITHUB_CLIENT_ID</span>, <span className="font-mono">GITHUB_CLIENT_SECRET</span>{' '}
              dan <span className="font-mono">SESSION_SECRET</span> (min 16 karakter) di environment, lalu jalankan ulang
              panel.
            </div>
          )}

          {error && (
            <div className="rounded-item border border-accent-primary/25 bg-accent-primary/10 px-3 py-2.5 text-xs leading-relaxed text-accent-secondary">
              {error}
            </div>
          )}

          <a
            href={configured ? `/api/auth/github?next=${encodeURIComponent(safeNext)}` : undefined}
            aria-disabled={!configured}
            className={buttonClass('primary', 'lg', `w-full ${configured ? '' : 'opacity-50 pointer-events-none'}`)}
          >
            <GithubMark className="w-4 h-4" />
            Lanjut dengan GitHub
          </a>
        </div>

        <p className="mt-6 text-[11.5px] leading-relaxed text-[#62666d]">
          Panel minta izin <span className="font-mono text-[#8a8f98]">repo</span> dan{' '}
          <span className="font-mono text-[#8a8f98]">workflow</span> untuk membuat repo, menulis file, dan menjalankan
          workflow atas namamu. Token disimpan terenkripsi di server panel.
        </p>
      </main>
      <Toaster />
    </div>
  );
}
