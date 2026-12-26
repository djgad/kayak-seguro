// v0.5 — Juego de capturas: puntos por especie, experiencia (XP), niveles con rangos, medallas por especie
// y medallas de rango por nivel. Todo se calcula desde las capturas propias.
// v1.2 — Medallas por categoría con 5 niveles (bronce, plata, oro, platino y diamante, la más alta):
//   · Tallas: según el tamaño de tu mejor captura comparado con el promedio de esa especie entre los usuarios
//     (species_size_stats en Supabase; sin datos suficientes se usa una talla de referencia).
//   · Colección: cuántas capturas llevas de cada especie.
//   · Logros: hitos (devolver al mar, especies distintas, madrugada, captura grande...).
//   · Desafío de la semana: cambia cada semana y da +50 XP al cumplirlo. Nombres de rango nuevos.
'use strict';

const { speciesKey, SPECIES_STYLE, SPECIES_KEYS } = require('./logic');

const SPECIES_POINTS = {
  pejerrey: 10,
  jurel: 10,
  cabinza: 15,
  rollizo: 15,
  vieja: 20,
  sierra: 25,
  corvina: 30,
  lenguado: 35,
  congrio: 40,
  otra: 10,
};
const RELEASE_BONUS = 5;
const MAX_LEVEL = 20;

const SPECIES_NAMES = {
  corvina: ['Corvina', 'corvina', 'corvinas'],
  lenguado: ['Lenguado', 'lenguado', 'lenguados'],
  cabinza: ['Cabinza', 'cabinza', 'cabinzas'],
  rollizo: ['Rollizo', 'rollizo', 'rollizos'],
  jurel: ['Jurel', 'jurel', 'jureles'],
  pejerrey: ['Pejerrey', 'pejerrey', 'pejerreyes'],
  sierra: ['Sierra', 'sierra', 'sierras'],
  vieja: ['Vieja', 'vieja', 'viejas'],
  congrio: ['Congrio', 'congrio', 'congrios'],
  otra: ['Otras especies', 'captura de otra especie', 'capturas de otras especies'],
};

// Niveles de medalla, de menor a mayor
const TIER_STYLE = {
  bronce: { label: 'bronce', color: '#B5793A', light: '#E3B07A', stars: 1 },
  plata: { label: 'plata', color: '#8E9AA6', light: '#E4E9EE', stars: 2 },
  oro: { label: 'oro', color: '#C9970C', light: '#F7D96B', stars: 3 },
  platino: { label: 'platino', color: '#4F6D7A', light: '#CFE6EE', stars: 4 },
  diamante: { label: 'diamante', color: '#1E9FD6', light: '#C9F2FF', stars: 5 },
};
const TIER_ORDER = ['bronce', 'plata', 'oro', 'platino', 'diamante'];

// Colección: capturas de una especie
const TIERS = [
  { id: 'bronce', need: 1 },
  { id: 'plata', need: 5 },
  { id: 'oro', need: 15 },
  { id: 'platino', need: 30 },
  { id: 'diamante', need: 50 },
].map((t) => ({ ...t, label: TIER_STYLE[t.id].label, color: TIER_STYLE[t.id].color, light: TIER_STYLE[t.id].light }));

