// Stime di consumo e ricarica. Funzioni pure.
const UNKNOWN_STATION_KW = 150; // potenza ipotizzata quando la stazione non la indica
const CLIMB_EFFICIENCY = 0.9;
const REGEN_EFFICIENCY = 0.65;
const CAUTIOUS_FACTOR = 1.15;

/** Energia in kWh per un tratto; può essere negativa (recupero in discesa). */
export function segmentKWh({ km, ascentM, descentM }, model, whPerKm) {
  const hills = (model.massKg * 9.81 * (ascentM / CLIMB_EFFICIENCY - descentM * REGEN_EFFICIENCY)) / 3.6e6;
  return (km * whPerKm) / 1000 + hills;
}

export function consumptionFor(model, style, customWhPerKm) {
  if (style === 'personalizzato') {
    if (!(customWhPerKm > 0)) throw new Error('Inserisci il consumo personalizzato in Wh/km.');
    return customWhPerKm;
  }
  return style === 'prudente' ? Math.round(model.whPerKm * CAUTIOUS_FACTOR) : model.whPerKm;
}

function curveKW(curve, pct) {
  if (pct <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [p1, kw1] = curve[i];
    if (pct <= p1) {
      const [p0, kw0] = curve[i - 1];
      return kw0 + ((kw1 - kw0) * (pct - p0)) / (p1 - p0);
    }
  }
  return curve[curve.length - 1][1];
}

/** Minuti per andare da fromPct a toPct, integrando a passi di al massimo 1%. */
export function chargeMinutes(model, fromPct, toPct, stationKW) {
  let minutes = 0;
  for (let pct = fromPct; pct < toPct - 1e-9; pct += 1) {
    const step = Math.min(1, toPct - pct);
    const kw = Math.min(curveKW(model.curve, pct + step / 2), model.maxChargeKW, stationKW ?? UNKNOWN_STATION_KW);
    minutes += ((model.usableKWh * step) / 100 / kw) * 60;
  }
  return minutes;
}
