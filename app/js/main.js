import { MODELS } from './models.js';
import { consumptionFor } from './energy.js';
import { createOrs } from './ors.js';
import { planAllRoutes, chargeCost } from './trip.js';
import { loadSettings, saveSettings, parseNumber, toWholePercent, LIMITS } from './store.js';
import { createMap } from './map.js';
import { recoverKey, saveEverywhere, keyToApply, browserStores, askForPersistence, isInstalled } from './keep.js';
import { runDiagnostics } from './diag.js';
import { h, renderResults, renderDetail, date, km, duration } from './ui.js';

const $ = (id) => document.getElementById(id);
// Su alcuni browser anche solo leggere localStorage dà errore.
const storage = (() => { try { return window.localStorage; } catch { return { getItem: () => null, setItem() {} }; } })();

let settings = loadSettings(storage);
let stationData = null;
let map = null;
let ors = null;
let orsKeyUsed = null;
let trip = null;       // ultimo calcolo: { results, selected, params }
let busy = false;
const places = { from: null, to: null, via: null };
const excluded = new Map();

const persist = (changes) => { settings = saveSettings(storage, { ...settings, ...changes }); };

function setStatus(message, isError = false, id = 'status') {
  $(id).textContent = message;
  $(id).classList.toggle('error', isError);
}

function service() {
  if (!settings.orsKey) throw new Error('Prima inserisci la chiave gratuita nelle Impostazioni.');
  if (orsKeyUsed !== settings.orsKey) {
    ors = createOrs({ apiKey: settings.orsKey });
    orsKeyUsed = settings.orsKey;
  }
  return ors;
}

function showView(name) {
  for (const view of ['trip', 'map', 'settings']) $(`view-${view}`).hidden = view !== name;
  for (const button of document.querySelectorAll('nav button')) {
    if (button.dataset.view === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (name === 'map' && map) map.refresh();
  window.scrollTo(0, 0);
}

function clearResults() {
  trip = null;
  $('results').replaceChildren();
  $('detail').replaceChildren();
}

// ---- Luoghi ----

function setPlace(field, place) {
  places[field] = place;
  $(field).value = place.label;
  $(`${field}-choices`).replaceChildren();
}

/** Restituisce il luogo scelto; se ce ne sono diversi li mostra e restituisce null. */
async function resolvePlace(field, name) {
  if (places[field]) return places[field];
  const text = $(field).value.trim();
  if (!text) throw new Error(`Scrivi il luogo di ${name}.`);
  const found = await service().geocode(text);
  if (found.length === 1) {
    setPlace(field, found[0]);
    return found[0];
  }
  $(`${field}-choices`).replaceChildren(h('p', { class: 'hint' }, 'Quale intendi?'),
    ...found.map((place) => h('button', { type: 'button', onclick: () => setPlace(field, place) }, place.label)));
  return null;
}

function locate() {
  if (!navigator.geolocation) return setStatus('Questo dispositivo non offre la posizione. Scrivi l’indirizzo di partenza.', true);
  try { service(); } catch (err) { return setStatus(err.message, true); }
  setStatus('Cerco la tua posizione…');
  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      try {
        const place = await service().reverse(coords.latitude, coords.longitude);
        setPlace('from', { ...place, lat: coords.latitude, lon: coords.longitude });
        setStatus('');
      } catch (err) {
        setStatus(err.message, true);
      }
    },
    (error) => setStatus(error.code === 1
      ? 'Posizione non autorizzata. Scrivi l’indirizzo di partenza, oppure consenti la posizione nelle impostazioni del telefono.'
      : 'Non riesco a trovare la posizione. Scrivi l’indirizzo di partenza.', true),
    { enableHighAccuracy: true, timeout: 15000 },
  );
}

// ---- Calcolo ----

const FIELD_NAMES = { startPct: 'Parto con', minStopPct: 'Minimo alle soste', minDestPct: "Minimo all'arrivo", customWhPerKm: 'Consumo medio' };

function readForm() {
  const values = { modelId: $('model').value, style: $('style').value };
  const names = ['startPct', 'minStopPct', 'minDestPct', ...(values.style === 'personalizzato' ? ['customWhPerKm'] : [])];
  for (const name of names) {
    try {
      values[name] = parseNumber($(name).value, LIMITS[name]);
    } catch (err) {
      throw new Error(`${FIELD_NAMES[name]}: ${err.message}`);
    }
    if (name !== 'customWhPerKm') {
      values[name] = toWholePercent(name, values[name]);
      $(name).value = values[name]; // si vede il valore davvero usato
    }
  }
  persist(values);
}

