// Pruebas v0.5: barra superior (hora y condiciones), chat/walkie, juego de capturas, tutorial, admin y menú.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/conditionsLogic.js');
const CH = require('../src/chatLogic.js');
const G = require('../src/gameLogic.js');
const T = require('../src/tutorialLogic.js');
const AD = require('../src/adminLogic.js');

// ---------- Condiciones y reloj ----------
test('wmoInfo: códigos conocidos, rangos y desconocidos', () => {
  assert.deepStrictEqual(C.wmoInfo(0), { text: 'Despejado', icon: '☀️', code: 0 });
  assert.strictEqual(C.wmoInfo(3).text, 'Nublado');
  assert.strictEqual(C.wmoInfo(45).text, 'Niebla');
  assert.strictEqual(C.wmoInfo(48).text, 'Niebla');
  assert.strictEqual(C.wmoInfo(63).text, 'Lluvia');
  assert.strictEqual(C.wmoInfo('95').icon, '⛈️');
  assert.strictEqual(C.wmoInfo(99).text, 'Tormenta con granizo');
  assert.strictEqual(C.wmoInfo(42).text, 'Tiempo variable');
  assert.strictEqual(C.wmoInfo(null).text, 'Sin datos');
});

test('cardinal, km/h y flecha del viento', () => {
  assert.strictEqual(C.cardinal(0), 'N');
  assert.strictEqual(C.cardinal(225), 'SO');
  assert.strictEqual(C.cardinal(270), 'O');
  assert.strictEqual(C.cardinal(-90), 'O');
  assert.strictEqual(C.cardinal(undefined), '—');
  assert.ok(Math.abs(C.kmh(10) - 18.52) < 1e-9);
  assert.strictEqual(C.kmh(null), null);
  // Viento del suroeste (225) sopla hacia el noreste (45)
  assert.strictEqual(C.windArrowRotation(225), 45);
  assert.strictEqual(C.windArrowRotation(0), 180);
  assert.strictEqual(C.windArrowRotation(null), 0);
});

test('URLs de condiciones actuales', () => {
  const u = C.currentUrl(-33.04512, -71.61987);
  assert.ok(u.startsWith('https://api.open-meteo.com/v1/forecast?latitude=-33.045&longitude=-71.62'));
  assert.ok(u.includes('current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m'));
  assert.ok(u.includes('wind_speed_unit=kn') && u.includes('timezone=auto'));
  assert.ok(C.marineCurrentUrl(-33, -71.6).includes('current=wave_height'));
});

test('parseCurrent y textos de la barra', () => {
  const f = { current: { time: '2026-12-18T12:00', temperature_2m: 17.6, weather_code: 2, wind_speed_10m: 12.4, wind_gusts_10m: 19.8, wind_direction_10m: 225 } };
  const m = { current: { wave_height: 1.25 } };
  const c = C.parseCurrent(f, m, 1000, { lat: -33, lon: -71.6 });
  assert.strictEqual(c.tempC, 17.6);
  assert.strictEqual(c.text, 'Parcialmente nublado');
  assert.strictEqual(c.dirText, 'SO');
  assert.strictEqual(c.arrowDeg, 45);
  assert.strictEqual(c.waveM, 1.25);
  assert.strictEqual(c.at, 1000);
  assert.strictEqual(c.lat, -33);
  const t = C.conditionsTexts(c);
  assert.strictEqual(t.temp, '18°C');
  assert.strictEqual(t.wind, '12 kn · 23 km/h SO');
  assert.strictEqual(t.gust, 'ráf. 20 kn');
  assert.strictEqual(t.wave, 'olas 1,3 m');
  // Sin oleaje (cerca de la costa) y sin datos
  assert.strictEqual(C.parseCurrent(f, null).waveM, null);
  assert.strictEqual(C.conditionsTexts(C.parseCurrent(f, { current: { wave_height: null } })).wave, null);
  assert.strictEqual(C.parseCurrent({}, m), null);
  assert.strictEqual(C.parseCurrent({ current: { weather_code: 1 } }, null), null);
  assert.strictEqual(C.conditionsTexts(null).temp, 'sin datos');
});

