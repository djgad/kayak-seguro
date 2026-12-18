'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');
const { normalizePhone } = require('../src/util');

let h;
before(async () => { h = await startTestServer(); });
after(async () => { await h.close(); });

test('normalizePhone convierte a E.164', () => {
  assert.equal(normalizePhone('912345678'), '+56912345678');
  assert.equal(normalizePhone('9 1234 5678'), '+56912345678');
  assert.equal(normalizePhone('+56 9 1234-5678'), '+56912345678');
  assert.equal(normalizePhone('56912345678'), '+56912345678');
  assert.equal(normalizePhone('0056912345678'), '+56912345678');
  assert.equal(normalizePhone('+5491112345678'), '+5491112345678');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone('+56 9 1234'), null);
  assert.equal(normalizePhone('hola'), null);
});

test('PUT /api/me/contacts normaliza, valida y elimina duplicados', async () => {
  const { token } = await h.user('Carla');
  const r = await h.api('PUT', '/api/me/contacts', { token, body: { contacts: [
    { name: 'Mamá', phone: '912345678' },
    { name: 'Hermano', phone: '+56 9 8765 4321' },
    { name: 'Mamá otra vez', phone: '+56912345678' },
  ] } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.contacts, [
    { name: 'Mamá', phone: '+56912345678' },
    { name: 'Hermano', phone: '+56987654321' },
  ]);
  const me = await h.api('GET', '/api/me', { token });
  assert.equal(me.body.contacts.length, 2);

  const bad = await h.api('PUT', '/api/me/contacts', { token, body: { contacts: [{ name: 'X', phone: '123' }] } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /no es válido/);
  const noName = await h.api('PUT', '/api/me/contacts', { token, body: { contacts: [{ name: ' ', phone: '912345678' }] } });
  assert.equal(noName.status, 400);
  const notArray = await h.api('PUT', '/api/me/contacts', { token, body: {} });
  assert.equal(notArray.status, 400);
});
