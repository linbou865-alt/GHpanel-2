import ServerWorkspaceView from '@/components/server-workspace';

export const metadata = { title: 'Console' };

export default async function ServerConsolePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ServerWorkspaceView serverId={id} activeTab="console" />;
}
