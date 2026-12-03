import fs from 'node:fs/promises';
import path from 'node:path';
import { cfg } from './config';
import { newId } from './validate';

export interface ServerRecord {
  id: string;
  ownerId: string;
  name: string;
  repo: string;
  workflow: string;
  ref: string;
  /** Perintah jalan (disalin dari secret START_CMD supaya bisa ditampilkan). */
  startCmd?: string;
  /** 'agent' = jalan di komputer sendiri lewat agent (stdin tersedia). Kosong = GitHub Actions. */
  mode?: 'actions' | 'agent';
  /** Token agent, dienkripsi (kunci dari SESSION_SECRET). */
  agentTokenEnc?: string;
  /** Mode agent: file disimpan di komputer/HP (folder bot), bukan di GitHub. */
  localFiles?: boolean;
  /** Server lokal tanpa repo GitHub: bahasa yang dipilih saat dibuat. */
  runtime?: 'python' | 'nodejs' | 'rust';
  createdAt: string;
}

export interface UserRecord {
  id: string;
  login: string;
  name: string | null;
  avatar: string;
  firstUser: boolean;
  banned: boolean;
  tokenEnc: string;
  scopes: string[] | null;
  createdAt: string;
  lastLoginAt: string;
}

interface Db {
  servers: ServerRecord[];
  users: UserRecord[];
}

function dbFile(): string {
  return path.join(cfg.dataDir(), 'panel-db.json');
}

async function load(): Promise<Db> {
  try {
    const raw = await fs.readFile(dbFile(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<Db>;
    return {
      servers: Array.isArray(parsed.servers) ? parsed.servers : [],
      users: Array.isArray(parsed.users) ? parsed.users : [],
    };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { servers: [], users: [] };
    throw err;
  }
}

async function save(db: Db): Promise<void> {
  const file = dbFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.rename(tmp, file);
}

let queue: Promise<unknown> = Promise.resolve();

function mutate<T>(fn: (db: Db) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const db = await load();
    const result = await fn(db);
    await save(db);
    return result;
  });
  queue = run.catch(() => undefined);
  return run;
}

async function read(): Promise<Db> {
  await queue;
  return load();
}

// ---------- server ----------

export async function listServers(ownerId: string): Promise<ServerRecord[]> {
  return (await read()).servers.filter((s) => s.ownerId === ownerId);
}

export async function getServerRecord(id: string, ownerId: string): Promise<ServerRecord | null> {
  return (await read()).servers.find((s) => s.id === id && s.ownerId === ownerId) ?? null;
}

export async function findServerById(id: string): Promise<ServerRecord | null> {
  return (await read()).servers.find((s) => s.id === id) ?? null;
}

export function addServer(input: Omit<ServerRecord, 'id' | 'createdAt'>): Promise<ServerRecord> {
  return mutate((db) => {
    const record: ServerRecord = { id: newId(input.name), createdAt: new Date().toISOString(), ...input };
    db.servers.unshift(record);
    return record;
  });
}

export function updateServer(
  id: string,
  ownerId: string,
  patch: Partial<Pick<ServerRecord, 'name' | 'repo' | 'workflow' | 'ref' | 'startCmd' | 'mode' | 'agentTokenEnc' | 'localFiles'>>
): Promise<ServerRecord | null> {
  return mutate((db) => {
    const idx = db.servers.findIndex((s) => s.id === id && s.ownerId === ownerId);
    if (idx === -1) return null;
    db.servers[idx] = { ...db.servers[idx], ...patch };
    return db.servers[idx];
  });
}

export function removeServer(id: string, ownerId: string): Promise<boolean> {
  return mutate((db) => {
    const idx = db.servers.findIndex((s) => s.id === id && s.ownerId === ownerId);
    if (idx === -1) return false;
    db.servers.splice(idx, 1);
    return true;
  });
}

// ---------- user ----------

export async function getUser(id: string): Promise<UserRecord | null> {
  return (await read()).users.find((u) => u.id === id) ?? null;
}

export async function listUsers(): Promise<{ user: UserRecord; servers: number }[]> {
  const db = await read();
  return db.users.map((user) => ({ user, servers: db.servers.filter((s) => s.ownerId === user.id).length }));
}

export function upsertUser(input: {
  id: string;
  login: string;
  name: string | null;
  avatar: string;
  tokenEnc: string;
  scopes: string[] | null;
  makeFirstAdmin: boolean;
}): Promise<UserRecord> {
  return mutate((db) => {
    const now = new Date().toISOString();
    const idx = db.users.findIndex((u) => u.id === input.id);
    if (idx >= 0) {
      const cur = db.users[idx];
      db.users[idx] = {
        ...cur,
        login: input.login,
        name: input.name,
        avatar: input.avatar,
        tokenEnc: input.tokenEnc,
        scopes: input.scopes,
        lastLoginAt: now,
      };
      return db.users[idx];
    }
    const rec: UserRecord = {
      id: input.id,
      login: input.login,
      name: input.name,
      avatar: input.avatar,
      firstUser: input.makeFirstAdmin && db.users.length === 0,
      banned: false,
      tokenEnc: input.tokenEnc,
      scopes: input.scopes,
      createdAt: now,
      lastLoginAt: now,
    };
    db.users.push(rec);
    return rec;
  });
}

export function setBanned(id: string, banned: boolean): Promise<boolean> {
  return mutate((db) => {
    const u = db.users.find((x) => x.id === id);
    if (!u) return false;
    u.banned = banned;
    return true;
  });
}

export function deleteUser(id: string): Promise<boolean> {
  return mutate((db) => {
    const idx = db.users.findIndex((u) => u.id === id);
    if (idx === -1) return false;
    db.users.splice(idx, 1);
    db.servers = db.servers.filter((s) => s.ownerId !== id);
    return true;
  });
}
