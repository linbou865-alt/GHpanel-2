import path from 'node:path';

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export const cfg = {
  apiBase: () =>
    (process.env.GITHUB_API_URL?.trim() || 'https://api.github.com').replace(/\/+$/, ''),
  webBase: () =>
    (process.env.GITHUB_WEB_URL?.trim() || 'https://github.com').replace(/\/+$/, ''),
  clientId: () => process.env.GITHUB_CLIENT_ID?.trim() || '',
  clientSecret: () => process.env.GITHUB_CLIENT_SECRET?.trim() || '',
  appUrl: () => (process.env.APP_URL?.trim() || '').replace(/\/+$/, ''),
  sessionSecret: () => process.env.SESSION_SECRET?.trim() || '',
  adminLogins: () => list(process.env.ADMIN_LOGINS),
  allowedLogins: () => list(process.env.ALLOWED_LOGINS),
  dataDir: () => path.resolve(process.env.PANEL_DATA_DIR?.trim() || './data'),
};

export function oauthConfigured(): boolean {
  return Boolean(cfg.clientId() && cfg.clientSecret() && cfg.sessionSecret().length >= 16);
}
