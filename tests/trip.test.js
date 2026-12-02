import test from 'node:test';
import assert from 'node:assert/strict';
import { planAllRoutes, chargeCost } from '../app/js/trip.js';
import { OrsError } from '../app/js/ors.js';
import { fakeModel, near } from './helpers.js';
import { straightRoute, station } from './routes.js';

const model = { ...fakeModel, usableKWh: 60 }; // 1% = 3 km
const base = straightRoute(300);
const from = { lat: base.coords[0][0], lon: 12 };
const to = { lat: base.coords.at(-1)[0], lon: 12 };
const params = { from, to, model, whPerKm: 200, startPct: 80, minStopPct: 15, minDestPct: 15 };

/** Servizio finto: le tratte reali sono lunghe quanto in linea retta, più il sovrappiù indicato per stazione. */
function fakeOrs({ routes = [base], extraKm = {}, failVia = null } = {}) {
  const calls = [];
  const kmOf = (p) => (p.lat - from.lat) * 111.195;
  return {
    calls,
    routes: async () => routes,
    via: async (points, variantId) => {
      calls.push(points.map((p) => p.id ?? '-'));
      if (failVia?.(points)) throw new OrsError('frequenza');
      const legs = points.slice(1).map((p, i) => {
        const km = Math.abs(kmOf(p) - kmOf(points[i])) + (extraKm[p.id] ?? 0) + (extraKm[points[i].id] ?? 0);
        return { distanceKm: km, durationMin: km * 0.6 };
      });
      const total = legs.reduce((s, l) => s + l.distanceKm, 0);
      return { ...straightRoute(total), id: variantId, durationMin: total * 0.6, legs };
    },
  };
}

test('il piano usa le distanze reali delle tratte', async () => {
  const ors = fakeOrs({ extraKm: { A: 6 } });
  const [{ plan, route }] = await planAllRoutes({ ...params, ors, stations: [station('A', 150)] });
  assert.ok(plan.ok);
  near(route.distanceKm, 312, 0.5);
  near(plan.stops[0].atKm, 156, 0.5);
  assert.equal(plan.stops[0].arrivePct, 28); // 80 - 156/3
});

test('una deviazione reale troppo lunga fa escludere la stazione e ricalcolare', async () => {
  const ors = fakeOrs({ extraKm: { A: 60 } });
  const [{ plan }] = await planAllRoutes({ ...params, ors, stations: [station('A', 150), station('B', 160)] });
  assert.ok(plan.ok);
  assert.deepEqual(plan.stops.map((s) => s.station.id), ['B']);
});

test('dopo 3 tentativi senza un piano verificato: nessuna soluzione', async () => {
  const extraKm = { A: 80, B: 80, C: 80, D: 80 };
  const ors = fakeOrs({ extraKm });
  const stations = ['A', 'B', 'C', 'D'].map((id, i) => station(id, 140 + i * 5));
  const [{ plan }] = await planAllRoutes({ ...params, ors, stations });
  assert.equal(plan.ok, false);
  assert.equal(ors.calls.length, 3);
});

test('le riserve verificate sono segnate, quelle non verificabili sono "stimata"', async () => {
  const stations = [station('A', 150), station('B', 160)];
  const [ok] = await planAllRoutes({ ...params, ors: fakeOrs(), stations });
  assert.equal(ok.plan.stops[0].backup.verified, true);
  const limited = fakeOrs({ failVia: (p) => p.length === 2 });
  const [est] = await planAllRoutes({ ...params, ors: limited, stations });
  assert.equal(est.plan.stops[0].backup.verified, false);
});

test('una riserva che per strada è irraggiungibile viene tolta', async () => {
  const stations = [station('A', 150), station('B', 160)];
  const first = await planAllRoutes({ ...params, ors: fakeOrs(), stations });
  const backupId = first[0].plan.stops[0].backup.id;
  const [r] = await planAllRoutes({ ...params, ors: fakeOrs({ extraKm: { [backupId]: 90 } }), stations });
  assert.equal(r.plan.stops[0].backup, null);
});

