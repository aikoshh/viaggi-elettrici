// Chiamate a openrouteservice. Indirizzi e limiti: docs/verifiche.md.
import { haversineKm } from './geo.js';

const DIRECTIONS = 'https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson';
const GEOCODER = 'https://api.heigit.org/pelias/v1';
const SNAP_RADIUS_M = 2000;
const SAME_PLACE_KM = 0.2;

// Le alternative native valgono solo fino a 100 km, quindi si confrontano tre varianti.
const VARIANTS = {
  veloce: { label: 'Più veloce', body: {} },
  breve: { label: 'Più breve', body: { preference: 'shortest' } },
  'senza-pedaggi': { label: 'Senza pedaggi', body: { options: { avoid_features: ['tollways'] } } },
};

const MESSAGES = {
  chiave: 'La chiave openrouteservice non è accettata. Controllala nelle Impostazioni (può anche essere finita la quota di oggi).',
  quota: 'Hai finito le richieste gratuite di oggi. Riprova domani.',
  frequenza: 'Troppe richieste in poco tempo. Aspetta un minuto e riprova.',
  rete: 'Non riesco a collegarmi. Controlla la connessione e riprova.',
  'nessun-percorso': 'Non trovo un percorso in auto fra questi punti.',
  servizio: 'Il servizio dei percorsi non risponde correttamente. Riprova più tardi.',
  'fuori-italia': "Per ora l'app funziona solo in Italia: scegli un luogo italiano.",
};

export class OrsError extends Error {
  constructor(code, message = MESSAGES[code]) {
    super(message);
    this.name = 'OrsError';
    this.code = code;
  }
}

function errorFor(status, text) {
  if (status === 401) return new OrsError('chiave');
  if (status === 403) return new OrsError(/quota/i.test(text) ? 'quota' : 'chiave');
  if (status === 429) return new OrsError('frequenza');
  if (status === 404 || /"code"\s*:\s*(2009|2010)\b/.test(text)) return new OrsError('nessun-percorso');
  return new OrsError('servizio');
}

function toRoute(json, variantId) {
  const feature = json.features?.[0];
  if (!feature) throw new OrsError('nessun-percorso');
  const coords = feature.geometry.coordinates.map(([lon, lat, ele]) => [lat, lon, ele ?? null]);
  const { distance = 0, duration = 0 } = feature.properties.summary;
  const cumKm = [0];
  for (let i = 1; i < coords.length; i++) {
    const a = { lat: coords[i - 1][0], lon: coords[i - 1][1] };
    cumKm.push(cumKm[i - 1] + haversineKm(a, { lat: coords[i][0], lon: coords[i][1] }));
  }
  // Le progressive si riportano alla distanza dichiarata dal servizio.
  const scale = cumKm.at(-1) ? distance / 1000 / cumKm.at(-1) : 0;
  return {
    id: variantId,
    label: VARIANTS[variantId].label,
    distanceKm: distance / 1000,
    durationMin: duration / 60,
    coords,
    cumKm: cumKm.map((km) => km * scale),
  };
}

export function createOrs({ apiKey, fetch = globalThis.fetch.bind(globalThis) }) {
  const memory = new Map();

  async function request(url, options) {
    const key = url + (options?.body ?? '');
    if (memory.has(key)) return memory.get(key);
    let response, text;
    try {
      response = await fetch(url, options ?? {});
      text = await response.text();
    } catch {
      throw new OrsError('rete'); // il messaggio originale può contenere l'indirizzo con la chiave
    }
    if (!response.ok) throw errorFor(response.status, text);
    let json;
    try { json = JSON.parse(text); } catch { throw new OrsError('servizio'); }
    memory.set(key, json);
    return json;
  }

  async function places(path, params) {
    const json = await request(`${GEOCODER}/${path}?${new URLSearchParams({ ...params, api_key: apiKey })}`);
    return (json.features ?? []).map((f) => ({
      label: f.properties.label,
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
      country: f.properties.country_a,
    }));
  }

  function directions(points, variantId) {
    return request(DIRECTIONS, {
      method: 'POST',
      headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        coordinates: points.map((p) => [p.lon, p.lat]),
        radiuses: points.map(() => SNAP_RADIUS_M),
        elevation: true,
        ...VARIANTS[variantId].body,
      }),
    });
  }

  return {
    async geocode(text) {
      const found = (await places('search', { text, 'boundary.country': 'ITA', size: 5 }))
        .filter((p) => p.country === 'ITA');
      if (!found.length) {
        throw new OrsError('fuori-italia', 'Nessun luogo trovato in Italia. Prova a scrivere anche il comune.');
      }
      return found;
    },

    async reverse(lat, lon) {
      const [place] = await places('reverse', { 'point.lat': lat, 'point.lon': lon, size: 1 });
      if (place?.country !== 'ITA') throw new OrsError('fuori-italia');
      return place;
    },

    /** Tre varianti di percorso; con `waypoint` passano tutte da quella tappa. */
    async routes(from, to, waypoint = null) {
      if (!waypoint && haversineKm(from, to) < SAME_PLACE_KM) {
        return [{ id: 'veloce', label: VARIANTS.veloce.label, distanceKm: 0, durationMin: 0, coords: [[from.lat, from.lon, null]], cumKm: [0] }];
      }
      const out = [];
      for (const id of Object.keys(VARIANTS)) {
        try {
          out.push(toRoute(await directions(waypoint ? [from, waypoint, to] : [from, to], id), id));
        } catch (err) {
          if (!out.length) throw err; // senza il percorso principale non si prosegue
        }
      }
      return out;
    },

    async via(points, variantId) {
      const json = await directions(points, variantId);
      const route = toRoute(json, variantId);
      route.legs = (json.features[0].properties.segments ?? [])
        .map((s) => ({ distanceKm: (s.distance ?? 0) / 1000, durationMin: (s.duration ?? 0) / 60 }));
      if (route.legs.length !== points.length - 1) throw new OrsError('servizio');
      return route;
    },
  };
}
