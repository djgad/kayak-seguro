// v0.6 — "Mapa de pique": zonas de ~500 m (celdas de 0,005°) con capturas de todos los pescadores que comparten,
// sin nombres ni puntos exactos (RPC catch_zones). Lógica pura (sin React Native) para probarla con node --test:
// límites de cada celda, área consultada (máx. 2°), combinación por celda ("Todas"), intensidad, franjas horarias,
// "mejor horario" y geometría del histograma de 24 horas.
'use strict';

const { speciesKey, SPECIES_STYLE, SPECIES_KEYS } = require('./logic');

const CELL_DEG = 0.005; // ~500 m
const HALF_CELL = CELL_DEG / 2;
const MAX_BOX_DEG = 2; // máximo que acepta catch_zones por lado
const PIQUE_DAYS = [7, 30, 90];
const DEFAULT_DAYS = 30;
const MIN_COUNT = 2;
const BOUNDS_DEBOUNCE_MS = 600;
const NOT_LIVE_TEXT = 'Esta función se activa pronto.';

// 8 franjas de 3 horas: 00–03 … 21–24 (hora de Chile)
const HOUR_BANDS = Array.from({ length: 8 }, (_, i) => {
  const from = i * 3;
  const to = from + 3;
  const p = (n) => String(n).padStart(2, '0');
  return { id: i, from, to, label: `${p(from)}–${p(to)}` };
});

const num = (v) => {
  const n = typeof v === 'number' ? v : v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
};

const round = (v, d = 5) => Math.round(v * 10 ** d) / 10 ** d;

// Rectángulo de Leaflet de una celda: [[sur, oeste], [norte, este]] (centro ± 0,0025°)
function cellBounds(cellLat, cellLon) {
  const lat = num(cellLat);
  const lon = num(cellLon);
  if (lat === null || lon === null) return null;
  return [
    [round(lat - HALF_CELL), round(lon - HALF_CELL)],
    [round(lat + HALF_CELL), round(lon + HALF_CELL)],
  ];
}

// Área visible del mapa -> parámetros de catch_zones, recortada a 2° por lado alrededor del centro.
// b: { south, west, north, east }. Devuelve null si no es válida.
function clampBounds(b, maxDeg = MAX_BOX_DEG) {
  if (!b) return null;
  let s = num(b.south);
  let n = num(b.north);
  let w = num(b.west);
  let e = num(b.east);
  if ([s, n, w, e].some((v) => v === null)) return null;
  if (s > n) [s, n] = [n, s];
  if (w > e) [w, e] = [e, w];
  s = Math.max(-90, s);
  n = Math.min(90, n);
  w = Math.max(-180, w);
  e = Math.min(180, e);
  const limit = maxDeg - 1e-6;
  let clamped = false;
  if (n - s > limit) {
    const c = (n + s) / 2;
    s = c - limit / 2;
    n = c + limit / 2;
    clamped = true;
  }
  if (e - w > limit) {
    const c = (e + w) / 2;
    w = c - limit / 2;
    e = c + limit / 2;
    clamped = true;
  }
  return { minLat: round(s, 4), minLon: round(w, 4), maxLat: round(n, 4), maxLon: round(e, 4), clamped };
}

// Para no repetir la consulta si el mapa casi no se movió (redondeo a ~1 km)
function boundsKey(q, days) {
  if (!q) return '';
  const r = (v) => (Math.round(v * 100) / 100).toFixed(2);
  return `${r(q.minLat)},${r(q.minLon)},${r(q.maxLat)},${r(q.maxLon)}|${days || DEFAULT_DAYS}`;
}

function normHours(h) {
  const out = new Array(24).fill(0);
  if (Array.isArray(h)) for (let i = 0; i < 24; i++) out[i] = Math.max(0, num(h[i]) || 0);
  return out;
}

// Hora con más capturas (empate: la más temprana). Sin capturas: null.
function bestHourFromHours(hours) {
  let best = null;
  let max = 0;
  (hours || []).forEach((v, i) => {
    if (v > max) {
      max = v;
      best = i;
    }
  });
  return best;
}

// 19 -> "19:00–20:00"; 23 -> "23:00–00:00"
function bestHourText(h) {
  const n = num(h);
  if (n === null || n < 0 || n > 23) return '—';
  const p = (x) => String(x).padStart(2, '0');
  return `${p(n)}:00–${p((n + 1) % 24)}:00`;
}

function speciesLabel(name) {
  const k = speciesKey(name);
  if (k !== 'otra') return k[0].toUpperCase() + k.slice(1);
  const s = String(name || '').trim();
  return s && s.toLowerCase() !== 'otra' ? s[0].toUpperCase() + s.slice(1) : 'Otra';
}

