import { redirect } from 'next/navigation';
import LoginForm from '@/components/login-form';
import { getSessionActor } from '@/lib/auth';
import { oauthConfigured } from '@/lib/config';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Masuk' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  if (await getSessionActor()) redirect('/');
  const sp = await searchParams;
  return <LoginForm configured={oauthConfigured()} error={sp.error ?? null} next={sp.next ?? '/'} />;
}
