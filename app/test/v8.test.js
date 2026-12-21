// Pruebas v0.8: actualizaciones desde la app (comparar versiones y elegir el APK publicado).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const U = require('../src/updateLogic.js');

test('parseVersion y buildOfTag', () => {
  assert.deepStrictEqual(U.parseVersion('v0.8.0-8'), [0, 8, 0]);
  assert.deepStrictEqual(U.parseVersion('1.2.3'), [1, 2, 3]);
  assert.strictEqual(U.parseVersion('hola'), null);
  assert.strictEqual(U.buildOfTag('v0.8.0-12'), 12);
  assert.strictEqual(U.buildOfTag('v0.8.0'), null);
});
test('compareVersions e isNewer', () => {
  assert.ok(U.compareVersions('0.10.0', '0.9.9') > 0);
  assert.strictEqual(U.compareVersions('0.7.0', '0.7.0'), 0);
  const rel = { version: '0.8.0', build: 9 };
  assert.ok(U.isNewer(rel, '0.7.0', 7));
  assert.ok(U.isNewer(rel, '0.8.0', 8));
  assert.ok(!U.isNewer(rel, '0.8.0', 9));
  assert.ok(!U.isNewer(rel, '0.9.0', 10));
  assert.ok(!U.isNewer(null, '0.1.0', 1));
});
test('pickRelease sólo acepta el APK del repositorio', () => {
  const repo = 'djgad/kayak-seguro';
  const ok = {
    tag_name: 'v0.8.0-8',
    assets: [{ name: 'KayakSeguro.apk', size: 1000, browser_download_url: 'https://github.com/djgad/kayak-seguro/releases/download/v0.8.0-8/KayakSeguro.apk' }],
  };
  const r = U.pickRelease(ok, repo);
  assert.strictEqual(r.version, '0.8.0');
  assert.strictEqual(r.build, 8);
  assert.match(r.url, /KayakSeguro\.apk$/);
  const evil = { tag_name: 'v9.9.9-1', assets: [{ name: 'x.apk', browser_download_url: 'https://evil.example/x.apk' }] };
  assert.strictEqual(U.pickRelease(evil, repo), null);
  assert.strictEqual(U.pickRelease({ ...ok, draft: true }, repo), null);
  assert.strictEqual(U.formatMB(102675938), '98 MB');
});

test('v0.9: capturas en el mapa con forma de pez según especie y ficha de datos', () => {
  const M = require('../src/catchMarkers.js');
  const m = M.catchToMarker({ species: 'Lenguado', lat: -33, lon: -71.6, sizeCm: 42, weightKg: 1.5, released: true, note: 'con jibia', t: '2026-12-20T15:00:00Z' });
  assert.strictEqual(m.shape, 'flat');
  assert.strictEqual(m.species, 'Lenguado');
  const keys = m.details.map((d) => d[0]);
  assert.deepStrictEqual(keys, ['Fecha', 'Largo', 'Peso', 'Devuelto al mar', 'Nota']);
  assert.strictEqual(m.details[2][1], '1,5 kg');
  assert.strictEqual(M.catchToMarker({ species: 'Jurel', lat: 1, lon: 1 }).shape, 'torpedo');
  assert.strictEqual(M.catchToMarker({ species: 'Congrio', lat: 1, lon: 1 }).shape, 'eel');
});
