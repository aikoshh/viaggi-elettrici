import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, loadSettings, saveSettings, toWholePercent } from '../app/js/store.js';

const memory = (initial = null) => {
  let value = initial;
  return { getItem: () => value, setItem: (_, v) => { value = v; } };
};
const limits = { min: 0, max: 5 };

test('accetta la virgola e il punto', () => {
  assert.equal(parseNumber('0,50', limits), 0.5);
  assert.equal(parseNumber(' 0.5 ', limits), 0.5);
});

test('rifiuta testo, vuoto e valori fuori intervallo, con messaggio', () => {
  for (const bad of ['abc', '', '  ', '1,2,3', '12abc', 'Infinity']) {
    assert.throws(() => parseNumber(bad, limits), /numero/i);
  }
  assert.throws(() => parseNumber('7', limits), /fra 0 e 5/);
  assert.throws(() => parseNumber('-1', limits), /fra 0 e 5/);
});

test('archivio vuoto o rovinato: valori predefiniti', () => {
  for (const raw of [null, '{rovinato', 'null', '[1]', '"x"']) {
    const s = loadSettings(memory(raw));
    assert.deepEqual([s.startPct, s.minStopPct, s.minDestPct], [80, 15, 15]);
    assert.deepEqual([s.modelId, s.style, s.eurPerKWh, s.tariffDate, s.orsKey], ['model3-lr-awd', 'normale', null, null, '']);
  }
});

test('modello inesistente e valori non validi tornano ai predefiniti', () => {
  const s = loadSettings(memory(JSON.stringify({ modelId: 'cybertruck', startPct: 500, style: 'sportivo', eurPerKWh: 'tanto', orsKey: 7 })));
  assert.deepEqual([s.modelId, s.startPct, s.style, s.eurPerKWh, s.orsKey], ['model3-lr-awd', 80, 'normale', null, '']);
});

test("ricorda l'ultimo modello scelto", () => {
  const storage = memory();
  saveSettings(storage, { ...loadSettings(storage), modelId: 'modely-rwd' });
  assert.equal(loadSettings(storage).modelId, 'modely-rwd');
});

test('la data della tariffa cambia solo quando cambia la tariffa', () => {
  const storage = memory();
  const first = saveSettings(storage, { ...loadSettings(storage), eurPerKWh: 0.5 }, '2026-12-01');
  assert.equal(first.tariffDate, '2026-12-01');
  const same = saveSettings(storage, { ...first, startPct: 90 }, '2026-12-05');
  assert.equal(same.tariffDate, '2026-12-01');
  assert.equal(saveSettings(storage, { ...same, eurPerKWh: 0.6 }, '2026-12-06').tariffDate, '2026-12-06');
  assert.equal(saveSettings(storage, { ...same, eurPerKWh: null }, '2026-12-07').tariffDate, null);
});

test('se il telefono non permette di salvare, l’app continua', () => {
  const blocked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
  assert.equal(loadSettings(blocked).startPct, 80);
  assert.equal(saveSettings(blocked, loadSettings(blocked)).startPct, 80);
});

test('i decimali non abbassano mai le soglie: partenza per difetto, minimi per eccesso', () => {
  assert.equal(toWholePercent('startPct', 79.9), 79);
  assert.equal(toWholePercent('minStopPct', 14.9), 15);
  assert.equal(toWholePercent('minDestPct', 15.1), 16);
  assert.equal(toWholePercent('minDestPct', 15), 15);
});
