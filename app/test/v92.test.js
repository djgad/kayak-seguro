// Pruebas v0.9.2: manchas tipo cardumen en el mapa de pique y checklist de zarpe.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/piqueLogic.js');

const hours = () => Array(24).fill(0);
const ROWS = [
  { cell_lat: -33.0225, cell_lon: -71.6375, species: 'corvina', catches: 6, fishers: 3, hours: hours(), last_at: '2026-12-17T22:10:00Z' },
  { cell_lat: -33.0175, cell_lon: -71.6325, species: 'jurel', catches: 2, fishers: 2, hours: hours(), last_at: '2026-12-18T00:30:00Z' },
];

test('zonesToBlobs: manchas irregulares, sin cuadrados, con color por cantidad y selección', () => {
  const v = P.visibleZones(P.parseZoneRows(ROWS), {});
  const b = P.zonesToBlobs(v, v[1].id);
  assert.strictEqual(b.length, 2);
  assert.strictEqual(b[0].color, '#D62828');
  assert.strictEqual(b[1].sel, true);
  for (const z of b) {
    assert.ok(z.parts.length >= 3 && z.parts.length <= 5, 'mancha principal + 2–4 manchitas');
    for (const part of z.parts) {
      assert.strictEqual(part.layers.length, 4);
      assert.ok(part.layers[0].fill < part.layers[3].fill, 'borde más suave que el centro');
      assert.ok(part.layers[0].pts.length >= 20, 'contorno con muchos puntos, no 4 esquinas');
    }
  }
});

test('zoneBlob: misma celda = misma forma (estable al mover el mapa) y celdas distintas = formas distintas', () => {
  const v = P.visibleZones(P.parseZoneRows(ROWS), {});
  assert.deepStrictEqual(P.zoneBlob(v[0]), P.zoneBlob({ ...v[0], catches: 99 }));
  assert.notDeepStrictEqual(P.zoneBlob(v[0])[0].layers[0].pts.map((p) => [p[0] - v[0].lat, p[1] - v[0].lon]),
    P.zoneBlob(v[1])[0].layers[0].pts.map((p) => [p[0] - v[1].lat, p[1] - v[1].lon]));
});

test('zoneBlob: la mancha queda alrededor del centro de la celda (no revela puntos de captura)', () => {
  const v = P.visibleZones(P.parseZoneRows(ROWS), {});
  for (const z of v) {
    const all = P.zoneBlob(z).flatMap((p) => p.layers[0].pts);
    const cosLat = Math.cos((z.lat * Math.PI) / 180);
    for (const [la, lo] of all) {
      const dy = (la - z.lat) * 111320;
      const dx = (lo - z.lon) * 111320 * cosLat;
      assert.ok(Math.hypot(dx, dy) < 600, 'dentro de ~600 m del centro de la celda');
    }
  }
  assert.deepStrictEqual(P.zoneBlob({ lat: null, lon: 1 }), []);
});

const C = require('../src/zarpeChecklistLogic.js');

test('checklist de zarpe: seguridad completa sólo con todo marcado; pesca no bloquea', () => {
  let c = {};
  assert.strictEqual(C.checklistProgress(c).safetyComplete, false);
  assert.ok(C.SAFETY_ITEMS.some((i) => i.id === 'chaleco') && C.SAFETY_ITEMS.some((i) => i.id === 'radio'));
  assert.ok(C.SAFETY_ITEMS.some((i) => i.id === 'agua') && C.SAFETY_ITEMS.some((i) => i.id === 'bloqueador'));
  assert.ok(C.FISHING_ITEMS.some((i) => i.id === 'canas') && C.FISHING_ITEMS.some((i) => i.id === 'senuelos'));
  for (const i of C.SAFETY_ITEMS) c = C.toggleItem(c, i.id);
  const p = C.checklistProgress(c);
  assert.strictEqual(p.safetyComplete, true);
  assert.strictEqual(p.fishingDone, 0);
  assert.strictEqual(C.missingText(c), '');
  c = C.toggleItem(c, 'chaleco');
  assert.strictEqual(C.checklistProgress(c).safetyComplete, false);
  assert.match(C.missingText(c), /este elemento/);
  assert.match(C.missingText(c), /Chaleco salvavidas/);
  assert.deepStrictEqual(C.toggleItem(c, 'no-existe'), c);
});