// Tallas (v1.3.8): 5 medallas por especie. Bronce: cualquier captura medida. Plata: talla de base con fuente
// (madurez, mínimo legal o talla común). Diamante: ~90 % del máximo conocido. Oro y platino, repartidos entre ambos.
const SIZE_TIERS = [{ id: 'bronce' }, { id: 'plata' }, { id: 'oro' }, { id: 'platino' }, { id: 'diamante' }];
// cm; max = máximo conocido de la especie (fuente en src). Referencias, no tallas oficiales salvo donde se indica.
const SIZE_TABLE = {
  corvina: { plata: 55, diamante: 83, max: 92, src: 'Plata: madurez L50 54,8 cm (informe FIC Atacama 2018). Máx. 92 cm (FishBase).' },
  lenguado: { plata: 40, diamante: 63, max: 70, src: 'Plata: talla mínima desde 2025 (resumen de la Res. Ex. 443/2025). Máx. 70 cm (FishBase).' },
  rollizo: { plata: 34, diamante: 43, max: 48, src: 'Plata: talla común; máx. 48 cm (Sernapesca).' },
  vieja: { plata: 50, diamante: 58, max: 64.6, src: 'Plata: adulto 50-60 cm (Sernapesca). Máx. 64,6 cm (FishBase).' },
  sierra: { plata: 75, diamante: 81, max: 90, src: 'Plata: talla común (FishBase). Máx. 90 cm después de 10 años (Sernapesca).' },
  jurel: { plata: 41, diamante: 63, max: 70, src: 'Plata: madurez 40,5 cm. Máx. 70 cm (FishBase).' },
  congrio: { plata: 100, diamante: 135, max: 150, src: 'Plata: adulto 100 cm (Sernapesca). Máx. 150 cm (FishBase).' },
  pejerrey: { plata: 14, diamante: 18, max: 20, src: 'Plata: madurez 14 cm (FishBase). Máx. 20 cm (Sernapesca).' },
  cabinza: { plata: 28, diamante: 54, max: 60, src: 'Plata: sin talla clara en las fuentes. Máx. 60 cm (FishBase).' },
  otra: { plata: 35, diamante: 60, max: 80, src: 'Especie sin tabla propia.' },
};
// Compatibilidad: talla de base por especie
const SIZE_REF = Object.fromEntries(Object.entries(SIZE_TABLE).map(([k, v]) => [k, v.plata]));
// El promedio de los usuarios reemplaza la talla de plata recién con 20 capturas medidas de la especie
const MIN_STATS = 20;

// Cortes en cm de una especie. Con el promedio de la app, la plata es ese promedio (sin acercarse al diamante, que
// nunca pasa el máximo de la especie).
function sizeThresholds(key, stats) {
  const t = SIZE_TABLE[key] || SIZE_TABLE.otra;
  const ref = referenceSize(key, stats);
  const diamante = t.diamante;
  const plata = Math.round(Math.min(ref.cm, diamante * 0.92, diamante - 3));
  const step = (diamante - plata) / 3;
  const oro = Math.max(plata + 1, Math.round(plata + step));
  const platino = Math.min(diamante - 1, Math.max(oro + 1, Math.round(plata + 2 * step)));
  return {
    bronce: 0,
    plata,
    oro,
    platino,
    diamante,
    fromUsers: ref.fromUsers,
    max: t.max,
    src: t.src,
  };
}

// Rangos por tramo de niveles (desde el nivel indicado hasta el siguiente tramo).
const RANKS = [
  { from: 1, name: 'Novato de muelle', color: '#8D6E63' },
  { from: 2, name: 'Pescador de caleta', color: '#B5793A' },
  { from: 4, name: 'Lanzador certero', color: '#5D8AA8' },
  { from: 6, name: 'Kayakista de bahía', color: '#1F7A8C' },
  { from: 8, name: 'Rastreador de cardúmenes', color: '#1D4E89' },
  { from: 10, name: 'Pescador de mar abierto', color: '#2E7D32' },
  { from: 12, name: 'Capitán de kayak', color: '#6C3483' },
  { from: 14, name: 'Maestro del pique', color: '#455A64' },
  { from: 16, name: 'Leyenda de la costa', color: '#C9970C' },
  { from: 18, name: 'Leyenda del Pacífico', color: '#C1121F' },
];

function rankFor(level) {
  let r = RANKS[0];
  for (const x of RANKS) if (level >= x.from) r = x;
  return r;
}

// Puntos de una captura: base por especie + 5 si fue devuelta al mar + 1 por cada 10 cm de talla.
function catchPoints(c) {
  if (!c) return { base: 0, released: 0, size: 0, total: 0, key: 'otra' };
  const key = speciesKey(c.species);
  const base = SPECIES_POINTS[key] || SPECIES_POINTS.otra;
  const released = c.released ? RELEASE_BONUS : 0;
  const cm = typeof c.sizeCm === 'number' && Number.isFinite(c.sizeCm) && c.sizeCm > 0 ? Math.min(c.sizeCm, 300) : 0;
  const size = Math.floor(cm / 10);
  return { base, released, size, total: base + released + size, key };
}

function totalXp(catches) {
  return (catches || []).reduce((a, c) => a + catchPoints(c).total, 0);
}

