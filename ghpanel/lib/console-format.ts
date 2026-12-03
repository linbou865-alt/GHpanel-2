export type LineKind = 'normal' | 'error' | 'warning' | 'group' | 'command' | 'debug' | 'hidden';

export interface Segment {
  text: string;
  className?: string;
}

export interface ParsedLine {
  kind: LineKind;
  time: string | null;
  segments: Segment[];
}

const ANSI_RE = /\u001b\[[0-9;]*[A-Za-z]/g;
const TS_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d+)?Z\s?(.*)$/;
const TOKEN_RE =
  /(https?:\/\/[^\s)]+)|\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b|\b(ERROR|Error|Traceback|Exception|FATAL|CRITICAL)\b|\b(WARNING|WARN|Warning)\b|\b(INFO)\b|(\b\d{3}\b)(?=\s+(?:OK|Created|Not Found|Error|ms)\b)/g;

function toLocalTime(date: string, time: string): string {
  const d = new Date(`${date}T${time}Z`);
  if (Number.isNaN(d.getTime())) return time;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function tokenize(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(text)) !== null) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    const [full, url, verb, err, warn, info, code] = m;
    if (url) out.push({ text: full, className: 'text-sky-400 underline decoration-sky-400/30' });
    else if (verb) out.push({ text: full, className: 'text-cyan-400' });
    else if (err) out.push({ text: full, className: 'text-red-400' });
    else if (warn) out.push({ text: full, className: 'text-amber-400' });
    else if (info) out.push({ text: full, className: 'text-cyan-400' });
    else if (code) {
      const n = Number(code);
      out.push({
        text: full,
        className: n >= 500 ? 'text-red-400' : n >= 400 ? 'text-amber-400' : 'text-emerald-400',
      });
    } else out.push({ text: full });
    last = m.index + full.length;
    if (full.length === 0) TOKEN_RE.lastIndex++;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

export function parseLogLine(raw: string): ParsedLine {
  const clean = raw.replace(ANSI_RE, '');
  const ts = TS_RE.exec(clean);
  const time = ts ? toLocalTime(ts[1], ts[2]) : null;
  const body = ts ? ts[3] : clean;

  if (body.startsWith('##[endgroup]')) return { kind: 'hidden', time, segments: [] };
  if (body.startsWith('##[group]')) {
    return { kind: 'group', time, segments: [{ text: `▸ ${body.slice(9)}`, className: 'text-cyan-400' }] };
  }
  if (body.startsWith('##[error]')) {
    return { kind: 'error', time, segments: [{ text: body.slice(9), className: 'text-red-400' }] };
  }
  if (body.startsWith('##[warning]')) {
    return { kind: 'warning', time, segments: [{ text: body.slice(11), className: 'text-amber-400' }] };
  }
  if (body.startsWith('##[debug]')) {
    return { kind: 'debug', time, segments: [{ text: body.slice(9), className: 'text-text-tertiary' }] };
  }
  if (body.startsWith('[command]')) {
    return { kind: 'command', time, segments: [{ text: body, className: 'text-text-tertiary' }] };
  }
  return { kind: 'normal', time, segments: tokenize(body) };
}
