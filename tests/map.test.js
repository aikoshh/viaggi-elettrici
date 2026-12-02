import test from 'node:test';
import assert from 'node:assert/strict';

// Leaflet finto: registra che cosa viene disegnato.
const drawn = { lines: [], markers: [], fits: [] };
const layer = () => ({ items: [], addTo() { return this; }, clearLayers() { this.items = []; } });
const shape = (kind) => (coords, options = {}) => {
  const s = { kind, coords, options, handlers: {}, tooltip: null };
  s.on = (event, fn) => { s.handlers[event] = fn; return s; };
  s.bindTooltip = (t) => { s.tooltip = t; return s; };
  s.bindPopup = () => s;
  s.addTo = (group) => { (kind === 'line' ? drawn.lines : drawn.markers).push(s); group.items.push(s); return s; };
  return s;
};
globalThis.document = { createElement: () => ({ append() {}, textContent: '' }) };
globalThis.L = {
  map: () => ({ setView() { return this; }, invalidateSize() {}, fitBounds(b) { drawn.fits.push(b); } }),
  canvas: (o) => o,
  tileLayer: () => ({ addTo() {} }),
  layerGroup: layer,
  polyline: shape('line'),
  circleMarker: (latlng, options) => shape('marker')(latlng, options),
  latLngBounds: (points) => ({ points }),
};
const { createMap } = await import('../app/js/map.js');

const item = (id, caption) => ({ route: { id, coords: [[42, 12, 0], [43, 12, 0]] }, stops: [], caption });
const items = [item('veloce', 'Più veloce: 539 km'), item('breve', 'Più breve: 565 km'), item('senza-pedaggi', 'Senza pedaggi: 622 km')];

test('tutti i percorsi sono sulla mappa: gli alternativi sotto in grigio, il scelto sopra in blu', () => {
  const map = createMap({});
  drawn.lines.length = 0;
  map.showTrip(items, 1, () => {}, null);
  assert.equal(drawn.lines.length, 3);
  const last = drawn.lines.at(-1);
  assert.equal(last.options.color, '#1f6fd1');
  assert.equal(last.tooltip, 'Più breve: 565 km');
  for (const other of drawn.lines.slice(0, 2)) {
    assert.notEqual(other.options.color, '#1f6fd1');
    assert.ok(other.options.dashArray);
  }
});

test('toccare un alternativo lo sceglie', () => {
  const map = createMap({});
  drawn.lines.length = 0;
  const picked = [];
  map.showTrip(items, 0, (index) => picked.push(index), null);
  const grey = drawn.lines.filter((l) => l.options.dashArray);
  grey.forEach((l) => l.handlers.click());
  assert.deepEqual(picked.sort(), [1, 2]);
});

test('la tappa intermedia ha il suo segno sulla mappa', () => {
  const map = createMap({});
  drawn.markers.length = 0;
  map.showTrip(items, 0, () => {}, { label: 'Firenze, Italia', lat: 43.77, lon: 11.25 });
  assert.equal(drawn.markers.filter((m) => m.options.fillColor === '#ffffff').length, 1);
});

test('la mappa si adatta a tutti i percorsi', () => {
  const map = createMap({});
  map.showTrip(items, 0, () => {}, null);
  drawn.fits.length = 0;
  map.refresh();
  assert.equal(drawn.fits.length, 1);
  assert.equal(drawn.fits[0].points.length, 6);
});
