'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');

let h;
before(async () => { h = await startTestServer(); });
after(async () => { await h.close(); });

test('registro e inicio de sesión con correo y contraseña', async () => {
  const reg = await h.api('POST', '/api/auth/register', { body: { name: 'Juan Pérez', email: 'Juan@Correo.cl', password: 'secreto1' } });
  assert.equal(reg.status, 200);
  assert.ok(reg.body.token);
  assert.equal(reg.body.user.email, 'juan@correo.cl');
  assert.equal(reg.body.user.name, 'Juan Pérez');
  assert.equal(reg.body.user.passwordHash, undefined, 'no debe exponer el hash');

  const dup = await h.api('POST', '/api/auth/register', { body: { name: 'Otro', email: 'juan@correo.cl', password: 'secreto1' } });
  assert.equal(dup.status, 409);
  assert.match(dup.body.error, /Ya existe/);

  const bad = await h.api('POST', '/api/auth/login', { body: { email: 'juan@correo.cl', password: 'mala' } });
  assert.equal(bad.status, 401);
  assert.match(bad.body.error, /incorrectos/);

  const ok = await h.api('POST', '/api/auth/login', { body: { email: 'JUAN@correo.cl', password: 'secreto1' } });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);

  const me = await h.api('GET', '/api/me', { token: ok.body.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, reg.body.user.id);
  assert.deepEqual(me.body.contacts, []);
  assert.equal(me.body.activeTrip, null);
});

test('validaciones de registro y token inválido', async () => {
  const r1 = await h.api('POST', '/api/auth/register', { body: { name: '', email: 'a@b.cl', password: 'secreto1' } });
  assert.equal(r1.status, 400);
  const r2 = await h.api('POST', '/api/auth/register', { body: { name: 'A', email: 'no-es-correo', password: 'secreto1' } });
  assert.equal(r2.status, 400);
  const r3 = await h.api('POST', '/api/auth/register', { body: { name: 'A', email: 'a@b.cl', password: '123' } });
  assert.equal(r3.status, 400);
  const me = await h.api('GET', '/api/me', { token: 'basura' });
  assert.equal(me.status, 401);
  assert.match(me.body.error, /Sesión/);
});

test('login con Google sin GOOGLE_CLIENT_ID responde 501 con mensaje en español', async () => {
  const r = await h.api('POST', '/api/auth/google', { body: { idToken: 'x' } });
  assert.equal(r.status, 501);
  assert.match(r.body.error, /GOOGLE_CLIENT_ID/);
});

test('socket rechaza conexión sin token válido', async () => {
  await assert.rejects(h.connect('token-falso'));
});
