// Pruebas v0.6b: texto del estado de satélites GNSS.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/gnssLogic.js');

const NOW = 1_000_000;
test('gnssSummary: sin módulo no muestra nada', () => {
  assert.strictEqual(G.gnssSummary(null, NOW), null);
});
test('gnssSummary: GPS apagado y sin permiso', () => {
  assert.match(G.gnssSummary({ gpsEnabled: false, permission: true }, NOW).text, /GPS apagado/);
  assert.match(G.gnssSummary({ gpsEnabled: true, permission: false }, NOW).text, /permiso/);
});
test('gnssSummary: buscando cuando no hay datos recientes', () => {
  assert.match(G.gnssSummary({ gpsEnabled: true, permission: true, visible: 20, used: 9, at: NOW - 60000 }, NOW).text, /Buscando/);
});
test('gnssSummary: buena señal con precisión y constelaciones', () => {
  const r = G.gnssSummary({ gpsEnabled: true, permission: true, visible: 24, used: 11, at: NOW - 1000, accuracy: 3.6, fixAgeMs: 1500, usedBy: { gps: 6, galileo: 3, glonass: 2 } }, NOW);
  assert.strictEqual(r.text, '🛰️ 11 de 24 satélites en uso · ±3,6 m · señal buena');
  assert.strictEqual(r.detail, 'GPS 6 · Galileo 3 · GLONASS 2');
  assert.strictEqual(r.tone, 'good');
});
test('gnssSummary: regular y débil', () => {
  assert.strictEqual(G.gnssSummary({ visible: 12, used: 5, at: NOW, accuracy: 25 }, NOW).tone, 'warn');
  const weak = G.gnssSummary({ visible: 8, used: 2, at: NOW }, NOW);
  assert.strictEqual(weak.tone, 'bad');
  assert.match(weak.text, /señal débil/);
  assert.match(G.gnssSummary({ visible: 8, used: 0, at: NOW }, NOW).text, /sin posición/);
});
