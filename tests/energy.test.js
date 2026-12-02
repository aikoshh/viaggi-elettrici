import test from 'node:test';
import assert from 'node:assert/strict';
import { segmentKWh, consumptionFor, chargeMinutes } from '../app/js/energy.js';
import { MODELS, DEFAULT_MODEL_ID } from '../app/js/models.js';
import { near, fakeModel as m } from './helpers.js';

test('consumo in piano, in salita e in discesa', () => {
  near(segmentKWh({ km: 100, ascentM: 0, descentM: 0 }, m, 200), 20);
  near(segmentKWh({ km: 100, ascentM: 1000, descentM: 0 }, m, 200), 26.06, 0.1);
  assert.ok(segmentKWh({ km: 10, ascentM: 0, descentM: 1000 }, m, 200) < 2);
});

test('stili di guida', () => {
  assert.equal(consumptionFor(m, 'normale'), 200);
  assert.equal(consumptionFor(m, 'prudente'), 230);
  assert.equal(consumptionFor(m, 'personalizzato', 180), 180);
  assert.throws(() => consumptionFor(m, 'personalizzato'), /consumo/i);
});

test('tempo di ricarica, limitato anche dalla stazione', () => {
  near(chargeMinutes(m, 10, 60, null), 30);
  near(chargeMinutes(m, 10, 60, 50), 60);
  assert.equal(chargeMinutes(m, 60, 60, null), 0);
  near(chargeMinutes(m, 10.5, 11.5, null), 0.6);
});

test('il modello predefinito è la Model 3 Long Range AWD', () => {
  assert.equal(DEFAULT_MODEL_ID, 'model3-lr-awd');
  assert.equal(MODELS.find((x) => x.id === DEFAULT_MODEL_ID).name, 'Model 3 Long Range AWD');
});

test('ogni modello cita la fonte e ha dati coerenti col tempo 10-80% pubblicato', () => {
  assert.equal(new Set(MODELS.map((x) => x.id)).size, MODELS.length);
  for (const model of MODELS) {
    assert.match(model.source, /https:\/\/ev-database\.org\/car\/\d+/);
    assert.ok(model.note.length > 0);
    for (let i = 0; i < model.curve.length; i++) {
      assert.ok(model.curve[i][1] > 0);
      if (i) assert.ok(model.curve[i][0] > model.curve[i - 1][0]);
    }
    near(chargeMinutes(model, 10, 80, 350), model.minutes10to80, 2);
  }
});

test('il modello predefinito è la Model 3 Long Range AWD del 2024 (immatricolata a dicembre 2023)', () => {
  const m = MODELS.find((x) => x.id === DEFAULT_MODEL_ID);
  assert.match(m.source, /ev-database\.org\/car\/1992\//);
  assert.deepEqual([m.usableKWh, m.massKg, m.maxChargeKW, m.minutes10to80], [75, 1899, 250, 27]);
  assert.equal(m.whPerKm, 173); // media fra 149 Wh/km (clima mite) e 197 Wh/km (freddo) a 110 km/h
  assert.doesNotMatch(m.note, /2021-2023/);
});
