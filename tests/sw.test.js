import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const app = new URL('../app/', import.meta.url);
const sw = readFileSync(new URL('sw.js', app), 'utf8');
const files = [...sw.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('ogni file salvato per l\'installazione esiste', () => {
  for (const f of files) assert.ok(existsSync(new URL(f === './' ? 'index.html' : f, app)), f);
});

test('tutti i moduli e i dati dell\'app sono salvati', () => {
  for (const f of readdirSync(new URL('js/', app))) assert.ok(files.includes(`js/${f}`), f);
  assert.ok(files.includes('data/superchargers.json'));
});
