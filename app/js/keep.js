// Tiene la chiave al sicuro in più memorie del telefono: iOS ogni tanto ne svuota qualcuna.
// Una "memoria" è { get(): Promise<string>, set(value): Promise<void> }.

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

const TIMEOUT_MS = 4000; // su iPhone una memoria può non rispondere mai

export function withTimeout(promise, ms = TIMEOUT_MS) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('non risponde')), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function safely(action, ms) {
  try { return await withTimeout(action(), ms); } catch { return undefined; }
}

/**
 * Cerca la chiave: quella della memoria principale, altrimenti la prima trovata nelle altre.
 * Se la trova, la rimette in tutte le memorie che l'hanno persa.
 */
export async function recoverKey(localKey, stores, timeoutMs) {
  let key = clean(localKey);
  let recovered = false;
  if (!key) {
    for (const store of stores) {
      key = clean(await safely(() => store.get(), timeoutMs));
      if (key) { recovered = true; break; }
    }
  }
  if (key) await saveEverywhere(key, stores, timeoutMs);
  return { key, recovered };
}

export async function saveEverywhere(key, stores, timeoutMs) {
  const value = clean(key);
  await Promise.all(stores.map((store) => safely(() => store.set(value), timeoutMs)));
}

/** La chiave ritrovata si usa solo se nel frattempo non ce n'è già una: altrimenti null. */
export const keyToApply = (currentKey, foundKey) => (!clean(currentKey) && clean(foundKey) ? clean(foundKey) : null);

// ---- Memorie del browser ----

const DB = 'viaggi-elettrici-chiave';
const CACHE_NAME = 'chiave-ors'; // nome diverso da quelli del service worker, che cancella i suoi

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('chiave');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const indexedDbStore = (item) => ({
  async get() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const request = db.transaction('chiave').objectStore('chiave').get(item);
      request.onsuccess = () => resolve(request.result ?? '');
      request.onerror = () => reject(request.error);
    });
  },
  async set(value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('chiave', 'readwrite');
      transaction.objectStore('chiave').put(value, item);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  },
});

export const cacheStore = (path) => ({
  async get() {
    const response = await (await caches.open(CACHE_NAME)).match(path);
    return response ? response.text() : '';
  },
  async set(value) {
    await (await caches.open(CACHE_NAME)).put(path, new Response(value));
  },
});

export const browserStores = () => [indexedDbStore('ors'), cacheStore('/chiave')];

/** Chiede a iOS di non cancellare i dati dell'app. Restituisce true, false o null se non si può sapere. */
export async function askForPersistence() {
  if (!navigator.storage?.persist) return null;
  return safely(async () => (await navigator.storage.persisted()) || navigator.storage.persist());
}

/** True se l'app è aperta dall'icona sulla Home (non dentro Safari). */
export const isInstalled = () =>
  Boolean(window.navigator.standalone) || window.matchMedia?.('(display-mode: standalone)').matches === true;
