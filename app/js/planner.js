// Scelta delle soste: programmazione dinamica sugli stati (stazione, percentuale di arrivo intera).
import { segmentKWh, chargeMinutes } from './energy.js';
import { haversineKm } from './geo.js';

const STOP_MIN = 5;           // tempo fisso per ogni sosta
const USUAL_MAX_PCT = 80;
const OVER_80_PENALTY = 10000; // pesa solo sulla scelta, non sui tempi mostrati
const ELEVATION_STEP_M = 10;   // variazioni di quota più piccole sono considerate rumore
const EPS = 1e-9;

/** Energia consumata dall'inizio del percorso fino a ogni suo punto. */
function energyProfile(route, model, whPerKm) {
  const kwh = [0];
  let ref = route.coords[0]?.[2] ?? null;
  let total = 0;
  for (let i = 1; i < route.coords.length; i++) {
    const ele = route.coords[i][2] ?? null;
    let ascentM = 0, descentM = 0;
    if (ele !== null && ref === null) ref = ele;
    if (ele !== null && Math.abs(ele - ref) >= ELEVATION_STEP_M) {
      ascentM = Math.max(0, ele - ref);
      descentM = Math.max(0, ref - ele);
      ref = ele;
    }
    total += segmentKWh({ km: route.cumKm[i] - route.cumKm[i - 1], ascentM, descentM }, model, whPerKm);
    kwh.push(total);
  }
  const at = (km) => {
    let i = 1;
    while (i < route.cumKm.length - 1 && route.cumKm[i] < km) i++;
    if (route.cumKm.length < 2) return 0;
    const span = route.cumKm[i] - route.cumKm[i - 1];
    const t = span ? Math.max(0, Math.min(1, (km - route.cumKm[i - 1]) / span)) : 0;
    return kwh[i - 1] + t * (kwh[i] - kwh[i - 1]);
  };
  return { kwh, at };
}

