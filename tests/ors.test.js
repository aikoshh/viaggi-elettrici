import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createOrs, OrsError } from '../app/js/ors.js';
import { near } from './helpers.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/ors.json', import.meta.url)));
const reply = (body, status = 200) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
const fake = (handler) => {
  const calls = [];
  const fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return handler(String(url), options, calls.length);
  };
  return { calls, ors: createOrs({ apiKey: 'chiave-di-prova', fetch }) };
};
const milano = { lat: 45.4642, lon: 9.19 };
const roma = { lat: 41.9028, lon: 12.4964 };
const code = (expected) => (err) => err instanceof OrsError && err.code === expected;

test('ricerca indirizzo: solo Italia, chiave nel parametro, senza intestazioni', async () => {
  const { ors, calls } = fake(() => reply(fx.geocode));
  const [place] = await ors.geocode('Piazza del Duomo, Milano');
  assert.deepEqual(place, { label: 'Piazza del Duomo, Milano, MI, Italia', lat: 45.463765, lon: 9.188569, country: 'ITA' });
  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, 'https://api.heigit.org/pelias/v1/search');
  assert.equal(url.searchParams.get('boundary.country'), 'ITA');
  assert.equal(url.searchParams.get('api_key'), 'chiave-di-prova');
  assert.equal(calls[0].options.headers, undefined);
});

test('luoghi fuori Italia rifiutati con messaggio', async () => {
  const { ors } = fake(() => reply({ features: [{ geometry: { coordinates: [7.4, 46.9] }, properties: { label: 'Berna', country_a: 'CHE' } }] }));
  await assert.rejects(ors.reverse(46.9, 7.4), (e) => code('fuori-italia')(e) && /Italia/.test(e.message));
  await assert.rejects(ors.geocode('Berna'), code('fuori-italia'));
});

test('percorsi: tre varianti con quote, coordinate e progressive coerenti', async () => {
  const { ors, calls } = fake(() => reply(fx.route));
  const routes = await ors.routes(milano, roma);
  assert.deepEqual(routes.map((r) => r.id), ['veloce', 'breve', 'senza-pedaggi']);
  const r = routes[0];
  const summary = fx.route.features[0].properties.summary;
  near(r.distanceKm, summary.distance / 1000);
  near(r.durationMin, summary.duration / 60);
  assert.equal(r.cumKm.length, r.coords.length);
  near(r.cumKm.at(-1), r.distanceKm, 1e-6);
  assert.equal(r.cumKm[0], 0);
  assert.ok(r.coords[0][0] > 45 && r.coords[0][1] < 10 && typeof r.coords[0][2] === 'number');
  assert.equal(calls[0].url, 'https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson');
  assert.equal(calls[0].options.headers.Authorization, 'chiave-di-prova');
  const bodies = calls.map((c) => JSON.parse(c.options.body));
  assert.ok(bodies.every((b) => b.elevation === true));
  assert.equal(bodies[1].preference, 'shortest');
  assert.deepEqual(bodies[2].options.avoid_features, ['tollways']);
});

test('richieste uguali non vengono ripetute', async () => {
  const { ors, calls } = fake(() => reply(fx.route));
  await ors.routes(milano, roma);
  await ors.routes(milano, roma);
  assert.equal(calls.length, 3);
});

test('percorso con tappe: una tratta per ogni coppia di punti', async () => {
  const { ors } = fake(() => reply(fx.via));
  const r = await ors.via([milano, { lat: 43.7696, lon: 11.2558 }, roma], 'veloce');
  assert.equal(r.legs.length, 2);
  near(r.legs[0].distanceKm + r.legs[1].distanceKm, r.distanceKm, 0.5);
});

test('partenza uguale all’arrivo: percorso nullo senza richieste', async () => {
  const { ors, calls } = fake(() => reply(fx.route));
  const routes = await ors.routes(milano, milano);
  assert.deepEqual([routes.length, routes[0].distanceKm, calls.length], [1, 0, 0]);
});

test('se fallisce solo una variante, restano le altre', async () => {
  const { ors } = fake((u, o) => (JSON.parse(o.body).preference === 'shortest' ? reply({ error: { code: 2009, message: 'Route could not be found' } }, 404) : reply(fx.route)));
  assert.deepEqual((await ors.routes(milano, roma)).map((r) => r.id), ['veloce', 'senza-pedaggi']);
});

test('ogni errore ha il suo codice e un messaggio italiano diverso', async () => {
  const cases = [
    ['chiave', () => reply({ error: 'Access to this API has been disallowed' }, 403)],
    ['chiave', () => reply({ error: 'Authorization field missing' }, 401)],
    ['quota', () => reply({ error: 'Quota exceeded' }, 403)],
    ['frequenza', () => reply({ error: 'Rate limit exceeded' }, 429)],
    ['nessun-percorso', () => reply({ error: { code: 2009, message: 'Route could not be found' } }, 404)],
    ['servizio', () => reply({ error: 'boom' }, 500)],
    ['rete', () => { throw new TypeError('Failed to fetch https://x?api_key=chiave-di-prova'); }],
  ];
  const messages = new Map();
  for (const [expected, handler] of cases) {
    const { ors } = fake(handler);
    await assert.rejects(ors.routes(milano, roma), (e) => {
      messages.set(expected, e.message);
      assert.ok(!e.message.includes('chiave-di-prova'));
      return code(expected)(e);
    });
  }
  assert.equal(new Set(messages.values()).size, 6);
});

test('una risposta fallita non resta in memoria', async () => {
  const { ors } = fake((u, o, n) => (n === 1 ? reply({}, 500) : reply(fx.route)));
  await assert.rejects(ors.routes(milano, roma), code('servizio'));
  assert.equal((await ors.routes(milano, roma)).length, 3);
});

test('con una tappa intermedia ogni variante passa dalla tappa', async () => {
  const { ors, calls } = fake(() => reply(fx.via));
  const firenze = { lat: 43.7696, lon: 11.2558 };
  await ors.routes(milano, roma, firenze);
  const bodies = calls.map((c) => JSON.parse(c.options.body));
  assert.equal(bodies.length, 3);
  for (const b of bodies) assert.deepEqual(b.coordinates, [[milano.lon, milano.lat], [firenze.lon, firenze.lat], [roma.lon, roma.lat]]);
});

test('partenza e arrivo uguali ma con una tappa: il giro si calcola', async () => {
  const { ors, calls } = fake(() => reply(fx.via));
  const routes = await ors.routes(milano, milano, { lat: 43.7696, lon: 11.2558 });
  assert.ok(calls.length > 0 && routes[0].distanceKm > 0);
});
