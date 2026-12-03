#!/usr/bin/env node
// ghpanel agent. Jalan di komputermu, sambung KELUAR ke panel (tanpa buka port).
// Panel kirim Start / Stop / Kill / Restart / stdin. Agent kirim balik log dan status.
// Butuh Node.js 18+, tanpa paket tambahan. Git perlu terpasang untuk ambil kode repo.
//
// Pakai:
//   node agent.mjs --panel https://alamat-panel --token <token dari Pengaturan>
// Opsi:
//   --dir <folder>       folder bot (default ./bot)
//   --env <file>         file KEY=VALUE untuk bot, mis. TOKEN=... (default ./agent.env)
//   --gh-token <token>   token GitHub untuk clone repo private (atau GH_TOKEN di agent.env)
//   --no-sync            jangan git clone/pull, pakai isi folder apa adanya
//   --no-stats           jangan kirim grafik CPU/memori/jaringan ke panel
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const VERSION = '1.3.2';
const isWin = process.platform === 'win32';

// ---------- argumen ----------
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined;
};

if (flag('help') || flag('h')) {
  console.log('node agent.mjs --panel <url> --token <token> [--dir ./bot] [--env ./agent.env] [--gh-token <t>] [--no-sync] [--no-stats]');
  process.exit(0);
}
if (Number(process.versions.node.split('.')[0]) < 18) {
  console.error('Butuh Node.js 18 atau lebih baru: https://nodejs.org');
  process.exit(1);
}

const panel = (opt('panel') || process.env.GHPANEL_URL || '').replace(/\/+$/, '');
const token = opt('token') || process.env.GHPANEL_TOKEN || '';
if (!/^https?:\/\//.test(panel) || !token) {
  console.error('Isi --panel <alamat panel> dan --token <token agent>. Lihat Pengaturan > Agent Komputer Sendiri di panel.');
  process.exit(1);
}
if (!/^https:\/\//.test(panel) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(panel)) {
  console.warn('PERINGATAN: panel tidak pakai https. Token agent lewat jaringan tanpa enkripsi.');
}

const dir = path.resolve(opt('dir') || './bot');
const envFile = path.resolve(opt('env') || './agent.env');
const noSync = flag('no-sync');
const noStats = flag('no-stats');

function readEnvFile() {
  const out = {};
  try {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m || line.trim().startsWith('#')) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      out[m[1]] = v;
    }
  } catch {
    // tidak ada file env, tidak apa-apa
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- kirim ke panel ----------
class AuthError extends Error {}

// Hitungan trafik milik agent sendiri (ke panel). Dipakai kalau jaringan perangkat tidak bisa dibaca (Android).
const own = { rx: 0, tx: 0 };

async function api(pathname, body, timeoutMs) {
  const payload = JSON.stringify(body);
  own.tx += Buffer.byteLength(payload);
  const res = await fetch(panel + pathname, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: payload,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 401) throw new AuthError('Token agent ditolak panel.');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  own.rx += Buffer.byteLength(text);
  return JSON.parse(text);
}

const hostInfo = { host: os.hostname(), platform: `${os.platform()} ${os.arch()}`, version: VERSION };

let status = 'offline'; // offline | starting | running | error
let statusDirty = false;
const pending = [];
const runEvents = [];
let flushTimer = null;
let flushing = false;
let quit = false;

function setStatus(s) {
  if (status === s) return;
  status = s;
  statusDirty = true;
  schedule(0);
}

function schedule(ms = 250) {
  if (flushTimer || quit) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, ms);
}

function emit(line) {
  const i = line.lastIndexOf('\r');
  if (i >= 0 && i < line.length - 1) line = line.slice(i + 1); // bar progres: ambil keadaan terakhir
  pending.push(line.length > 2000 ? `${line.slice(0, 2000)}…` : line);
  if (pending.length > 5000) pending.splice(0, pending.length - 5000);
  schedule();
}

function note(msg) {
  console.log(`[agent] ${msg}`);
  emit(`[Agent]: ${msg}`);
}

async function flush() {
  if (flushing) return schedule();
  if (!pending.length && !runEvents.length && !statusDirty) return;
  flushing = true;
  const lines = pending.splice(0, 200);
  const run = runEvents.shift();
  const wasDirty = statusDirty;
  statusDirty = false;
  try {
    await api('/api/agent/log', { lines, status, run, ...hostInfo }, 10_000);
  } catch (err) {
    pending.unshift(...lines);
    if (run) runEvents.unshift(run);
    statusDirty = wasDirty || true;
    if (err instanceof AuthError) fatal(err.message);
    flushing = false;
    return schedule(2000);
  }
  flushing = false;
  if (pending.length || runEvents.length) schedule(50);
}

