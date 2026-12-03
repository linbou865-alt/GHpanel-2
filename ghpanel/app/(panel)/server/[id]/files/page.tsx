import ServerWorkspaceView from '@/components/server-workspace';

export const metadata = { title: 'File Manager' };

export default async function ServerFilesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ServerWorkspaceView serverId={id} activeTab="files" />;
}
