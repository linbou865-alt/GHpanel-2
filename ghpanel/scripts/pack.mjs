// Bungkus hasil build jadi folder siap upload: dist/
// Pakai: npm run pack   (build dulu di laptop / GitHub Actions, upload isi dist/ ke host)
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const standalone = path.join(root, '.next', 'standalone');
if (!fs.existsSync(path.join(standalone, 'server.js'))) {
  console.error('Belum ada build. Jalankan: npm run build');
  process.exit(1);
}
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(standalone, dist, { recursive: true });
fs.cpSync(path.join(root, '.next', 'static'), path.join(dist, '.next', 'static'), { recursive: true });
if (fs.existsSync(path.join(root, 'public'))) fs.cpSync(path.join(root, 'public'), path.join(dist, 'public'), { recursive: true });
fs.copyFileSync(path.join(root, 'scripts', 'start.js'), path.join(dist, 'start.js'));
fs.copyFileSync(path.join(root, '.env.example'), path.join(dist, '.env.example'));
fs.mkdirSync(path.join(dist, 'data'), { recursive: true });
fs.rmSync(path.join(dist, 'data', 'panel-db.json'), { force: true });
fs.rmSync(path.join(dist, '.env'), { force: true });
console.log('Siap: dist/  -> upload isinya, isi .env, start command: node start.js');
