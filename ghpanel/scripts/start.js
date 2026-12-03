// Pintu masuk untuk hosting Node.js (Wispbyte dll). Jalankan: node start.js
const fs = require('node:fs');
const path = require('node:path');

// Muat .env sederhana (tidak menimpa variabel yang sudah ada dari panel hosting).
try {
  const raw = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
} catch {
  // tidak ada .env, pakai environment hosting
}

process.env.NODE_ENV = 'production';
process.env.HOSTNAME = process.env.HOSTNAME && process.env.HOSTNAME !== '' ? process.env.HOSTNAME : '0.0.0.0';
if (!process.env.PANEL_DATA_DIR) process.env.PANEL_DATA_DIR = path.join(__dirname, 'data');
process.chdir(__dirname);
require('./server.js');
