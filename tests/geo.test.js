import test from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm, stationsAlong } from '../app/js/geo.js';
import { near } from './helpers.js';
import { straightRoute, station } from './routes.js';

test("distanza in linea d'aria", () => {
  near(haversineKm({ lat: 45, lon: 9 }, { lat: 46, lon: 9 }), 111.19, 0.1);
});

test('trova le stazioni lungo il percorso, ordinate, con deviazione stimata', () => {
  const out = stationsAlong(straightRoute(200), [station('lontana', 100, 8), station('seconda', 150, 2), station('prima', 50, 0)]);
  assert.deepEqual(out.map((s) => s.id), ['prima', 'seconda']);
  near(out[0].atKm, 50, 0.5);
  near(out[1].offsetKm, 2.6, 0.05);
  near(out[1].offsetMin, 3.9, 0.1);
});

test('funziona anche con punti del percorso molto distanti fra loro', () => {
  near(stationsAlong(straightRoute(200, { stepKm: 100 }), [station('a', 47, 1)])[0].atKm, 47, 0.5);
});