function fatal(msg) {
  console.error(`\nGAGAL: ${msg} Buat token baru di panel (Pengaturan > Agent Komputer Sendiri).`);
  process.exit(1);
}

// ---------- resource komputer / HP (CPU, memori, jaringan) ----------
// Angka milik seluruh perangkat, bukan hanya bot. Yang tidak bisa dibaca dikirim null
// (mis. /proc dibatasi di Android), panel menampilkannya sebagai "—".
const STATS_MS = 3000;

function readFileSafe(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function cpuTimes() {
  const cpus = os.cpus();
  if (cpus && cpus.length) {
    let idle = 0;
    let total = 0;
    for (const c of cpus) {
      idle += c.times.idle;
      total += c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
    }
    if (total > 0) return { idle, total };
  }
  // Android/Termux: os.cpus() bisa kosong, coba /proc/stat
  const m = (readFileSafe('/proc/stat') ?? '').match(/^cpu\s+(.+)$/m);
  if (!m) return null;
  const v = m[1].trim().split(/\s+/).map(Number);
  if (v.length < 4 || v.some((n) => !Number.isFinite(n))) return null;
  return { idle: v[3] + (v[4] || 0), total: v.reduce((a, b) => a + b, 0) };
}

function memInfo() {
  const mi = readFileSafe('/proc/meminfo');
  if (mi) {
    const get = (k) => {
      const m = mi.match(new RegExp(`^${k}:\\s+(\\d+)\\s*kB`, 'm'));
      return m ? Number(m[1]) * 1024 : null;
    };
    const total = get('MemTotal');
    const avail = get('MemAvailable') ?? get('MemFree');
    if (total && avail !== null) return { total, used: Math.max(0, total - avail) };
  }
  const total = os.totalmem();
  return total ? { total, used: Math.max(0, total - os.freemem()) } : { total: null, used: null };
}

/** Total byte masuk/keluar semua antarmuka (kecuali loopback). null kalau tidak bisa dibaca. */
function netBytes() {
  try {
    if (process.platform === 'linux' || process.platform === 'android') {
      const raw = readFileSafe('/proc/net/dev');
      if (!raw) return netSys();
      let rx = 0;
      let tx = 0;
      for (const line of raw.split('\n').slice(2)) {
        const [name, rest] = line.split(':');
        if (!rest || name.trim() === 'lo') continue;
        const f = rest.trim().split(/\s+/).map(Number);
        rx += f[0] || 0;
        tx += f[8] || 0;
      }
      return rx || tx ? { rx, tx } : netSys() ?? { rx, tx };
    }
    if (process.platform === 'darwin') {
      const out = spawnSync('netstat', ['-ib'], { encoding: 'utf8', timeout: 2000 }).stdout ?? '';
      const seen = new Set();
      let rx = 0;
      let tx = 0;
      for (const line of out.split('\n').slice(1)) {
        const t = line.trim().split(/\s+/);
        if (t.length < 8 || !t[2]?.startsWith('<Link#') || t[0].startsWith('lo') || seen.has(t[0])) continue;
        seen.add(t[0]);
        rx += Number(t[t.length - 5]) || 0;
        tx += Number(t[t.length - 2]) || 0;
      }
      return { rx, tx };
    }
    if (isWin) {
      // `netstat -e`: baris pertama berisi dua angka (diterima, terkirim), apa pun bahasanya
      const out = spawnSync('netstat', ['-e'], { encoding: 'utf8', timeout: 2000, windowsHide: true }).stdout ?? '';
      const m = out.match(/^\s*\S+\s+(\d+)\s+(\d+)\s*$/m);
      return m ? { rx: Number(m[1]), tx: Number(m[2]) } : null;
    }
  } catch {
    // tidak bisa dibaca
  }
  return null;
}

const CLK_TCK = 100;
const coreCount = () => os.cpus().length || (typeof os.availableParallelism === 'function' ? os.availableParallelism() : 0) || null;

/** Total tick CPU tiap proses yang boleh dibaca (di Android hanya proses milik app ini, mis. Termux). */
function procTicks() {
  if (process.platform !== 'linux' && process.platform !== 'android') return null;
  let names;
  try {
    names = fs.readdirSync('/proc');
  } catch {
    return null;
  }
  const map = new Map();
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    const raw = readFileSafe(`/proc/${n}/stat`);
    const rp = raw ? raw.lastIndexOf(')') : -1;
    if (rp < 0) continue;
    const f = raw.slice(rp + 2).split(' ');
    const t = Number(f[11]) + Number(f[12]); // utime + stime
    if (Number.isFinite(t)) map.set(n, t);
  }
  return map.size ? map : null;
}

