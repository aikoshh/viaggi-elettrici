// Dati da EV Database (consultato il 1 dicembre 2026). Capacità, massa, potenza massima e tempo 10-80% sono
// quelli della pagina citata (diversi valori sono stime del sito). whPerKm è la media fra consumo autostradale
// con clima mite e freddo (prove del sito a 110 km/h). La curva di ricarica NON è pubblicata: è una forma
// approssimata, tarata sul tempo 10-80%.
const ev = (path) => `EV Database, https://ev-database.org/car/${path} (consultato il 2026-12-01)`;
const NOTE = 'Valori indicativi: curva di ricarica approssimata, batteria considerata nuova. A 130 km/h si consuma di più.';

const CURVE_250 = [[0, 180], [10, 240], [20, 220], [30, 175], [40, 140], [50, 115], [60, 90], [70, 72], [80, 55], [90, 38], [100, 12]];
const CURVE_175 = [[0, 150], [10, 170], [20, 165], [30, 145], [40, 122], [50, 103], [60, 82], [70, 66], [80, 48], [90, 33], [100, 10]];

export const DEFAULT_MODEL_ID = 'model3-lr-awd';

export const MODELS = [
  { id: 'model3-rwd', name: 'Model 3 RWD', usableKWh: 60, whPerKm: 162, massKg: 1847, maxChargeKW: 175, minutes10to80: 24, curve: CURVE_175, source: ev('3403/Tesla-Model-3-RWD'), note: NOTE },
  { id: 'model3-lr-awd', name: 'Model 3 Long Range AWD', usableKWh: 75, whPerKm: 189, massKg: 1919, maxChargeKW: 250, minutes10to80: 27, curve: CURVE_250, source: ev('1591/Tesla-Model-3-Long-Range-AWD'), note: `${NOTE} Valori della versione 2021-2023, la più prudente: dal 2023 i consumi indicati sono più bassi e alcune versioni hanno 79 kWh.` },
  { id: 'model3-performance', name: 'Model 3 Performance', usableKWh: 79, whPerKm: 188, massKg: 1929, maxChargeKW: 250, minutes10to80: 28, curve: CURVE_250, source: ev('3332/Tesla-Model-3-Performance'), note: NOTE },
  { id: 'modely-rwd', name: 'Model Y RWD', usableKWh: 60, whPerKm: 196, massKg: 1981, maxChargeKW: 175, minutes10to80: 24, curve: CURVE_175, source: ev('3741/Tesla-Model-Y-RWD'), note: NOTE },
  { id: 'modely-lr-awd', name: 'Model Y Long Range AWD', usableKWh: 75, whPerKm: 208, massKg: 2054, maxChargeKW: 250, minutes10to80: 27, curve: CURVE_250, source: ev('1619/Tesla-Model-Y-Long-Range-AWD'), note: NOTE },
  { id: 'modely-performance', name: 'Model Y Performance', usableKWh: 79, whPerKm: 212, massKg: 2108, maxChargeKW: 250, minutes10to80: 28, curve: CURVE_250, source: ev('3269/Tesla-Model-Y-Performance'), note: NOTE },
];
