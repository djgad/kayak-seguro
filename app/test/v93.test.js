// Pruebas v0.9.3: perfiles usuario/administrador y tutorial obligatorio por cuenta.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const AD = require('../src/adminLogic.js');
const T = require('../src/tutorialLogic.js');

test('Configuración: el usuario normal no ve servidor ni registro de WhatsApp; el administrador sí', () => {
  const user = AD.settingsCards({ isAdmin: false, loggedIn: true });
  assert.ok(!user.includes('server'));
  assert.ok(!user.includes('outbox'));
  for (const id of ['privacy', 'sms', 'theme', 'sound', 'updates', 'account']) assert.ok(user.includes(id), id);
  const admin = AD.settingsCards({ isAdmin: true, loggedIn: true });
  assert.ok(admin.includes('server') && admin.includes('outbox'));
  const loggedOut = AD.settingsCards({ isAdmin: false, loggedIn: false });
  assert.ok(!loggedOut.includes('server') && !loggedOut.includes('privacy'));
  assert.strictEqual(AD.canSee('offlineNote', { isAdmin: false }), false);
  assert.strictEqual(AD.canSee('offlineNote', { isAdmin: true }), true);
  assert.strictEqual(AD.canSee('sms', {}), true);
});

test('Tutorial: se muestra si la cuenta no lo ha visto, aunque el teléfono sí (otra cuenta)', () => {
  assert.strictEqual(T.needsTutorial({ accountSeen: false, localSeen: false }), true);
  assert.strictEqual(T.needsTutorial({ accountSeen: null, localSeen: false }), true);
  assert.strictEqual(T.needsTutorial({ accountSeen: true, localSeen: false }), false);
  assert.strictEqual(T.needsTutorial({ accountSeen: false, localSeen: true }), false);
  assert.strictEqual(T.needsTutorial(), true);
});
