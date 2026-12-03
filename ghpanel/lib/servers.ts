import { actor } from './ctx';
import { getServerRecord, type ServerRecord } from './db';
import { HttpError } from './guards';

export async function requireServer(id: string): Promise<ServerRecord> {
  const rec = await getServerRecord(id, actor().id);
  if (!rec) throw new HttpError(404, 'Server tidak ditemukan.');
  return rec;
}
