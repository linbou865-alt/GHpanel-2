'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Cpu,
  FolderOpen,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  Server,
  Settings,
  Shield,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import { ApiError, apiFetch } from '@/lib/api';
import { PANEL_NAME } from '@/lib/brand';
import { saveThemeMode, useThemeMode } from '@/lib/theme';
import { showInfoToast, Toaster } from '@/lib/toast';
import type { HostInfo, PanelUser, ServerView } from '@/lib/types';
import { Badge, buttonClass, SectionTitle, SegmentedControl } from './ui';

export type ServerTab = 'console' | 'files' | 'settings';

interface PanelContextValue {
  user: PanelUser;
  servers: ServerView[];
  loadingData: boolean;
  host: HostInfo | null;
  refresh: () => Promise<void>;
  refreshHost: () => Promise<void>;
  openCreateModal: () => void;
  upsertServer: (server: ServerView) => void;
  removeServer: (id: string) => void;
}

const PanelContext = createContext<PanelContextValue | null>(null);

export function usePanel(): PanelContextValue {
  const ctx = useContext(PanelContext);
  if (!ctx) throw new Error('usePanel harus dipakai di dalam PanelShell');
  return ctx;
}

const navItemBase =
  'w-full h-8 px-2.5 rounded-control text-[13px] font-medium flex items-center gap-2 transition-[background-color,color] duration-100';
const navActive = 'bg-fill-hover text-text-primary [&>svg]:text-accent-brand-text';
const navIdle = 'text-text-secondary hover:bg-fill hover:text-text-primary';