/** Cadangan CPU: persen dari seluruh core, hanya dari proses yang terlihat. */
function procCpu(prev, cur, secs) {
  const cores = coreCount();
  if (!prev || !cur || !cores) return null;
  let delta = 0;
  for (const [pid, t] of cur) {
    const p = prev.get(pid);
    delta += p === undefined ? t : Math.max(0, t - p);
  }
  return Math.min(100, (delta / CLK_TCK / (secs * cores)) * 100);
}

/** Cadangan jaringan: counter per antarmuka di sysfs (kadang masih terbuka saat /proc/net ditutup). */
function netSys() {
  try {
    const base = '/sys/class/net';
    let rx = 0;
    let tx = 0;
    let ok = false;
    for (const name of fs.readdirSync(base)) {
      if (name === 'lo') continue;
      const a = Number(readFileSafe(`${base}/${name}/statistics/rx_bytes`));
      const b = Number(readFileSafe(`${base}/${name}/statistics/tx_bytes`));
      if (Number.isFinite(a) && Number.isFinite(b) && readFileSafe(`${base}/${name}/statistics/rx_bytes`) !== null) {
        rx += a;
        tx += b;
        ok = true;
      }
    }
    return ok ? { rx, tx } : null;
  } catch {
    return null;
  }
}

let lastProc = procTicks();
let lastCpu = cpuTimes();
let lastNetDev = netBytes();
let lastOwn = { ...own };
let lastStatsAt = Date.now();

function sampleStats() {
  const now = Date.now();
  const secs = Math.max(0.5, (now - lastStatsAt) / 1000);
  lastStatsAt = now;

  let cpu = null;
  let cpuScope = null;
  const c = cpuTimes();
  if (c && lastCpu && c.total > lastCpu.total) {
    cpu = Math.min(100, Math.max(0, (1 - (c.idle - lastCpu.idle) / (c.total - lastCpu.total)) * 100));
    cpuScope = 'device';
  }
  lastCpu = c;
  const pt = procTicks();
  if (cpu === null) {
    cpu = procCpu(lastProc, pt, secs);
    if (cpu !== null) cpuScope = 'processes';
  }
  lastProc = pt;

  let rx = null;
  let tx = null;
  let netScope = null;
  const n = netBytes();
  if (n && lastNetDev) {
    rx = Math.max(0, (n.rx - lastNetDev.rx) / secs);
    tx = Math.max(0, (n.tx - lastNetDev.tx) / secs);
    netScope = 'device';
  } else if (!n) {
    // jaringan perangkat tidak terbaca (Android): pakai trafik agent sendiri
    rx = Math.max(0, (own.rx - lastOwn.rx) / secs);
    tx = Math.max(0, (own.tx - lastOwn.tx) / secs);
    netScope = 'agent';
  }
  lastNetDev = n;
  lastOwn = { ...own };

  const m = memInfo();
  const r1 = (v) => (v === null ? null : Math.round(v * 10) / 10);
  return {
    cpu: r1(cpu),
    cpuScope,
    netScope,
    mem: m.used,
    memTotal: m.total,
    rx: r1(rx),
    tx: r1(tx),
    cores: coreCount(),
  };
}

async function statsLoop() {
  let reported = false;
  while (!quit) {
    await sleep(STATS_MS);
    if (quit) break;
    try {
      const stats = sampleStats();
      if (!reported) {
        reported = true;
        const ok = (v) => (v === null ? 'tidak tersedia' : 'ok');
        console.log(
          `Grafik resource: CPU ${ok(stats.cpu)}${stats.cpuScope === 'processes' ? ' (hanya proses di perangkat ini)' : ''}, Memory ${ok(stats.mem)}, Network ${ok(stats.rx)}${stats.netScope === 'agent' ? ' (hanya trafik agent)' : ''}`
        );
      }
      await api('/api/agent/log', { status, stats, ...hostInfo }, 8_000);
    } catch (err) {
      if (err instanceof AuthError) fatal(err.message);
      // panel tidak terjangkau: lewati, coba lagi di putaran berikutnya
    }
  }
}

// ---------- jalankan proses ----------
const chunkBuf = { out: '', err: '' };
const chunkTimer = { out: null, err: null };