test('needsRefresh e isStale', () => {
  const c = { at: 0, lat: -33, lon: -71.6 };
  assert.strictEqual(C.needsRefresh(null, 0), true);
  assert.strictEqual(C.needsRefresh(c, 5 * 60000), false);
  assert.strictEqual(C.needsRefresh(c, 10 * 60000), true);
  assert.strictEqual(C.needsRefresh(c, 60000, { lat: -33.2, lon: -71.6 }), true);
  assert.strictEqual(C.needsRefresh(c, 60000, { lat: -33.01, lon: -71.6 }), false);
  assert.strictEqual(C.isStale(c, 2 * 3600000), false);
  assert.strictEqual(C.isStale(c, 4 * 3600000), true);
});

test('formatClockSeconds en America/Santiago (verano UTC-3, invierno UTC-4)', () => {
  assert.strictEqual(C.formatClockSeconds(new Date('2026-12-18T15:04:05Z')), '12:04:05');
  assert.strictEqual(C.formatClockSeconds(new Date('2026-07-01T15:04:05Z')), '11:04:05');
  assert.strictEqual(C.formatClockSeconds(new Date('2026-12-18T03:00:09Z')), '00:00:09');
  assert.strictEqual(C.formatClockSeconds(new Date('x')), '--:--:--');
  assert.strictEqual(C.formatDayShort(new Date('2026-12-18T15:00:00Z')), 'vie 18 dic');
  assert.strictEqual(C.formatDayShort(new Date('2026-12-19T02:00:00Z')), 'vie 18 dic');
});

// ---------- Chat y walkie-talkie ----------
const row = (id, extra = {}) => ({ id, user_name: 'Ana', body: 'hola', audio_path: null, duration_ms: null, created_at: '2026-12-18T15:00:00Z', distance_km: 1.234, mine: false, ...extra });

test('rowToMessage normaliza filas de chat_nearby', () => {
  const m = CH.rowToMessage(row('12', { duration_ms: '4200', audio_path: 'u/1.m4a', body: '  ', distance_km: '0.5', mine: true }));
  assert.strictEqual(m.id, 12);
  assert.strictEqual(m.durationMs, 4200);
  assert.strictEqual(m.body, null);
  assert.strictEqual(m.audioPath, 'u/1.m4a');
  assert.strictEqual(m.distanceKm, 0.5);
  assert.strictEqual(m.mine, true);
  assert.strictEqual(CH.rowToMessage({ id: 'x' }), null);
  assert.strictEqual(CH.rowToMessage(row(3, { user_name: '' })).userName, 'Kayakista');
  assert.strictEqual(CH.parseChatRows(null).length, 0);
});

test('mergeMessages: sin duplicados, orden ascendente y límite', () => {
  const a = CH.parseChatRows([row(3), row(1)]);
  const b = CH.parseChatRows([row(2), row(3, { body: 'editado' })]);
  const m = CH.mergeMessages(a, b);
  assert.deepStrictEqual(m.map((x) => x.id), [1, 2, 3]);
  assert.strictEqual(m[2].body, 'editado');
  assert.deepStrictEqual(CH.mergeMessages(m, [], 2).map((x) => x.id), [2, 3]);
  assert.strictEqual(CH.maxId(m), 3);
  assert.strictEqual(CH.maxId([]), 0);
});

test('countUnread y pendingAutoplay', () => {
  const msgs = CH.parseChatRows([row(1), row(2, { mine: true }), row(3, { audio_path: 'a/1.m4a' }), row(4, { audio_path: 'a/2.m4a' }), row(5, { audio_path: 'b/3.m4a', mine: true })]);
  assert.strictEqual(CH.countUnread(msgs, 0), 3);
  assert.strictEqual(CH.countUnread(msgs, 3), 1);
  assert.strictEqual(CH.countUnread(msgs, undefined), 3);
  // Sólo audios de otros llegados después de abrir (id > 2), sin repetir
  assert.deepStrictEqual(CH.pendingAutoplay(msgs, 2, new Set()).map((m) => m.id), [3, 4]);
  assert.deepStrictEqual(CH.pendingAutoplay(msgs, 2, [3]).map((m) => m.id), [4]);
  assert.deepStrictEqual(CH.pendingAutoplay(msgs, 4, []).map((m) => m.id), []);
});

