export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const hasBody = typeof options.body === 'string';
  const res = await fetch(url, {
    ...options,
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers as Record<string, string> | undefined),
    },
    credentials: 'same-origin',
    cache: 'no-store',
  });

  const contentType = res.headers.get('content-type') || '';
  const data: unknown = contentType.includes('application/json')
    ? await res.json()
    : { error: await res.text() };

  if (!res.ok) {
    const message = (data as { error?: string }).error || `HTTP ${res.status}`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export function errorMessage(err: unknown, fallback = 'Terjadi kesalahan.'): string {
  return err instanceof Error && err.message ? err.message : fallback;
}
