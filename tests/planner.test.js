import test from 'node:test';
import assert from 'node:assert/strict';
import { planTrip } from '../app/js/planner.js';
import { near, fakeModel } from './helpers.js';
import { straightRoute, candidate } from './routes.js';

const model = { ...fakeModel, usableKWh: 60 }; // a 200 Wh/km: 1% = 3 km
const run = (route, candidates, extra = {}) =>
  planTrip({ route, candidates, model, whPerKm: 200, startPct: 80, minStopPct: 15, minDestPct: 15, ...extra });
const three = () => [candidate('A', 150), candidate('B', 300), candidate('C', 450)];
const ids = (p) => p.stops.map((s) => s.station.id);

test("viaggio lungo: nessuna sosta sotto soglia o oltre l'80%", () => {
  const p = run(straightRoute(600), three());
  assert.ok(p.ok);
  assert.ok(p.stops.length >= 2);
  assert.ok(p.stops.every((s) => s.arrivePct >= 15 && s.departPct <= 80 && s.departPct > s.arrivePct));
  assert.ok(p.arrivalPct >= 15);
  near(p.totalMin, p.driveMin + p.chargeMin + 5 * p.stops.length);
  near(p.kWhCharged, p.stops.reduce((sum, s) => sum + s.kWh, 0));
  near(p.stops[0].legKm, p.stops[0].atKm);
});

test('viaggio breve: zero soste', () => {
  const p = run(straightRoute(100), three());
  assert.deepEqual(p.stops, []);
  assert.equal(p.arrivalPct, 46);
});

test('percorso di lunghezza zero: zero soste', () => {
  const route = { ...straightRoute(1), distanceKm: 0, durationMin: 0, coords: [[42, 12, 0]], cumKm: [0] };
  const p = run(route, []);
  assert.ok(p.ok);
  assert.deepEqual([p.stops.length, p.arrivalPct], [0, 80]);
});

test('carica insufficiente per la prima stazione: nessuna soluzione e tratto critico', () => {
  const p = run(straightRoute(600), three(), { startPct: 16 });
  assert.equal(p.ok, false);
  assert.deepEqual([p.criticalFromKm, p.criticalToKm], [0, 150]);
  assert.ok(p.suggestions.some((s) => /partenza/i.test(s)));
});

test('partenza già sotto il minimo: mai un piano', () => {
  assert.equal(run(straightRoute(30), [], { startPct: 12 }).ok, false);
});

test('vuoto fra stazioni troppo grande anche col 100%', () => {
  const p = run(straightRoute(600), [candidate('A', 100), candidate('B', 500)]);
  assert.equal(p.ok, false);
  assert.deepEqual([p.criticalFromKm, p.criticalToKm], [100, 500]);
});

test('una stazione esclusa non compare', () => {
  const list = [candidate('A', 140), candidate('B', 160)];
  const first = run(straightRoute(300), list);
  const again = run(straightRoute(300), list, { excludedIds: new Set(ids(first)) });
  assert.ok(again.ok);
  assert.ok(!ids(again).includes(ids(first)[0]));
  assert.ok(again.stops.every((s) => !s.backup || s.backup.id !== ids(first)[0]));
});

test('la deviazione conta nel consumo', () => {
  assert.ok(run(straightRoute(300), [candidate('A', 180)]).ok);
  assert.equal(run(straightRoute(300), [candidate('A', 180, { offsetKm: 18, offsetMin: 27 })]).ok, false);
});

test("oltre l'80% solo se serve, con avviso", () => {
  // 220 km senza stazioni = 74% + minimo 15% = 89%
  const p = run(straightRoute(420), [candidate('A', 100), candidate('B', 320)]);
  assert.ok(p.ok);
  const a = p.stops.find((s) => s.station.id === 'A');
  assert.ok(a.departPct > 80 && a.departPct <= 100);
  assert.ok(p.warnings.some((w) => /80%/.test(w)));
});

test('fra due soluzioni sceglie quella col tempo totale minore', () => {
  const p = run(straightRoute(300), [candidate('lenta', 150, { powerKW: 50 }), candidate('rapida', 151)]);
  assert.deepEqual(ids(p), ['rapida']);
});

test('potenza non indicata: la stazione si usa con avviso', () => {
  const p = run(straightRoute(300), [candidate('A', 150, { powerKW: null })]);
  assert.ok(p.ok);
  assert.ok(p.warnings.some((w) => /potenza/i.test(w)));
});

test('riserva: diversa dalla sosta e raggiungibile, altrimenti nessuna', () => {
  const p = run(straightRoute(300), [candidate('A', 150), candidate('B', 160)]);
  assert.ok(p.stops[0].backup);
  assert.notEqual(p.stops[0].backup.id, p.stops[0].station.id);
  assert.ok(80 - p.stops[0].backup.atKm / 3 >= 15);
  assert.equal(run(straightRoute(300), [candidate('A', 150), candidate('B', 250)]).stops[0].backup, null);
});

test('un valico lungo la tratta può essere il punto più basso', () => {
  // da 3000 m sale a 5000 e scende a 0: all'arrivo resta circa il 21% (basta), in cima circa l'8%
  const pass = straightRoute(150, { ele: (km) => (km <= 100 ? 3000 + km * 20 : (150 - km) * 100) });
  assert.equal(run(pass, [], { startPct: 62 }).ok, false);
  assert.ok(run(pass, [], { startPct: 70 }).ok);
});

test('piccole oscillazioni delle quote non contano', () => {
  const noisy = straightRoute(150, { stepKm: 1, ele: (km) => (km % 2) * 6 });
  assert.equal(run(noisy, []).arrivalPct, run(straightRoute(150, { stepKm: 1 }), []).arrivalPct);
});

test('senza quote avvisa che il dislivello non è considerato', () => {
  const p = run(straightRoute(100, { ele: () => null }), []);
  assert.ok(p.warnings.some((w) => /dislivello/i.test(w)));
});

test('suggerisce un consumo meno prudente solo se quello scelto è più alto del normale', () => {
  const hint = (whPerKm) => run(straightRoute(600), [], { whPerKm }).suggestions.some((s) => /consumo/.test(s));
  assert.equal(hint(230), true);
  assert.equal(hint(180), false);
});

test('in discesa la batteria non supera il 100%', () => {
  // 20 km in discesa di 3000 m, poi 80 km in piano: l'energia recuperata a batteria piena si perde
  const downhill = straightRoute(100, { ele: (km) => (km < 20 ? 3000 - km * 150 : 0) });
  assert.equal(run(downhill, [], { startPct: 100 }).arrivalPct, 73); // 100 - 80 km / 3
});
