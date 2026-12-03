import { redirect } from 'next/navigation';
import PanelShell from '@/components/panel-shell';
import { getSessionActor } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const a = await getSessionActor();
  if (!a) redirect('/login');
  return (
    <PanelShell user={{ name: a.name || a.login, login: a.login, avatar: a.avatar, role: a.role }}>
      {children}
    </PanelShell>
  );
}
