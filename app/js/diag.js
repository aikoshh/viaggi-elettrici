// Diagnostica: serve a capire che cosa fa la memoria del telefono fra un'apertura e l'altra.
// La chiave non viene mai mostrata: si dice solo se c'è.
import { withTimeout, indexedDbStore, cacheStore, browserStores, isInstalled } from './keep.js';

/** Aggiunge un'apertura alla traccia conservata in una memoria e controlla che resti scritta. */
export async function traceVisit(store, now, timeoutMs) {
  try {
    const raw = await withTimeout(store.get(), timeoutMs);
    let old = null;
    try { old = JSON.parse(raw); } catch { /* vuota o rovinata: si riparte */ }
    const trace = { count: (old?.count ?? 0) + 1, first: old?.first ?? now };
    await withTimeout(store.set(JSON.stringify(trace)), timeoutMs);
    if ((await withTimeout(store.get(), timeoutMs)) !== JSON.stringify(trace)) throw new Error('non conserva ciò che scrivo');
    return { ok: true, ...trace };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function hasValue(store, timeoutMs) {
  try { return (await withTimeout(store.get(), timeoutMs)) ? 'sì' : 'no'; } catch (err) { return err.message; }
}

const localItem = (name, pick = (v) => v) => ({
  get: async () => pick(window.localStorage.getItem(name) ?? ''),
  set: async (value) => window.localStorage.setItem(name, value),
});

const keyInSettings = (raw) => {
  try { return JSON.parse(raw)?.orsKey ?? ''; } catch { return ''; }
};

async function persistence() {
  if (!navigator.storage?.persisted) return 'non disponibile';
  try { return (await withTimeout(navigator.storage.persisted())) ? 'sì' : 'no'; } catch (err) { return err.message; }
}

/** Restituisce le righe da mostrare. Va chiamata prima del recupero, per vedere com'era all'apertura. */
export async function runDiagnostics() {
  const [idbKey, cacheKey] = browserStores();
  const memories = [
    ['Memoria 1', localItem('viaggi-elettrici', keyInSettings), localItem('viaggi-traccia')],
    ['Memoria 2', idbKey, indexedDbStore('traccia')],
    ['Memoria 3', cacheKey, cacheStore('/traccia')],
  ];
  const now = new Date().toLocaleString('it-IT');
  const rows = await Promise.all(memories.map(async ([name, key, trace]) => {
    const present = await hasValue(key);
    const t = await traceVisit(trace, now);
    return `${name}: chiave ${present}; ${t.ok ? `aperture ${t.count}, la prima ${t.first}` : `errore: ${t.error}`}`;
  }));
  const system = /OS (\d+[_\d]*)/.exec(navigator.userAgent)?.[1]?.replaceAll('_', '.') ?? 'non indicata';
  return [
    `Aperta come: ${isInstalled() ? 'app dalla Home' : 'pagina nel browser'}`,
    ...rows,
    `Memoria permanente: ${await persistence()}`,
    `Versione di sistema: ${system}. Diagnostica 1.`,
  ];
}