test('validateChatBody, walkiePath y duraciones', () => {
  assert.deepStrictEqual(CH.validateChatBody('  hola  '), { ok: true, value: 'hola' });
  assert.strictEqual(CH.validateChatBody('   ').ok, false);
  assert.strictEqual(CH.validateChatBody('x'.repeat(501)).ok, false);
  assert.strictEqual(CH.validateChatBody('x'.repeat(500)).ok, true);
  assert.strictEqual(CH.walkiePath('abc-123', 1734550000000.4), 'abc-123/1734550000000.m4a');
  assert.throws(() => CH.walkiePath(''));
  assert.throws(() => CH.walkiePath('a/b'));
  assert.strictEqual(CH.clampDuration(75000), 60000);
  assert.strictEqual(CH.clampDuration(-1), 0);
  assert.strictEqual(CH.formatDurationMs(7400), '0:07');
  assert.strictEqual(CH.formatDurationMs(60000), '1:00');
  assert.strictEqual(CH.meterLevel(-160), 0);
  assert.strictEqual(CH.meterLevel(0), 1);
  assert.strictEqual(CH.meterLevel(-30), 0.5);
  assert.strictEqual(CH.meterLevel(undefined), 0);
});

test('relativeTimeEs y formatKmAway', () => {
  const now = Date.parse('2026-12-18T15:00:00Z');
  assert.strictEqual(CH.relativeTimeEs('2026-12-18T14:59:40Z', now), 'ahora');
  assert.strictEqual(CH.relativeTimeEs('2026-12-18T14:57:00Z', now), 'hace 3 min');
  assert.strictEqual(CH.relativeTimeEs('2026-12-18T12:30:00Z', now), 'hace 2 h');
  assert.ok(/^\d{2}-\d{2} \d{2}:\d{2}$/.test(CH.relativeTimeEs('2026-12-16T12:30:00Z', now)));
  assert.strictEqual(CH.relativeTimeEs('nada', now), '');
  assert.strictEqual(CH.formatKmAway(1.234), 'a 1,2 km');
  assert.strictEqual(CH.formatKmAway(0.348), 'a 350 m');
  assert.strictEqual(CH.formatKmAway(0.001), 'a 10 m');
  assert.strictEqual(CH.formatKmAway(12.6), 'a 13 km');
  assert.strictEqual(CH.formatKmAway(null), '');
});

test('chatErrorText', () => {
  assert.ok(CH.chatErrorText({ status: 429 }).includes('20 mensajes'));
  assert.ok(CH.chatErrorText({ status: 0 }).includes('Sin conexión'));
  assert.strictEqual(CH.chatErrorText({ status: 400, message: 'Necesitas posición GPS.' }), 'Necesitas posición GPS.');
});

test('base64ToBytes coincide con Buffer', () => {
  const samples = [Buffer.from([]), Buffer.from([0]), Buffer.from([1, 2]), Buffer.from([255, 254, 253]), Buffer.from('Kayak Seguro ñandú 🛶'), Buffer.from(Array.from({ length: 1000 }, (_, i) => (i * 37) % 256))];
  for (const b of samples) {
    assert.deepStrictEqual(Buffer.from(CH.base64ToBytes(b.toString('base64'))), b);
  }
  // Con saltos de línea (como algunos codificadores)
  const b = Buffer.from('hola mundo walkie');
  const wrapped = b.toString('base64').replace(/(.{8})/g, '$1\n');
  assert.deepStrictEqual(Buffer.from(CH.base64ToBytes(wrapped)), b);
});

// ---------- Juego ----------
test('catchPoints: base por especie, devuelto al mar y talla', () => {
  assert.deepStrictEqual(CH && G.catchPoints({ species: 'Corvina', sizeCm: 45, released: false }).total, 34);
  const p = G.catchPoints({ species: 'Congrio', sizeCm: 80, released: true });
  assert.deepStrictEqual([p.base, p.released, p.size, p.total], [40, 5, 8, 53]);
  assert.strictEqual(G.catchPoints({ species: 'Pejerrey', sizeCm: 9 }).total, 10);
  assert.strictEqual(G.catchPoints({ species: 'Lisa', sizeCm: 30 }).total, 13); // otra especie
  assert.strictEqual(G.catchPoints({ species: 'lenguado' }).total, 35);
  assert.strictEqual(G.catchPoints(null).total, 0);
  assert.strictEqual(G.totalXp([{ species: 'Jurel', sizeCm: 20 }, { species: 'Vieja', sizeCm: 30, released: true }]), 12 + 28);
});

