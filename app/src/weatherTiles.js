// v0.9 — Viento y oleaje en "fichas" con íconos (menos texto): valor grande, unidad y una línea corta.
// Sin imports de React Native para poder probarla con `node --test`.
'use strict';

const { cardinalEs, formatClock } = require('./logic');
const { windArrowRotation } = require('./conditionsLogic');

const KN_TO_KMH = 1.852;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const dec1 = (v) => v.toFixed(1).replace('.', ',');

// Fichas de la tarjeta: viento (con flecha hacia donde sopla), ráfagas, olas y período.
function weatherTiles(w) {
  if (!w || !w.current) return [];
  const c = w.current;
  const tiles = [];
  tiles.push({
    key: 'wind',
    icon: '💨',
    label: 'Viento',
    value: isNum(c.windKn) ? String(Math.round(c.windKn)) : '—',
    unit: isNum(c.windKn) ? 'kn' : '',
    sub: isNum(c.windKn) ? `${Math.round(c.windKn * KN_TO_KMH)} km/h · del ${cardinalEs(c.windDirDeg)}` : 'sin dato',
    arrowDeg: isNum(c.windDirDeg) ? windArrowRotation(c.windDirDeg) : null,
  });
  tiles.push({
    key: 'gust',
    icon: '🌬️',
    label: 'Ráfagas',
    value: isNum(c.gustKn) ? String(Math.round(c.gustKn)) : '—',
    unit: isNum(c.gustKn) ? 'kn' : '',
    sub: isNum(c.gustKn) ? `${Math.round(c.gustKn * KN_TO_KMH)} km/h` : 'sin dato',
    arrowDeg: null,
  });
  tiles.push({
    key: 'wave',
    icon: '🌊',
    label: 'Olas',
    value: isNum(c.waveM) ? dec1(c.waveM) : '—',
    unit: isNum(c.waveM) ? 'm' : '',
    sub: isNum(c.swellM) ? `fondo ${dec1(c.swellM)} m` : isNum(c.waveM) ? 'altura' : 'sin dato',
    arrowDeg: null,
  });
  tiles.push({
    key: 'period',
    icon: '⏱️',
    label: 'Período',
    value: isNum(c.wavePeriodS) ? String(Math.round(c.wavePeriodS)) : '—',
    unit: isNum(c.wavePeriodS) ? 's' : '',
    sub: isNum(c.wavePeriodS) ? 'entre olas' : 'sin dato',
    arrowDeg: null,
  });
  return tiles;
}

// Una línea corta con lo peor que viene hasta la hora de arribo ("Peor hasta tu arribo (15:00): 💨 18 kn · 🌊 1,6 m").
function worstLine(w) {
  const m = w && w.maxUntil;
  if (!m || (!isNum(m.windKn) && !isNum(m.waveM))) return null;
  const parts = [];
  if (isNum(m.windKn)) parts.push(`💨 ${Math.round(m.windKn)} kn`);
  if (isNum(m.gustKn)) parts.push(`ráfagas ${Math.round(m.gustKn)} kn`);
  if (isNum(m.waveM)) parts.push(`🌊 ${dec1(m.waveM)} m`);
  return `Peor hasta tu arribo${m.at ? ` (${formatClock(m.at)})` : ''}: ${parts.join(' · ')}`;
}

module.exports = { weatherTiles, worstLine };
