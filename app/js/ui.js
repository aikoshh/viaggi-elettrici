// Costruzione dei risultati. Tutti i testi esterni passano da textContent.
import { describeStation } from './map.js';
import { chargeCost } from './trip.js';

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (name === 'class') el.className = value;
    else el.setAttribute(name, value);
  }
  el.append(...children.filter((c) => c !== null && c !== false));
  return el;
}

const number = (value, digits = 0) => value.toLocaleString('it-IT', { maximumFractionDigits: digits, minimumFractionDigits: digits });
// replaceChildren scriverebbe "null": i pezzi assenti vanno tolti.
const fill = (container, ...children) => container.replaceChildren(...children.filter(Boolean));

export const km = (value) => `${number(value)} km`;
export const duration = (minutes) => {
  const total = Math.round(minutes);
  return total >= 60 ? `${Math.floor(total / 60)} h ${total % 60} min` : `${total} min`;
};
const euro = (value) => `circa ${number(value, 2)} €`;
export const date = (iso) => iso.split('-').reverse().join('/');

export function renderResults(container, results, selected, onSelect, waypointLabel = null) {
  fill(container,
    h('h2', {}, results.length > 1 ? 'Percorsi a confronto' : 'Percorso'),
    ...results.map(({ route, plan, costEur }, index) => {
      const rows = plan.ok
        ? [['Distanza', km(route.distanceKm)], ['Guida', duration(plan.driveMin)], ['Ricarica', duration(plan.chargeMin)],
          ['Soste', String(plan.stops.length)], ['Costo ricariche', costEur === null ? 'inserisci una tariffa' : euro(costEur)]]
        : [['Distanza', km(route.distanceKm)]];
      return h('button', { type: 'button', class: 'option', 'aria-pressed': String(index === selected), onclick: () => onSelect(index) },
        h('span', { class: 'option-head' }, h('strong', {}, route.label),
          h('span', { class: 'option-time' }, plan.ok ? duration(plan.totalMin) : 'Nessun piano')),
        h('dl', {}, ...rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))));
    }),
    waypointLabel ? h('p', { class: 'hint' }, `Tutti i percorsi passano da: ${waypointLabel}.`) : null,
    results.interrupted ? h('p', { class: 'notice' }, `Non ho completato gli altri percorsi. ${results.interrupted}`)
      : results.length === 1 ? h('p', { class: 'hint' }, 'Non ho trovato alternative abbastanza diverse.') : null,
    h('p', { class: 'hint' }, 'Il tempo totale comprende ricariche e 5 minuti per sosta. Tempi senza traffico; consumi, ricariche e costi sono stime.'),
  );
}

function battery(have, after = have) {
  const el = h('div', { class: 'battery', 'aria-hidden': 'true' }, h('span', { class: 'have' }), h('span', { class: 'added' }));
  el.firstChild.style.width = `${Math.max(0, have)}%`;
  el.lastChild.style.width = `${Math.max(0, after - have)}%`;
  return el;
}

function backupText(backup) {
  if (!backup) return 'Riserva: nessuna riserva raggiungibile e controllata.';
  return `Riserva: ${backup.name}, al km ${number(backup.atKm)} del percorso stimato (${backup.verified ? 'controllata sul percorso' : 'stimata, non controllata sulla strada'}).`;
}

/** Costruisce le voci della striscia e inserisce la tappa intermedia al suo chilometro. */
function withWaypoint(stops, waypoint, build) {
  const rows = stops.map(build);
  if (!waypoint || waypoint.km === null || waypoint.km === undefined) return rows;
  const at = stops.findIndex((s) => s.atKm > waypoint.km);
  rows.splice(at === -1 ? rows.length : at, 0, h('li', { class: 'via' },
    h('h3', {}, waypoint.label),
    h('p', { class: 'km' }, `Tappa intermedia, km ${number(waypoint.km)}`)));
  return rows;
}

export function renderDetail(container, { route, plan }, ctx) {
  if (!plan.ok) {
    container.replaceChildren(
      h('h2', {}, 'Con queste scelte non si arriva'),
      h('p', { class: 'notice' }, `Il tratto critico va dal km ${number(plan.criticalFromKm)} al km ${number(plan.criticalToKm)}.`),
      h('ul', {}, ...plan.suggestions.map((s) => h('li', {}, s))),
    );
    return;
  }
  const strip = h('ol', { class: 'strip' },
    h('li', {}, h('h3', {}, ctx.fromLabel), h('p', {}, `Batteria alla partenza: ${ctx.startPct}%`), battery(ctx.startPct)),
    ...withWaypoint(plan.stops, ctx.waypoint, (stop, i) => {
      const cost = chargeCost({ kWhCharged: stop.kWh }, ctx.eurPerKWh);
      return h('li', { class: 'stop' },
        h('h3', {}, stop.station.name),
        h('p', { class: 'km' }, `Km ${number(stop.atKm)}, ${km(stop.legKm)} dalla ${i ? 'sosta precedente' : 'partenza'}`),
        h('p', {}, h('strong', {}, `Arrivi con circa ${stop.arrivePct}%, riparti con circa ${stop.departPct}%`)),
        battery(stop.arrivePct, stop.departPct),
        h('p', {}, `Circa ${duration(stop.chargeMin)} di ricarica e ${number(stop.kWh)} kWh${cost === null ? '' : `, ${euro(cost)}`}`),
        h('p', { class: 'km' }, describeStation(stop.station)),
        h('p', { class: 'km' }, backupText(stop.backup)),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'secondary', onclick: () => ctx.onExclude(stop.station) }, 'Escludi e ricalcola')));
    }),
    h('li', {}, h('h3', {}, ctx.toLabel), h('p', { class: 'km' }, `Km ${number(route.distanceKm)}`),
      h('p', {}, h('strong', {}, `Arrivi con circa ${plan.arrivalPct}%`)), battery(plan.arrivalPct)),
  );

  const tariff = h('input', { id: 'detail-tariff', inputmode: 'decimal', value: ctx.eurPerKWh === null ? '' : String(ctx.eurPerKWh).replace('.', ',') });
  const total = chargeCost(plan, ctx.eurPerKWh);

  fill(container,
    h('h2', {}, `Il viaggio: ${route.label.toLowerCase()}`),
    h('p', { class: 'hint' }, 'Batteria, tempi, energia e costi sono stime: in viaggio segui i dati dell’auto.'),
    ...plan.warnings.map((w) => h('p', { class: 'notice' }, w)),
    plan.stops.length ? null : h('p', {}, 'Nessuna sosta necessaria.'),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: ctx.onShowMap }, 'Vedi sulla mappa')),
    strip,
    h('p', {}, total === null ? 'Costo delle ricariche in viaggio: inserisci una tariffa.'
      : `Costo delle ricariche in viaggio: ${euro(total)}, esclusa l'energia già in batteria.`),
    h('label', { for: 'detail-tariff' }, 'Tariffa indicativa in €/kWh'),
    h('div', { class: 'tariff' }, tariff,
      h('button', { type: 'button', class: 'secondary', onclick: () => ctx.onTariff(tariff.value) }, 'Aggiorna il costo')),
    h('p', { class: 'hint' }, ctx.tariffDate ? `Tariffa inserita il ${date(ctx.tariffDate)}.` : ''),
    h('p', { class: 'hint' }, `Elenco Supercharger del ${date(ctx.stationsDate)}. Prima di partire controlla posti liberi e prezzi nell'app Tesla.`),
  );
}
