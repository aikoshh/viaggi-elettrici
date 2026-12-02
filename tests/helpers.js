import assert from 'node:assert/strict';
export const near = (actual, expected, tolerance = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} non è vicino a ${expected} (±${tolerance})`);
export const fakeModel = { id: 'prova', name: 'Prova', usableKWh: 100, whPerKm: 200, massKg: 2000, maxChargeKW: 100, curve: [[0, 100], [100, 100]] };
