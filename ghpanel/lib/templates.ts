export type TemplateRuntime = 'python' | 'nodejs' | 'rust';

export interface TemplateFile {
  path: string;
  content: string;
}

/**
 * Langkah jalan bot. Output bot disalin ke file log, lalu tiap 8 detik di-push
 * ke branch `ghpanel-logs` (satu commit, ditimpa) supaya panel bisa menampilkan log langsung.
 * Nilai secret TOKEN disensor sebelum di-push.
 */
function runStep(detect: string, notFound: string, extraEnv: string): string {
  return `      - name: Jalanin bot
        run: |
          LOG="$RUNNER_TEMP/console.log"
          : > "$LOG"
          cmd="$START_CMD"
${detect}
          if [ -z "$cmd" ]; then
            echo "${notFound}"
            exit 1
          fi
          echo "Menjalankan: $cmd" | tee -a "$LOG"

          mask() {
            awk -v t="$TOKEN" 'BEGIN{n=length(t)} { if(n>0){ while((i=index($0,t))>0) $0=substr($0,1,i-1) "***" substr($0,i+n) } print }'
          }
          push_logs() {
            (
              d=$(mktemp -d) && cd "$d" || exit 0
              { echo "# run=$GITHUB_RUN_ID"; tail -c 200000 "$LOG" | mask; } > console.log
              cmp -s console.log "$RUNNER_TEMP/last.log" && exit 0
              cp console.log "$RUNNER_TEMP/last.log"
              git init -q -b ghpanel-logs
              git config user.name ghpanel
              git config user.email ghpanel@users.noreply.github.com
              git add console.log
              git commit -q -m "console log"
              git push -q -f "https://x-access-token:$PANEL_LOG_TOKEN@github.com/$GITHUB_REPOSITORY.git" HEAD:refs/heads/ghpanel-logs
            ) >/dev/null 2>&1 || true
          }

          ( while true; do sleep 8; push_logs; done ) &
          pusher=$!
          timeout 345m env -u PANEL_LOG_TOKEN bash -c "$cmd" 2>&1 | tee -a "$LOG"
          code=\${PIPESTATUS[0]}
          kill "$pusher" 2>/dev/null || true
          push_logs
          # 124 = kena batas waktu (normal, dinyalakan lagi oleh langkah di bawah)
          if [ "$code" -ne 0 ] && [ "$code" -ne 124 ]; then exit "$code"; fi
        env:
          TOKEN: \${{ secrets.TOKEN }}
          START_CMD: \${{ secrets.START_CMD }}
          PANEL_LOG_TOKEN: \${{ github.token }}
${extraEnv}`;
}

const DETECT_PY = `          if [ -z "$cmd" ]; then
            for f in main.py bot.py app.py index.py run.py; do
              if [ -f "$f" ]; then cmd="python $f"; break; fi
            done
          fi`;

const DETECT_NODE = `          if [ -z "$cmd" ]; then
            if [ -f package.json ] && grep -q '"start"' package.json; then
              cmd="npm start"
            else
              for f in index.js main.js bot.js app.js; do
                if [ -f "$f" ]; then cmd="node $f"; break; fi
              done
            fi
          fi`;

const DETECT_RUST = `          if [ -z "$cmd" ]; then
            if [ -f Cargo.toml ]; then
              cmd="cargo run --release"
            fi
          fi`;

const RUN_STEP_PY = runStep(
  DETECT_PY,
  'File bot tidak ketemu (main.py, bot.py, app.py, index.py, run.py). Upload file bot atau isi Startup Command.',
  '          PYTHONUNBUFFERED: "1"\n'
);

const RUN_STEP_NODE = runStep(
  DETECT_NODE,
  'File bot tidak ketemu (index.js, main.js, bot.js, app.js, atau script start di package.json). Upload file bot atau isi Startup Command.',
  ''
);

const RUN_STEP_RUST = runStep(
  DETECT_RUST,
  'Cargo.toml tidak ketemu. Upload project Rust atau isi Startup Command.',
  '          CARGO_TERM_COLOR: never\n'
);

const RESTART_STEP = `
      - name: Nyalakan ulang otomatis
        if: always() && !cancelled()
        env:
          GH_TOKEN: \${{ github.token }}
        run: |
          ran=$(( $(date +%s) - START ))
          if [ "$ran" -lt 120 ]; then
            echo "Bot mati kurang dari 2 menit. Tidak dinyalakan ulang, cek log dulu."
            exit 0
          fi
          sleep 10
          gh workflow run vps.yml --ref "\${{ github.ref_name }}"
`;

const WORKFLOW_HEAD = `name: vps

on:
  workflow_dispatch:
  schedule:
    - cron: "0 */6 * * *"

concurrency:
  group: vps
  cancel-in-progress: false

permissions:
  contents: write
  actions: write

jobs:
  run:
    runs-on: ubuntu-latest
    timeout-minutes: 350
    steps:
      - uses: actions/checkout@v4

      - name: Catat waktu mulai
        run: echo "START=$(date +%s)" >> "$GITHUB_ENV"

`;

