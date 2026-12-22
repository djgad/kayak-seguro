// Pruebas v1.1: idioma español / inglés (diccionario, trozos con datos variables) y textos que no se traducen.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const I = require('../src/i18n/core.js');
const { EN, EN_FRAGMENTS } = require('../src/i18n/en.js');

I.setDictionary(EN, EN_FRAGMENTS);

test('Idioma: español por defecto, no cambia nada', () => {
  assert.strictEqual(I.getLang(), 'es');
  assert.strictEqual(I.tr('Marcar zarpe'), 'Marcar zarpe');
});

test('Idioma: inglés traduce textos exactos, con espacios y trozos variables', () => {
  I.setLangRaw('en');
  assert.strictEqual(I.tr('Marcar zarpe'), 'Start trip');
  assert.strictEqual(I.tr('  Cancelar '), '  Cancel ');
  assert.strictEqual(I.tr('Te quedan 3 días de prueba gratis.'), 'You have 3 free trial days left.');
  assert.strictEqual(I.tr('Faltan 2 de seguridad'), 'Missing: 2 safety items');
  // sin traducción conocida queda igual; lo que escribe la gente no se toca
  assert.strictEqual(I.tr('hace frío en la caleta'), 'hace frío en la caleta');
  assert.strictEqual(I.tr('42'), '42');
  assert.strictEqual(I.tr(null), null);
  I.setLangRaw('es');
});

test('Idioma: valor desconocido vuelve a español y avisa el cambio', () => {
  const seen = [];
  const off = I.subscribe((l) => seen.push(l));
  I.setLangRaw('en');
  I.setLangRaw('xx');
  off();
  assert.deepStrictEqual(seen, ['en', 'es']);
  assert.strictEqual(I.getLang(), 'es');
});

test('Diccionario: sin entradas vacías y los nombres de idioma no se traducen', () => {
  for (const [k, v] of Object.entries(EN)) {
    assert.ok(k && typeof v === 'string' && v.length > 0, k);
  }
  assert.ok(!('Español' in EN));
  assert.ok(Object.keys(EN).length > 800);
});

const PW = require('../src/passwordLogic.js');

test('Contraseñas: reglas de la clave nueva o temporal', () => {
  assert.strictEqual(PW.passwordProblem('corta'), 'Usa al menos 8 caracteres.');
  assert.strictEqual(PW.passwordProblem('con espacio 1'), 'Sin espacios.');
  assert.strictEqual(PW.passwordProblem('Kayak2026x', 'Kayak2026y'), 'Las dos contraseñas no son iguales.');
  assert.strictEqual(PW.passwordProblem('Kayak2026x', 'Kayak2026x'), null);
  assert.strictEqual(PW.passwordProblem('Kayak2026x'), null);
  assert.ok(PW.passwordProblem('x'.repeat(73)));
});

test('Contraseñas: aviso de clave temporal y correo válido', () => {
  assert.strictEqual(PW.mustChangePassword({ user_metadata: { must_change_password: true } }), true);
  assert.strictEqual(PW.mustChangePassword({ user_metadata: { must_change_password: false } }), false);
  assert.strictEqual(PW.mustChangePassword(null), false);
  assert.strictEqual(PW.validEmail(' pescador@correo.cl '), true);
  assert.strictEqual(PW.validEmail('pescador@correo'), false);
});

test('Recuperar contraseña: textos del ingreso traducidos', () => {
  I.setLangRaw('en');
  assert.strictEqual(I.tr('¿Olvidaste tu contraseña?'), 'Forgot your password?');
  assert.strictEqual(
    I.tr('Te enviaremos un correo a ana@correo.cl con un link para elegir una contraseña nueva.'),
    "We'll send an email to ana@correo.cl with a link to choose a new password.",
  );
  I.setLangRaw('es');
});

test('Play: sin Google Play Billing no se cobra ni se bloquea nada', () => {
  const AC = require('../src/accessLogic.js');
  assert.strictEqual(AC.subscriptionsEnabled({ distribution: 'play', billing: false }), false);
  assert.strictEqual(AC.subscriptionsEnabled({ distribution: 'play', billing: true }), true);
  assert.strictEqual(AC.subscriptionsEnabled({ distribution: 'github' }), true);
  assert.strictEqual(AC.subscriptionsEnabled({}), true);
});