test('curva de niveles y rangos', () => {
  assert.strictEqual(G.levelThreshold(1), 0);
  assert.strictEqual(G.levelThreshold(2), 100);
  assert.strictEqual(G.levelThreshold(3), 283);
  assert.strictEqual(G.levelThreshold(5), 800);
  assert.strictEqual(G.levelThreshold(11), 3162);
  for (let n = 2; n <= G.MAX_LEVEL; n++) assert.ok(G.levelThreshold(n) > G.levelThreshold(n - 1));
  assert.ok(G.MAX_LEVEL >= 10);
  const l0 = G.levelForXp(0);
  assert.deepStrictEqual([l0.level, l0.rank, l0.toNext, l0.progress], [1, 'Novato de muelle', 100, 0]);
  const l = G.levelForXp(150);
  assert.deepStrictEqual([l.level, l.rank, l.xpInLevel, l.xpForNext, l.toNext], [2, 'Pescador de caleta', 50, 183, 133]);
  assert.strictEqual(G.levelForXp(800).level, 5);
  assert.strictEqual(G.levelForXp(800).rank, 'Lanzador certero');
  assert.strictEqual(G.levelForXp(799).level, 4);
  const max = G.levelForXp(1e9);
  assert.deepStrictEqual([max.level, max.maxed, max.progress, max.rank], [G.MAX_LEVEL, true, 1, 'Leyenda del Pacífico']);
  assert.strictEqual(G.rankFor(10).name, 'Pescador de mar abierto');
  assert.strictEqual(G.rankFor(13).name, 'Capitán de kayak');
});

test('medallas por especie (1/5/15/30/50) y de rango por nivel', () => {
  const cs = [...Array(5)].map(() => ({ species: 'Corvina', sizeCm: 40 })).concat([{ species: 'Jurel', sizeCm: 20 }]);
  const st = G.gameState(cs);
  const get = (id) => st.medals.find((m) => m.id === id);
  assert.strictEqual(get('sp:corvina:bronce').unlocked, true);
  assert.strictEqual(get('sp:corvina:plata').unlocked, true);
  assert.strictEqual(get('sp:corvina:oro').unlocked, false);
  assert.strictEqual(get('sp:corvina:oro').howTo, 'Registra 15 corvinas (llevas 5).');
  assert.strictEqual(get('sp:jurel:bronce').unlocked, true);
  assert.strictEqual(get('sp:jurel:plata').howTo, 'Registra 5 jureles (llevas 1).');
  assert.strictEqual(get('sp:lenguado:bronce').howTo, 'Registra 1 lenguado.');
  // XP = 5·34 + 12 = 182 -> nivel 2
  assert.strictEqual(st.xp, 182);
  assert.strictEqual(st.level, 2);
  assert.strictEqual(get('rank:2').unlocked, true);
  assert.strictEqual(get('rank:3').unlocked, false);
  assert.ok(get('rank:3').howTo.includes('te faltan 101'));
  assert.strictEqual(st.medals.filter((m) => m.kind === 'species').length, 50);
  assert.strictEqual(st.medals.filter((m) => m.kind === 'rank').length, G.MAX_LEVEL - 1);
  assert.deepStrictEqual(st.unlockedIds.sort(), ['ach:first', 'rank:2', 'size:corvina:bronce', 'size:jurel:bronce', 'sp:corvina:bronce', 'sp:corvina:plata', 'sp:jurel:bronce'].sort());
});

test('newUnlocks: sólo lo no celebrado, con el nivel más alto', () => {
  const before = G.gameState([{ species: 'Corvina', sizeCm: 40 }]);
  const celebrated = new Set(before.unlockedIds);
  assert.strictEqual(G.newUnlocks(before, celebrated).any, false);
  const after = G.gameState([...Array(12)].map(() => ({ species: 'Congrio', sizeCm: 100 })).concat([{ species: 'Corvina', sizeCm: 40 }]));
  const n = G.newUnlocks(after, celebrated);
  assert.ok(n.any);
  assert.ok(n.medals.some((m) => m.id === 'sp:congrio:plata'));
  assert.strictEqual(n.levelUp.level, after.level);
  assert.ok(after.level >= 4);
  assert.ok(!n.medals.some((m) => m.id === 'sp:corvina:bronce'));
  // Arreglo en vez de Set
  assert.strictEqual(G.newUnlocks(after, after.unlockedIds).any, false);
});