function feed(key, text) {
  clearTimeout(chunkTimer[key]);
  chunkBuf[key] += text;
  const parts = chunkBuf[key].split(/\r?\n/);
  chunkBuf[key] = parts.pop() ?? '';
  for (const p of parts) emit(p);
  if (chunkBuf[key]) {
    // prompt tanpa baris baru (mis. "Nama: ") tetap tampil
    chunkTimer[key] = setTimeout(() => {
      if (chunkBuf[key]) emit(chunkBuf[key]);
      chunkBuf[key] = '';
    }, 400);
  }
}

function killTree(child, signal) {
  if (!child || child.exitCode !== null || !child.pid) return;
  try {
    if (isWin) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // sudah mati
    }
  }
}

let job = null; // { child, stopping, done }

/** Jalankan satu perintah, alirkan output ke log. Return kode keluar. */
function runLogged(command, args, { cwd, env, shell, stdin }) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, {
        cwd,
        env,
        shell,
        detached: !isWin,
        windowsHide: true,
        stdio: [stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      emit(`Gagal menjalankan: ${err.message}`);
      return resolve(1);
    }
    if (job) job.child = child;
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => feed('out', d));
    child.stderr.on('data', (d) => feed('err', d));
    if (child.stdin) child.stdin.on('error', () => undefined);
    child.on('error', (err) => {
      emit(`Gagal menjalankan: ${err.message}`);
      resolve(1);
    });
    child.on('close', (code, signal) => {
      for (const k of ['out', 'err']) {
        clearTimeout(chunkTimer[k]);
        if (chunkBuf[k]) emit(chunkBuf[k]);
        chunkBuf[k] = '';
      }
      resolve(code ?? (signal ? 143 : 1));
    });
  });
}

function hasCmd(cmd, args = ['--version']) {
  try {
    return spawnSync(cmd, args, { stdio: 'ignore', shell: isWin }).status === 0;
  } catch {
    return false;
  }
}

function pythonCmd() {
  return (isWin ? ['python', 'py'] : ['python3', 'python']).find((c) => hasCmd(c)) ?? null;
}

const venvBin = () => path.join(dir, '.venv', isWin ? 'Scripts' : 'bin');

function botEnv() {
  const env = { ...process.env, ...readEnvFile(), PYTHONUNBUFFERED: '1' };
  delete env.GHPANEL_TOKEN; // token agent tidak boleh bocor ke bot
  if (fs.existsSync(venvBin())) {
    env.PATH = `${venvBin()}${path.delimiter}${env.PATH ?? ''}`;
    env.VIRTUAL_ENV = path.join(dir, '.venv');
  }
  return env;
}

async function syncRepo(cmd) {
  if (noSync) return note('Sinkron repo dilewati (--no-sync).');
  const gh = opt('gh-token') || readEnvFile().GH_TOKEN || process.env.GH_TOKEN || '';
  const auth = gh ? ['-c', `http.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${gh}`).toString('base64')}`] : [];
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const url = `https://github.com/${cmd.repo}.git`;
  const hasFiles = fs.existsSync(dir) && fs.readdirSync(dir).length > 0;

  if (!hasCmd('git')) {
    if (hasFiles) return note('git tidak ada, pakai file yang sudah ada di folder bot.');
    throw new Error('git belum terpasang. Pasang git dulu: https://git-scm.com');
  }

  if (fs.existsSync(path.join(dir, '.git'))) {
    note(`Ambil update repo ${cmd.repo} (${cmd.ref})...`);
    const code = await runLogged('git', [...auth, 'pull', '--ff-only', 'origin', cmd.ref], { cwd: dir, env, shell: false });
    if (code !== 0 && !job.stopping) note('git pull gagal, pakai file yang sudah ada di folder bot.');
    return;
  }
  if (hasFiles) return note('Folder bot berisi file tanpa .git, sinkron repo dilewati.');

  note(`Clone repo ${cmd.repo} (${cmd.ref})...`);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const code = await runLogged('git', [...auth, 'clone', '--branch', cmd.ref, url, dir], { cwd: path.dirname(dir), env, shell: false });
  if (code !== 0) {
    throw new Error('git clone gagal. Repo private? Isi GH_TOKEN di agent.env (token GitHub dengan akses repo) atau pakai --gh-token.');
  }
}

