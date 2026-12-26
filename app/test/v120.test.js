// Pruebas v1.2: medallas por talla (5 niveles), logros, desafío de la semana y pronóstico semanal de Chile.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/gameLogic.js');
const W = require('../src/weekForecastLogic.js');

test('Tallas: cortes por especie con fuentes; el promedio de usuarios recién con 20 capturas (v1.3.8)', () => {
  const stats = G.parseSizeStats({ species_size_stats: { corvina: { avg: 40, n: 3 }, 'Corvina ': { avg: 40, n: 3 }, jurel: { avg: 45, n: 25 } } });
  assert.deepStrictEqual(stats.corvina, { avg: 40, n: 6 });
  assert.strictEqual(G.referenceSize('corvina', stats).fromUsers, false); // menos de 20: tabla
  const c = G.sizeThresholds('corvina', stats);
  assert.deepStrictEqual([c.plata, c.oro, c.platino, c.diamante], [55, 64, 74, 83]);
  const j = G.sizeThresholds('jurel', stats); // 25 capturas: plata = promedio
  assert.strictEqual(j.fromUsers, true);
  assert.strictEqual(j.plata, 45);
  assert.strictEqual(j.diamante, 63);
  assert.ok(j.diamante <= G.SIZE_TABLE.jurel.max);
  // promedio muy alto: la plata no se acerca al diamante y el diamante no pasa del máximo
  const hi = G.sizeThresholds('pejerrey', { pejerrey: { avg: 30, n: 40 } });
  assert.ok(hi.plata < hi.oro && hi.oro < hi.platino && hi.platino < hi.diamante && hi.diamante <= 20);
  for (const [k, t] of Object.entries(G.SIZE_TABLE)) assert.ok(t.plata < t.diamante && t.diamante <= t.max, k);
  const st = G.gameState([{ species: 'Corvina', sizeCm: 65 }], stats);
  const tiers = st.medals.filter((m) => m.id.startsWith('size:corvina:') && m.unlocked).map((m) => m.tier);
  assert.deepStrictEqual(tiers, ['bronce', 'plata', 'oro']);
  const pl = st.medals.find((m) => m.id === 'size:corvina:platino');
  assert.ok(pl.howTo.includes('74 cm'));
  // sin talla no hay medalla de talla
  assert.strictEqual(G.gameState([{ species: 'Corvina' }], stats).medals.find((m) => m.id === 'size:corvina:bronce').unlocked, false);
});

test('Logros y desafío de la semana (+50 XP)', () => {
  const mk = (iso, extra = {}) => ({ species: 'Jurel', t: iso, ...extra });
  // semana del lunes 2026-12-21 → desafío por índice de semana
  const ch = G.weeklyChallengeFor('2026-12-21');
  assert.ok(G.WEEKLY.includes(ch));
  assert.strictEqual(G.weekKey('2026-12-27T15:00:00Z'), '2026-12-21');
  assert.strictEqual(G.weekKey('2026-12-28T15:00:00Z'), '2026-12-28');
  const many = [
    mk('2026-12-21T15:00:00Z', { released: true, sizeCm: 30 }),
    mk('2026-12-22T15:00:00Z', { released: true, sizeCm: 30, species: 'Corvina' }),
    mk('2026-12-23T15:00:00Z', { released: true, sizeCm: 30 }),
    mk('2026-12-23T16:00:00Z', { released: true, sizeCm: 30 }),
    mk('2026-12-24T15:00:00Z', { released: true, sizeCm: 85 }),
  ];
  const w = G.weeklyState(many, new Date('2026-12-24T18:00:00Z'));
  assert.strictEqual(w.done, 1);
  assert.strictEqual(w.current.completed, true);
  const st = G.gameState(many, {}, new Date('2026-12-24T18:00:00Z'));
  assert.strictEqual(st.weeklyDone, 1);
  assert.strictEqual(st.xp, G.totalXp(many) + G.WEEKLY_BONUS);
  const got = (id) => st.medals.find((m) => m.id === id).unlocked;
  assert.strictEqual(got('ach:first'), true);
  assert.strictEqual(got('ach:release5'), true);
  assert.strictEqual(got('ach:big80'), true);
  assert.strictEqual(got('ach:variety3'), false);
  assert.strictEqual(st.medals.filter((m) => m.kind === 'achievement').length, G.ACHIEVEMENTS.length);
});