async function calculate() {
  if (busy) return;
  busy = true;
  $('submit').disabled = true;
  clearResults();
  try {
    readForm();
    if (!stationData) throw new Error('L’elenco dei Supercharger non è stato caricato. Controlla la connessione e riapri l’app.');
    setStatus('Cerco i luoghi…');
    const from = await resolvePlace('from', 'partenza');
    const to = await resolvePlace('to', 'arrivo');
    // La tappa intermedia è facoltativa: se il campo è vuoto è come se non ci fosse.
    const wantsVia = !$('via-row').hidden && $('via').value.trim() !== '';
    const via = wantsVia ? await resolvePlace('via', 'tappa intermedia') : null;
    if (!from || !to || (wantsVia && !via)) return setStatus('Scegli il luogo giusto dall’elenco, poi premi di nuovo Calcola.');
    setStatus('Calcolo percorsi e soste, ci vuole qualche secondo…');
    const model = MODELS.find((m) => m.id === settings.modelId);
    const params = {
      from, to, model, waypoint: via,
      whPerKm: consumptionFor(model, settings.style, settings.customWhPerKm),
      startPct: settings.startPct, minStopPct: settings.minStopPct, minDestPct: settings.minDestPct,
    };
    const results = await planAllRoutes({
      ...params, ors: service(), stations: stationData.stations,
      eurPerKWh: settings.eurPerKWh, excludedIds: new Set(excluded.keys()),
    });
    // Prima i piani riusciti, dal più rapido.
    results.sort((a, b) => (a.plan.ok ? a.plan.totalMin : Infinity) - (b.plan.ok ? b.plan.totalMin : Infinity));
    trip = { results, selected: 0, params };
    setStatus('');
    draw();
    $('results').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    busy = false;
    $('submit').disabled = false;
  }
}

function drawExcluded() {
  $('excluded').hidden = !excluded.size;
  $('excluded').replaceChildren(
    h('p', { class: 'hint' }, `Stazioni escluse: ${[...excluded.values()].join(', ')}`),
    h('button', { type: 'button', class: 'secondary', onclick: () => { excluded.clear(); drawExcluded(); calculate(); } }, 'Riattivale e ricalcola'));
}

function draw() {
  const { results, selected, params } = trip;
  const current = results[selected];
  const select = (index) => { trip.selected = index; draw(); };
  renderResults($('results'), results, selected, select, params.waypoint?.label ?? null);
  renderDetail($('detail'), current, {
    fromLabel: params.from.label,
    toLabel: params.to.label,
    waypoint: params.waypoint ? { label: params.waypoint.label, km: current.waypointKm } : null,
    startPct: params.startPct,
    eurPerKWh: settings.eurPerKWh,
    tariffDate: settings.tariffDate,
    stationsDate: stationData.updatedAt,
    onShowMap: () => showView('map'),
    onExclude: (station) => {
      if (busy) return;
      excluded.set(station.id, station.name);
      drawExcluded();
      calculate();
    },
    onTariff: (text) => {
      try {
        applyTariff(text);
        setStatus('');
      } catch (err) {
        setStatus(`Tariffa: ${err.message}`, true);
        $('status').scrollIntoView({ block: 'center' });
      }
    },
  });
  map?.showTrip(results.map((r) => ({
    route: r.route,
    stops: r.plan.ok ? r.plan.stops : [],
    caption: `${r.route.label}: ${km(r.route.distanceKm)}, ${r.plan.ok ? `${duration(r.plan.totalMin)} in tutto` : 'nessun piano'}`,
  })), selected, select, params.waypoint);
  $('map-legend').hidden = results.length < 2;
}

function applyTariff(text) {
  persist({ eurPerKWh: text.trim() === '' ? null : parseNumber(text, LIMITS.eurPerKWh) });
  fillTariff();
  if (!trip) return;
  for (const r of trip.results) r.costEur = r.plan.ok ? chargeCost(r.plan, settings.eurPerKWh) : null;
  draw();
}

// ---- Avvio ----

function fillTariff() {
  $('eurPerKWh').value = settings.eurPerKWh === null ? '' : String(settings.eurPerKWh).replace('.', ',');
  $('tariff-date').textContent = settings.tariffDate ? `Inserita il ${date(settings.tariffDate)}.` : '';
}