async function installDeps() {
  const env = botEnv();
  const pkg = path.join(dir, 'package.json');
  if (fs.existsSync(pkg)) {
    const nm = path.join(dir, 'node_modules');
    const stale = !fs.existsSync(nm) || fs.statSync(pkg).mtimeMs > fs.statSync(nm).mtimeMs;
    if (stale) {
      note('npm install...');
      const code = await runLogged('npm install --no-audit --no-fund', [], { cwd: dir, env, shell: true });
      if (job.stopping) return;
      if (code !== 0) throw new Error('npm install gagal.');
    }
  }
  const req = path.join(dir, 'requirements.txt');
  if (fs.existsSync(req)) {
    const hash = crypto.createHash('sha1').update(fs.readFileSync(req)).digest('hex');
    const mark = path.join(dir, '.venv', '.ghpanel-req');
    if (!fs.existsSync(mark) || fs.readFileSync(mark, 'utf8') !== hash) {
      const py = pythonCmd();
      if (!py) throw new Error('Python belum terpasang: https://python.org');
      if (!fs.existsSync(venvBin())) {
        note('Membuat virtualenv .venv...');
        const c = await runLogged(`${py} -m venv .venv`, [], { cwd: dir, env, shell: true });
        if (job.stopping) return;
        if (c !== 0) throw new Error('Gagal membuat virtualenv.');
      }
      note('pip install -r requirements.txt...');
      const code = await runLogged('python -m pip install -r requirements.txt', [], { cwd: dir, env: botEnv(), shell: true });
      if (job.stopping) return;
      if (code !== 0) throw new Error('pip install gagal.');
      fs.writeFileSync(mark, hash);
    }
  }
}

function detectCommand() {
  const pkg = path.join(dir, 'package.json');
  if (fs.existsSync(pkg)) {
    try {
      if (JSON.parse(fs.readFileSync(pkg, 'utf8')).scripts?.start) return 'npm start';
    } catch {
      // package.json rusak, lanjut cari file
    }
  }
  for (const f of ['index.js', 'main.js', 'bot.js', 'app.js']) if (fs.existsSync(path.join(dir, f))) return `node ${f}`;
  for (const f of ['main.py', 'bot.py', 'app.py', 'index.py', 'run.py']) if (fs.existsSync(path.join(dir, f))) return `python ${f}`;
  if (fs.existsSync(path.join(dir, 'Cargo.toml'))) return 'cargo run --release';
  return null;
}

/** Di Linux/macOS biasanya hanya ada python3. */
function fixPython(command) {
  if (!/^python(\s|$)/.test(command) || fs.existsSync(venvBin()) || hasCmd('python')) return command;
  return hasCmd('python3') ? command.replace(/^python/, 'python3') : command;
}

function launch(cmd) {
  if (job) {
    note('Server sudah berjalan.');
    return job.done;
  }
  const me = { child: null, stopping: false, done: null };
  job = me;
  me.done = (async () => {
    let code = null;
    let error = null;
    setStatus('starting');
    runEvents.push({ phase: 'start' });
    try {
      fs.mkdirSync(dir, { recursive: true });
      if (cmd.local) {
        note('Mode file lokal: pakai file di folder bot (tanpa GitHub).');
        if (fs.readdirSync(dir).length === 0) note('Folder bot masih kosong. Upload file di File Manager.');
      } else {
        await syncRepo(cmd);
      }
      if (!me.stopping) await installDeps();
      if (!me.stopping) {
        const command = fixPython(cmd.startCmd || detectCommand() || '');
        if (!command) {
          throw new Error('File bot tidak ketemu (index.js, main.js, bot.js, app.js, main.py, bot.py, Cargo.toml, ...). Upload file bot atau isi Startup Command.');
        }
        if (/^cargo(\s|$)/.test(command) && !hasCmd('cargo')) throw new Error('Rust belum terpasang: https://rustup.rs');
        note(`Menjalankan: ${command}`);
        setStatus('running');
        code = await runLogged(command, [], { cwd: dir, env: botEnv(), shell: true, stdin: true });
        note(me.stopping ? 'Proses dihentikan.' : `Proses berhenti (kode ${code}).`);
      }
    } catch (err) {
      error = err;
      note(`ERROR: ${err.message}`);
    }
    const stopped = me.stopping;
    runEvents.push({ phase: 'end', code, stopped });
    setStatus(stopped || (!error && code === 0) ? 'offline' : 'error');
    job = null;
  })();
  return me.done;
}

function stopJob(signal) {
  if (!job) return note('Tidak ada proses yang jalan.');
  job.stopping = true;
  const me = job;
  killTree(me.child, signal);
  if (signal !== 'SIGKILL') {
    setTimeout(() => {
      if (job === me) killTree(me.child, 'SIGKILL');
    }, 10_000).unref();
  }
}

// ---------- file lokal: File Manager panel -> folder bot ----------
const FS_MAX_READ = 5 * 1024 * 1024;

