import type { ServerStatus } from './types';

export const ACTIVE_RUN_STATUSES = new Set(['queued', 'in_progress', 'waiting', 'pending', 'requested']);
export const JOB_LIMIT_SECONDS = 360 * 60;

export function isActiveRun(run: { status: string } | null | undefined): boolean {
  return Boolean(run && ACTIVE_RUN_STATUSES.has(run.status));
}

export function deriveStatus(
  run: { status: string; conclusion: string | null } | null | undefined
): ServerStatus {
  if (!run) return 'offline';
  if (run.status === 'in_progress') return 'running';
  if (ACTIVE_RUN_STATUSES.has(run.status)) return 'starting';
  if (run.conclusion === 'failure' || run.conclusion === 'timed_out' || run.conclusion === 'startup_failure') {
    return 'error';
  }
  return 'offline';
}

export function statusLabel(status: ServerStatus): string {
  switch (status) {
    case 'running':
      return 'Running';
    case 'starting':
      return 'Starting';
    case 'error':
      return 'Error';
    default:
      return 'Offline';
  }
}
