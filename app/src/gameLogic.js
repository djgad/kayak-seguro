// v0.5 — Juego de capturas: puntos por especie, experiencia (XP), niveles con rangos, medallas por especie
// (bronce / plata / oro) y medallas de rango por nivel. Todo se calcula desde las capturas propias (sin backend).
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

const TIERS = [
  { id: 'bronce', label: 'bronce', need: 1, color: '#B5793A', light: '#E3B07A' },
  { id: 'plata', label: 'plata', need: 5, color: '#8E9AA6', light: '#E4E9EE' },
  { id: 'oro', label: 'oro', need: 15, color: '#C9970C', light: '#F7D96B' },
];

// Rangos por tramo de niveles (desde el nivel indicado hasta el siguiente tramo).
const RANKS = [
  { from: 1, name: 'Grumete', color: '#8D6E63' },
  { from: 2, name: 'Remero', color: '#B5793A' },
  { from: 4, name: 'Pescador de orilla', color: '#5D8AA8' },
  { from: 6, name: 'Navegante', color: '#1F7A8C' },
  { from: 8, name: 'Pescador de altura', color: '#1D4E89' },
  { from: 10, name: 'Contramaestre', color: '#2E7D32' },
  { from: 12, name: 'Capitán', color: '#6C3483' },
  { from: 14, name: 'Lobo de mar', color: '#455A64' },
  { from: 16, name: 'Almirante', color: '#C9970C' },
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
        species: key,
        tier: t.id,
        tierColor: t.color,
        tierLight: t.light,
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

// Estado completo del juego a partir de las capturas.
function gameState(catches) {
  const list = (catches || []).filter(Boolean);
  const xp = totalXp(list);
  const lv = levelForXp(xp);
  const counts = speciesCounts(list);
  const medals = [...rankMedals(lv.level, xp), ...speciesMedals(counts)];
  const unlockedIds = medals.filter((m) => m.unlocked).map((m) => m.id);
  return { ...lv, catches: list.length, counts, medals, unlockedIds, unlockedCount: unlockedIds.length, totalMedals: medals.length };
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

// Orden para la grilla: primero las ganadas, después las más cercanas a ganarse.
function sortMedalsForGrid(medals) {
  return [...(medals || [])].sort((a, b) => {
    if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === 'rank' ? -1 : 1;
    if (a.kind === 'rank') return a.level - b.level;
    const pa = a.have / a.need;
    const pb = b.have / b.need;
    return pb - pa || a.need - b.need;
  });
}

module.exports = {
  SPECIES_POINTS,
  RELEASE_BONUS,
  MAX_LEVEL,
  TIERS,
  RANKS,
  SPECIES_NAMES,
  rankFor,
  catchPoints,
  totalXp,
  levelThreshold,
  levelForXp,
  speciesCounts,
  speciesMedals,
  rankMedals,
  gameState,
  newUnlocks,
  sortMedalsForGrid,
};