export function planTrip({ route, candidates, model, whPerKm, startPct, minStopPct, minDestPct, excludedIds = new Set() }) {
  const profile = energyProfile(route, model, whPerKm);
  const usable = candidates.filter((c) => !excludedIds.has(c.id) && c.atKm <= route.distanceKm + EPS)
    .sort((a, b) => a.atKm - b.atKm);
  const nodes = [
    { atKm: 0, offsetKm: 0, offsetMin: 0 },
    ...usable.map((c) => ({ ...c, station: c })),
    { atKm: route.distanceKm, offsetKm: 0, offsetMin: 0, isEnd: true },
  ];
  const end = nodes.length - 1;
  const pctOf = (kwh) => (kwh / model.usableKWh) * 100;
  const offsetKWh = (n) => segmentKWh({ km: n.offsetKm, ascentM: 0, descentM: 0 }, model, whPerKm);
  const energyAt = nodes.map((n) => profile.at(n.atKm));

  // Per ogni arco: percentuale consumata all'arrivo e nel punto più basso lungo la strada.
  // I valori "cap" sono i tetti dovuti alla batteria piena: l'energia recuperata oltre il 100% si perde.
  const edges = new Map();
  function edge(i, j) {
    const key = i * nodes.length + j;
    if (!edges.has(key)) {
      const a = nodes[i], b = nodes[j];
      const out = offsetKWh(a);
      // Consumo progressivo lungo l'arco: massimo, minimo e maggiore risalita dopo un minimo.
      let highest = Math.max(0, out), lowest = Math.min(0, out), drawUp = Math.max(0, out);
      const visit = (used) => {
        highest = Math.max(highest, used);
        lowest = Math.min(lowest, used);
        drawUp = Math.max(drawUp, used - lowest);
      };
      for (let k = 0; k < route.cumKm.length; k++) {
        if (route.cumKm[k] > a.atKm && route.cumKm[k] < b.atKm) visit(out + profile.kwh[k] - energyAt[i]);
      }
      const along = out + energyAt[j] - energyAt[i];
      visit(along);
      const arrive = along + offsetKWh(b);
      visit(arrive);
      edges.set(key, {
        usePct: pctOf(arrive),
        worstPct: pctOf(highest),
        capEndPct: 100 - pctOf(arrive - lowest),
        capWorstPct: 100 - pctOf(drawUp),
      });
    }
    return edges.get(key);
  }

  /** Percentuale di arrivo (intera, per difetto) oppure null se l'arco non è percorribile. */
  function arrival(i, j, departPct) {
    const { usePct, worstPct, capEndPct, capWorstPct } = edge(i, j);
    const atEnd = nodes[j].isEnd;
    const arrivePct = Math.floor(Math.min(departPct - usePct, capEndPct) + EPS);
    const pathMin = atEnd ? Math.min(minStopPct, minDestPct) : minStopPct;
    if (Math.min(departPct - worstPct, capWorstPct) < pathMin - EPS) return null;
    return arrivePct >= (atEnd ? minDestPct : minStopPct) ? arrivePct : null;
  }

  const follows = (i, j) => nodes[j].isEnd || nodes[j].atKm > nodes[i].atKm + EPS;

  function search(allowOver80) {
    const states = nodes.map(() => new Map()); // percentuale di arrivo -> { cost, prev }
    const relax = (j, pct, cost, prev) => {
      const old = states[j].get(pct);
      if (!old || cost < old.cost - EPS) states[j].set(pct, { cost, prev });
    };
    for (let i = 0; i < end; i++) {
      // Per ogni percentuale di ripartenza, il modo meno costoso di ottenerla.
      const departures = new Map();
      if (i === 0) {
        departures.set(startPct, { cost: 0, arrivePct: null });
      } else {
        for (const [arrivePct, state] of states[i]) {
          for (let d = Math.max(0, arrivePct + 1); d <= 100; d++) {
            if (d > USUAL_MAX_PCT && !allowOver80) break;
            const cost = state.cost + STOP_MIN + 2 * nodes[i].offsetMin +
              chargeMinutes(model, Math.max(0, arrivePct), d, nodes[i].powerKW);
            if (!departures.has(d) || cost < departures.get(d).cost) departures.set(d, { cost, arrivePct });
          }
        }
      }
      for (const [departPct, from] of departures) {
        for (let j = i + 1; j <= end; j++) {
          if (!follows(i, j)) continue;
          const arrivePct = arrival(i, j, departPct);
          if (arrivePct === null) continue;
          let penalty = 0;
          if (i > 0 && departPct > USUAL_MAX_PCT) {
            if (arrival(i, j, USUAL_MAX_PCT) !== null) continue; // l'80% bastava
            penalty = OVER_80_PENALTY;
          }
          relax(j, arrivePct, from.cost + penalty, { node: i, departPct, arrivePct: from.arrivePct });
        }
      }
    }
    let best = null;
    for (const [pct, state] of states[end]) {
      if (!best || state.cost < best.cost - EPS || (Math.abs(state.cost - best.cost) <= EPS && pct > best.pct)) {
        best = { pct, ...state };
      }
    }
    return best && { best, states };
  }

  const found = search(false) ?? search(true);
  if (!found) return failure();

  const chain = [];
  for (let prev = found.best.prev; prev.node > 0;) {
    chain.unshift(prev);
    prev = found.states[prev.node].get(prev.arrivePct).prev;
  }

  const warnings = [];
  if (route.coords.some((c) => c[2] === null || c[2] === undefined)) {
    warnings.push('Quote non disponibili per questo percorso: il dislivello non è considerato.');
  }
  let previous = { index: 0, departPct: startPct };
  const stops = chain.map((step) => {
    const node = nodes[step.node];
    const stop = {
      station: node.station,
      atKm: node.atKm,
      legKm: node.atKm - nodes[previous.index].atKm,
      arrivePct: step.arrivePct,
      departPct: step.departPct,
      chargeMin: chargeMinutes(model, Math.max(0, step.arrivePct), step.departPct, node.powerKW),
      kWh: ((step.departPct - step.arrivePct) / 100) * model.usableKWh,
      backup: backupFor(previous, step.node),
    };
    if (node.powerKW === null) warnings.push(`Potenza non indicata per "${node.name}": ipotizzati al massimo 150 kW.`);
    if (step.departPct > USUAL_MAX_PCT) {
      warnings.push(`A "${node.name}" serve caricare fino al ${step.departPct}% (oltre l'80% la ricarica è lenta).`);
    }
    previous = { index: step.node, departPct: step.departPct };
    return stop;
  });

  function backupFor(from, primaryIndex) {
    const primary = nodes[primaryIndex];
    let choice = null;
    for (let j = from.index + 1; j < end; j++) {
      if (j === primaryIndex || !follows(from.index, j) || arrival(from.index, j, from.departPct) === null) continue;
      const distance = haversineKm(primary, nodes[j]);
      if (!choice || distance < choice.distance) choice = { distance, station: nodes[j].station };
    }
    return choice?.station ?? null;
  }

  function failure() {
    // Fin dove si arriva anche caricando al 100% a ogni sosta.
    const reached = new Set([0]);
    for (let i = 0; i < end; i++) {
      if (!reached.has(i)) continue;
      for (let j = i + 1; j < end; j++) {
        if (follows(i, j) && arrival(i, j, i === 0 ? startPct : 100) !== null) reached.add(j);
      }
    }
    const criticalFromKm = Math.max(...[...reached].map((i) => nodes[i].atKm));
    const next = nodes.find((n) => n.atKm > criticalFromKm + EPS);
    const suggestions = [];
    if (startPct < 100) suggestions.push('Aumenta la carica alla partenza.');
    if (minStopPct > 5 || minDestPct > 5) suggestions.push('Abbassa il minimo di batteria, con prudenza.');
    if (whPerKm > model.whPerKm) suggestions.push('Se è realistico, scegli un consumo meno prudente.');
    if (excludedIds.size) suggestions.push('Riattiva le stazioni escluse.');
    return { ok: false, criticalFromKm, criticalToKm: next ? next.atKm : route.distanceKm, suggestions };
  }

  const driveMin = route.durationMin + stops.reduce((sum, s) => sum + 2 * s.station.offsetMin, 0);
  const chargeMin = stops.reduce((sum, s) => sum + s.chargeMin, 0);
  return {
    ok: true,
    stops,
    driveMin,
    chargeMin,
    totalMin: driveMin + chargeMin + STOP_MIN * stops.length,
    kWhCharged: stops.reduce((sum, s) => sum + s.kWh, 0),
    arrivalPct: found.best.pct,
    warnings,
  };
}
