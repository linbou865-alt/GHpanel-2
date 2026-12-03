// Mock GitHub API kecil untuk tes panel tanpa token asli.
// Jalankan: node mock/github-mock.mjs   (port 4010)
// Lalu: GITHUB_API_URL=http://127.0.0.1:4010 GITHUB_WEB_URL=http://127.0.0.1:4010 npm run dev
// OAuth palsu: /login/oauth/authorize langsung balik ke callback sebagai user 'han'.
// Ganti user: GET /__as?u=ina  (user: han, ina)
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sodium = require('libsodium-wrappers');

await sodium.ready;
const PORT = Number(process.env.MOCK_PORT || 4010);
const USERS = {
  han: { id: 101, login: 'han', name: 'Han', avatar_url: 'https://avatars.example/han.png', html_url: 'https://github.com/han' },
  ina: { id: 202, login: 'ina', name: 'Ina', avatar_url: 'https://avatars.example/ina.png', html_url: 'https://github.com/ina' },
};
let nextAuth = 'han';
let scopesGiven = 'repo, workflow';
const revoked = new Set();
const repos = new Map();
let runId = 1000;

function sha() {
  return crypto.randomBytes(20).toString('hex');
}

function iso(ms = Date.now()) {
  return new Date(ms).toISOString();
}

function makeRepo(fullName, isPrivate = true) {
  const kp = sodium.crypto_box_keypair();
  const repo = {
    fullName,
    isPrivate,
    defaultBranch: 'main',
    files: new Map(),
    runs: [],
    runCounter: 0,
    secrets: new Map(),
    keyId: 'key-' + crypto.randomBytes(3).toString('hex'),
    pk: kp.publicKey,
    sk: kp.privateKey,
  };
  repo.files.set('README.md', { content: Buffer.from('# ' + fullName + '\n'), sha: sha() });
  repos.set(fullName, repo);
  return repo;
}

function seedRepo(owner = 'han', name = 'seed-bot') {
  const r = makeRepo(`${owner}/${name}`, false);
  r.files.set('main.py', { content: Buffer.from('print("hi")\n'), sha: sha() });
  r.files.set('.github/workflows/vps.yml', { content: Buffer.from('name: vps\n'), sha: sha() });
  r.files.set('src/app.py', { content: Buffer.from('x = 1\n'), sha: sha() });
  r.files.set('logo.bin', { content: Buffer.from([0, 1, 2, 3, 0, 255]), sha: sha() });
  const base = Date.now() - 3 * 3600_000;
  const mk = (n, status, conclusion, startOffset, durMin, event) => ({
    id: ++runId,
    run_number: n,
    status,
    conclusion,
    event,
    display_title: 'vps',
    created_at: iso(base + startOffset),
    run_started_at: iso(base + startOffset),
    updated_at: iso(base + startOffset + durMin * 60_000),
    html_url: `https://github.com/${r.fullName}/actions/runs/${runId}`,
  });
  r.runs.push(mk(1, 'completed', 'success', 0, 350, 'schedule'));
  r.runs.push(mk(2, 'completed', 'failure', 360 * 60_000 / 6, 4, 'workflow_dispatch'));
  r.runs.push(mk(3, 'completed', 'cancelled', 600_000, 12, 'workflow_dispatch'));
  r.runCounter = 3;
}
seedRepo();
seedRepo('ina', 'ina-bot');