test('sortMedalsForGrid: ganadas primero', () => {
  const st = G.gameState([{ species: 'Vieja', sizeCm: 30 }, { species: 'Vieja', sizeCm: 30 }]);
  const sorted = G.sortMedalsForGrid(st.medals);
  assert.strictEqual(sorted[0].unlocked, true);
  const firstLocked = sorted.findIndex((m) => !m.unlocked);
  assert.ok(sorted.slice(firstLocked).every((m) => !m.unlocked));
});

// ---------- Tutorial ----------
const screen = { width: 400, height: 800 };

test('pasos del tutorial cubren lo pedido', () => {
  const ids = T.TUTORIAL_STEPS.map((s) => s.id);
  for (const id of ['menu', 'barra', 'zarpe', 'contactos', 'mapa', 'cuenta', 'confirmar', 'sos', 'casa', 'captura', 'chat']) assert.ok(ids.includes(id), id);
  assert.strictEqual(T.resolveStepTarget(T.TUTORIAL_STEPS.find((s) => s.id === 'sos'), new Set(['dash.sos'])), 'dash.sos');
  assert.strictEqual(T.resolveStepTarget(T.TUTORIAL_STEPS.find((s) => s.id === 'sos'), ['trip.sos', 'dash.sos']), 'trip.sos');
  assert.strictEqual(T.resolveStepTarget(T.TUTORIAL_STEPS.find((s) => s.id === 'cuenta'), []), null);
});

test('holeRect: margen y recorte a la pantalla', () => {
  assert.deepStrictEqual(T.holeRect({ x: 20, y: 100, width: 100, height: 50 }, screen, 8), { x: 12, y: 92, width: 116, height: 66 });
  assert.deepStrictEqual(T.holeRect({ x: -5, y: 780, width: 50, height: 60 }, screen, 8), { x: 0, y: 772, width: 53, height: 28 });
  assert.strictEqual(T.holeRect({ x: 10, y: 900, width: 50, height: 50 }, screen, 8), null);
  assert.strictEqual(T.holeRect({ x: 10, y: 10, width: 0, height: 50 }, screen), null);
  assert.strictEqual(T.holeRect(null, screen), null);
});

test('visibleFraction', () => {
  assert.strictEqual(T.visibleFraction({ x: 0, y: 0, width: 100, height: 100 }, screen), 1);
  assert.strictEqual(T.visibleFraction({ x: 0, y: 750, width: 100, height: 100 }, screen), 0.5);
  assert.strictEqual(T.visibleFraction({ x: 0, y: 900, width: 100, height: 100 }, screen), 0);
});

test('dimRects: cuatro rectángulos que cubren todo menos el recuadro', () => {
  const hole = { x: 50, y: 200, width: 100, height: 80 };
  const rects = T.dimRects(hole, screen);
  assert.strictEqual(rects.length, 4);
  const area = rects.reduce((a, r) => a + r.width * r.height, 0);
  assert.strictEqual(area, screen.width * screen.height - hole.width * hole.height);
  assert.deepStrictEqual(rects[0], { x: 0, y: 0, width: 400, height: 200 });
  assert.deepStrictEqual(T.dimRects(null, screen), [{ x: 0, y: 0, width: 400, height: 800 }]);
  // Recuadro pegado al borde: se omiten los rectángulos vacíos
  assert.strictEqual(T.dimRects({ x: 0, y: 0, width: 400, height: 100 }, screen).length, 1);
});

test('tooltipPosition: abajo, arriba o centrado', () => {
  assert.deepStrictEqual(T.tooltipPosition({ x: 0, y: 100, width: 100, height: 50 }, 200, screen), { top: 164, placement: 'below' });
  assert.deepStrictEqual(T.tooltipPosition({ x: 0, y: 650, width: 100, height: 80 }, 200, screen), { top: 436, placement: 'above' });
  assert.deepStrictEqual(T.tooltipPosition(null, 200, screen), { top: 300, placement: 'center' });
  // Recuadro casi de pantalla completa: centrado
  assert.strictEqual(T.tooltipPosition({ x: 0, y: 100, width: 400, height: 650 }, 200, screen).placement, 'center');
  // Respeta el margen inferior (barra de navegación)
  assert.strictEqual(T.tooltipPosition({ x: 0, y: 500, width: 100, height: 50 }, 200, screen, 14, { top: 0, bottom: 60 }).placement, 'above');
});

