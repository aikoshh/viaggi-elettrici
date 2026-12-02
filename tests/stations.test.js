import test from 'node:test';
import assert from 'node:assert/strict';
import { toStations, shouldWrite } from '../tools/update-stations.mjs';

const node = (id, tags, lat = 45, lon = 9) => ({ type: 'node', id, lat, lon, tags: { amenity: 'charging_station', ...tags } });
const fixture = { elements: [
  node(1, { name: 'Alfa Supercharger', brand: 'Tesla Supercharger', capacity: '12', 'socket:tesla_supercharger_ccs:output': '150 kW;250 kW' }, 45, 9),
  node(2, { brand: 'Tesla Supercharger', 'addr:city': 'Beta' }, 44, 10),
  node(3, { name: 'Gamma Supercharger', construction: 'yes' }, 43, 11),
  node(4, { name: 'Tesla Destination Charger', brand: 'Tesla, Inc.', website: 'https://tesla.com/supercharger', 'socket:tesla_standard:output': '22 kW' }, 42, 12),
  node(5, { name: 'Enel X Way', operator: 'Enel X Way' }, 41, 13),
] };

test('tiene i Supercharger, anche con dati mancanti', () => {
  const out = toStations(fixture);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { id: 'node/1', name: 'Alfa Supercharger', lat: 45, lon: 9, stalls: 12, powerKW: 250 });
  assert.equal(out[1].name, 'Tesla Supercharger Beta');
  assert.equal(out[1].powerKW, null);
  assert.equal(out[1].stalls, null);
});

test('un way usa il centro', () => {
  const out = toStations({ elements: [{ type: 'way', id: 7, center: { lat: 40, lon: 14 }, tags: { name: 'Delta Supercharger' } }] });
  assert.deepEqual([out[0].id, out[0].lat, out[0].lon], ['way/7', 40, 14]);
});

test('stesso nome entro 100 m diventa una sola stazione con i dati migliori', () => {
  const out = toStations({ elements: [
    node(1, { name: 'Eta Supercharger', capacity: '2' }, 45, 9),
    node(2, { name: 'Eta Supercharger', capacity: '12', 'socket:tesla_supercharger:output': '250' }, 45.0002, 9),
    node(3, { name: 'Eta Supercharger Sud' }, 45.0001, 9),
    node(4, { name: 'Eta Supercharger' }, 45.01, 9),
  ] });
  assert.equal(out.length, 3);
  assert.deepEqual([out[0].stalls, out[0].powerKW], [12, 250]);
});

test('legge le potenze scritte in modi diversi e scarta quelle non da Supercharger', () => {
  const power = (v) => toStations({ elements: [node(1, { name: 'X Supercharger', 'socket:type2_combo:output': v })] })[0].powerKW;
  assert.equal(power('250,250 kW'), 250);
  assert.equal(power('120 kW'), 120);
  assert.equal(power('4,15 kW'), null);
});

test('non sostituisce l\'elenco con una risposta vuota o molto più corta', () => {
  assert.equal(shouldWrite(null, 100), true);
  assert.equal(shouldWrite(null, 0), false);
  assert.equal(shouldWrite(100, 80), true);
  assert.equal(shouldWrite(100, 79), false);
});

test('un percorso di accesso non è una stazione', () => {
  const out = toStations({ elements: [{ type: 'relation', id: 9, center: { lat: 42, lon: 12 }, tags: { name: 'Accesso Tesla Supercharger', type: 'route' } }] });
  assert.deepEqual(out, []);
});

test('un caricatore Destination con presa marcata come Supercharger è escluso', () => {
  const tags = {
    network: 'Tesla Destination Charging', access: 'customers',
    description: 'Only for customers of the La Meridiana', 'socket:tesla_supercharger': '2',
  };
  assert.deepEqual(toStations({ elements: [node(1, tags)] }), []);
});