// XP acumulada para llegar al nivel n (nivel 1 = 0 XP; nivel n = 100·(n-1)^1,5).
function levelThreshold(n) {
  if (n <= 1) return 0;
  return Math.round(100 * Math.pow(n - 1, 1.5));
}

function levelForXp(xp) {
  const x = Math.max(0, Math.floor(xp || 0));
  let level = 1;
  while (level < MAX_LEVEL && x >= levelThreshold(level + 1)) level++;
  const start = levelThreshold(level);
  const next = level >= MAX_LEVEL ? null : levelThreshold(level + 1);
  const r = rankFor(level);
  return {
    xp: x,
    level,
    rank: r.name,
    rankColor: r.color,
    levelStart: start,
    nextAt: next,
    xpInLevel: x - start,
    xpForNext: next === null ? 0 : next - start,
    toNext: next === null ? 0 : next - x,
    progress: next === null ? 1 : (x - start) / (next - start),
    maxed: next === null,
  };
}

function speciesCounts(catches) {
  const counts = {};
  SPECIES_KEYS.forEach((k) => {
    counts[k] = 0;
  });
  for (const c of catches || []) if (c) counts[speciesKey(c.species)] += 1;
  return counts;
}

function plural(n, key) {
  const names = SPECIES_NAMES[key] || SPECIES_NAMES.otra;
  return n === 1 ? names[1] : names[2];
}

function tierFields(id) {
  const t = TIER_STYLE[id];
  return { tier: id, tierColor: t.color, tierLight: t.light, stars: t.stars, tierRank: TIER_ORDER.indexOf(id) };
}

// Colección: capturas de cada especie
function speciesMedals(counts) {
  const out = [];
  for (const key of SPECIES_KEYS) {
    const have = counts[key] || 0;
    for (const t of TIERS) {
      const unlocked = have >= t.need;
      const name = SPECIES_NAMES[key][0];
      out.push({
        id: `sp:${key}:${t.id}`,
        kind: 'species',
        category: 'collection',
        species: key,
        ...tierFields(t.id),
        color: (SPECIES_STYLE[key] || SPECIES_STYLE.otra).color,
        label: name,
        title: `${name} · ${t.label}`,
        need: t.need,
        have,
        unlocked,
        howTo: unlocked
          ? `Ganada: registraste ${have} ${plural(have, key)}.`
          : `Registra ${t.need} ${plural(t.need, key)}${have ? ` (llevas ${have})` : ''}.`,
      });
    }
  }
  return out;
}

// Promedio de talla por especie a partir de species_size_stats ({ "corvina": {avg, n}, "Corvina negra": {...} })
function parseSizeStats(raw) {
  const v = Array.isArray(raw) ? raw[0] : raw;
  const o = v && typeof v === 'object' ? v.species_size_stats || v : null;
  const acc = {};
  if (!o || typeof o !== 'object') return {};
  for (const [name, val] of Object.entries(o)) {
    if (!val || typeof val !== 'object') continue;
    const avg = Number(val.avg);
    const n = Number(val.n);
    if (!(avg > 0) || !(n > 0)) continue;
    const key = speciesKey(name);
    const a = acc[key] || { sum: 0, n: 0 };
    a.sum += avg * n;
    a.n += n;
    acc[key] = a;
  }
  const out = {};
  for (const [k, a] of Object.entries(acc)) out[k] = { avg: Math.round((a.sum / a.n) * 10) / 10, n: a.n };
  return out;
}

// Talla de comparación de una especie: promedio de la app si hay datos suficientes, si no la de referencia
function referenceSize(key, stats) {
  const st = stats && stats[key];
  if (st && st.n >= MIN_STATS && st.avg > 0) return { cm: st.avg, fromUsers: true };
  return { cm: SIZE_REF[key] || SIZE_REF.otra, fromUsers: false };
}

function bestSizes(catches) {
  const best = {};
  for (const c of catches || []) {
    if (!c) continue;
    const cm = typeof c.sizeCm === 'number' && Number.isFinite(c.sizeCm) && c.sizeCm > 0 && c.sizeCm < 300 ? c.sizeCm : 0;
    if (!cm) continue;
    const key = speciesKey(c.species);
    if (!best[key] || cm > best[key]) best[key] = cm;
  }
  return best;
}

