import { AsyncLocalStorage } from 'node:async_hooks';

export interface Actor {
  id: string;
  login: string;
  name: string | null;
  avatar: string;
  role: 'admin' | 'user';
  token: string;
}

const store = new AsyncLocalStorage<Actor>();

export function runAs<T>(actor: Actor, fn: () => Promise<T>): Promise<T> {
  return store.run(actor, fn);
}

export function maybeActor(): Actor | undefined {
  return store.getStore();
}

export function actor(): Actor {
  const a = store.getStore();
  if (!a) throw new Error('Tidak ada user aktif.');
  return a;
}
