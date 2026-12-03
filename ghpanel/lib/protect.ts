/**
 * Path yang dilindungi dari hapus.
 * .github + workflow vps.yml = yang menjalankan server. Kalau hilang, Start gagal.
 */
export const PROTECTED_PATHS = ['.github', '.github/workflows', '.github/workflows/vps.yml'] as const;

export function isProtectedPath(path: string): boolean {
  const p = path.replace(/^\/+|\/+$/g, '');
  return (PROTECTED_PATHS as readonly string[]).includes(p);
}

/** Dipakai saat extract zip: lewati apa pun di dalam .github/ di root. */
export function isInsideGithubDir(path: string): boolean {
  const p = path.replace(/^\/+/, '');
  return p === '.github' || p.startsWith('.github/');
}

export const PROTECTED_REASON = 'Dilindungi: dipakai untuk menjalankan server. Edit isinya boleh, hapus tidak.';
