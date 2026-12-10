// Tests every configured connection from your machine and prints the result.
// Usage: npm run check   (reads .env like the server does)
import { integrations } from '../server.js';

const items = await integrations();
const pad = (s, n) => String(s).padEnd(n);
console.log('\n  Wingwise connection check\n');
for (const i of items) {
  const state = !i.configured ? 'not set up' : i.ok ? `OK (${i.ms} ms)` : 'ERROR';
  console.log(`  ${pad(i.label, 20)} ${pad(i.kind, 26)} ${pad(i.mode || '-', 9)} ${state}`);
  if (i.configured) console.log(`  ${' '.repeat(20)} ${i.ok ? i.detail || '' : i.error}${i.sample?.length ? `  e.g. ${i.sample.slice(0, 2).join(' | ')}` : ''}`);
  else if (i.needs?.length) console.log(`  ${' '.repeat(20)} needs: ${i.needs.join(', ')}`);
}
console.log('');
process.exit(0);