function fsSafe(rel) {
  const raw = String(rel ?? '');
  const parts = raw.split('/').filter(Boolean);
  if (raw.includes('\\') || parts.some((x) => x === '.' || x === '..')) throw new Error('Path tidak valid.');
  const root = path.resolve(dir);
  const abs = path.resolve(root, ...parts);
  if (abs !== root && !abs.startsWith(root + path.sep)) throw new Error('Path di luar folder bot.');
  // jangan ikuti symlink keluar dari folder bot
  let probe = abs;
  while (probe !== root && !fs.existsSync(probe)) probe = path.dirname(probe);
  const real = fs.realpathSync(probe);
  const realRoot = fs.realpathSync(root);
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new Error('Path di luar folder bot.');
  return { abs, root, isRoot: abs === root };
}

function fsRun(op, args) {
  fs.mkdirSync(dir, { recursive: true });
  switch (op) {
    case 'list': {
      const { abs } = fsSafe(args.path);
      if (!fs.existsSync(abs)) {
        if (!args.path) return { kind: 'dir', entries: [] };
        throw new Error('Path tidak ditemukan.');
      }
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        const entries = [];
        for (const d of fs.readdirSync(abs, { withFileTypes: true }).slice(0, 2000)) {
          try {
            const s = fs.statSync(path.join(abs, d.name));
            entries.push({ name: d.name, type: s.isDirectory() ? 'dir' : 'file', size: s.isDirectory() ? 0 : s.size, mtimeMs: s.mtimeMs });
          } catch {
            // symlink rusak, lewati
          }
        }
        return { kind: 'dir', entries };
      }
      return { kind: 'file', size: st.size, mtimeMs: st.mtimeMs, base64: st.size <= FS_MAX_READ ? fs.readFileSync(abs).toString('base64') : null };
    }
    case 'read': {
      const { abs } = fsSafe(args.path);
      const st = fs.statSync(abs);
      if (!st.isFile()) throw new Error('Path ini bukan file.');
      const max = Math.min(Number(args.maxBytes) || FS_MAX_READ, 26 * 1024 * 1024);
      return { size: st.size, base64: st.size <= max ? fs.readFileSync(abs).toString('base64') : null };
    }
    case 'write': {
      const { abs, isRoot } = fsSafe(args.path);
      if (isRoot) throw new Error('Path wajib diisi.');
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, Buffer.from(String(args.base64 ?? ''), 'base64'));
      const st = fs.statSync(abs);
      return { size: st.size, mtimeMs: st.mtimeMs };
    }
    case 'writeMany': {
      let n = 0;
      for (const f of Array.isArray(args.files) ? args.files : []) {
        const { abs, isRoot } = fsSafe(f?.path);
        if (isRoot) continue;
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, Buffer.from(String(f.base64 ?? ''), 'base64'));
        n += 1;
      }
      return { written: n };
    }
    case 'mkdir': {
      const { abs, isRoot } = fsSafe(args.path);
      if (isRoot) throw new Error('Path wajib diisi.');
      fs.mkdirSync(abs, { recursive: true });
      return { ok: true };
    }
    case 'rename': {
      const from = fsSafe(args.from);
      const to = fsSafe(args.to);
      if (from.isRoot || to.isRoot) throw new Error('Folder bot tidak bisa diganti namanya.');
      if (!fs.existsSync(from.abs)) throw new Error('File asal tidak ditemukan.');
      if (fs.existsSync(to.abs)) throw new Error('Nama tujuan sudah dipakai.');
      if (to.abs.startsWith(from.abs + path.sep)) throw new Error('Tidak bisa dipindah ke dalam dirinya sendiri.');
      fs.mkdirSync(path.dirname(to.abs), { recursive: true });
      fs.renameSync(from.abs, to.abs);
      return { ok: true };
    }
    case 'delete': {
      let n = 0;
      for (const p of Array.isArray(args.paths) ? args.paths : []) {
        const { abs, isRoot } = fsSafe(p);
        if (isRoot) throw new Error('Folder bot tidak bisa dihapus.');
        fs.rmSync(abs, { recursive: true, force: true });
        n += 1;
      }
      return { deleted: n };
    }
    default:
      throw new Error('Operasi file tidak dikenal.');
  }
}

