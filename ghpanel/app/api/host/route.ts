import { NextRequest } from 'next/server';
import { cfg } from '@/lib/config';
import { actor } from '@/lib/ctx';
import { listServers } from '@/lib/db';
import { getRateLimit, getViewer } from '@/lib/github';
import { handle } from '@/lib/guards';
import type { HostInfo } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return handle(req, async () => {
    const [viewerRes, rateRes, servers] = await Promise.all([
      getViewer().then(
        (v) => ({ ok: true as const, v }),
        (e: unknown) => ({ ok: false as const, e })
      ),
      getRateLimit().then(
        (r) => ({ ok: true as const, r }),
        () => ({ ok: false as const })
      ),
      listServers(actor().id),
    ]);

    const host: HostInfo = {
      viewer: viewerRes.ok
        ? { login: viewerRes.v.login, name: viewerRes.v.name, url: viewerRes.v.url }
        : null,
      scopes: viewerRes.ok ? viewerRes.v.scopes : null,
      rate: rateRes.ok ? rateRes.r : null,
      apiBase: cfg.apiBase(),
      serverCount: servers.length,
      error: viewerRes.ok ? null : viewerRes.e instanceof Error ? viewerRes.e.message : 'Gagal membaca akun GitHub.',
    };
    return { host };
  });
}
