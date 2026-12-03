import { redirect } from 'next/navigation';
import AdminUsers from '@/components/admin-users';
import { getSessionActor } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Kelola User' };

export default async function AdminPage() {
  const a = await getSessionActor();
  if (!a || a.role !== 'admin') redirect('/');
  return <AdminUsers />;
}