// ---------- tes kecepatan (jalan di perangkat ini, lewat speed.cloudflare.com) ----------
async function runSpeedTest() {
  const base = 'https://speed.cloudflare.com';
  const r1 = (v) => Math.round(v * 10) / 10;

  const pings = [];
  for (let i = 0; i < 4; i++) {
    try {
      const t0 = performance.now();
      const res = await fetch(`${base}/__down?bytes=0`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      await res.arrayBuffer();
      pings.push(performance.now() - t0);
    } catch {
      // coba lagi
    }
  }
  if (pings.length === 0) throw new Error('Tidak bisa menjangkau speed.cloudflare.com. Cek internet perangkat.');
  const pingMs = r1(Math.min(...(pings.length > 1 ? pings.slice(1) : pings))); // percobaan pertama = handshake

  let downMbps = null;
  try {
    const t0 = performance.now();
    const res = await fetch(`${base}/__down?bytes=25000000`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    let bytes = 0;
    for await (const chunk of res.body) {
      bytes += chunk.length;
      if (performance.now() - t0 > 8000) break;
    }
    downMbps = r1((bytes * 8) / ((performance.now() - t0) / 1000) / 1e6);
  } catch {
    // unduh gagal, biarkan kosong
  }

  let upMbps = null;
  try {
    const body = Buffer.alloc(6 * 1024 * 1024, 97);
    const t0 = performance.now();
    const res = await fetch(`${base}/__up`, {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/octet-stream' },
      signal: AbortSignal.timeout(20_000),
    });
    await res.arrayBuffer();
    upMbps = r1((body.length * 8) / ((performance.now() - t0) / 1000) / 1e6);
  } catch {
    // unggah gagal, biarkan kosong
  }

  return { pingMs, downMbps, upMbps, server: 'Cloudflare' };
}

// ---------- kompres ke .tar.gz (streaming, tanpa paket tambahan) ----------
function tarHeader(name, size, mtimeSec) {
  const enc = (s) => Buffer.from(s, 'utf8');
  let prefix = '';
  let base = name;
  if (enc(name).length > 100) {
    let found = false;
    for (let i = name.indexOf('/'); i !== -1; i = name.indexOf('/', i + 1)) {
      const p = name.slice(0, i);
      const r = name.slice(i + 1);
      if (r && enc(p).length <= 155 && enc(r).length <= 100) {
        prefix = p;
        base = r;
        found = true;
        break;
      }
    }
    if (!found) throw new Error(`Nama path terlalu panjang: ${name}`);
  }
  const h = Buffer.alloc(512);
  const oct = (n, len) => Math.max(0, Math.floor(n)).toString(8).padStart(len - 1, '0') + '\0';
  h.write(base, 0, 100, 'utf8');
  h.write(oct(0o644, 8), 100, 8, 'ascii');
  h.write(oct(0, 8), 108, 8, 'ascii');
  h.write(oct(0, 8), 116, 8, 'ascii');
  h.write(oct(size, 12), 124, 12, 'ascii');
  h.write(oct(mtimeSec, 12), 136, 12, 'ascii');
  h.fill(0x20, 148, 156);
  h[156] = 0x30;
  h.write('ustar\0', 257, 6, 'ascii');
  h.write('00', 263, 2, 'ascii');
  h.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += h[i];
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return h;
}

async function compressTarGz(args) {
  const MAX_TOTAL = 500 * 1024 * 1024;
  const out = fsSafe(args.out);
  if (out.isRoot) throw new Error('Nama arsip wajib diisi.');
  if (fs.existsSync(out.abs)) throw new Error(`${path.basename(out.abs)} sudah ada. Hapus dulu atau pakai nama lain.`);

  const files = []; // { abs, rel, size, mtime }
  let total = 0;
  const walk = (abs, rel) => {
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink() || abs === out.abs) return;
    if (st.isDirectory()) {
      for (const n of fs.readdirSync(abs)) walk(path.join(abs, n), `${rel}/${n}`);
    } else if (st.isFile()) {
      total += st.size;
      if (total > MAX_TOTAL) throw new Error('Isi terlalu besar (maks 500 MB).');
      if (files.length >= 20000) throw new Error('Terlalu banyak file (maks 20000).');
      files.push({ abs, rel, size: st.size, mtime: Math.floor(st.mtimeMs / 1000) });
    }
  };
  for (const p of Array.isArray(args.paths) ? args.paths : []) {
    const s = fsSafe(p);
    if (s.isRoot) throw new Error('Pilih file atau folder di dalam folder bot.');
    if (!fs.existsSync(s.abs)) throw new Error(`${p} tidak ditemukan.`);
    walk(s.abs, path.relative(path.dirname(out.abs), s.abs).split(path.sep).join('/'));
  }
  if (files.length === 0) throw new Error('Tidak ada file untuk dikompres.');

  fs.mkdirSync(path.dirname(out.abs), { recursive: true });
  const tmp = `${out.abs}.part`;
  const gz = zlib.createGzip({ level: 6 });
  const sink = fs.createWriteStream(tmp);
  const done = new Promise((resolve, reject) => {
    sink.on('finish', resolve);
    sink.on('error', reject);
    gz.on('error', reject);
  });
  gz.pipe(sink);
  const put = (buf) => (gz.write(buf) ? Promise.resolve() : new Promise((r) => gz.once('drain', r)));
  try {
    for (const f of files) {
      await put(tarHeader(f.rel, f.size, f.mtime));
      let sent = 0;
      for await (const chunk of fs.createReadStream(f.abs)) {
        sent += chunk.length;
        await put(chunk);
      }
      if (sent !== f.size) throw new Error(`${f.rel} berubah saat dikompres.`);
      const pad = (512 - (f.size % 512)) % 512;
      if (pad) await put(Buffer.alloc(pad));
    }
    await put(Buffer.alloc(1024));
    gz.end();
    await done;
    fs.renameSync(tmp, out.abs);
  } catch (err) {
    gz.destroy();
    sink.destroy();
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // abaikan
    }
    throw err;
  }
  return { out: args.out, files: files.length, size: fs.statSync(out.abs).size };
}

