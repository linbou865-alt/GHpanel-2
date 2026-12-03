import { NextRequest } from 'next/server';
import { getRequestActor } from '@/lib/auth';
import { oauthConfigured } from '@/lib/config';
import { handle } from '@/lib/guards';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return handle(
    req,
    async () => {
      const a = await getRequestActor(req);
      return {
        user: a ? { name: a.name || a.login, login: a.login, avatar: a.avatar, role: a.role } : null,
        configured: oauthConfigured(),
      };
    },
    { public: true }
  );
}
