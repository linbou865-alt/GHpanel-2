# Ghpanel Termux

Fork Termux yang membawa Ghpanel di dalamnya. Buka app, panel jalan lokal di `http://localhost:3000`.

## Tampilan

- **Layar utama = panel Ghpanel** (WebView, tanpa bar browser). `PanelActivity` menyalakan panel kalau belum jalan, menunggu siap, lalu memuatnya.
- **Terminal** lewat tombol melayang `>_` (bisa digeser). Tombol Back menyembunyikan app, panel tetap jalan.
- Pertama kali (belum disetup), app langsung membuka terminal untuk bootstrap, pasang alat, dan isi Client ID/Secret. Setelah itu app membuka panel.
- Terminal bertema mirip console Ghpanel: latar `#0a0a0a`, aksen hijau `#8fd39a`, UI hitam, kursor bar. Ditulis ke `~/.termux/colors.properties` dan `termux.properties` hanya kalau belum ada, jadi pengaturanmu tidak ditimpa.
- Login GitHub dan link `localhost` tetap di dalam app. Link lain dibuka di browser.

## Cara build (GitHub Actions)

1. Buat repo GitHub baru, upload seluruh isi folder ini, push ke `main`.
2. Tab **Actions** -> **Build Ghpanel APK** (jalan otomatis, atau **Run workflow**).
3. Unduh artifact `ghpanel-termux-arm64-v8a` (HP modern) atau `ghpanel-termux-universal`.
4. Pasang APK. Hapus dulu Termux resmi kalau ada (lihat catatan paket di bawah).

Workflow mem-build `ghpanel/` (`npm run pack`), zip hasilnya ke `app/src/main/assets/ghpanel/`, lalu build APK.

## Pemakaian di HP

Buka app. Sesi pertama otomatis:

1. Pasang bootstrap Termux (bawaan).
2. Pasang perintah `ghpanel` dan ekstrak panel ke `~/ghpanel`.
3. Tanya setup: pasang alat otomatis (`git nodejs python rust clang make golang`, butuh internet, rust dan golang besar), lalu isi GitHub Client ID dan Secret.
4. Jalankan panel dan buka browser ke `http://localhost:3000`.

Buat GitHub OAuth App dengan:
- Homepage URL: `http://localhost:3000`
- Callback URL: `http://localhost:3000/api/auth/github/callback`

Setelah itu, tiap buka sesi terminal, panel start sendiri kalau belum jalan.

| Perintah | Fungsi |
| :-- | :-- |
| `ghpanel setup` | pasang alat, isi Client ID/Secret |
| `ghpanel tools` | pasang ulang / tambah alat, mis. `GHPANEL_PACKAGES="git nodejs php" ghpanel tools` |
| `ghpanel start` / `stop` / `restart` | atur panel |
| `ghpanel status` | cek jalan atau mati |
| `ghpanel log` | lihat log |
| `ghpanel open` | buka layar panel app |
| `ghpanel agent setup` | isi alamat panel + token agent, unduh `agent.mjs`, jalankan |
| `ghpanel agent start` / `stop` / `restart` / `status` / `log` / `update` | atur agent |

Panel hanya mendengar di `127.0.0.1`. Untuk akses dari perangkat lain di Wi-Fi: `GHPANEL_HOST=0.0.0.0 ghpanel restart` (dan ubah `APP_URL` di `~/ghpanel/.env`).
Data panel ada di `~/ghpanel/data`, rahasia di `~/ghpanel/.env`. Update APK tidak menimpa keduanya.

## Agent ke panel hosting

Agent (`agent.mjs`) jalan di HP dan menyambung KELUAR ke panel hosting (mis. `https://ghpane.wisp.uno`), seperti di Pengaturan > Agent Komputer Sendiri.

1. Di panel hosting: buka server > Pengaturan > Agent Komputer Sendiri > **Tampilkan token**.
2. Di app: `ghpanel agent setup`, isi alamat panel dan token. Dia mengunduh `agent.mjs` dari panel itu, lalu menjalankannya.
3. Lanjut dari panel: **Start** di Console.

Folder agent: `~/ghpanel-agent` (`bot/` = kode bot, `agent.env` = rahasia bot seperti `TOKEN=...`, `agent.log`, `agent.conf` berisi alamat+token, mode 600).

- Agent nyala lagi otomatis saat app dibuka, kalau tidak dimatikan.
- Tombol **Matikan server** di panel membuat agent keluar normal. Agent lalu tetap mati sampai kamu `ghpanel agent start`. Crash biasa dicoba ulang; kalau gagal 5 kali cepat berturut-turut dia berhenti (biasanya token atau alamat salah).

## Yang diubah dari Termux asli

- Nama app jadi **Ghpanel** (`app/build.gradle`, `strings.xml`, `TermuxConstants.java`).
- `GhpanelInstaller.java` + hook di `TermuxActivity.java`.
- `PanelActivity.java` (layar utama WebView) dan `AndroidManifest.xml` (launcher pindah ke `PanelActivity`), `res/xml/network_security_config.xml`.
- Asset `app/src/main/assets/ghpanel/` (`ghpanel.sh`, `bashrc-snippet.sh`; `ghpanel-dist.zip` dan `version.txt` dibuat CI).
- Workflow `.github/workflows/build-ghpanel-apk.yml`. Workflow upstream yang tidak perlu dihapus.
- `ghpanel/` = source Ghpanel lengkap (versi terbaru, termasuk `mock/`, `workflow-templates/`, `docs/screenshots/`).

## Catatan penting

- **Package tetap `com.termux`.** Bootstrap Termux menanam path `/data/data/com.termux` di binary. Mengganti package butuh bootstrap buatan sendiri. Akibatnya app ini tidak bisa dipasang berdampingan dengan Termux resmi, dan tanda tangan beda berarti harus uninstall dulu.
- APK ditandatangani key debug (`testkey_untrusted.jks`), cukup untuk pakai pribadi. Untuk rilis, buat keystore sendiri.
- Termux butuh baterai tidak dibatasi supaya panel tidak dimatikan sistem. Buka notifikasi Termux dan aktifkan **Acquire wakelock**, atau matikan optimisasi baterai untuk app ini.
- Ikon launcher belum diganti. Font JetBrains Mono (font console Ghpanel) belum dibundel; terminal pakai monospace sistem. Taruh `font.ttf` di `~/.termux/` kalau mau.
- Tombol download di panel (mis. unduh file) belum ditangani WebView. Upload file sudah.
- Aplikasi memakai `networkSecurityConfig` yang mengizinkan http hanya ke `localhost` dan `127.0.0.1`.

## Repo gabungan

Satu repo berisi app Android (root) dan panel (`ghpanel/`). Dua workflow di `.github/workflows/`:

| Workflow | Fungsi | Hasil |
| :-- | :-- | :-- |
| `build-ghpanel-apk.yml` | build panel lalu APK Ghpanel | artifact `ghpanel-termux-arm64-v8a` / `-universal` |
| `build-dist.yml` | build panel untuk hosting (Wispbyte) | release `ghpanel-wispbyte.zip` dan `agent.mjs` |

`agent.mjs` di release terbaru dipakai sebagai alamat unduh agent di panel
(`https://github.com/<user>/<repo>/releases/latest/download/agent.mjs`).
Kerja di panel: masuk ke folder `ghpanel/`, lalu `npm ci` dan `npm run dev`.

