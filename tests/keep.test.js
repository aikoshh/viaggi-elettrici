import test from 'node:test';
import assert from 'node:assert/strict';
import { recoverKey, saveEverywhere, keyToApply } from '../app/js/keep.js';

const store = (initial = '') => {
  let value = initial;
  return { get: async () => value, set: async (v) => { value = v; }, peek: () => value };
};
const broken = () => ({ get: async () => { throw new Error('no'); }, set: async () => { throw new Error('no'); } });

test('se la chiave c\'è già, viene copiata nelle altre memorie', async () => {
  const a = store(), b = store();
  assert.deepEqual(await recoverKey('K1', [a, b]), { key: 'K1', recovered: false });
  assert.deepEqual([a.peek(), b.peek()], ['K1', 'K1']);
});

test('se sparisce da una memoria, si recupera da un\'altra e si rimette ovunque', async () => {
  const a = store(), b = store('K2');
  assert.deepEqual(await recoverKey('', [a, b]), { key: 'K2', recovered: true });
  assert.equal(a.peek(), 'K2');
});

test('se sono tutte vuote non c\'è nessuna chiave', async () => {
  assert.deepEqual(await recoverKey('', [store(), store()]), { key: '', recovered: false });
});

test('una memoria guasta non blocca le altre', async () => {
  const good = store('K3');
  assert.deepEqual(await recoverKey('', [broken(), good]), { key: 'K3', recovered: true });
  await saveEverywhere('K4', [broken(), good]);
  assert.equal(good.peek(), 'K4');
});

test('chi cancella la chiave la cancella da tutte le memorie', async () => {
  const a = store('K5'), b = store('K5');
  await saveEverywhere('', [a, b]);
  assert.deepEqual(await recoverKey('', [a, b]), { key: '', recovered: false });
});

test('uno spazio attorno alla chiave non conta', async () => {
  const a = store('  K6 ');
  assert.equal((await recoverKey('', [a])).key, 'K6');
});

const hanging = () => ({ get: () => new Promise(() => {}), set: () => new Promise(() => {}) });

test('una memoria che non risponde non blocca le altre', async () => {
  const good = store('K7');
  assert.deepEqual(await recoverKey('', [hanging(), good], 20), { key: 'K7', recovered: true });
  await saveEverywhere('K8', [hanging(), good], 20);
  assert.equal(good.peek(), 'K8');
});

test('un recupero arrivato in ritardo non tocca la chiave appena inserita', () => {
  assert.equal(keyToApply('nuova', ''), null);
  assert.equal(keyToApply('nuova', 'vecchia'), null);
  assert.equal(keyToApply('', ''), null);
  assert.equal(keyToApply('', 'ritrovata'), 'ritrovata');
});
