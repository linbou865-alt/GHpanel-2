import { gzipSync } from 'fflate';

/** Tulis arsip .tar.gz (format ustar) dari daftar file. Tanpa paket tambahan selain fflate. */

const enc = new TextEncoder();

function field(buf: Uint8Array, off: number, len: number, text: string): void {
  buf.set(enc.encode(text).subarray(0, len), off);
}

function octal(n: number, len: number): string {
  return Math.max(0, Math.floor(n)).toString(8).padStart(len - 1, '0') + '\0';
}

function splitName(name: string): { prefix: string; name: string } | null {
  if (enc.encode(name).length <= 100) return { prefix: '', name };
  for (let i = name.indexOf('/'); i !== -1; i = name.indexOf('/', i + 1)) {
    const prefix = name.slice(0, i);
    const rest = name.slice(i + 1);
    if (enc.encode(prefix).length <= 155 && enc.encode(rest).length <= 100 && rest) return { prefix, name: rest };
  }
  return null;
}

function header(path: string, size: number, mtime: number): Uint8Array {
  const parts = splitName(path);
  if (!parts) throw new Error(`Nama path terlalu panjang: ${path}`);
  const h = new Uint8Array(512);
  field(h, 0, 100, parts.name);
  field(h, 100, 8, octal(0o644, 8));
  field(h, 108, 8, octal(0, 8));
  field(h, 116, 8, octal(0, 8));
  field(h, 124, 12, octal(size, 12));
  field(h, 136, 12, octal(mtime, 12));
  h.fill(0x20, 148, 156); // checksum dihitung dengan spasi
  h[156] = 0x30; // '0' = file biasa
  field(h, 257, 6, 'ustar\0');
  field(h, 263, 2, '00');
  field(h, 345, 155, parts.prefix);
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += h[i];
  field(h, 148, 8, `${sum.toString(8).padStart(6, '0')}\0 `);
  return h;
}

export function makeTarGz(files: { path: string; data: Uint8Array }[]): Uint8Array {
  const now = Math.floor(Date.now() / 1000);
  let total = 1024;
  for (const f of files) total += 512 + Math.ceil(f.data.length / 512) * 512;
  const tar = new Uint8Array(total);
  let off = 0;
  for (const f of files) {
    tar.set(header(f.path, f.data.length, now), off);
    off += 512;
    tar.set(f.data, off);
    off += Math.ceil(f.data.length / 512) * 512;
  }
  return gzipSync(tar, { level: 6 });
}
