<div align="center">

# ghpanel

**Panel multi-user di atas GitHub Actions.**
Masuk dengan GitHub, lalu repo dan Actions milikmu jadi server bot-mu.

![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Tailwind CSS](https://img.shields.io/badge/Tailwind-4-06B6D4?logo=tailwindcss&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)

[Fitur](#fitur) ·
[Tampilan](#tampilan) ·
[Mulai cepat](#mulai-cepat) ·
[Deploy](#deploy) ·
[Cara kerja](#cara-kerja) ·
[Batasan](#batasan)

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dashboard-dark.png">
  <img src="docs/screenshots/dashboard-light.png" alt="Daftar Server ghpanel" width="900">
</picture>

</div>

<br>

Panel bergaya **Ghpanel**. Panel jalan di hosting Node.js (mis. Wispbyte). Tiap user **masuk dengan akun GitHub-nya**,
lalu repo dan GitHub Actions milik user itu jadi **server-nya**. Panel bukan VPS: panel hanya mengatur repo dan workflow lewat API GitHub.

## Daftar isi

- [Fitur](#fitur)
- [Tampilan](#tampilan)
- [Mulai cepat](#mulai-cepat)
- [Buat GitHub OAuth App](#buat-github-oauth-app)
- [Deploy](#deploy)
- [Environment](#environment)
- [Cara pakai](#cara-pakai)
- [Cara kerja](#cara-kerja)
- [Jalankan bot di komputer sendiri](#jalankan-bot-di-komputer-sendiri)
- [Batasan](#batasan)
- [Tes tanpa token asli](#tes-tanpa-token-asli)
- [Struktur](#struktur)

## Fitur

| | Fitur | Keterangan |
| :-: | :-- | :-- |
| 🔐 | **Masuk dengan GitHub** | OAuth. Banyak user, tiap user hanya melihat server miliknya. |
| 🖥️ | **Daftar & Buat Server** | Repo baru + workflow + contoh bot, atau hubungkan repo yang ada. |
| ▶️ | **Console** | Start / Restart / Stop / Kill, log run (polling), uptime, riwayat run. |
| 🧾 | **Startup Command** | Perintah yang dijalankan saat Start. Disimpan sebagai secret `START_CMD`. Kosong = deteksi otomatis. |
| 📁 | **File Manager** | Edit (`Ctrl+S` = commit), file/folder baru, upload + drag & drop, import zip + tombol Extract (satu commit), hapus massal. |
| ⚙️ | **Pengaturan** | Ganti nama/repo/workflow/branch, kelola **Secrets** (mis. `TOKEN`), hapus dari panel. |
| 📊 | **Resource GitHub** | Akun, rate limit, scope, batas Actions. |
| 🛡️ | **Kelola User** (admin) | Lihat user, blokir, hapus. |
| 🌗 | **Tema** | Light / Dark / System, tampilan HP. |
| 💻 | **Komputer sendiri** | Jalankan bot di PC lewat runner self-hosted atau agent (stdin asli, tanpa batas 6 jam). |

> [!NOTE]
> `.github`, `.github/workflows`, dan `vps.yml` dikunci di File Manager (tidak bisa dihapus, dan zip tidak menimpa isi `.github/`).

## Tampilan

Gambar mengikuti tema GitHub-mu (light atau dark). Tema yang sama tersedia di panel.

<table>
  <tr>
    <td width="50%" align="center"><b>Masuk</b></td>
    <td width="50%" align="center"><b>Resource GitHub</b></td>
  </tr>
  <tr>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/login-dark.png">
        <img src="docs/screenshots/login-light.png" alt="Halaman masuk">
      </picture>
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/host-dark.png">
        <img src="docs/screenshots/host-light.png" alt="Resource GitHub">
      </picture>
    </td>
  </tr>
</table>

### Console

Start / Restart / Stop / Kill, log run, uptime, dan riwayat run.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/console-dark.png">
  <img src="docs/screenshots/console-light.png" alt="Console server" width="900">
</picture>

### File Manager

Edit, upload, import zip + Extract, hapus massal. File penting dikunci.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/files-dark.png">
  <img src="docs/screenshots/files-light.png" alt="File Manager" width="900">
</picture>

### Pengaturan

Ganti nama/repo/workflow/branch, Startup Command, dan Secrets.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-dark.png">
  <img src="docs/screenshots/settings-light.png" alt="Pengaturan server" width="900">
</picture>

### Kelola User

Khusus admin: lihat user, blokir, hapus.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/admin-dark.png">
  <img src="docs/screenshots/admin-light.png" alt="Kelola User" width="900">
</picture>

## Mulai cepat

Jalankan di komputer sendiri, tanpa hosting. Butuh **Node.js 20+** ([unduh](https://nodejs.org)).

| Sistem | Cara |
| :-- | :-- |
| Windows | klik dua kali `run-local.bat` |
| macOS / Linux | `./run-local.sh` |
| Semua | `npm run local` |

Skrip otomatis: buat `.env`, isi `SESSION_SECRET`, tanya **Client ID** dan **Client Secret**, `npm install`, build, lalu jalan di **http://localhost:3000**.

OAuth App untuk lokal:

| Kolom | Isi |
| :-- | :-- |
| Homepage URL | `http://localhost:3000` |
| Callback URL | `http://localhost:3000/api/auth/github/callback` |

<details>
<summary><b>Opsi skrip</b></summary>

<br>

| Opsi | Fungsi |
| :-- | :-- |
| `--port 4000` | Ganti port |
| `--rebuild` | Build ulang setelah kode berubah |
| `--reinstall` | Pasang ulang paket |
| `--dev` | Mode dev |

Data (login user) tersimpan di folder `data/`. Panel hanya bisa dibuka dari komputer itu (`127.0.0.1`).
Pesan `next start ... standalone` saat start aman diabaikan.

</details>

## Buat GitHub OAuth App

Sekali saja, oleh pemilik panel.

**GitHub > Settings > Developer settings > OAuth Apps > New OAuth App**

| Kolom | Isi |
| :-- | :-- |
| Homepage URL | `https://alamat-panel-kamu` |
| Authorization callback URL | `https://alamat-panel-kamu/api/auth/github/callback` |

Setelah dibuat: salin **Client ID**, klik **Generate a new client secret**, salin juga.

> [!IMPORTANT]
> Pakai `https://` yang sama persis dengan `APP_URL`.

## Deploy

### Wispbyte (atau hosting Node.js lain)

Build dilakukan di laptop / GitHub Actions, **bukan di host** (build Next.js berat untuk RAM kecil).

```bash
npm install
npm run pack        # hasil: folder dist/
```

1. Upload **isi folder `dist/`** ke server Wispbyte.
2. Buat file `.env` di sana (contoh: `.env.example`) atau isi lewat panel environment Wispbyte:

   ```env
   GITHUB_CLIENT_ID=...
   GITHUB_CLIENT_SECRET=...
   APP_URL=https://alamat-panel-kamu
   SESSION_SECRET=teks-acak-panjang-min-16
   ```

3. Start command: `node start.js` (versi Node 20+). Panel membaca port dari env `PORT`.
4. Buka `APP_URL`, klik **Masuk dengan GitHub**. Akun pertama yang masuk jadi **admin**
   (atau isi `ADMIN_LOGINS=loginmu` supaya pasti).

> [!TIP]
> Data (daftar user + server) ada di `data/panel-db.json`. Pastikan folder `data/` persisten di host,
> kalau tidak user harus login ulang tiap redeploy.

### Docker

```bash
docker build -t ghpanel .
docker run -p 3000:3000 --env-file .env -v ghpanel_data:/app/data ghpanel
```

## Environment

| Variabel | Wajib | Keterangan |
| :-- | :-: | :-- |
| `GITHUB_CLIENT_ID` | ya | Dari OAuth App. |
| `GITHUB_CLIENT_SECRET` | ya | Dari OAuth App. Rahasia, hanya di server. |
| `APP_URL` | disarankan | Alamat publik panel. Kalau kosong ditebak dari header host (kurang andal di balik proxy). |
| `SESSION_SECRET` | ya | Min 16 karakter. Tanda tangan sesi + kunci enkripsi token user. |
| `ADMIN_LOGINS` | | Login GitHub admin, pisah koma. Kosong = user pertama jadi admin. |
| `ALLOWED_LOGINS` | | Batasi siapa yang boleh masuk. Kosong = semua akun GitHub. |
| `PANEL_DATA_DIR` | | Folder `panel-db.json`. Default `./data`. |
| `PORT` | | Default `3000`. |
| `NEXT_PUBLIC_PANEL_NAME` | | Nama di sidebar. Isi sebelum `npm run pack`. |
| `GITHUB_API_URL` / `GITHUB_WEB_URL` | | Hanya untuk tes dengan mock. |

## Cara pakai

1. Klik **Masuk dengan GitHub**, setujui izin `repo` + `workflow`.
2. **Buat Server** (repo baru di akunmu) atau hubungkan repo yang sudah ada.
3. Buka **Pengaturan**, simpan secret `TOKEN` (token bot kamu), lalu **Start** di Console.

## Cara kerja

| Tombol | Yang terjadi di GitHub |
| :-- | :-- |
| Start | `workflow_dispatch` pada workflow server |
| Stop | Cancel run yang aktif |
| Kill | Force-cancel run yang aktif |
| Restart | Cancel run aktif lalu dispatch baru |
| Console | Baca log job run terakhir (poll tiap 5 detik saat jalan) |
| File Manager | Contents API, tiap simpan / hapus = 1 commit di branch server |
| Secrets | Dienkripsi (sealed box) lalu dikirim ke API secrets repo |

Workflow bawaan nyala ulang tiap 6 jam lewat cron, jadi bot hidup terus selama kuota ada.
Exit code 124 (kena `timeout`) dianggap normal. Bot yang crash tercatat sebagai run gagal dan status **Error**.

### Log langsung di Console

Workflow template menyalin output bot ke branch `ghpanel-logs` (satu commit, ditimpa tiap 8 detik).
Panel membaca file `console.log` di branch itu selama bot jalan. Setelah job selesai, panel pakai log penuh dari GitHub.
Secret `TOKEN` disensor (`***`) sebelum dikirim.

> [!WARNING]
> Repo public: isi branch `ghpanel-logs` bisa dibaca siapa saja. Jangan cetak data rahasia.

Template lengkap ada di `workflow-templates/` (`vps-python.yml`, `vps-nodejs.yml`) untuk server lama.

## Jalankan bot di komputer sendiri

Ada dua cara. Panel tetap di hosting (Wispbyte), yang pindah ke komputermu adalah **bot-nya**.

| | Runner self-hosted | Agent |
| :-- | :-- | :-- |
| Lewat GitHub Actions | ya | tidak |
| Batas 6 jam | tidak ada | tidak ada |
| stdin asli | tidak | **ya** |
| Log | via GitHub | langsung |
| Pasang | perintah dari Pengaturan | `agent.mjs` (satu file, tanpa paket) |

<details>
<summary><b>Runner self-hosted</b> (job Actions jalan di komputermu)</summary>

<br>

1. Panel > server > **Pengaturan > Jalankan di Komputer Sendiri**.
2. **Pasang runner baru**: pilih OS, salin perintah, jalankan di komputer (PowerShell di Windows). Biarkan `run` tetap jalan.
3. **Pakai komputer sendiri**: mengganti workflow ke `runs-on: self-hosted`. **Kembali ke GitHub** untuk balik.
4. Klik Start. Komputer mati = bot berhenti.

Windows butuh Git for Windows. Pakai repo private. Workflow manual ada di `workflow-templates/*-local.yml`.

</details>

<details>
<summary><b>Agent</b> (ada stdin, tanpa Actions)</summary>

<br>

Bot jalan di **komputermu** lewat agent kecil (`public/agent.mjs`, satu file, tanpa paket).
Agent **sambung keluar** ke panel, jadi tidak perlu buka port atau IP publik.
Beda dengan runner self-hosted: ini tidak lewat GitHub Actions, jadi **stdin asli**, log langsung, tanpa batas 6 jam.

#### Unduh agent

Workflow `build.yml` menaruh `agent.mjs` di **Release** (bersama zip panel) dan menanam alamat
`releases/latest/download/agent.mjs` ke panel lewat `NEXT_PUBLIC_AGENT_URL`. Jadi perintah unduh di Pengaturan
mengambil dari Release. Repo harus **public** supaya bisa diunduh tanpa login.
Tanpa variabel ini panel memakai `https://alamat-panel/agent.mjs`.

Build manual:

```bash
NEXT_PUBLIC_AGENT_URL=https://github.com/owner/repo/releases/latest/download/agent.mjs npm run pack
```

#### Pakai

1. Buat server, pilih **Jalankan di: Komputer Sendiri** (atau buka server lama > Pengaturan > **Agent Komputer Sendiri** > Pakai komputer sendiri).
2. Di komputer: pasang Node.js 18+ dan Git. Di folder kosong jalankan dua perintah dari Pengaturan (unduh agent, lalu `node agent.mjs --panel ... --token ...`). Biarkan terminal terbuka.
3. Status berubah **Online**. Buka Console, klik **Start**, ketik input di kotak bawah lalu Enter.
4. Rahasia bot (mis. `TOKEN`) taruh di file `agent.env` di folder agent (`KEY=VALUE`). Untuk repo private tambahkan `GH_TOKEN=...`.

#### Cara kerja agent

| Hal | Penjelasan |
| :-- | :-- |
| Perintah | Panel menaruh perintah di antrean. Agent menahan request `POST /api/agent/poll` (long-poll 20 detik), jadi Start / Stop / stdin sampai hampir seketika. |
| Log | Agent kirim baris log tiap 0,25 detik ke `/api/agent/log`. Panel menyimpan 2000 baris terakhir di memori (hilang kalau panel restart). |
| Start | `git clone/pull` repo ke `./bot`, `npm install` / `pip install -r requirements.txt` (pakai `.venv`) bila perlu, lalu Startup Command (kosong = deteksi otomatis). |
| Stop / Kill | SIGTERM (10 detik, lalu SIGKILL) / SIGKILL ke seluruh proses anak. Windows: `taskkill /T /F`. |
| Token | `<idServer>.<acak>`, disimpan terenkripsi di `panel-db.json` (kunci dari `SESSION_SECRET`). Bisa dibuat ulang di Pengaturan. |

Opsi agent: `--dir ./bot`, `--env ./agent.env`, `--gh-token <t>`, `--no-sync` (pakai isi folder apa adanya, tanpa git).

#### Keamanan

> [!CAUTION]
> Token agent = izin menjalankan perintah di komputermu (lewat Startup Command). Jangan dibagikan.

- Siapa pun yang menguasai panel (akun GitHub pemilik server, hosting, atau `SESSION_SECRET`) bisa menyuruh agent menjalankan perintah. Pakai panel di `https://` dan batasi login dengan `ALLOWED_LOGINS`.
- Jalankan agent sebagai user biasa, bukan root / Administrator.
- Agent tidak otomatis nyala ulang bot yang crash. Komputer mati atau terminal ditutup = bot berhenti.

</details>

## Batasan

Jujur apa adanya:

- Satu job maksimal 6 jam. Ada jeda kecil tiap restart.
- Mode GitHub Actions: tidak ada IP tetap, tidak ada port publik, tidak ada stdin. Cocok buat bot Discord / Telegram, bukan web server. Untuk stdin pakai **mode Komputer Sendiri (agent)**.
- Log live bergantung GitHub. Kalau log job yang sedang jalan belum tersedia, console menampilkan catatan dan terisi setelah GitHub mengirim log.
- Repo **public**: log run bisa dilihat siapa saja. Jangan print token. Repo **private**: memakai kuota menit akun.
- Rate limit API 5.000 request per jam. Console aktif memakai sekitar 36 request per menit, dashboard lebih sedikit.
- Hapus folder = hapus tiap file satu per satu (maks 50 file). GitHub tidak punya folder kosong, jadi folder baru dibuat dengan file `.gitkeep`.
- Akses panel dibuka ke semua akun GitHub kecuali kamu isi `ALLOWED_LOGINS`.

> [!WARNING]
> Menjalankan server 24/7 lewat Actions bisa melanggar ketentuan GitHub. Pakai secukupnya.

> [!WARNING]
> Scope OAuth `repo` GitHub itu lebar (akses semua repo user, bukan satu repo). Token tiap user disimpan terenkripsi
> (AES-256-GCM) di `panel-db.json`, tapi siapa yang punya akses server panel + `SESSION_SECRET` bisa membukanya.
> Jaga server dan jangan bagikan `SESSION_SECRET`. Ganti `SESSION_SECRET` = semua user harus login ulang dan token lama tidak terbaca.

## Tes tanpa token asli

`mock/github-mock.mjs` meniru API GitHub plus OAuth (dua user: `han`, `ina`):

```bash
node mock/github-mock.mjs        # port 4010
GITHUB_API_URL=http://127.0.0.1:4010 GITHUB_WEB_URL=http://127.0.0.1:4010 \
  GITHUB_CLIENT_ID=cid GITHUB_CLIENT_SECRET=sec SESSION_SECRET=isi-acak-panjang-16 \
  APP_URL=http://localhost:3000 npm run dev
curl 'http://127.0.0.1:4010/__as?u=ina'   # ganti user yang "login" berikutnya
```

Panel sudah dites penuh lewat mock ini (semua route, OAuth, isolasi antar user, blokir, token dicabut,
enkripsi secret dicek balik pakai libsodium). Belum dites langsung ke `api.github.com`, jadi coba satu repo kecil dulu.

## Struktur

```text
app/
  (panel)/            dashboard, host, server/[id] (console, files, settings)
  (panel)/admin       kelola user (admin)
  api/                auth (GitHub OAuth), admin, servers, power, console, files, secrets, host
  login/
components/           panel-shell, dashboard, server-console, server-files, server-settings, ...
lib/                  github.ts (API), auth.ts, db.ts, templates.ts, console-format.ts, ...
mock/                 mock GitHub API untuk tes
docs/screenshots/     gambar untuk README
public/agent.mjs      agent komputer sendiri
workflow-templates/   template workflow GitHub Actions
```

## Tampilan (UI kit)

Gaya UI diambil dari app desktop: font SF Pro (`public/fonts/SF-Pro.woff2`), token warna terang/gelap,
aksen pistachio, panel kaca, dan animasi halus. Semua token ada di `app/globals.css`; komponen dasar
(Button, ToggleSwitch, SegmentedControl, TextInput, Panel, Badge, Dialog) ada di `components/ui.tsx`.

## Grafik resource (mode Komputer Sendiri / HP)

Kalau server jalan lewat agent, di bawah console tampil grafik CPU, Memory, dan Network. Agent
mengukur seluruh komputer atau HP (bukan hanya proses bot) dan mengirimnya tiap 3 detik.
Di Linux/Android data dibaca dari `/proc`, di Windows dan macOS dari `netstat`. Angka yang tidak bisa
dibaca perangkat (mis. jaringan di Android yang membatasi `/proc`) tampil "—". Matikan dengan `--no-stats`.

### File lokal (tanpa GitHub)

Di mode Komputer Sendiri, kotak Agent punya pilihan **Tempat simpan file**. Pilih **Komputer / Termux (lokal)**
kalau tidak mau file dibuat di GitHub. File Manager lalu membaca dan menulis folder `bot` di komputer atau HP
lewat agent (perlu agent v1.3.0 atau lebih baru, dan harus online). Saat Start, agent tidak `git clone/pull`,
tapi memakai file yang ada di folder `bot`. Token dan rahasia bot tetap di komputermu.
