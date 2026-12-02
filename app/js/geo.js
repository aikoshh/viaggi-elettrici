// Distanze e ricerca delle stazioni lungo un percorso.
const EARTH_KM = 6371;
const ROAD_FACTOR = 1.3; // la strada è più lunga della linea d'aria (stima)
const DETOUR_KMH = 40;
const RAD = Math.PI / 180;

export function haversineKm(a, b) {
  const h = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

// Proiezione piana locale: sufficiente per distanze di pochi chilometri.
function nearestOnSegment(p, a, b) {
  const kx = Math.cos(p.lat * RAD) * RAD * EARTH_KM;
  const ky = RAD * EARTH_KM;
  const ax = (a[1] - p.lon) * kx, ay = (a[0] - p.lat) * ky;
  const dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * ky;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  return { distKm: Math.hypot(ax + t * dx, ay + t * dy), t };
}

export function stationsAlong(route, stations, maxStraightKm = 5) {
  const out = [];
  for (const s of stations) {
    let best = null;
    for (let i = 1; i < route.coords.length; i++) {
      const { distKm, t } = nearestOnSegment(s, route.coords[i - 1], route.coords[i]);
      if (!best || distKm < best.distKm) {
        best = { distKm, atKm: route.cumKm[i - 1] + t * (route.cumKm[i] - route.cumKm[i - 1]) };
      }
    }
    if (best && best.distKm <= maxStraightKm) {
      const offsetKm = best.distKm * ROAD_FACTOR;
      out.push({ ...s, atKm: best.atKm, offsetKm, offsetMin: (offsetKm / DETOUR_KMH) * 60 });
    }
  }
  return out.sort((a, b) => a.atKm - b.atKm);
}
