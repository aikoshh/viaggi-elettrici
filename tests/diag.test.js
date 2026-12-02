import test from 'node:test';
import assert from 'node:assert/strict';
import { traceVisit, hasValue } from '../app/js/diag.js';

const store = (initial = '') => {
  let value = initial;
  return { get: async () => value, set: async (v) => { value = v; }, wipe: () => { value = ''; } };
};

test('conta le aperture e ricorda la prima: se la memoria viene svuotata si riparte da 1', async () => {
  const s = store();
  assert.deepEqual(await traceVisit(s, 'lunedì'), { ok: true, count: 1, first: 'lunedì' });
  assert.deepEqual(await traceVisit(s, 'martedì'), { ok: true, count: 2, first: 'lunedì' });
  s.wipe();
  assert.deepEqual(await traceVisit(s, 'mercoledì'), { ok: true, count: 1, first: 'mercoledì' });
});

test('una traccia rovinata riparte da 1', async () => {
  assert.equal((await traceVisit(store('{rotto'), 'x')).count, 1);
});

test('memoria guasta o che non risponde: lo dice, senza bloccarsi', async () => {
  const broken = { get: async () => { throw new Error('vietato'); }, set: async () => {} };
  assert.deepEqual(await traceVisit(broken, 'x', 20), { ok: false, error: 'vietato' });
  const hanging = { get: () => new Promise(() => {}), set: async () => {} };
  assert.deepEqual(await traceVisit(hanging, 'x', 20), { ok: false, error: 'non risponde' });
});

test('una scrittura che non resta viene segnalata', async () => {
  const forgetful = { get: async () => '', set: async () => {} };
  assert.deepEqual(await traceVisit(forgetful, 'x'), { ok: false, error: 'non conserva ciò che scrivo' });
});

test('dice solo se la chiave c\'è, senza mostrarla', async () => {
  assert.equal(await hasValue(store('segreta')), 'sì');
  assert.equal(await hasValue(store('')), 'no');
  assert.equal(await hasValue({ get: () => new Promise(() => {}) }, 20), 'non risponde');
});
