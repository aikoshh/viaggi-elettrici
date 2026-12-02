// Preferenze conservate solo sul telefono.
import { MODELS, DEFAULT_MODEL_ID } from './models.js';

const KEY = 'viaggi-elettrici';
const STYLES = ['prudente', 'normale', 'personalizzato'];

export const LIMITS = {
  startPct: { min: 1, max: 100 },
  minStopPct: { min: 0, max: 60 },
  minDestPct: { min: 0, max: 90 },
  customWhPerKm: { min: 80, max: 450 },
  eurPerKWh: { min: 0, max: 5 },
};

const DEFAULTS = {
  modelId: DEFAULT_MODEL_ID, startPct: 80, minStopPct: 15, minDestPct: 15,
  style: 'normale', customWhPerKm: null, eurPerKWh: null, tariffDate: null, orsKey: '',
};

export function parseNumber(text, { min, max }) {
  const clean = String(text).trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(clean)) throw new Error('Scrivi un numero, per esempio 0,50 oppure 80.');
  const value = Number(clean);
  if (value < min || value > max) throw new Error(`Il valore deve essere fra ${min} e ${max}.`);
  return value;
}

/** Percentuali intere senza mai indebolire la scelta: partenza per difetto, minimi per eccesso. */
export const toWholePercent = (name, value) => (name === 'startPct' ? Math.floor(value) : Math.ceil(value));

const inRange = (value, { min, max }) => typeof value === 'number' && value >= min && value <= max;

function sanitize(raw) {
  const s = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return s;
  if (MODELS.some((m) => m.id === raw.modelId)) s.modelId = raw.modelId;
  if (STYLES.includes(raw.style)) s.style = raw.style;
  for (const [name, limits] of Object.entries(LIMITS)) {
    if (inRange(raw[name], limits)) s[name] = raw[name];
  }
  if (typeof raw.tariffDate === 'string' && s.eurPerKWh !== null) s.tariffDate = raw.tariffDate;
  if (typeof raw.orsKey === 'string') s.orsKey = raw.orsKey.trim();
  return s;
}

export function loadSettings(storage) {
  try {
    return sanitize(JSON.parse(storage.getItem(KEY)));
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(storage, settings, today = new Date().toISOString().slice(0, 10)) {
  const previous = loadSettings(storage);
  const next = sanitize(settings);
  if (next.eurPerKWh === null) next.tariffDate = null;
  else if (next.eurPerKWh !== previous.eurPerKWh || !next.tariffDate) next.tariffDate = today;
  try {
    storage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Navigazione privata o spazio esaurito: le scelte valgono solo finché l'app resta aperta.
  }
  return next;
}