function logsFor(run) {
  const t = (s) => `${iso()} ${s}`;
  const lines = [
    t('##[group]Run actions/checkout@v4'),
    t(`Syncing repository: ${run.repo || 'x'}`),
    t('##[endgroup]'),
    t('##[group]Run pip install -r requirements.txt'),
    t('Collecting discord.py>=2.4'),
    t('##[endgroup]'),
    t('##[group]Jalanin bot'),
    t('Login sebagai Bot#1234'),
    t('INFO started https://discord.com/api/gateway'),
    t('[2026-12-02T07:00:00.000Z] POST /api/v1/webhooks 201 OK 15ms'),
    t('GET /api/v1/health 200 OK 1ms'),
    t('WARNING rate limited, retry in 2s'),
    t('##[warning]Slow response from gateway'),
  ];
  if (run.conclusion === 'failure') {
    lines.push(t('Traceback (most recent call last):'));
    lines.push(t('##[error]Process completed with exit code 1.'));
  }
  return lines.join('\n') + '\n';
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const path = decodeURIComponent(url.pathname);
  const send = (status, body, headers = {}) => {
    const isText = typeof body === 'string';
    res.writeHead(status, {
      'content-type': isText ? 'text/plain' : 'application/json',
      'x-oauth-scopes': scopesGiven,
      ...headers,
    });
    res.end(body === undefined ? '' : isText ? body : JSON.stringify(body));
  };

  if (path === '/__as') {
    nextAuth = url.searchParams.get('u') || 'han';
    if (url.searchParams.get('scopes')) scopesGiven = url.searchParams.get('scopes');
    if (url.searchParams.get('revoke')) revoked.add('tok-' + url.searchParams.get('revoke'));
    return send(200, { as: nextAuth, scopes: scopesGiven });
  }
  if (path === '/login/oauth/authorize') {
    const redirect = new URL(url.searchParams.get('redirect_uri'));
    redirect.searchParams.set('code', nextAuth);
    redirect.searchParams.set('state', url.searchParams.get('state') || '');
    res.writeHead(302, { location: redirect.toString() });
    return res.end();
  }
  if (path === '/login/oauth/access_token' && req.method === 'POST') {
    let rawb = '';
    for await (const chunk of req) rawb += chunk;
    const b = JSON.parse(rawb || '{}');
    if (!USERS[b.code] || b.client_secret !== 'sec') return send(200, { error: 'bad_verification_code', error_description: 'Kode tidak valid.' });
    return send(200, { access_token: 'tok-' + b.code, token_type: 'bearer', scope: scopesGiven });
  }

  const bearer = (req.headers.authorization || '').replace('Bearer ', '');
  const who = USERS[bearer.replace('tok-', '')];
  if (!bearer.startsWith('tok-') || !who || revoked.has(bearer)) {
    return send(401, { message: 'Bad credentials' });
  }
  const login = who.login;

  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  const m = req.method;

  if (path === '/user' && m === 'GET') {
    return send(200, who);
  }
  if (path === '/rate_limit') {
    return send(200, { resources: { core: { limit: 5000, remaining: 4876, reset: Math.floor(Date.now() / 1000) + 1800 } } });
  }
  if (path === '/user/repos' && m === 'POST') {
    const full = `${login}/${body.name}`;
    if (repos.has(full)) return send(422, { message: 'name already exists on this account' });
    const r = makeRepo(full, body.private !== false);
    return send(201, repoJson(r));
  }

  const rm = path.match(/^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/);
  if (!rm) return send(404, { message: 'Not Found' });
  const repo = rm[1] === login ? repos.get(`${rm[1]}/${rm[2]}`) : undefined;
  const rest = rm[3] || '';
  if (!repo) return send(404, { message: 'Not Found' });

  if (rest === '' && m === 'GET') return send(200, repoJson(repo));

  // contents
  if (rest.startsWith('/contents')) {
    const p = rest.replace(/^\/contents\/?/, '');
    if (m === 'GET') {
      if (p === '' || [...repo.files.keys()].some((k) => k.startsWith(p + '/'))) {
        const prefix = p ? p + '/' : '';
        const seen = new Map();
        for (const [k, v] of repo.files) {
          if (!k.startsWith(prefix)) continue;
          const tail = k.slice(prefix.length);
          const first = tail.split('/')[0];
          if (tail.includes('/')) {
            seen.set(first, { name: first, path: prefix + first, type: 'dir', size: 0, sha: sha(), html_url: `https://github.com/${repo.fullName}/tree/main/${prefix}${first}` });
          } else {
            seen.set(first, { name: first, path: k, type: 'file', size: v.content.length, sha: v.sha, html_url: `https://github.com/${repo.fullName}/blob/main/${k}` });
          }
        }
        return send(200, [...seen.values()]);
      }
      const f = repo.files.get(p);
      if (!f) return send(404, { message: 'Not Found' });
      return send(200, {
        name: p.split('/').pop(), path: p, type: 'file', size: f.content.length, sha: f.sha,
        html_url: `https://github.com/${repo.fullName}/blob/main/${p}`,
        encoding: 'base64', content: f.content.toString('base64').replace(/(.{60})/g, '$1\n'),
      });
    }
    if (m === 'PUT') {
      const existing = repo.files.get(p);
      if (existing && body.sha !== existing.sha) {
        return send(existing && !body.sha ? 422 : 409, { message: existing && !body.sha ? 'Invalid request.\n\n"sha" wasn\'t supplied.' : `${p} does not match ${existing.sha}` });
      }
      const f = { content: Buffer.from(body.content ?? '', 'base64'), sha: sha() };
      repo.files.set(p, f);
      return send(existing ? 200 : 201, { content: { sha: f.sha } });
    }
    if (m === 'DELETE') {
      const existing = repo.files.get(p);
      if (!existing) return send(404, { message: 'Not Found' });
      if (existing.sha !== body.sha) return send(409, { message: 'sha mismatch' });
      repo.files.delete(p);
      return send(200, {});
    }
  }

  // actions
  const wf = rest.match(/^\/actions\/workflows\/([^/]+)(\/runs|\/dispatches)?$/);
  if (wf) {
    const file = `.github/workflows/${wf[1]}`;
    if (!repo.files.has(file)) return send(404, { message: 'Not Found' });
    if (!wf[2] && m === 'GET') return send(200, { id: 1, name: 'vps', state: 'active' });
    if (wf[2] === '/runs' && m === 'GET') {
      const list = [...repo.runs].sort((a, b) => b.run_number - a.run_number);
      return send(200, { total_count: list.length, workflow_runs: list.slice(0, Number(url.searchParams.get('per_page') || 30)) });
    }
    if (wf[2] === '/dispatches' && m === 'POST') {
      const n = ++repo.runCounter;
      repo.runs.push({
        id: ++runId, run_number: n, status: 'in_progress', conclusion: null, event: 'workflow_dispatch',
        display_title: 'vps', created_at: iso(), run_started_at: iso(), updated_at: iso(),
        html_url: `https://github.com/${repo.fullName}/actions/runs/${runId}`,
      });
      return send(204, undefined);
    }
  }
  const rc = rest.match(/^\/actions\/runs\/(\d+)\/(cancel|force-cancel|jobs)$/);
  if (rc) {
    const run = repo.runs.find((r) => r.id === Number(rc[1]));
    if (!run) return send(404, { message: 'Not Found' });
    if (rc[2] === 'jobs') return send(200, { jobs: [{ id: run.id * 10, name: 'run', status: run.status, conclusion: run.conclusion }] });
    if (run.status === 'completed') return send(409, { message: "Cannot cancel a workflow run that is completed." });
    run.status = 'completed';
    run.conclusion = 'cancelled';
    run.updated_at = iso();
    return send(202, {});
  }
  const jl = rest.match(/^\/actions\/jobs\/(\d+)\/logs$/);
  if (jl) {
    const run = repo.runs.find((r) => r.id * 10 === Number(jl[1]));
    if (!run) return send(404, { message: 'Not Found' });
    return send(200, logsFor({ ...run, repo: repo.fullName }));
  }

  // secrets
  if (rest === '/actions/secrets/public-key' && m === 'GET') {
    return send(200, { key_id: repo.keyId, key: sodium.to_base64(repo.pk, sodium.base64_variants.ORIGINAL) });
  }
  if (rest.startsWith('/actions/secrets')) {
    const name = rest.split('/')[3];
    if (!name && m === 'GET') {
      return send(200, { total_count: repo.secrets.size, secrets: [...repo.secrets.entries()].map(([n, v]) => ({ name: n, updated_at: v.updated })) });
    }
    if (name && m === 'PUT') {
      if (body.key_id !== repo.keyId) return send(422, { message: 'key_id mismatch' });
      try {
        const plain = sodium.crypto_box_seal_open(
          sodium.from_base64(body.encrypted_value, sodium.base64_variants.ORIGINAL), repo.pk, repo.sk);
        repo.secrets.set(name, { value: sodium.to_string(plain), updated: iso() });
        console.log(`[mock] secret ${name} decrypted OK -> ${JSON.stringify(sodium.to_string(plain))}`);
        return send(201, {});
      } catch {
        return send(422, { message: 'decrypt failed' });
      }
    }
    if (name && m === 'DELETE') {
      repo.secrets.delete(name);
      return send(204, undefined);
    }
  }

  return send(404, { message: 'Not Found' });
});

function repoJson(r) {
  const hasPy = r.files.has('main.py');
  const hasJs = r.files.has('index.js');
  return {
    full_name: r.fullName,
    language: hasPy ? 'Python' : hasJs ? 'JavaScript' : null,
    private: r.isPrivate,
    default_branch: r.defaultBranch,
    html_url: `https://github.com/${r.fullName}`,
  };
}

server.listen(PORT, '127.0.0.1', () => console.log(`[mock] GitHub API di http://127.0.0.1:${PORT}`));
