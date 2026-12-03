import ServerWorkspaceView from '@/components/server-workspace';

export const metadata = { title: 'Pengaturan' };

export default async function ServerSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ServerWorkspaceView serverId={id} activeTab="settings" />;
}
