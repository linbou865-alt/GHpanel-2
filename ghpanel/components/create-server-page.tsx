'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Shuffle } from 'lucide-react';
import { apiFetch, errorMessage } from '@/lib/api';
import { showErrorToast, showSuccessToast } from '@/lib/toast';
import type { ServerView } from '@/lib/types';
import { usePanel } from './panel-shell';
import { Panel, SegmentedControl } from './ui';

type Mode = 'create' | 'link';
type RunOn = 'actions' | 'agent';
type Runtime = 'nodejs' | 'python' | 'rust';

const RUNTIMES: { id: Runtime; name: string; desc: string; mark: string; color: string }[] = [
  { id: 'nodejs', name: 'Node.js', desc: 'Bot Discord, API', mark: 'JS', color: '#5fa04e' },
  { id: 'python', name: 'Python', desc: 'Bot dan skrip', mark: 'Py', color: '#4b8bbe' },
  { id: 'rust', name: 'Rust', desc: 'Binary terkompilasi', mark: 'Rs', color: '#ce422b' },
];

const NAME_IDEAS = ['Bot keren saya', 'Bot-discord', 'Server pertama', 'Bot musik', 'Bot moderasi', 'Bot ticket'];

const inputClass =
  'w-full h-10 px-3.5 rounded-item bg-fill border border-transparent text-[14px] text-text-primary placeholder:text-text-tertiary transition-colors duration-200 focus:outline-none focus:bg-fill-hover';
const labelClass = 'block text-[12px] font-medium text-text-secondary';
const hintClass = 'text-[11px] leading-relaxed text-text-tertiary';

function SectionTitle({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <h2 className="flex items-baseline gap-2 text-[15px] font-semibold text-text-primary">
      <span className="font-mono text-[10px] text-text-tertiary">{n}</span>
      <span>{children}</span>
    </h2>
  );
}

