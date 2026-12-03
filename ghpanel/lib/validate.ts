import crypto from 'node:crypto';

export const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
export const REPO_NAME_RE = /^[A-Za-z0-9_.-]{1,100}$/;
export const WORKFLOW_RE = /^[A-Za-z0-9_.-]{1,100}\.ya?ml$/;
export const REF_RE = /^[A-Za-z0-9_./-]{1,100}$/;
export const SECRET_RE = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'server';
}

export function newId(name: string): string {
  return `${slugify(name)}-${crypto.randomBytes(3).toString('hex')}`;
}

export function cleanName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const v = input.trim().replace(/\s+/g, ' ');
  if (v.length < 1 || v.length > 60) return null;
  return v;
}

/** Normalisasi path repo. Return null kalau tidak aman. String kosong = root. */
export function cleanRepoPath(input: unknown): string | null {
  if (input === undefined || input === null) return '';
  if (typeof input !== 'string') return null;
  if (input.includes('\\') || /[\u0000-\u001f]/.test(input)) return null;
  const parts = input.split('/').filter((p) => p.length > 0);
  for (const p of parts) {
    if (p === '.' || p === '..') return null;
  }
  const joined = parts.join('/');
  if (joined.length > 300) return null;
  return joined;
}

export function encodePath(p: string): string {
  return p.split('/').map(encodeURIComponent).join('/');
}