export default function PanelShell({
  user,
  children,
}: {
  user: PanelUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const themeMode = useThemeMode();

  const [servers, setServers] = useState<ServerView[]>([]);
  const [host, setHost] = useState<HostInfo | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const busyRef = useRef(false);

  const serverMatch = pathname.match(/^\/server\/([^/]+?)(?:\/(files|settings))?\/?$/);
  const activeServerId = serverMatch ? decodeURIComponent(serverMatch[1]) : null;
  const activeServerTab: ServerTab =
    serverMatch?.[2] === 'files' ? 'files' : serverMatch?.[2] === 'settings' ? 'settings' : 'console';
  const isHostRoute = pathname === '/host' || pathname.startsWith('/host/');
  const isNewRoute = pathname === '/new' || pathname.startsWith('/new/');
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');

  const goLogin = useCallback(() => {
    const next = pathname && pathname !== '/' ? `?next=${encodeURIComponent(pathname)}` : '';
    router.replace(`/login${next}`);
  }, [pathname, router]);

  const refresh = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const res = await apiFetch<{ servers: ServerView[] }>('/api/servers');
      setServers(res.servers);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) goLogin();
    } finally {
      busyRef.current = false;
      setLoadingData(false);
    }
  }, [goLogin]);

  const refreshHost = useCallback(async () => {
    try {
      const res = await apiFetch<{ host: HostInfo }>('/api/host');
      setHost(res.host);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) goLogin();
    }
  }, [goLogin]);

  useEffect(() => {
    void refresh();
    void refreshHost();
  }, [refresh, refreshHost]);

  useEffect(() => {
    const interval = activeServerId ? 6000 : 10000;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, interval);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeServerId, refresh]);

  const handleLogout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // tetap keluar
    }
    showInfoToast('Berhasil keluar');
    router.replace('/login');
  }, [router]);

  const upsertServer = useCallback((server: ServerView) => {
    setServers((prev) => {
      const idx = prev.findIndex((s) => s.id === server.id);
      if (idx === -1) return [server, ...prev];
      const next = [...prev];
      next[idx] = server;
      return next;
    });
  }, []);

  const removeServer = useCallback((id: string) => {
    setServers((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const openCreateModal = useCallback(() => router.push('/new'), [router]);

  const activeServer = useMemo(
    () => (activeServerId ? servers.find((s) => s.id === activeServerId) || null : null),
    [servers, activeServerId]
  );

  const contextValue = useMemo<PanelContextValue>(
    () => ({
      user,
      servers,
      loadingData,
      host,
      refresh,
      refreshHost,
      openCreateModal,
      upsertServer,
      removeServer,
    }),
    [user, servers, loadingData, host, refresh, refreshHost, openCreateModal, upsertServer, removeServer]
  );

  const encodedServerId = activeServerId ? encodeURIComponent(activeServerId) : '';
  const serverTabs: {
    id: ServerTab;
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = activeServerId
    ? [
        { id: 'console', href: `/server/${encodedServerId}`, label: 'Console', icon: Terminal },
        { id: 'files', href: `/server/${encodedServerId}/files`, label: 'File Manager', icon: FolderOpen },
        { id: 'settings', href: `/server/${encodedServerId}/settings`, label: 'Pengaturan', icon: Settings },
      ]
    : [];
  const activeTabLabel = serverTabs.find((t) => t.id === activeServerTab)?.label || 'Console';

  return (
    <PanelContext.Provider value={contextValue}>
      <div className="app-shell-enter min-h-screen bg-bg-surface text-text-primary flex overflow-x-clip">
        {mobileNavOpen && (
          <div
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] backdrop-in lg:hidden"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
        )}

        <aside
          className={`fixed lg:sticky lg:top-0 inset-y-0 left-0 z-50 w-60 shrink-0 lg:h-screen bg-bg-canvas border-r border-border-alpha-14 flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="h-12 px-4 border-b border-border-alpha-14 flex items-center justify-between">
            <Link
              href="/"
              onClick={() => setMobileNavOpen(false)}
              className="text-[13.5px] font-semibold tracking-[-0.01em] cursor-pointer flex items-center gap-2"
            >
              <span className="h-4 w-4 rounded-[5px] bg-accent-brand shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]" aria-hidden />
              {PANEL_NAME}
            </Link>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Tutup menu"
              className="lg:hidden w-8 h-8 rounded-control flex items-center justify-center text-text-secondary hover:bg-fill-hover"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="flex-1 p-2 space-y-5 overflow-y-auto" aria-label="Navigasi utama">
            <div className="space-y-0.5">
              <SectionTitle>Navigasi Utama</SectionTitle>
              <Link
                href="/"
                onClick={() => setMobileNavOpen(false)}
                className={`${navItemBase} ${!activeServerId && !isHostRoute && !isAdminRoute ? navActive : navIdle}`}
              >
                <Server className="w-4 h-4 shrink-0" />
                <span>Daftar Server</span>
              </Link>
              <Link
                href="/host"
                onClick={() => setMobileNavOpen(false)}
                className={`${navItemBase} ${!activeServerId && isHostRoute ? navActive : navIdle}`}
              >
                <Cpu className="w-4 h-4 shrink-0" />
                <span>Resource GitHub</span>
              </Link>
              {user.role === 'admin' && (
                <Link
                  href="/admin"
                  onClick={() => setMobileNavOpen(false)}
                  className={`${navItemBase} ${!activeServerId && isAdminRoute ? navActive : navIdle}`}
                >
                  <Shield className="w-4 h-4 shrink-0" />
                  <span>Kelola User</span>
                </Link>
              )}
            </div>

            {activeServerId && (
              <div className="space-y-1 pt-2 border-t border-border-alpha-14">
                <SectionTitle>Server: {activeServer ? activeServer.name : activeServerId}</SectionTitle>
                {serverTabs.map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <Link
                      key={tab.id}
                      href={tab.href}
                      onClick={() => setMobileNavOpen(false)}
                      className={`${navItemBase} ${activeServerTab === tab.id ? navActive : navIdle}`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{tab.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </nav>

          <div className="p-3 border-t border-border-alpha-14 space-y-3">
            <SegmentedControl
              ariaLabel="Pilih tema tampilan"
              stretch
              value={themeMode}
              onChange={saveThemeMode}
              options={[
                { value: 'light', label: <Sun className="w-3.5 h-3.5" aria-label="Light" /> },
                { value: 'dark', label: <Moon className="w-3.5 h-3.5" aria-label="Dark" /> },
                { value: 'system', label: <Monitor className="w-3.5 h-3.5" aria-label="System" /> },
              ]}
            />

            <div className="flex items-center justify-between gap-2 px-1">
              <div className="min-w-0 flex items-center gap-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={user.avatar} alt="" className="w-7 h-7 rounded-full shrink-0 bg-fill-hover" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                    <span className="truncate">{user.name}</span>
                    {user.role === 'admin' && (
                      <Badge tone="warning" className="shrink-0 !text-[9px] uppercase">admin</Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-text-tertiary truncate font-mono">github.com/{user.login}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Keluar dari akun"
                title="Keluar"
                className="w-8 h-8 rounded-control flex items-center justify-center text-text-secondary hover:text-accent-primary hover:bg-accent-primary/10 transition-colors cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col">
          <header className="glass sticky top-0 z-30 h-12 border-0 border-b border-border-alpha-14 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Buka menu"
                className={buttonClass('secondary', 'icon', 'lg:hidden')}
              >
                <Menu className="w-4 h-4" />
              </button>

              <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 sm:gap-2 text-xs min-w-0">
                <Link
                  href="/"
                  className={`text-text-tertiary hover:text-text-primary transition-colors whitespace-nowrap shrink-0 ${
                    activeServerId ? 'hidden sm:inline' : ''
                  }`}
                >
                  Panel
                </Link>
                <span className={`text-text-tertiary shrink-0 ${activeServerId ? 'hidden sm:inline' : ''}`}>/</span>
                {activeServerId ? (
                  <>
                    <Link
                      href={`/server/${encodedServerId}`}
                      className="font-semibold text-text-primary hover:underline truncate max-w-[130px] sm:max-w-xs"
                    >
                      {activeServer ? activeServer.name : activeServerId}
                    </Link>
                    <span className="text-text-tertiary shrink-0">/</span>
                    <span className="text-text-secondary whitespace-nowrap shrink-0">
                      {activeTabLabel}
                    </span>
                  </>
                ) : isNewRoute ? (
                  <span className="font-semibold text-text-primary whitespace-nowrap truncate">
                    Buat Server
                  </span>
                ) : isAdminRoute ? (
                  <span className="font-semibold text-text-primary whitespace-nowrap truncate">
                    Kelola User
                  </span>
                ) : isHostRoute ? (
                  <span className="font-semibold text-text-primary whitespace-nowrap truncate">
                    Resource GitHub
                  </span>
                ) : (
                  <span className="font-semibold text-text-primary whitespace-nowrap truncate">
                    Daftar Server
                  </span>
                )}
              </nav>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {activeServerId || isNewRoute ? (
                <Link
                  href="/"
                  className={buttonClass('secondary', 'sm')}
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Semua Server</span>
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className={buttonClass('primary', 'sm')}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Buat Server</span>
                </button>
              )}
            </div>
          </header>

          <main key={pathname} className="page-transition flex-1 min-w-0 p-4 sm:p-6 max-w-6xl w-full mx-auto">
            {children}
          </main>
        </div>

        <Toaster />
      </div>
    </PanelContext.Provider>
  );
}