export default function CreateServerPage() {
  const router = useRouter();
  const { upsertServer, servers } = usePanel();
  const [mode, setMode] = useState<Mode>('create');
  const [runOn, setRunOn] = useState<RunOn>('actions');
  const [name, setName] = useState('');
  const [repoName, setRepoName] = useState('');
  const [runtime, setRuntime] = useState<Runtime>('python');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [repo, setRepo] = useState('');
  const [workflow, setWorkflow] = useState('vps.yml');
  const [ref, setRef] = useState('');
  const [loading, setLoading] = useState(false);

  // Komputer sendiri = lokal penuh: tanpa repo GitHub, folder bot kosong.
  const local = runOn === 'agent';
  const effectiveMode: Mode | 'local' = local ? 'local' : mode;
  const picked = RUNTIMES.find((r) => r.id === runtime);
  const canSubmit = name.trim().length > 0 && (effectiveMode !== 'link' || repo.trim().length > 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    try {
      const payload =
        effectiveMode === 'local'
          ? { mode: 'local', name, runOn, runtime }
          : effectiveMode === 'create'
          ? { mode, name, runOn, repoName: repoName.trim() || undefined, runtime, isPrivate: visibility === 'private' }
          : { mode, runOn, name, repo, workflow, ref: ref.trim() || undefined };
      const res = await apiFetch<{ server: ServerView }>('/api/servers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showSuccessToast('Server dibuat', runOn === 'agent' ? 'Sambungkan agent di Pengaturan.' : res.server.name);
      upsertServer(res.server);
      router.push(`/server/${encodeURIComponent(res.server.id)}${runOn === 'agent' ? '/settings' : ''}`);
    } catch (err) {
      showErrorToast('Gagal membuat server', errorMessage(err));
      setLoading(false);
    }
  }

  function randomName() {
    setName(NAME_IDEAS[Math.floor(Math.random() * NAME_IDEAS.length)]);
  }

  const summaryRows: [string, string][] = [
    ['Sumber kode', local ? 'Folder di komputer' : mode === 'create' ? 'Repo baru' : 'Hubungkan repo'],
    ['Jalan di', runOn === 'agent' ? 'Komputer sendiri' : 'GitHub Actions'],
    ['Batas run', runOn === 'agent' ? 'Tanpa batas' : '6 jam per run'],
    ['Server di panel', String(servers.length)],
  ];

  return (
    <form onSubmit={submit} className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-8 items-start">
      <div className="space-y-9 min-w-0">
        <section className="space-y-3">
          <SectionTitle n="01">Dari mana kodenya?</SectionTitle>
          <SegmentedControl
            stretch
            ariaLabel="Jalankan di"
            value={runOn}
            onChange={setRunOn}
            options={[
              { value: 'actions', label: 'GitHub Actions' },
              { value: 'agent', label: 'Komputer Sendiri' },
            ]}
          />
          {!local && (
            <SegmentedControl
              stretch
              ariaLabel="Mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'create', label: 'Repo Baru' },
                { value: 'link', label: 'Hubungkan Repo' },
              ]}
            />
          )}
          <p className={hintClass}>
            {local
              ? 'Bot jalan di komputermu lewat agent kecil yang sambung ke panel. Semua file disimpan di komputermu, tidak ada repo GitHub. Folder bot mulai kosong: upload file lewat File Manager. Ada input stdin, tanpa batas 6 jam. Komputer harus menyala.'
              : 'Bot jalan di server GitHub Actions. Batas 6 jam per run, tidak ada stdin.'}
          </p>
        </section>

        {effectiveMode !== 'link' && (
          <section className="space-y-3">
            <SectionTitle n="02">Apa yang harus dijalankan?</SectionTitle>
            <p className={hintClass}>Pilih bahasa yang dipakai kodemu. Bisa diganti nanti di pengaturan server.</p>
            <span className="block text-[10px] font-semibold tracking-widest text-text-tertiary">RUNTIME</span>
            <div role="radiogroup" aria-label="Runtime" className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {RUNTIMES.map((r) => {
                const active = runtime === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setRuntime(r.id)}
                    className={`flex items-center gap-3 p-3.5 rounded-item border text-left transition-colors cursor-pointer ${
                      active ? 'border-accent-primary bg-fill-hover' : 'border-border-alpha-14 bg-fill-subtle hover:bg-fill'
                    }`}
                  >
                    <span
                      className="w-9 h-9 rounded-control shrink-0 flex items-center justify-center text-[12px] font-bold"
                      style={{ color: r.color, background: `${r.color}22` }}
                    >
                      {r.mark}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-text-primary truncate">{r.name}</span>
                      <span className="block text-[11px] text-text-tertiary leading-tight">{r.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section className="space-y-3">
          <SectionTitle n={effectiveMode !== 'link' ? '03' : '02'}>Beri nama</SectionTitle>
          <div className="space-y-1.5">
            <label htmlFor="srv-name" className={labelClass}>
              Nama
            </label>
            <div className="flex gap-2">
              <input
                id="srv-name"
                required
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Bot keren saya"
                className={inputClass}
              />
              <button
                type="button"
                onClick={randomName}
                aria-label="Nama acak"
                className="w-10 h-10 shrink-0 rounded-item bg-fill hover:bg-fill-hover text-text-secondary flex items-center justify-center cursor-pointer"
              >
                <Shuffle className="w-4 h-4" />
              </button>
            </div>
            <p className={hintClass}>Apa saja yang kamu suka. Bisa diganti nanti.</p>
          </div>

          {effectiveMode === 'local' ? null : effectiveMode === 'create' ? (
            <>
              <div className="space-y-1.5">
                <label htmlFor="srv-repo-name" className={labelClass}>
                  Nama Repo <span className="text-text-tertiary font-normal">(opsional)</span>
                </label>
                <input
                  id="srv-repo-name"
                  value={repoName}
                  onChange={(e) => setRepoName(e.target.value)}
                  placeholder="otomatis dari nama server"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div className="space-y-1.5">
                <span className={labelClass}>Privasi Repo</span>
                <SegmentedControl
                  stretch
                  ariaLabel="Privasi"
                  value={visibility}
                  onChange={setVisibility}
                  options={[
                    { value: 'private', label: 'Private' },
                    { value: 'public', label: 'Public' },
                  ]}
                />
                <p className={hintClass}>
                  {visibility === 'public'
                    ? runOn === 'agent'
                      ? 'Repo public: kodenya bisa dilihat siapa saja.'
                      : 'Repo public: log Actions bisa dilihat siapa saja. Jangan print token ke log.'
                    : runOn === 'agent'
                    ? 'Repo private. Agent perlu GH_TOKEN untuk clone.'
                    : 'Repo private memakai kuota menit Actions akunmu.'}{' '}
                  Repo dibuat di akun pemilik token, lengkap dengan workflow dan contoh bot.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1.5">
                <label htmlFor="srv-repo" className={labelClass}>
                  Repo
                </label>
                <input
                  id="srv-repo"
                  required
                  value={repo}
                  onChange={(e) => setRepo(e.target.value)}
                  placeholder="owner/nama-repo"
                  spellCheck={false}
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div className={`grid gap-3 ${runOn === 'agent' ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {runOn !== 'agent' && (
                  <div className="space-y-1.5">
                    <label htmlFor="srv-workflow" className={labelClass}>
                      File Workflow
                    </label>
                    <input
                      id="srv-workflow"
                      required
                      value={workflow}
                      onChange={(e) => setWorkflow(e.target.value)}
                      spellCheck={false}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                )}
                <div className="space-y-1.5">
                  <label htmlFor="srv-ref" className={labelClass}>
                    Branch
                  </label>
                  <input
                    id="srv-ref"
                    value={ref}
                    onChange={(e) => setRef(e.target.value)}
                    placeholder="otomatis"
                    spellCheck={false}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>
              {runOn !== 'agent' && (
                <p className={hintClass}>
                  Workflow harus punya trigger <span className="font-mono">workflow_dispatch</span> supaya tombol Start
                  bisa menjalankannya.
                </p>
              )}
            </>
          )}
        </section>
      </div>

      <aside className="lg:sticky lg:top-20 space-y-4">
        <Panel variant="card" className="p-4 space-y-4">
          <div className="flex items-center gap-3">
            <span
              className="w-10 h-10 rounded-item shrink-0 flex items-center justify-center text-[12px] font-bold bg-fill"
              style={effectiveMode !== 'link' && picked ? { color: picked.color, background: `${picked.color}22` } : undefined}
            >
              {effectiveMode !== 'link' && picked ? picked.mark : 'Git'}
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-text-primary truncate">{name.trim() || 'Server tanpa nama'}</div>
              <div className="text-[11px] text-text-tertiary truncate">
                {effectiveMode !== 'link' ? picked?.name : repo.trim() || 'Belum ada repo'}
              </div>
            </div>
          </div>
          <dl className="space-y-2 text-[12px]">
            {summaryRows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-text-tertiary">{k}</dt>
                <dd className="font-medium text-text-primary text-right">{v}</dd>
              </div>
            ))}
          </dl>
          <button
            type="submit"
            disabled={loading || !canSubmit}
            className="w-full h-10 rounded-item bg-btn-primary-bg text-btn-primary-text text-[13px] font-medium disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
          >
            {loading ? 'Memproses...' : 'Buat server'}
          </button>
        </Panel>
      </aside>
    </form>
  );
}
