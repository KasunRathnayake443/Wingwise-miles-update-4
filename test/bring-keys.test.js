import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, utimesSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bringKeys, readKeys } from '../scripts/bring-keys.js';

const make = (dir, keys) => {
  mkdirSync(path.join(dir, 'keys'), { recursive: true });
  writeFileSync(path.join(dir, 'server.js'), '');
  copyFileSync(new URL('../keys.example.txt', import.meta.url), path.join(dir, 'keys.example.txt'));
  if (keys) writeFileSync(path.join(dir, 'keys.txt'), keys);
  return dir;
};

test('a new copy picks up keys from the newest earlier folders, in whole groups', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'ww-'));
  const a = make(path.join(base, 'wingwise', 'Wingwise 3', 'Wingwise'), 'DUFFEL_TOKEN=old\r\nSABRE_CLIENT_ID=id3\r\nSABRE_CLIENT_SECRET=s3\r\nVISA_USER_ID=v\r\nVISA_CERT_PATH=keys/c.pem');
  writeFileSync(path.join(a, 'keys', 'c.pem'), 'cert');
  utimesSync(path.join(a, 'keys.txt'), 1000, 1000);
  make(path.join(base, 'wingwise', 'Wingwise-miles-update 4'), 'DUFFEL_TOKEN=new\nSEATS_AERO_API_KEY=sa\nSABRE_CLIENT_ID=\n');
  make(path.join(base, 'other'), 'OPENAI_API_KEY=notmine');
  const root = make(path.join(base, 'wingwise', 'Wingwise-update-explore', 'Wingwise'));
  const r = bringKeys(root, [path.join(base)]);
  const k = readKeys(readFileSync(path.join(root, 'keys.txt'), 'utf8'));
  assert.equal(k.DUFFEL_TOKEN, 'new'); assert.equal(k.SEATS_AERO_API_KEY, 'sa');
  assert.equal(k.SABRE_CLIENT_ID, 'id3'); assert.equal(k.SABRE_CLIENT_SECRET, 's3');
  assert.equal(k.OPENAI_API_KEY, undefined); assert.ok(existsSync(path.join(root, 'keys', 'c.pem')));
  assert.equal(r.ready.length, 3);
  assert.equal(bringKeys(root, [base]).brought.length, 0);
});

test('keys already filled in are left alone', () => {
  const base = mkdtempSync(path.join(tmpdir(), 'ww-'));
  make(path.join(base, 'Wingwise old'), 'DUFFEL_TOKEN=old');
  const root = make(path.join(base, 'Wingwise new'), 'DUFFEL_TOKEN=mine\nPORT=3001');
  bringKeys(root, [base]);
  assert.equal(readFileSync(path.join(root, 'keys.txt'), 'utf8'), 'DUFFEL_TOKEN=mine\nPORT=3001');
});
