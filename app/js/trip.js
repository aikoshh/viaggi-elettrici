// Percorsi, piano delle soste e verifica delle deviazioni sulle distanze reali.
import { stationsAlong } from './geo.js';
import { planTrip } from './planner.js';

const MAX_ATTEMPTS = 3;
const SIMILAR = 0.02;

export const chargeCost = (plan, eurPerKWh) =>
  eurPerKWh === null || eurPerKWh === undefined ? null : Math.round(plan.kWhCharged * eurPerKWh * 100) / 100;

const similar = (a, b) => Math.abs(a - b) <= SIMILAR * Math.max(a, b);
const distinct = (routes) => routes.filter((r, i) =>
  !routes.slice(0, i).some((o) => similar(o.distanceKm, r.distanceKm) && similar(o.durationMin, r.durationMin)));

/** Posizione della tappa intermedia lungo il percorso (il percorso passa da lì). */
function waypointKm(route, waypoint) {
  return waypoint ? stationsAlong(route, [{ ...waypoint, id: 'tappa' }], Infinity)[0]?.atKm ?? null : null;
}

/** Soste e tappa nell'ordine in cui si incontrano: i punti da cui far passare il percorso. */
function itinerary(stops, waypoint, viaKm) {
  const items = stops.map((s) => ({ stop: s, point: s.station, atKm: s.atKm, offsetKm: s.station.offsetKm }));
  if (waypoint && viaKm !== null) {
    const item = { stop: null, point: waypoint, atKm: viaKm, offsetKm: 0 };
    const next = items.findIndex((i) => i.atKm > viaKm);
    items.splice(next === -1 ? items.length : next, 0, item);
  }
  return items;
}

/** La stazione che per strada costa più di quanto stimato (la tappa non si può escludere). */
function worstDetour(items, legs, totalKm) {
  const points = [{ atKm: 0, offsetKm: 0 }, ...items, { atKm: totalKm, offsetKm: 0 }];
  const excess = legs.map((leg, i) =>
    leg.distanceKm - (points[i + 1].atKm - points[i].atKm + points[i].offsetKm + points[i + 1].offsetKm));
  let worst = -1;
  items.forEach((item, i) => {
    if (item.stop && (worst === -1 || excess[i] + excess[i + 1] > excess[worst] + excess[worst + 1])) worst = i;
  });
  return items[worst].stop.station.id;
}

async function verifiedPlan({ ors, from, to, route, candidates, rules, waypoint }) {
  const excluded = new Set(rules.excludedIds);
  const viaKm = waypointKm(route, waypoint);
  let chosen = null; // soste da ricontrollare dopo che il piano reale ne ha tolta una
  let estimate = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (!chosen) {
      estimate = planTrip({ ...rules, route, candidates, excludedIds: excluded });
      if (!estimate.ok || !estimate.stops.length) return { route, plan: estimate, estimate, viaKm };
      chosen = estimate.stops;
    }
    const items = itinerary(chosen, waypoint, viaKm);
    const real = await ors.via([from, ...items.map((i) => i.point), to], route.id);
    let km = 0;
    let realViaKm = null;
    const onRoute = [];
    items.forEach((item, i) => {
      km += real.legs[i].distanceKm;
      if (item.stop) onRoute.push({ ...item.stop.station, atKm: km, offsetKm: 0, offsetMin: 0 });
      else realViaKm = km;
    });
    const plan = planTrip({ ...rules, route: real, candidates: onRoute, excludedIds: new Set() });
    if (plan.ok && plan.stops.length === chosen.length) {
      return { route: real, plan, estimate, viaKm: realViaKm };
    }
    if (plan.ok) {
      const kept = new Set(plan.stops.map((s) => s.station.id));
      chosen = chosen.filter((s) => kept.has(s.station.id));
      if (!chosen.length) return { route, plan: unverified(route), estimate, viaKm };
    } else {
      excluded.add(worstDetour(items, real.legs, route.distanceKm));
      chosen = null;
    }
  }
  return { route, plan: unverified(route), estimate, viaKm };
}

const unverified = (route) => ({
  ok: false,
  criticalFromKm: 0,
  criticalToKm: route.distanceKm,
  suggestions: ['Per strada le deviazioni sono più lunghe del previsto: aumenta la carica alla partenza o escludi una stazione e riprova.'],
});

/** Controlla sulla strada che ogni riserva sia raggiungibile; se non si può controllare resta "stimata". */
async function checkBackups({ ors, from, route, plan, estimate, rules, waypoint, viaKm }) {
  let previous = { point: from, departPct: rules.startPct, atKm: 0 };
  for (const stop of plan.stops) {
    const backup = estimate.stops.find((s) => s.station.id === stop.station.id)?.backup ?? null;
    stop.backup = null;
    if (backup) {
      try {
        // Se la tappa intermedia sta fra la sosta precedente e la riserva, il percorso passa da lì.
        const throughWaypoint = waypoint && viaKm !== null && viaKm > previous.atKm && viaKm < backup.atKm;
        const leg = await ors.via([previous.point, ...(throughWaypoint ? [waypoint] : []), backup], route.id);
        const reach = planTrip({ ...rules, route: leg, candidates: [], excludedIds: new Set(), startPct: previous.departPct, minDestPct: rules.minStopPct });
        if (reach.ok) stop.backup = { ...backup, verified: true };
      } catch (err) {
        if (err.code !== 'nessun-percorso') stop.backup = { ...backup, verified: false };
      }
    }
    previous = { point: stop.station, departPct: stop.departPct, atKm: stop.atKm };
  }
}

export async function planAllRoutes({ ors, from, to, waypoint = null, stations, eurPerKWh = null, excludedIds = new Set(), ...car }) {
  const rules = { ...car, excludedIds };
  const results = [];
  for (const base of distinct(await ors.routes(from, to, waypoint))) {
    try {
      const candidates = stationsAlong(base, stations);
      const { route, plan, estimate, viaKm } = await verifiedPlan({ ors, from, to, route: base, candidates, rules, waypoint });
      if (plan.ok) await checkBackups({ ors, from, route, plan, estimate, rules, waypoint, viaKm });
      results.push({ route, plan, costEur: plan.ok ? chargeCost(plan, eurPerKWh) : null, waypointKm: viaKm });
    } catch (err) {
      if (!results.length) throw err;
      results.interrupted = err.message; // le varianti già pronte restano visibili, con il motivo
      break;
    }
  }
  return results;
}