// Tallas: 5 medallas por especie según tu mejor captura comparada con el promedio
function sizeMedals(catches, stats) {
  const best = bestSizes(catches);
  const out = [];
  for (const key of SPECIES_KEYS) {
    const name = SPECIES_NAMES[key][0];
    const th = sizeThresholds(key, stats);
    const top = best[key] || 0;
    const refText = th.fromUsers ? `plata = promedio en la app: ${th.plata} cm` : `tallas de referencia`;
    for (const t of SIZE_TIERS) {
      const needCm = th[t.id];
      const unlocked = top > 0 && top >= needCm;
      out.push({
        id: `size:${key}:${t.id}`,
        kind: 'size',
        category: 'size',
        species: key,
        ...tierFields(t.id),
        color: (SPECIES_STYLE[key] || SPECIES_STYLE.otra).color,
        label: name,
        title: `${name} XL · ${TIER_STYLE[t.id].label}`,
        need: needCm,
        have: top,
        unlocked,
        howTo:
          needCm === 0
            ? unlocked
              ? `Ganada: registraste una ${name.toLowerCase()} con su talla.`
              : `Registra una captura de ${name.toLowerCase()} con su talla en cm.`
            : unlocked
              ? `Ganada: tu mejor captura mide ${Math.round(top)} cm (${refText}).`
              : `Captura una de ${needCm} cm o más (${refText})${top ? `. Tu mejor: ${Math.round(top)} cm` : ''}.`,
      });
    }
  }
  return out;
}

const NAMED_SPECIES = SPECIES_KEYS.filter((k) => k !== 'otra');

function hourOf(c) {
  const d = new Date(c && c.t ? c.t : NaN);
  return Number.isNaN(d.getTime()) ? null : d.getHours();
}

// Logros: hitos que no dependen de una sola especie
const ACHIEVEMENTS = [
  { id: 'first', emoji: '🎣', title: 'Primera captura', tier: 'bronce', test: (x) => x.total >= 1, how: 'Registra tu primera captura.' },
  { id: 'release5', emoji: '🌊', title: 'Guardián del mar', tier: 'plata', test: (x) => x.released >= 5, how: 'Devuelve 5 capturas al mar.', prog: (x) => [x.released, 5] },
  { id: 'release25', emoji: '🐬', title: 'Protector del océano', tier: 'oro', test: (x) => x.released >= 25, how: 'Devuelve 25 capturas al mar.', prog: (x) => [x.released, 25] },
  { id: 'variety3', emoji: '🐟', title: 'Variado', tier: 'plata', test: (x) => x.distinct >= 3, how: 'Captura 3 especies distintas.', prog: (x) => [x.distinct, 3] },
  { id: 'variety6', emoji: '🐠', title: 'Coleccionista', tier: 'oro', test: (x) => x.distinct >= 6, how: 'Captura 6 especies distintas.', prog: (x) => [x.distinct, 6] },
  { id: 'variety9', emoji: '🏆', title: 'Todas las especies', tier: 'diamante', test: (x) => x.distinct >= NAMED_SPECIES.length, how: `Captura las ${NAMED_SPECIES.length} especies de la lista.`, prog: (x) => [x.distinct, NAMED_SPECIES.length] },
  { id: 'dawn', emoji: '🌅', title: 'Madrugador', tier: 'plata', test: (x) => x.dawn >= 1, how: 'Registra una captura antes de las 7:00.' },
  { id: 'night', emoji: '🌙', title: 'Pesca nocturna', tier: 'plata', test: (x) => x.night >= 1, how: 'Registra una captura después de las 21:00.' },
  { id: 'big80', emoji: '🦈', title: 'Pez gigante', tier: 'platino', test: (x) => x.maxCm >= 80, how: 'Registra una captura de 80 cm o más.' },
  { id: 'weekly3', emoji: '📅', title: 'Constante', tier: 'oro', test: (x) => x.weeklyDone >= 3, how: 'Cumple 3 desafíos de la semana.', prog: (x) => [x.weeklyDone, 3] },
  { id: 'hundred', emoji: '💯', title: 'Cien capturas', tier: 'diamante', test: (x) => x.total >= 100, how: 'Registra 100 capturas.', prog: (x) => [x.total, 100] },
];