const PYTHON_FILES: TemplateFile[] = [
  {
    path: '.github/workflows/vps.yml',
    content:
      WORKFLOW_HEAD +
      `      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"

      - name: Pasang requirements
        run: |
          if [ -f requirements.txt ]; then
            pip install -r requirements.txt
          else
            echo "Tidak ada requirements.txt, dilewati."
          fi

` +
      RUN_STEP_PY +
      RESTART_STEP,
  },
  {
    path: 'main.py',
    content: `# Ganti isi file ini dengan bot kamu.
# Contoh: bot Discord paling kecil. Token dibaca dari secret TOKEN.
import os
import discord

intents = discord.Intents.default()
client = discord.Client(intents=intents)


@client.event
async def on_ready():
    print(f"Login sebagai {client.user}", flush=True)


client.run(os.environ["TOKEN"])
`,
  },
  { path: 'requirements.txt', content: 'discord.py>=2.4\n' },
  { path: '.gitignore', content: '__pycache__/\n*.pyc\n.venv/\n.env\n' },
];

const NODE_FILES: TemplateFile[] = [
  {
    path: '.github/workflows/vps.yml',
    content:
      WORKFLOW_HEAD +
      `      - uses: actions/setup-node@v4
        with:
          node-version: 20

      - name: Pasang paket
        run: |
          if [ -f package.json ]; then
            npm install
          else
            echo "Tidak ada package.json, dilewati."
          fi

` +
      RUN_STEP_NODE +
      RESTART_STEP,
  },
  {
    path: 'index.js',
    content: `// Ganti isi file ini dengan bot kamu.
// Contoh: bot Discord paling kecil. Token dibaca dari secret TOKEN.
const { Client, GatewayIntentBits } = require("discord.js");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once("ready", () => {
  console.log(\`Login sebagai \${client.user.tag}\`);
});

client.login(process.env.TOKEN);
`,
  },
  {
    path: 'package.json',
    content: `{
  "name": "bot",
  "version": "1.0.0",
  "main": "index.js",
  "scripts": {
    "start": "node index.js"
  },
  "dependencies": {
    "discord.js": "^14.16.0"
  }
}
`,
  },
  { path: '.gitignore', content: 'node_modules/\n.env\n' },
];

const RUST_FILES: TemplateFile[] = [
  {
    path: '.github/workflows/vps.yml',
    content:
      WORKFLOW_HEAD +
      `      - uses: actions/cache@v4
        with:
          path: |
            ~/.cargo/registry
            ~/.cargo/git
            target
          key: cargo-\${{ runner.os }}-\${{ hashFiles('**/Cargo.lock', '**/Cargo.toml') }}
          restore-keys: cargo-\${{ runner.os }}-

      - name: Pasang Rust stable
        run: rustup toolchain install stable --profile minimal --no-self-update && rustup default stable

` +
      RUN_STEP_RUST +
      RESTART_STEP,
  },
  {
    path: 'src/main.rs',
    content: `// Ganti isi file ini dengan bot kamu.
// Contoh paling kecil: baca secret TOKEN lalu cetak tiap 30 detik.
use std::{env, thread, time::Duration};

fn main() {
    let token = env::var("TOKEN").unwrap_or_default();
    println!("Server Rust jalan. TOKEN {}", if token.is_empty() { "kosong" } else { "terisi" });
    loop {
        println!("masih hidup");
        thread::sleep(Duration::from_secs(30));
    }
}
`,
  },
  {
    path: 'Cargo.toml',
    content: `[package]
name = "bot"
version = "0.1.0"
edition = "2021"

[dependencies]
`,
  },
  { path: '.gitignore', content: 'target/\n.env\n' },
];

export function templateFiles(runtime: TemplateRuntime): TemplateFile[] {
  if (runtime === 'rust') return RUST_FILES;
  return runtime === 'python' ? PYTHON_FILES : NODE_FILES;
}

// ---------- workflow untuk komputer sendiri (self-hosted runner) ----------

export type RunTarget = 'github' | 'local';

/**
 * Isi file workflow. `local` = job jalan di komputer sendiri (runner self-hosted):
 * tanpa batas 6 jam, shell bash (Git Bash di Windows), dan nyalakan ulang pakai curl (tanpa gh).
 */
export function workflowYaml(runtime: TemplateRuntime, target: RunTarget = 'github', fileName = 'vps.yml'): string {
  const base = templateFiles(runtime).find((f) => f.path === '.github/workflows/vps.yml')?.content ?? '';
  let out = base;
  if (target === 'local') {
    const curl =
      'curl -fsS -X POST -H "Authorization: Bearer $GH_TOKEN" -H "Accept: application/vnd.github+json" ' +
      '"https://api.github.com/repos/$GITHUB_REPOSITORY/actions/workflows/vps.yml/dispatches" ' +
      `-d '{"ref":"'"$GITHUB_REF_NAME"'"}'`;
    out = out
      .replace('runs-on: ubuntu-latest', () => 'runs-on: self-hosted')
      .replace('timeout-minutes: 350', () => 'timeout-minutes: 7200')
      .replace('\njobs:\n', () => '\ndefaults:\n  run:\n    shell: bash\n\njobs:\n')
      .replace('timeout 345m', () => 'timeout 7000m')
      .replace(/gh workflow run vps\.yml --ref "\$\{\{ github\.ref_name \}\}"/, () => curl);
  }
  if (fileName !== 'vps.yml') out = out.split('vps.yml').join(fileName);
  return out;
}