async function fsHandle(cmd) {
  let out;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const data =
      cmd.op === 'speedtest'
        ? await runSpeedTest()
        : cmd.op === 'compress'
          ? await compressTarGz(cmd.args ?? {})
          : fsRun(cmd.op, cmd.args ?? {});
    out = { reqId: cmd.reqId, ok: true, data };
  } catch (err) {
    out = { reqId: cmd.reqId, ok: false, error: err?.message || 'Operasi file gagal.' };
  }
  try {
    await api('/api/agent/fs', out, 60_000);
  } catch (err) {
    if (err instanceof AuthError) fatal(err.message);
    // panel tidak terjangkau: permintaan akan kedaluwarsa di panel
  }
}

async function handle(cmd) {
  switch (cmd.type) {
    case 'start':
      void launch(cmd);
      break;
    case 'stop':
      stopJob('SIGTERM');
      break;
    case 'kill':
      stopJob('SIGKILL');
      break;
    case 'restart':
      if (job) {
        const done = job.done;
        stopJob('SIGTERM');
        await Promise.race([done, sleep(12_000)]);
      }
      void launch(cmd);
      break;
    case 'stdin':
      if (job?.child?.stdin?.writable && status === 'running' && typeof cmd.data === 'string') job.child.stdin.write(cmd.data);
      else note('Tidak ada proses yang menerima input.');
      break;
    case 'shutdown':
      void shutdown();
      break;
    case 'fs':
      void fsHandle(cmd);
      break;
    default:
      break;
  }
}

// ---------- loop utama ----------
async function pollLoop() {
  let wait = 0;
  let wasUp = false;
  while (!quit) {
    try {
      const res = await api('/api/agent/poll', { status, ...hostInfo }, 35_000);
      if (!wasUp) {
        wasUp = true;
        console.log('Tersambung ke panel. Menunggu perintah...');
      }
      wait = 0;
      for (const cmd of res.commands ?? []) await handle(cmd);
    } catch (err) {
      if (err instanceof AuthError) fatal(err.message);
      if (wasUp) console.log(`Putus dari panel (${err.message}). Mencoba lagi...`);
      wasUp = false;
      wait = Math.min(15_000, wait ? wait * 2 : 1000);
      await sleep(wait);
    }
  }
}

async function shutdown() {
  if (quit) return;
  quit = true;
  console.log('\nBerhenti...');
  if (job) {
    stopJob('SIGTERM');
    await Promise.race([job?.done, sleep(8000)]);
  }
  status = 'offline';
  try {
    await api('/api/agent/log', { lines: ['[Agent]: Agent dimatikan.'], status: 'offline', ...hostInfo }, 4000);
  } catch {
    // panel tidak terjangkau, abaikan
  }
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
process.on('unhandledRejection', (err) => console.error('[agent] error:', err));

console.log(`ghpanel agent v${VERSION}`);
console.log(`Panel     : ${panel}`);
console.log(`Folder bot: ${dir}`);
console.log(`File env  : ${envFile}${fs.existsSync(envFile) ? '' : ' (belum ada)'}`);
if (noStats) console.log('Grafik resource: dimatikan (--no-stats)');
void pollLoop();
if (!noStats) void statsLoop();