function achievementFacts(catches, weeklyDone) {
  const list = (catches || []).filter(Boolean);
  const species = new Set();
  let released = 0;
  let dawn = 0;
  let night = 0;
  let maxCm = 0;
  for (const c of list) {
    const k = speciesKey(c.species);
    if (k !== 'otra') species.add(k);
    if (c.released) released++;
    const h = hourOf(c);
    if (h !== null && h < 7) dawn++;
    if (h !== null && h >= 21) night++;
    if (typeof c.sizeCm === 'number' && c.sizeCm > maxCm && c.sizeCm < 300) maxCm = c.sizeCm;
  }
  return { total: list.length, released, distinct: species.size, dawn, night, maxCm, weeklyDone: weeklyDone || 0 };
}

function achievementMedals(facts) {
  return ACHIEVEMENTS.map((a) => {
    const unlocked = !!a.test(facts);
    const p = a.prog ? a.prog(facts) : null;
    return {
      id: `ach:${a.id}`,
      kind: 'achievement',
      category: 'achievement',
      emoji: a.emoji,
      ...tierFields(a.tier),
      color: TIER_STYLE[a.tier].color,
      label: a.title,
      title: a.title,
      unlocked,
      have: p ? Math.min(p[0], p[1]) : unlocked ? 1 : 0,
      need: p ? p[1] : 1,
      howTo: unlocked ? `Ganada: ${a.how.charAt(0).toLowerCase()}${a.how.slice(1)}` : `${a.how}${p && p[0] ? ` (llevas ${Math.min(p[0], p[1])})` : ''}`,
    };
  });
}

// ---------- Desafío de la semana ----------
const WEEKLY_BONUS = 50;
const WEEKLY = [
  { id: 'count3', text: 'Registra 3 capturas esta semana', goal: 3, value: (w) => w.count },
  { id: 'release2', text: 'Devuelve 2 capturas al mar esta semana', goal: 2, value: (w) => w.released },
  { id: 'species2', text: 'Captura 2 especies distintas esta semana', goal: 2, value: (w) => w.species },
  { id: 'days2', text: 'Pesca en 2 días distintos esta semana', goal: 2, value: (w) => w.days },
  { id: 'measure3', text: 'Registra 3 capturas con su talla esta semana', goal: 3, value: (w) => w.measured },
  { id: 'count5', text: 'Registra 5 capturas esta semana', goal: 5, value: (w) => w.count },
];

// Lunes de la semana (hora del teléfono) como 'AAAA-MM-DD'
function weekKey(date) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const day = (d.getDay() + 6) % 7; // 0 = lunes
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  const pad = (n) => String(n).padStart(2, '0');
  return `${m.getFullYear()}-${pad(m.getMonth() + 1)}-${pad(m.getDate())}`;
}

function weeklyChallengeFor(key) {
  if (!key) return WEEKLY[0];
  const days = Math.floor(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / 86400000);
  const idx = Math.floor(days / 7) % WEEKLY.length;
  return WEEKLY[(idx + WEEKLY.length) % WEEKLY.length];
}

function weekFacts(catches) {
  const s = new Set();
  const d = new Set();
  let released = 0;
  let measured = 0;
  for (const c of catches) {
    s.add(speciesKey(c.species));
    const t = new Date(c.t);
    if (!Number.isNaN(t.getTime())) d.add(`${t.getFullYear()}-${t.getMonth()}-${t.getDate()}`);
    if (c.released) released++;
    if (typeof c.sizeCm === 'number' && c.sizeCm > 0) measured++;
  }
  return { count: catches.length, released, species: s.size, days: d.size, measured };
}

// Todas las semanas con capturas: cuáles cumplieron su desafío, y el de la semana actual
function weeklyState(catches, now) {
  const byWeek = {};
  for (const c of catches || []) {
    if (!c) continue;
    const k = weekKey(c.t);
    if (!k) continue;
    (byWeek[k] = byWeek[k] || []).push(c);
  }
  let done = 0;
  for (const [k, list] of Object.entries(byWeek)) {
    const ch = weeklyChallengeFor(k);
    if (ch.value(weekFacts(list)) >= ch.goal) done++;
  }
  const curKey = weekKey(now || Date.now());
  const ch = weeklyChallengeFor(curKey);
  const value = Math.min(ch.goal, ch.value(weekFacts(byWeek[curKey] || [])));
  return {
    done,
    current: { id: ch.id, week: curKey, text: ch.text, goal: ch.goal, value, completed: value >= ch.goal, bonus: WEEKLY_BONUS },
  };
}

