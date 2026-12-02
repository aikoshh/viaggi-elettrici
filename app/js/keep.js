// Tiene la chiave al sicuro in più memorie del telefono: iOS ogni tanto ne svuota qualcuna.
// Una "memoria" è { get(): Promise<string>, set(value): Promise<void> }.

const clean = (value) => (typeof value === 'string' ? value.trim() : '');

async function safely(action) {
  try { return await action(); } catch { return undefined; }
}

/**
 * Cerca la chiave: quella della memoria principale, altrimenti la prima trovata nelle altre.
 * Se la trova, la rimette in tutte le memorie che l'hanno persa.
 */
export async function recoverKey(localKey, stores) {
  let key = clean(localKey);
  let recovered = false;
  if (!key) {
    for (const store of stores) {
      key = clean(await safely(() => store.get()));
      if (key) { recovered = true; break; }
    }
  }
  if (key) await saveEverywhere(key, stores);
  return { key, recovered };
}

export async function saveEverywhere(key, stores) {
  const value = clean(key);
  await Promise.all(stores.map((store) => safely(() => store.set(value))));
}

// ---- Memorie del browser ----

const DB = 'viaggi-elettrici-chiave';
const ITEM = 'ors';
const CACHE_NAME = 'chiave-ors'; // nome diverso da quelli del service worker, che cancella i suoi

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('chiave');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const indexedDbStore = {
  async get() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const request = db.transaction('chiave').objectStore('chiave').get(ITEM);
      request.onsuccess = () => resolve(request.result ?? '');
      request.onerror = () => reject(request.error);
    });
  },
  async set(value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('chiave', 'readwrite');
      transaction.objectStore('chiave').put(value, ITEM);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  },
};

const cacheStore = {
  async get() {
    const response = await (await caches.open(CACHE_NAME)).match('/chiave');
    return response ? response.text() : '';
  },
  async set(value) {
    await (await caches.open(CACHE_NAME)).put('/chiave', new Response(value));
  },
};

export const browserStores = () => [indexedDbStore, cacheStore];

/** Chiede a iOS di non cancellare i dati dell'app. Restituisce true, false o null se non si può sapere. */
export async function askForPersistence() {
  if (!navigator.storage?.persist) return null;
  return safely(async () => (await navigator.storage.persisted()) || navigator.storage.persist());
}

/** True se l'app è aperta dall'icona sulla Home (non dentro Safari). */
export const isInstalled = () =>
  Boolean(window.navigator.standalone) || window.matchMedia?.('(display-mode: standalone)').matches === true;