// Filas de catch_zones -> zonas { id, lat, lon, key, label, color, catches, fishers, hours[24], bestHour, lastAt }
function parseZoneRows(rows) {
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r) continue;
    const lat = num(r.cell_lat);
    const lon = num(r.cell_lon);
    const catches = num(r.catches) || 0;
    if (lat === null || lon === null || catches <= 0) continue;
    const key = speciesKey(r.species);
    const hours = normHours(r.hours);
    const best = num(r.best_hour);
    out.push({
      id: `${lat.toFixed(4)},${lon.toFixed(4)}|${String(r.species || '').toLowerCase()}`,
      cell: `${lat.toFixed(4)},${lon.toFixed(4)}`,
      lat,
      lon,
      key,
      label: speciesLabel(r.species),
      color: SPECIES_STYLE[key].color,
      catches,
      fishers: num(r.fishers) || 0,
      hours,
      bestHour: best !== null && best >= 0 && best <= 23 && hours.some((v) => v > 0) ? best : bestHourFromHours(hours),
      lastAt: r.last_at || null,
      breakdown: [{ key, label: speciesLabel(r.species), color: SPECIES_STYLE[key].color, catches }],
    });
  }
  return out;
}

// Filtro por especie (clave de la paleta; null = todas)
function filterZonesBySpecies(zones, key) {
  if (!key) return zones || [];
  return (zones || []).filter((z) => z.key === key);
}

// "Todas": una zona por celda, sumando capturas y horas; color de la especie dominante.
// fishers = el mayor de las especies (no se puede saber cuántos son distintos entre especies: "al menos").
function combineZonesByCell(zones) {
  const map = new Map();
  for (const z of zones || []) {
    let c = map.get(z.cell);
    if (!c) {
      c = { ...z, id: `${z.cell}|todas`, hours: new Array(24).fill(0), catches: 0, fishers: 0, lastAt: null, breakdown: [], combined: true };
      map.set(z.cell, c);
    }
    c.catches += z.catches;
    c.fishers = Math.max(c.fishers, z.fishers);
    z.hours.forEach((v, i) => {
      c.hours[i] += v;
    });
    if (z.lastAt && (!c.lastAt || Date.parse(z.lastAt) > Date.parse(c.lastAt))) c.lastAt = z.lastAt;
    const b = c.breakdown.find((x) => x.key === z.key && x.label === z.label);
    if (b) b.catches += z.catches;
    else c.breakdown.push({ key: z.key, label: z.label, color: z.color, catches: z.catches });
  }
  const out = [];
  for (const c of map.values()) {
    c.breakdown.sort((a, b) => b.catches - a.catches || SPECIES_KEYS.indexOf(a.key) - SPECIES_KEYS.indexOf(b.key));
    const top = c.breakdown[0];
    c.key = top.key;
    c.label = c.breakdown.length > 1 ? `${top.label} y ${c.breakdown.length - 1} más` : top.label;
    c.color = top.color;
    c.bestHour = bestHourFromHours(c.hours);
    out.push(c);
  }
  return out.sort((a, b) => b.catches - a.catches);
}

// Capturas de la zona dentro de una franja (band = índice de HOUR_BANDS)
function bandCatches(zone, band) {
  const b = HOUR_BANDS[band];
  if (!b || !zone) return 0;
  let s = 0;
  for (let h = b.from; h < b.to; h++) s += zone.hours[h] || 0;
  return s;
}

// Sólo las zonas activas en la franja (null = todo el día)
function filterZonesByBand(zones, band) {
  if (band === null || band === undefined || !HOUR_BANDS[band]) return zones || [];
  return (zones || []).filter((z) => bandCatches(z, band) > 0);
}

// Intensidad 0..1 (escala logarítmica: pocas -> muchas) respecto de la zona con más capturas
function intensity(catches, max) {
  const c = Math.max(0, num(catches) || 0);
  const m = Math.max(c, num(max) || 0);
  if (!c || !m) return 0;
  if (m <= 1) return 1;
  return Math.max(0, Math.min(1, Math.log(c) / Math.log(m)));
}

const MIN_FILL = 0.22;
const MAX_FILL = 0.78;
function fillOpacity(t) {
  return Math.round((MIN_FILL + (MAX_FILL - MIN_FILL) * Math.max(0, Math.min(1, t))) * 100) / 100;
}

