// Genera app/data/superchargers.json da OpenStreetMap. Uso: node tools/update-stations.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL, fileURLToPath } from 'node:url';

const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://ovp.dresel.systems/api/interpreter'];
const QUERY = `[out:json][timeout:150];area["ISO3166-1"="IT"][admin_level=2]->.it;
(nwr["amenity"="charging_station"]["brand"~"Tesla",i](area.it);
nwr["amenity"="charging_station"]["operator"~"Tesla",i](area.it);
nwr["amenity"="charging_station"]["network"~"Tesla",i](area.it););out center tags;`;
const OUTPUT = new URL('../app/data/superchargers.json', import.meta.url);
const MIN_SUPERCHARGER_KW = 40; // sotto questa soglia è una presa lenta, non la potenza del Supercharger

const isSupercharger = (t) =>
  /supercharger/i.test([t.name, t.brand, t.short_name].join('|')) ||
  Object.keys(t).some((k) => k.startsWith('socket:tesla_supercharger'));

// Alcuni caricatori d'albergo (Destination) hanno per errore la presa marcata come Supercharger.
const isDestination = (t) => /destination/i.test([t.name, t.network, t.brand, t.operator, t.description].join('|'));

const isNotOpen = (t) => (t.construction && t.construction !== 'no') ||
  ['proposed', 'planned'].some((k) => t[k] && t[k] !== 'no') || t.disused === 'yes' || t.abandoned === 'yes';

function maxPower(t) {
  const values = Object.entries(t)
    .filter(([k]) => /^socket:(tesla_supercharger|tesla_supercharger_ccs|type2_combo):output$/.test(k))
    .flatMap(([, v]) => String(v)
      .replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2') // virgola decimale; "250,250" resta un elenco
      .match(/\d+(\.\d+)?/g) ?? [])
    .map(Number)
    .filter((n) => n >= MIN_SUPERCHARGER_KW && n <= 1000);
  return values.length ? Math.max(...values) : null;
}

const metres = (a, b) => {
  const r = Math.PI / 180;
  return Math.hypot((b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), (b.lat - a.lat) * r) * 6371000;
};

const best = (a, b) => (a === null ? b : b === null ? a : Math.max(a, b));

export function toStations(overpassJson) {
  const stations = [];
  for (const el of overpassJson.elements ?? []) {
    const t = el.tags ?? {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!isSupercharger(t) || isDestination(t) || isNotOpen(t) || t.type === 'route' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const city = t['addr:city'];
    const station = {
      id: `${el.type}/${el.id}`,
      name: t.name ?? (city ? `Tesla Supercharger ${city}` : 'Tesla Supercharger'),
      lat, lon,
      stalls: Number.parseInt(t.capacity, 10) > 0 ? Number.parseInt(t.capacity, 10) : null,
      powerKW: maxPower(t),
    };
    const twin = stations.find((s) => s.name === station.name && metres(s, station) < 100);
    if (twin) {
      twin.stalls = best(twin.stalls, station.stalls);
      twin.powerKW = best(twin.powerKW, station.powerKW);
    } else stations.push(station);
  }
  return stations;
}

export const shouldWrite = (previousCount, newCount) =>
  newCount > 0 && (previousCount === null || newCount >= previousCount * 0.8);

async function download() {
  const errors = [];
  for (const server of SERVERS) {
    try {
      const res = await fetch(server, {
        method: 'POST',
        headers: { 'User-Agent': 'tesla-viaggi/1.0' },
        body: new URLSearchParams({ data: QUERY }),
        signal: AbortSignal.timeout(200000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.remark) throw new Error(json.remark); // risposta parziale (es. tempo scaduto)
      return json;
    } catch (err) {
      errors.push(`${server}: ${err.message}`);
    }
  }
  throw new Error(errors.join('\n'));
}

async function main() {
  const json = await download();
  const stations = toStations(json);
  let previous = null;
  try { previous = JSON.parse(await readFile(OUTPUT, 'utf8')).stations.length; }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  if (!shouldWrite(previous, stations.length)) {
    throw new Error(`Elenco non aggiornato: trovate ${stations.length} stazioni, prima erano ${previous}.`);
  }
  await mkdir(new URL('.', OUTPUT), { recursive: true });
  await writeFile(OUTPUT, JSON.stringify({
    updatedAt: (json.osm3s?.timestamp_osm_base ?? new Date().toISOString()).slice(0, 10),
    attribution: '© OpenStreetMap contributors',
    license: 'ODbL 1.0 - https://opendatacommons.org/licenses/odbl/1-0/',
    stations,
  }, null, 1) + '\n');
  console.log(`Salvate ${stations.length} stazioni in ${fileURLToPath(OUTPUT)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => { console.error(err.message); process.exitCode = 1; });
}