function rankMedals(level, xp) {
  const out = [];
  for (let n = 2; n <= MAX_LEVEL; n++) {
    const r = rankFor(n);
    const unlocked = level >= n;
    const need = levelThreshold(n);
    out.push({
      id: `rank:${n}`,
      kind: 'rank',
      level: n,
      rank: r.name,
      color: r.color,
      label: r.name,
      title: `Nivel ${n} · ${r.name}`,
      need,
      unlocked,
      howTo: unlocked ? `Ganada al llegar al nivel ${n}.` : `Llega al nivel ${n}: ${need} XP (te faltan ${Math.max(0, need - (xp || 0))}).`,
    });
  }
  return out;
}

// Estado completo del juego a partir de las capturas. stats: promedios de talla (parseSizeStats).
function gameState(catches, stats, now) {
  const list = (catches || []).filter(Boolean);
  const weekly = weeklyState(list, now);
  const xp = totalXp(list) + weekly.done * WEEKLY_BONUS;
  const lv = levelForXp(xp);
  const counts = speciesCounts(list);
  const facts = achievementFacts(list, weekly.done);
  const medals = [...rankMedals(lv.level, xp), ...sizeMedals(list, stats || {}), ...speciesMedals(counts), ...achievementMedals(facts)];
  const unlockedIds = medals.filter((m) => m.unlocked).map((m) => m.id);
  return {
    ...lv,
    catches: list.length,
    counts,
    medals,
    unlockedIds,
    unlockedCount: unlockedIds.length,
    totalMedals: medals.length,
    weekly: weekly.current,
    weeklyDone: weekly.done,
  };
}

// Desbloqueos que todavía no se han celebrado. celebrated: Set o arreglo de ids.
function newUnlocks(state, celebrated) {
  const seen = celebrated instanceof Set ? celebrated : new Set(celebrated || []);
  const medals = (state && state.medals ? state.medals : []).filter((m) => m.unlocked && !seen.has(m.id));
  const ranks = medals.filter((m) => m.kind === 'rank');
  const levelUp = ranks.length ? ranks.reduce((a, b) => (b.level > a.level ? b : a)) : null;
  return {
    medals,
    levelUp: levelUp ? { level: levelUp.level, rank: levelUp.rank } : null,
    any: medals.length > 0,
  };
}

const KIND_ORDER = ['rank', 'size', 'species', 'achievement'];

// Orden para la grilla: primero las ganadas (las de nivel más alto primero), después las más cercanas a ganarse.
function sortMedalsForGrid(medals) {
  return [...(medals || [])].sort((a, b) => {
    if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
    if (a.kind !== b.kind) return KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind);
    if (a.kind === 'rank') return a.level - b.level;
    if (a.unlocked) return (b.tierRank || 0) - (a.tierRank || 0);
    const pa = a.need ? a.have / a.need : 0;
    const pb = b.need ? b.have / b.need : 0;
    return pb - pa || a.need - b.need;
  });
}

module.exports = {
  SPECIES_POINTS,
  RELEASE_BONUS,
  MAX_LEVEL,
  TIERS,
  TIER_STYLE,
  TIER_ORDER,
  SIZE_TIERS,
  SIZE_REF,
  SIZE_TABLE,
  sizeThresholds,
  RANKS,
  ACHIEVEMENTS,
  WEEKLY,
  WEEKLY_BONUS,
  SPECIES_NAMES,
  rankFor,
  catchPoints,
  totalXp,
  levelThreshold,
  levelForXp,
  speciesCounts,
  speciesMedals,
  sizeMedals,
  parseSizeStats,
  referenceSize,
  achievementMedals,
  achievementFacts,
  weekKey,
  weeklyChallengeFor,
  weeklyState,
  rankMedals,
  gameState,
  newUnlocks,
  sortMedalsForGrid,
};
