// Fills this copy's keys.txt from an earlier Wingwise folder on the same computer, so a new
// version starts already connected. Nothing leaves the computer and no key is ever printed.
// Keys already filled in here are never changed.
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync, copyFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const NAMES = ['DUFFEL_TOKEN', 'SABRE_CLIENT_ID', 'SABRE_CLIENT_SECRET', 'SABRE_PCC', 'SABRE_AUTH_MODE', 'VISA_USER_ID', 'VISA_PASSWORD', 'VISA_CERT_PATH', 'VISA_KEY_PATH', 'VISA_CA_PATH', 'VISA_PFX_PATH', 'VISA_PFX_PASSPHRASE', 'MC_CONSUMER_KEY', 'MC_SIGNING_KEY_PATH', 'SEATS_AERO_API_KEY', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY'];
const DEFAULTS = new Set(['SABRE_AUTH_MODE', 'VISA_CERT_PATH', 'VISA_KEY_PATH', 'MC_SIGNING_KEY_PATH']);
const LINE = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/;

export function readKeys(text) {
  const out = {};
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = LINE.exec(line);
    const v = m && m[2].replace(/^["']|["']$/g, '').trim();
    if (v && NAMES.includes(m[1].toUpperCase())) out[m[1].toUpperCase()] ??= v;
  }
  return out;
}

const dirs = (d) => { try { return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name)); } catch { return []; } };
const named = (d) => /wingwise/i.test(path.basename(d));
const isWingwise = (d) => existsSync(path.join(d, 'keys.txt')) && existsSync(path.join(d, 'server.js')) && existsSync(path.join(d, 'keys.example.txt'));

// Only looks inside folders with "wingwise" in the name, three levels deep at most.
export function earlierCopies(root, bases) {
  const found = new Set();
  const visit = (d, depth) => {
    if (path.resolve(d) !== path.resolve(root) && isWingwise(d)) found.add(path.resolve(d));
    if (depth > 0) for (const s of dirs(d)) if (named(s)) visit(s, depth - 1);
  };
  for (const b of bases) visit(b, 3);
  return [...found].sort((a, b) => statSync(path.join(b, 'keys.txt')).mtimeMs - statSync(path.join(a, 'keys.txt')).mtimeMs);
}

export function bringKeys(root, bases) {
  const file = path.join(root, 'keys.txt');
  const source = existsSync(file) ? file : path.join(root, 'keys.example.txt');
  let text = readFileSync(source, 'utf8').replace(/^\uFEFF/, '');
  const mine = readKeys(text);
  // A group moves as a whole, so an ID is never paired with another copy's secret.
  const groups = new Map();
  for (const n of NAMES) { const g = n.startsWith('GEMINI') || n.startsWith('ANTHROPIC') || n.startsWith('OPENAI') ? n : n.split('_')[0]; groups.set(g, [...(groups.get(g) || []), n]); }
  const real = (keys, names) => names.some((n) => keys[n] && !DEFAULTS.has(n) && n !== 'SABRE_PCC');
  const brought = {}; const from = new Set();
  for (const dir of earlierCopies(root, bases)) {
    let old; try { old = readKeys(readFileSync(path.join(dir, 'keys.txt'), 'utf8')); } catch { continue; }
    for (const [g, names] of groups) {
      if (real(mine, names) || !real(old, names)) continue;
      for (const n of names) if (old[n]) {
        mine[n] = old[n];
        if (n.endsWith('_PATH')) {
          const src = path.resolve(dir, old[n]); const dest = path.join(root, 'keys', path.basename(src));
          if (!existsSync(src)) continue;
          mkdirSync(path.dirname(dest), { recursive: true });
          if (!existsSync(dest)) copyFileSync(src, dest);
          mine[n] = `keys/${path.basename(src)}`;
        }
        brought[n] = mine[n];
      }
      from.add(dir);
    }
  }
  if (Object.keys(brought).length) {
    const left = { ...brought };
    text = text.split(/\r?\n/).map((l) => {
      const k = !l.trim().startsWith('#') && LINE.exec(l)?.[1].toUpperCase();
      if (!k || !(k in left)) return l;
      const v = left[k]; delete left[k]; return `${k}=${v}`;
    }).join('\r\n');
    const extra = Object.entries(left).map(([k, v]) => `${k}=${v}`).join('\r\n');
    writeFileSync(file, extra ? `${text.trimEnd()}\r\n${extra}\r\n` : text, { mode: 0o600 });
  }
  return { ready: ['DUFFEL_TOKEN', 'SABRE_CLIENT_ID', 'SEATS_AERO_API_KEY'].filter((n) => mine[n]), brought: Object.keys(brought), from: [...from] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const up = [path.dirname(root), path.dirname(path.dirname(root)), path.dirname(path.dirname(path.dirname(root)))];
  const drives = process.platform === 'win32' ? ['C:\\', 'D:\\', 'E:\\', 'F:\\', 'G:\\'] : [];
  const home = process.env.USERPROFILE || process.env.HOME;
  const homes = home ? ['Downloads', 'Desktop', 'Documents'].map((d) => path.join(home, d)) : [];
  try {
    const r = bringKeys(root, [...up, ...drives, ...homes]);
    if (r.brought.length) {
      console.log('\n   Your keys were copied from your earlier Wingwise folder:');
      for (const d of r.from) console.log(`     ${d}`);
      const label = { DUFFEL_TOKEN: 'Duffel', SABRE_CLIENT_ID: 'Sabre', SEATS_AERO_API_KEY: 'Seats.aero', VISA_USER_ID: 'Visa', MC_CONSUMER_KEY: 'Mastercard', ANTHROPIC_API_KEY: 'Claude', OPENAI_API_KEY: 'ChatGPT', GEMINI_API_KEY: 'Gemini' };
      console.log(`   Found: ${r.brought.map((k) => label[k]).filter(Boolean).join(', ')}\n`);
    }
    process.exitCode = r.ready.length || existsSync(path.join(root, 'keys.txt')) ? 0 : 2;
  } catch (e) { console.log(`   Could not look for earlier keys: ${e.message}`); process.exitCode = existsSync(path.join(root, 'keys.txt')) ? 0 : 2; }
}
