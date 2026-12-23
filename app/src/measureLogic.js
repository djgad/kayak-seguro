// v1.3 — Medir el pez: (1) sobre la foto, tocando los extremos de una referencia de largo conocido y los del pez;
// (2) con la wincha de realidad aumentada (ARCore) en teléfonos compatibles. Las dos guardan la foto como respaldo y
// cuentan para el ranking (size_source = 'foto'); measure.method dice cuál se usó. Lógica pura (node --test).
'use strict';

const REFERENCES = [
  { id: 'regla30', label: 'Regla de 30 cm', cm: 30 },
  { id: 'regla50', label: 'Huincha o regla de 50 cm', cm: 50 },
  { id: 'tarjeta', label: 'Tarjeta o carnet (8,6 cm)', cm: 8.56 },
  { id: 'otro', label: 'Otro (escribo el largo)', cm: null },
];

const MIN_REF_PX = 30; // la referencia debe verse de al menos 30 px en la foto
const MIN_CM = 2;
const MAX_CM = 300;

function dist(a, b) {
  if (!a || !b) return 0;
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

// Puntos en píxeles de la foto original. Devuelve { cm } o { error }.
function measureLength({ ref, fish, refCm }) {
  const rc = Number(refCm);
  if (!(rc > 0) || rc > 500) return { error: 'Indica cuánto mide la referencia (en cm).' };
  if (!ref || ref.length < 2) return { error: 'Toca los dos extremos de la referencia.' };
  if (!fish || fish.length < 2) return { error: 'Toca la boca y la cola del pez.' };
  const rp = dist(ref[0], ref[1]);
  const fp = dist(fish[0], fish[1]);
  if (rp < MIN_REF_PX) return { error: 'La referencia se ve muy chica: acércate o usa una referencia más larga.' };
  if (fp < MIN_REF_PX) return { error: 'Marca la boca y la cola del pez más separadas.' };
  const ratio = fp / rp;
  if (ratio < 0.1 || ratio > 25) return { error: 'La medida no parece correcta: revisa los puntos.' };
  const cm = Math.round(((fp / rp) * rc) * 2) / 2; // al medio centímetro
  if (cm < MIN_CM || cm > MAX_CM) return { error: `La medida (${cm} cm) está fuera de rango: revisa los puntos.` };
  return { cm };
}

// Guarda los puntos en proporción (0..1) para dibujarlos sobre la foto en cualquier tamaño.
function buildMeasure({ method = 'foto', cm, refCm = null, refLabel = null, ref = null, fish = null, width, height }) {
  const norm = (p) => (p && width && height ? [Math.round((p[0] / width) * 10000) / 10000, Math.round((p[1] / height) * 10000) / 10000] : null);
  return {
    method: method === 'ar' ? 'ar' : 'foto',
    sizeCm: cm,
    refCm: refCm === null ? null : Number(refCm),
    refLabel,
    ref: ref ? ref.map(norm) : null,
    fish: fish ? fish.map(norm) : null,
    w: width || null,
    h: height || null,
  };
}

function methodLabel(m) {
  if (!m) return null;
  return m.method === 'ar' ? 'Wincha RA' : 'Medida con foto';
}

function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

// Filas de catch_ranking -> lista con puesto
function parseRanking(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return list
    .map((r, i) => ({
      rank: i + 1,
      catchId: r.catch_id,
      userName: String(r.user_name || '').trim() || 'Kayakista',
      avatarPath: r.avatar_path || null,
      species: r.species || '',
      sizeCm: toNum(r.size_cm),
      t: r.t || null,
      photoPath: r.photo_path || null,
      measure: r.measure && typeof r.measure === 'object' ? r.measure : null,
      mine: r.mine === true,
    }))
    .filter((x) => x.catchId && x.sizeCm !== null && x.sizeCm > 0)
    .map((x, i) => ({ ...x, rank: i + 1 }));
}

// Períodos del ranking: mes actual, mes anterior, año y siempre ('AAAA-MM-DD' en hora de Chile)
function rankingPeriods(todayKey) {
  const [y, m] = todayKey.split('-').map(Number);
  const pad = (n) => String(n).padStart(2, '0');
  const lastDay = (yy, mm) => new Date(Date.UTC(yy, mm, 0)).getUTCDate();
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  return [
    { id: 'month', label: 'Este mes', from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDay(y, m))}` },
    { id: 'prev', label: 'Mes pasado', from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${pad(lastDay(py, pm))}` },
    { id: 'year', label: `Año ${y}`, from: `${y}-01-01`, to: `${y}-12-31` },
    { id: 'all', label: 'Siempre', from: null, to: null },
  ];
}

// Página de la wincha RA (GitHub Pages, WebXR con ARCore). Vuelve a kayakseguro://wincha?cm=… o ?unsupported=1
const WINCHA_PAGE = 'https://djgad.github.io/kayak-seguro/wincha.html';
function winchaUrl(lang) {
  return `${WINCHA_PAGE}?lang=${lang === 'en' ? 'en' : 'es'}&return=${encodeURIComponent('kayakseguro://wincha')}`;
}

function parseWinchaReturn(url) {
  const q = String(url || '').split('?')[1] || '';
  const params = {};
  for (const part of q.split('#')[0].split('&')) {
    const [k, v] = part.split('=');
    if (k) params[decodeURIComponent(k)] = decodeURIComponent(v || '');
  }
  if (params.unsupported === '1') return { unsupported: true };
  const cm = Number(String(params.cm || '').replace(',', '.'));
  if (!Number.isFinite(cm) || cm < MIN_CM || cm > MAX_CM) return {};
  return { cm: Math.round(cm * 2) / 2 };
}

module.exports = {
  winchaUrl,
  parseWinchaReturn, REFERENCES, MIN_REF_PX, dist, measureLength, buildMeasure, methodLabel, parseRanking, rankingPeriods };