test('Niveles: nombres nuevos', () => {
  assert.strictEqual(G.levelForXp(150).rank, 'Pescador de caleta');
  assert.ok(!G.RANKS.some((r) => r.name === 'Remero'));
});

test('Pronóstico semanal: lunes a domingo en hora de Chile y unión de datos', () => {
  const days = W.weekDays(Date.parse('2026-12-24T03:00:00Z'), 0); // 24 dic 00:00 en Chile (UTC-3) → aún 23 dic
  assert.deepStrictEqual([days[0], days[6]], ['2026-12-21', '2026-12-27']);
  assert.deepStrictEqual(W.weekDays(Date.parse('2026-12-24T15:00:00Z'), 1)[0], '2026-12-28');
  assert.deepStrictEqual(W.dayLabel('2026-12-21'), { weekday: 'Lunes', date: '21 dic' });
  assert.ok(W.weekForecastUrl(-33, -71.6, days).includes('start_date=2026-12-21&end_date=2026-12-27'));
  const forecast = {
    daily: {
      time: days,
      weather_code: [0, 3, 61, 1, 2, 80, 95],
      temperature_2m_max: [20, 21, 18, 22, 23, 19, 17],
      temperature_2m_min: [12, 13, 11, 14, 15, 12, 11],
      precipitation_sum: [0, 0, 4.2, 0, 0, 1, 10],
      precipitation_probability_max: [0, 5, 80, 0, 10, 40, 90],
      wind_speed_10m_max: [8, 12, 18, 6, 9, 14, 25],
      wind_gusts_10m_max: [12, 18, 28, 9, 13, 20, 35],
      wind_direction_10m_dominant: [200, 220, 180, 210, 190, 230, 270],
      sunrise: days.map((d) => `${d}T06:20`),
      sunset: days.map((d) => `${d}T21:05`),
    },
  };
  const hourly = [];
  const h = [];
  for (let i = 0; i < 7 * 24; i++) {
    const t = Date.UTC(2026, 11, 21, 3 + i); // desde las 00:00 de Chile
    const d = new Date(t - 3 * 3600000);
    hourly.push(`${d.toISOString().slice(0, 13)}:00`);
    h.push(Math.sin((i / 12.42) * 2 * Math.PI));
  }
  const marine = { utc_offset_seconds: -10800, daily: { time: days, wave_height_max: [1, 1.2, 2.3, 0.8, 1, 1.4, 2.8], wave_period_max: [10, 11, 12, 9, 10, 11, 13] }, hourly: { time: hourly, sea_level_height_msl: h } };
  const week = W.parseWeek(forecast, marine, days, '2026-12-23');
  assert.strictEqual(week.length, 7);
  assert.strictEqual(week[0].past, true);
  assert.strictEqual(week[2].today, true);
  assert.strictEqual(week[2].sky, 'Lluvia débil');
  assert.strictEqual(week[2].waveM, 2.3);
  assert.strictEqual(W.dayRisk(week[2]), 'bad');
  assert.strictEqual(W.dayRisk(week[3]), 'good');
  assert.ok(week[1].tides.length >= 3);
  assert.ok(week[1].tides.every((t) => t.type === 'high' || t.type === 'low'));
  assert.ok(week[0].moon.name);
  assert.strictEqual(week[0].sunrise, '06:20');
  assert.strictEqual(W.parseGeocode({ results: [{ id: 1, name: 'Pichilemu', admin1: "O'Higgins", latitude: -34.38, longitude: -72 }] })[0].name, 'Pichilemu');
  assert.ok(W.CHILE_PLACES.length >= 30);
});