function fillForm() {
  $('model').replaceChildren(...MODELS.map((m) => h('option', { value: m.id }, m.name)));
  for (const name of ['startPct', 'minStopPct', 'minDestPct', 'customWhPerKm']) $(name).value = settings[name] ?? '';
  $('model').value = settings.modelId;
  $('style').value = settings.style;
  $('orsKey').value = settings.orsKey;
  showModelNote();
  $('custom-row').hidden = settings.style !== 'personalizzato';
  fillTariff();
}

function showModelNote() {
  const model = MODELS.find((m) => m.id === $('model').value);
  $('model-note').textContent = `Batteria ${model.usableKWh} kWh, consumo di riferimento ${model.whPerKm} Wh/km. ${model.note}`;
}

async function loadStations() {
  try {
    const response = await fetch('data/superchargers.json');
    if (!response.ok) throw new Error(String(response.status));
    stationData = await response.json();
    $('stations-date').textContent = `Elenco Supercharger del ${date(stationData.updatedAt)}: ${stationData.stations.length} voci. Può essere incompleto.`;
    $('map-note').textContent = `${stationData.stations.length} Supercharger, dati del ${date(stationData.updatedAt)}. Tocca un punto per i dettagli.`;
    map?.showStations(stationData.stations);
  } catch {
    setStatus('Non riesco a caricare l’elenco dei Supercharger. Controlla la connessione e riapri l’app.', true);
  }
}

fillForm();
try { map = createMap($('map')); } catch { $('map-note').textContent = 'La mappa non è disponibile.'; }

for (const button of document.querySelectorAll('nav button')) button.addEventListener('click', () => showView(button.dataset.view));
for (const field of ['from', 'to']) {
  $(field).addEventListener('input', () => { places[field] = null; $(`${field}-choices`).replaceChildren(); });
}
$('locate').addEventListener('click', locate);
$('via').addEventListener('input', () => { places.via = null; $('via-choices').replaceChildren(); });
$('add-via').addEventListener('click', () => { $('via-row').hidden = false; $('add-via').hidden = true; $('via').focus(); });
$('remove-via').addEventListener('click', () => {
  $('via').value = '';
  places.via = null;
  $('via-choices').replaceChildren();
  $('via-row').hidden = true;
  $('add-via').hidden = false;
  clearResults();
});
$('model').addEventListener('change', () => { persist({ modelId: $('model').value }); showModelNote(); clearResults(); });
$('style').addEventListener('change', () => { $('custom-row').hidden = $('style').value !== 'personalizzato'; });
$('trip-form').addEventListener('submit', (event) => { event.preventDefault(); calculate(); });
async function showKeepStatus() {
  if (!settings.orsKey) { $('keep-status').textContent = ''; return; }
  const persistent = await askForPersistence();
  $('keep-status').textContent = [
    'La chiave è salvata in tre punti di questo telefono: se iOS ne cancella uno, la ripristino dagli altri.',
    isInstalled()
      ? 'Stai usando l’app dalla Home: iOS la conserva più a lungo.'
      : 'Stai usando Safari: aggiungi l’app alla schermata Home e apri sempre quella, altrimenti iOS può cancellare la chiave dopo pochi giorni.',
    persistent === false ? 'iOS non ha concesso la memoria permanente.' : '',
  ].filter(Boolean).join(' ');
}

$('save-settings').addEventListener('click', async () => {
  try {
    persist({ orsKey: $('orsKey').value });
    await saveEverywhere(settings.orsKey, browserStores());
    showKeepStatus();
    applyTariff($('eurPerKWh').value);
    setStatus('Salvato su questo telefono.', false, 'settings-status');
  } catch (err) {
    setStatus(`Tariffa: ${err.message}`, true, 'settings-status');
  }
});

loadStations();
if (!settings.orsKey) setStatus('Per iniziare, inserisci la chiave gratuita nelle Impostazioni.');
async function startMemory() {
  // Prima la fotografia di com'erano le memorie all'apertura, poi il recupero.
  try {
    $('diag').replaceChildren(...(await runDiagnostics()).map((line) => h('li', {}, line)));
  } catch (err) {
    $('diag').replaceChildren(h('li', {}, `Diagnostica non riuscita: ${err.message}`));
  }
  // Se iOS ha cancellato la chiave da una memoria, la si recupera dalle altre.
  const { key, recovered } = await recoverKey(settings.orsKey, browserStores());
  const found = keyToApply(settings.orsKey, key);
  if (found) {
    persist({ orsKey: found });
    $('orsKey').value = found;
    if (recovered) setStatus('Chiave ritrovata: iOS l’aveva cancellata e l’ho ripristinata.');
  }
  showKeepStatus();
}
startMemory();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