// v0.8.3: mapa de calor por cantidad de capturas: azul (pocas) → amarillo → rojo (más pique)
const HEAT = [
  [0, [43, 108, 176]], // azul
  [0.5, [242, 194, 0]], // amarillo
  [1, [214, 40, 40]], // rojo
];
function heatColor(t) {
  const x = Math.max(0, Math.min(1, num(t) || 0));
  for (let i = 1; i < HEAT.length; i++) {
    const [t1, c1] = HEAT[i];
    const [t0, c0] = HEAT[i - 1];
    if (x <= t1) {
      const k = (x - t0) / (t1 - t0);
      const c = c0.map((v, j) => Math.round(v + (c1[j] - v) * k));
      return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    }
  }
  return '#D62828';
}
const HEAT_FILL = 0.55;

// Pasos de la leyenda "pocas -> muchas"
function legendSteps(max, steps = 4) {
  const m = Math.max(1, num(max) || 1);
  const out = [];
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 1 : i / (steps - 1);
    out.push({ t, opacity: fillOpacity(t), color: heatColor(t), catches: Math.max(1, Math.round(Math.exp(t * Math.log(m)))) });
  }
  return out;
}

// Zonas filtradas -> rectángulos para el mapa ({ id, s, w, n, e, color, fill })
function zonesToRects(zones, selectedId) {
  const list = zones || [];
  const max = list.reduce((a, z) => Math.max(a, z.shownCatches || z.catches), 0);
  return list.map((z) => {
    const b = cellBounds(z.lat, z.lon);
    return {
      id: z.id,
      s: b[0][0],
      w: b[0][1],
      n: b[1][0],
      e: b[1][1],
      color: heatColor(intensity(z.shownCatches || z.catches, max)),
      fill: HEAT_FILL,
      sel: z.id === selectedId,
    };
  });
}

// v0.9.2: zonas como manchas difusas tipo cardumen (en vez de cuadrados).
// La forma sale sólo del id de la celda (semilla fija): no depende de dónde fue cada captura, así que no delata
// puntos exactos; la mancha queda centrada en el centro de la celda de ~500 m, igual que antes el cuadrado.
// Cada mancha = una mancha principal y 2–4 manchitas alrededor; cada una en 4 capas (borde suave → centro).
const BLOB_LAYERS = [
  { scale: 1.0, k: 0.22 },
  { scale: 0.8, k: 0.4 },
  { scale: 0.6, k: 0.65 },
  { scale: 0.4, k: 0.95 },
];
const BLOB_POINTS = 28;
const M_PER_DEG_LAT = 111320;