test('arrowLeft: punta centrada y recortada a la tarjeta', () => {
  assert.strictEqual(T.arrowLeft({ x: 100, y: 0, width: 100, height: 10 }, 20, 360), 121);
  assert.strictEqual(T.arrowLeft({ x: 0, y: 0, width: 10, height: 10 }, 20, 360), 16);
  assert.strictEqual(T.arrowLeft({ x: 390, y: 0, width: 10, height: 10 }, 20, 360), 326);
  assert.strictEqual(T.arrowLeft(null, 20, 360), null);
});

// ---------- Admin y menú ----------
test('parseAdminLive y orden de zarpes abiertos', () => {
  assert.strictEqual(AD.parseAdminLive(null), null);
  const r = AD.parseAdminLive([{ at: 'x', openTrips: [{ id: 1, status: 'active', lastSeenAt: '2026-12-18T15:00:00Z' }, { id: 2, status: 'emergency', lastSeenAt: '2026-12-18T14:00:00Z' }, { id: 3, status: 'active', lastSeenAt: '2026-12-18T15:30:00Z' }, { id: 4, status: 'alarm' }], totals: { users: '7', tripsToday: 3 } }]);
  assert.deepStrictEqual(r.totals, { users: 7, tripsToday: 3, emergenciesToday: 0 });
  assert.deepStrictEqual(r.online, []);
  assert.deepStrictEqual(AD.sortOpenTrips(r.openTrips).map((t) => t.id), [2, 4, 3, 1]);
  assert.strictEqual(AD.statusChip('emergency').bg, '#C1121F');
  assert.strictEqual(AD.statusChip('raro').label, 'raro');
});

test('openTripsToMarkers y lastSeenText', () => {
  const m = AD.openTripsToMarkers([{ id: 5, userName: 'Diego', status: 'alarm', lastPosition: { lat: -33, lon: -71.6 } }, { id: 6, status: 'active', lastPosition: null }]);
  assert.deepStrictEqual(m, [{ userId: 'trip-5', name: 'Diego', lat: -33, lon: -71.6, status: 'alarm' }]);
  const now = Date.parse('2026-12-18T15:10:00Z');
  assert.strictEqual(AD.lastSeenText({ lastSeenAt: '2026-12-18T15:00:00Z' }, now), 'hace 10 min');
  assert.strictEqual(AD.lastSeenText({}, now), 'sin posición');
});

test('drawerItems: admin, zarpe activo y no leídos', () => {
  const base = AD.drawerItems({});
  assert.ok(!base.some((i) => i.id === 'admin'));
  assert.strictEqual(base.find((i) => i.id === 'zarpe').label, 'Marcar zarpe');
  assert.strictEqual(base[base.length - 1].id, 'salir');
  const adm = AD.drawerItems({ isAdmin: true, trip: { id: 1 }, unread: 120 });
  assert.ok(adm.some((i) => i.id === 'admin'));
  assert.strictEqual(adm.find((i) => i.id === 'zarpe').label, 'Volver al mar');
  assert.strictEqual(adm.find((i) => i.id === 'chat').badge, '99+');
  assert.strictEqual(AD.drawerItems({ unread: 0 }).find((i) => i.id === 'chat').badge, null);
  const groups = AD.groupBySection(adm);
  assert.deepStrictEqual(groups.map((g) => g.section), ['Navegación', 'Pesca', 'Seguridad', 'Ayuda', 'Sesión']);
});

test('parseIsAdmin', () => {
  assert.strictEqual(AD.parseIsAdmin(true), true);
  assert.strictEqual(AD.parseIsAdmin([true]), true);
  assert.strictEqual(AD.parseIsAdmin(false), false);
  assert.strictEqual(AD.parseIsAdmin(null), false);
  assert.strictEqual(AD.parseIsAdmin({ kayak_is_admin: true }), true);
});
