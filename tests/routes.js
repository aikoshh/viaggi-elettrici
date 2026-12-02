// Percorsi e stazioni sintetici per i test.
const KM_PER_DEG = 111.195;

/** Percorso rettilineo verso nord a 100 km/h. ele(km) dà la quota in metri. */
export function straightRoute(distanceKm, { stepKm = 5, ele = () => 0 } = {}) {
  const kms = [];
  for (let km = 0; km < distanceKm; km += stepKm) kms.push(km);
  kms.push(distanceKm);
  return {
    id: 'veloce', label: 'Più veloce', distanceKm, durationMin: distanceKm * 0.6,
    coords: kms.map((km) => [42 + km / KM_PER_DEG, 12, ele(km)]), cumKm: kms,
  };
}

/** Stazione a una certa progressiva, spostata a est di eastKm. */
export const station = (id, atKm, eastKm = 0, extra = {}) => {
  const lat = 42 + atKm / KM_PER_DEG;
  return { id, name: id, lat, lon: 12 + eastKm / (KM_PER_DEG * Math.cos((lat * Math.PI) / 180)), stalls: 8, powerKW: 250, ...extra };
};

export const candidate = (id, atKm, extra = {}) => ({ ...station(id, atKm), atKm, offsetKm: 0, offsetMin: 0, ...extra });