function hashSeed(str) {
  let h = 2166136261;
  for (const ch of String(str || '')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function rng(seed) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Contorno irregular: radio base con 3 ondas suaves de fase al azar (siempre > 0,6 del radio)
function blobOutline(lat, lon, radiusM, rand, n = BLOB_POINTS) {
  const waves = [2, 3, 5].map((f, i) => ({ f, a: [0.16, 0.1, 0.06][i] * (0.6 + rand() * 0.8), p: rand() * Math.PI * 2 }));
  const stretch = 1 + rand() * 0.35; // un poco alargada, como un cardumen
  const rot = rand() * Math.PI;
  const cosLat = Math.cos((lat * Math.PI) / 180) || 1;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    let r = 1;
    for (const w of waves) r += w.a * Math.sin(w.f * t + w.p);
    r = Math.max(0.6, r) * radiusM;
    let x = Math.cos(t) * r * stretch;
    let y = Math.sin(t) * r;
    const xr = x * Math.cos(rot) - y * Math.sin(rot);
    const yr = x * Math.sin(rot) + y * Math.cos(rot);
    pts.push([round(lat + yr / M_PER_DEG_LAT, 6), round(lon + xr / (M_PER_DEG_LAT * cosLat), 6)]);
  }
  return pts;
}

// Una zona -> partes [{ layers: [{ pts, fill }] }] con la semilla de la celda
function zoneBlob(z, fillMax = HEAT_FILL) {
  const lat = num(z && z.lat);
  const lon = num(z && z.lon);
  if (lat === null || lon === null) return [];
  const rand = rng(hashSeed(z.cell || `${lat.toFixed(4)},${lon.toFixed(4)}`));
  const half = HALF_CELL * M_PER_DEG_LAT; // ~278 m
  const parts = [{ dLat: 0, dLon: 0, r: half * (0.82 + rand() * 0.14) }];
  const extra = 2 + Math.floor(rand() * 3);
  for (let i = 0; i < extra; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = half * (0.55 + rand() * 0.35);
    parts.push({ dLat: Math.sin(ang) * dist, dLon: Math.cos(ang) * dist, r: half * (0.34 + rand() * 0.16) });
  }
  const cosLat = Math.cos((lat * Math.PI) / 180) || 1;
  return parts.map((p) => {
    const cLat = lat + p.dLat / M_PER_DEG_LAT;
    const cLon = lon + p.dLon / (M_PER_DEG_LAT * cosLat);
    const seed = rand() * 4294967296;
    return {
      layers: BLOB_LAYERS.map((L) => ({
        pts: blobOutline(cLat, cLon, p.r * L.scale, rng(seed)),
        fill: Math.round(fillMax * L.k * 100) / 100,
      })),
    };
  });
}

// Zonas filtradas -> manchas para el mapa ({ id, color, sel, parts })
function zonesToBlobs(zones, selectedId) {
  const list = zones || [];
  const max = list.reduce((a, z) => Math.max(a, z.shownCatches || z.catches), 0);
  return list.map((z) => ({
    id: z.id,
    color: heatColor(intensity(z.shownCatches || z.catches, max)),
    sel: z.id === selectedId,
    parts: zoneBlob(z),
  }));
}

// Todo junto: filas -> zonas visibles según especie (null = Todas) y franja (null = todo el día)
function visibleZones(allZones, { species = null, band = null } = {}) {
  const base = species ? filterZonesBySpecies(allZones, species) : combineZonesByCell(allZones);
  return filterZonesByBand(base, band).map((z) => ({ ...z, shownCatches: band === null || band === undefined ? z.catches : bandCatches(z, band) }));
}

// Especies presentes (para los chips), en el orden de la paleta, con su total
function speciesChips(allZones) {
  const counts = new Map();
  for (const z of allZones || []) counts.set(z.key, (counts.get(z.key) || 0) + z.catches);
  return SPECIES_KEYS.filter((k) => counts.has(k)).map((k) => ({
    key: k,
    label: k === 'otra' ? 'Otras' : k[0].toUpperCase() + k.slice(1),
    color: SPECIES_STYLE[k].color,
    count: counts.get(k),
  }));
}

// Barras del histograma de 24 horas (para react-native-svg)
function histogramBars(hours, width, height, { gap = 2, band = null, minBar = 2 } = {}) {
  const h = normHours(hours);
  const max = Math.max(...h, 0);
  const w = width / 24;
  const b = band === null || band === undefined ? null : HOUR_BANDS[band];
  return h.map((v, i) => {
    const bh = max ? Math.max(v > 0 ? minBar : 0, (v / max) * height) : 0;
    return {
      hour: i,
      value: v,
      x: Math.round((i * w + gap / 2) * 100) / 100,
      width: Math.max(1, Math.round((w - gap) * 100) / 100),
      y: Math.round((height - bh) * 100) / 100,
      height: Math.round(bh * 100) / 100,
      inBand: b ? i >= b.from && i < b.to : true,
    };
  });
}

// ¿El error dice que la función o la tabla aún no existen en Supabase (migración 0005 sin aplicar)?
function isNotLiveError(e) {
  if (!e) return false;
  const d = e.data || e;
  const code = String((d && d.code) || e.code || '');
  if (['PGRST202', '42883', 'PGRST205', '42P01', 'PGRST204', '42703'].includes(code)) return true;
  if (e.status === 404) return true;
  const msg = `${e.message || ''} ${(d && d.message) || ''}`;
  return /does not exist|could not find the (function|table)|schema cache|no existe/i.test(msg) && !/sesi[oó]n/i.test(msg);
}

function zoneDateText(iso, now = new Date()) {
  const d = new Date(iso);
  if (!iso || isNaN(d.getTime())) return '—';
  const days = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  const p = (n) => String(n).padStart(2, '0');
  const hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
  if (days <= 0) return `hoy ${hm}`;
  if (days === 1) return `ayer ${hm}`;
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} (hace ${days} días)`;
}

module.exports = {
  CELL_DEG,
  MAX_BOX_DEG,
  PIQUE_DAYS,
  DEFAULT_DAYS,
  MIN_COUNT,
  BOUNDS_DEBOUNCE_MS,
  NOT_LIVE_TEXT,
  HOUR_BANDS,
  cellBounds,
  clampBounds,
  boundsKey,
  bestHourFromHours,
  bestHourText,
  parseZoneRows,
  filterZonesBySpecies,
  combineZonesByCell,
  bandCatches,
  filterZonesByBand,
  intensity,
  fillOpacity,
  heatColor,
  legendSteps,
  zonesToRects,
  zonesToBlobs,
  zoneBlob,
  visibleZones,
  speciesChips,
  histogramBars,
  isNotLiveError,
  zoneDateText,
};
