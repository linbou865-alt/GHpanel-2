// Jalankan ghpanel di komputer sendiri (Windows / macOS / Linux).
// Pakai: node scripts/local.mjs [--port 3000] [--rebuild] [--reinstall] [--dev]
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const argVal = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const say = (m = '') => console.log(m);
const die = (m) => {
  console.error(`\nGAGAL: ${m}\n`);
  process.exit(1);
};

// ---------- cek Node ----------
const major = Number(process.versions.node.split('.')[0]);
if (major < 20) die(`Butuh Node.js 20 atau lebih baru. Terpasang: ${process.versions.node}. Unduh di https://nodejs.org`);

// ---------- .env ----------
const envFile = path.join(root, '.env');

function readEnv() {
  const map = new Map();
  if (!fs.existsSync(envFile)) return map;
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) map.set(m[1], m[2].replace(/^["']|["']$/g, '').trim());
  }
  return map;
}

function setEnv(key, value) {
  let text = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  const re = new RegExp(`^\\s*${key}\\s*=.*$`, 'm');
  if (re.test(text)) text = text.replace(re, `${key}=${value}`);
  else text += `${text && !text.endsWith('\n') ? '\n' : ''}${key}=${value}\n`;
  fs.writeFileSync(envFile, text, { mode: 0o600 });
}

if (!fs.existsSync(envFile)) {
  fs.copyFileSync(path.join(root, '.env.example'), envFile);
  say('File .env dibuat dari .env.example.');
}

const port = Number(argVal('port') || process.env.PORT || readEnv().get('PORT') || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) die('Port tidak valid.');
const localUrl = `http://localhost:${port}`;

let env = readEnv();

// APP_URL: kalau masih contoh atau kosong, pakai alamat lokal
if (!env.get('APP_URL') || env.get('APP_URL').includes('alamat-panel-kamu')) {
  setEnv('APP_URL', localUrl);
}
// SESSION_SECRET otomatis
if ((env.get('SESSION_SECRET') || '').length < 16) {
  setEnv('SESSION_SECRET', crypto.randomBytes(32).toString('hex'));
  say('SESSION_SECRET dibuat otomatis. Jangan diganti setelah dipakai.');
}
env = readEnv();

// Client ID / Secret: tanya kalau kosong dan ada terminal
const needId = !env.get('GITHUB_CLIENT_ID');
const needSecret = !env.get('GITHUB_CLIENT_SECRET');
if (needId || needSecret) {
  const appUrl = env.get('APP_URL');
  say('');
  say('Buat GitHub OAuth App dulu (sekali): https://github.com/settings/developers  ->  New OAuth App');
  say(`  Homepage URL     : ${appUrl}`);
  say(`  Callback URL     : ${appUrl}/api/auth/github/callback`);
  say('Setelah dibuat, salin Client ID dan buat Client secret.');
  say('');
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    if (needId) {
      const v = (await rl.question('GITHUB_CLIENT_ID     : ')).trim();
      if (v) setEnv('GITHUB_CLIENT_ID', v);
    }
    if (needSecret) {
      const v = (await rl.question('GITHUB_CLIENT_SECRET : ')).trim();
      if (v) setEnv('GITHUB_CLIENT_SECRET', v);
    }
    rl.close();
    env = readEnv();
  }
  if (!env.get('GITHUB_CLIENT_ID') || !env.get('GITHUB_CLIENT_SECRET')) {
    die(`Isi GITHUB_CLIENT_ID dan GITHUB_CLIENT_SECRET di file .env (${envFile}), lalu jalankan lagi.`);
  }
}

const appUrl = env.get('APP_URL');
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(appUrl)) {
  say(`Catatan: APP_URL = ${appUrl} (bukan localhost). Login hanya jalan kalau alamat ini membuka panel ini.`);
}

// ---------- npm ----------
const isWin = process.platform === 'win32';
function run(cmd, cmdArgs) {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', shell: isWin, cwd: root });
  if (r.status !== 0) die(`Perintah gagal: ${cmd} ${cmdArgs.join(' ')}`);
}

if (flag('reinstall') || !fs.existsSync(path.join(root, 'node_modules', 'next'))) {
  say('\n[1/3] Memasang paket (npm install)...');
  run('npm', ['install', '--no-audit', '--no-fund']);
} else {
  say('\n[1/3] Paket sudah terpasang.');
}

const dev = flag('dev');
const built = fs.existsSync(path.join(root, '.next', 'BUILD_ID'));
if (!dev) {
  if (flag('rebuild') || !built) {
    say('\n[2/3] Build panel (beberapa menit, hanya sekali)...');
    run('npm', ['run', 'build']);
  } else {
    say('\n[2/3] Build sudah ada. Pakai --rebuild kalau kode berubah.');
  }
} else {
  say('\n[2/3] Mode dev, tanpa build.');
}

// ---------- jalan ----------
say(`\n[3/3] Menjalankan panel di ${localUrl}  (Ctrl+C untuk berhenti)\n`);
const nextBin = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
const child = spawn(process.execPath, [nextBin, dev ? 'dev' : 'start', '-H', '127.0.0.1', '-p', String(port)], {
  stdio: 'inherit',
  cwd: root,
  env: { ...process.env, PORT: String(port) },
});
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