test('varianti quasi identiche compaiono una sola volta', async () => {
  const routes = [base, { ...base, id: 'breve', distanceKm: 297, durationMin: 182 }, { ...base, id: 'senza-pedaggi', durationMin: 240 }];
  const out = await planAllRoutes({ ...params, ors: fakeOrs({ routes }), stations: [station('A', 150)] });
  assert.deepEqual(out.map((r) => r.route.id), ['veloce', 'senza-pedaggi']);
});

test('costo delle ricariche', async () => {
  assert.equal(chargeCost({ kWhCharged: 40 }, 0.5), 20);
  assert.equal(chargeCost({ kWhCharged: 40 }, null), null);
  const [r] = await planAllRoutes({ ...params, ors: fakeOrs(), stations: [station('A', 150)], eurPerKWh: 0.5 });
  assert.equal(r.costEur, chargeCost(r.plan, 0.5));
});

test('viaggio senza soste: nessuna richiesta di verifica', async () => {
  const ors = fakeOrs({ routes: [straightRoute(60)] });
  const [r] = await planAllRoutes({ ...params, ors, stations: [] });
  assert.deepEqual([r.plan.ok, r.plan.stops.length, ors.calls.length], [true, 0, 0]);
});

test('se un errore ferma le altre varianti, lo si dice', async () => {
  const routes = [base, { ...base, id: 'senza-pedaggi', durationMin: 240 }];
  const ors = fakeOrs({ routes });
  const real = ors.via;
  ors.via = async (points, id) => {
    if (id === 'senza-pedaggi') throw new OrsError('frequenza');
    return real(points, id);
  };
  const out = await planAllRoutes({ ...params, ors, stations: [station('A', 150)] });
  assert.equal(out.length, 1);
  assert.equal(out.interrupted, new OrsError('frequenza').message);
});

const waypoint = (atKm) => ({ ...station('W', atKm), id: 'W' });

test('la tappa intermedia va ai percorsi e le soste restano nell\'ordine del viaggio', async () => {
  let args = null;
  const ors = fakeOrs();
  const original = ors.routes;
  ors.routes = async (...a) => { args = a; return original(...a); };
  const before = await planAllRoutes({ ...params, ors, stations: [station('A', 150)], waypoint: waypoint(100) });
  assert.equal(args[2].id, 'W');
  assert.deepEqual(ors.calls[0], ['-', 'W', 'A', '-']);
  assert.deepEqual(before[0].plan.stops.map((s) => s.station.id), ['A']);
  near(before[0].plan.stops[0].atKm, 150, 0.5);
  near(before[0].waypointKm, 100, 0.5);

  const ors2 = fakeOrs();
  const after = await planAllRoutes({ ...params, ors: ors2, stations: [station('A', 150)], waypoint: waypoint(200) });
  assert.deepEqual(ors2.calls[0], ['-', 'A', 'W', '-']);
  near(after[0].waypointKm, 200, 0.5);
});

test('senza soste la tappa è comunque indicata', async () => {
  const [r] = await planAllRoutes({ ...params, ors: fakeOrs({ routes: [straightRoute(100)] }), stations: [], waypoint: waypoint(40) });
  assert.deepEqual(r.plan.stops, []);
  near(r.waypointKm, 40, 0.5);
});

test('la riserva si controlla passando dalla tappa se questa sta in mezzo', async () => {
  const ors = fakeOrs();
  const [r] = await planAllRoutes({ ...params, ors, stations: [station('A', 150), station('B', 160)], waypoint: waypoint(155) });
  assert.equal(r.plan.stops[0].station.id, 'A');
  assert.equal(r.plan.stops[0].backup.id, 'B');
  assert.deepEqual(ors.calls.at(-1), ['-', 'W', 'B']);
});

test('una deviazione eccessiva esclude la stazione anche con la tappa in mezzo', async () => {
  const ors = fakeOrs({ extraKm: { A: 60 } });
  const [{ plan }] = await planAllRoutes({ ...params, ors, stations: [station('A', 150), station('B', 160)], waypoint: waypoint(100) });
  assert.deepEqual(plan.stops.map((s) => s.station.id), ['B']);
});
