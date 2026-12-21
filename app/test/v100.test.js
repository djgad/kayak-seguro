// Pruebas v1.0: alertas por Telegram, temporizador local del SMS, aviso de actualización y prueba de 15 días.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const TG = require('../src/telegramLogic.js');
const SMS = require('../src/smsLogic.js');
const AC = require('../src/accessLogic.js');

test('Telegram: links personales, mensaje de invitación y resumen', () => {
  const r = TG.parseTelegramLinks({
    bot: 'KayakSeguroAlertaBot',
    contacts: [
      { name: 'María Pérez', phone: '+56911112222', code: 'kAbc_123-x', linked: true },
      { name: 'Juan', phone: '+56933334444', code: 'kZZZ', linked: false },
      { name: 'Malo', phone: '+5690', code: 'con espacio', linked: false },
    ],
  });
  assert.strictEqual(r.bot, 'KayakSeguroAlertaBot');
  assert.strictEqual(r.contacts.length, 2);
  assert.strictEqual(TG.telegramLink(r.bot, 'kZZZ'), 'https://t.me/KayakSeguroAlertaBot?start=kZZZ');
  const msg = TG.inviteMessage({ bot: r.bot, code: 'kZZZ', contactName: 'María Pérez' });
  assert.match(msg, /^Hola María,/);
  assert.match(msg, /https:\/\/t\.me\/KayakSeguroAlertaBot\?start=kZZZ/);
  assert.match(msg, /gratis/);
  assert.deepStrictEqual(TG.linkedSummary(r.contacts), { linked: 1, total: 2, allLinked: false });
  assert.strictEqual(TG.parseTelegramLinks({ bot: 'mal bot!', contacts: [] }).bot, null);
  assert.strictEqual(TG.inviteMessage({ bot: null, code: 'x' }), null);
});

test('Temporizador local: SMS sin internet a la hora de arribo (o al plazo de llegada)', () => {
  const eta = '2026-12-21T20:00:00Z';
  const at = (iso) => new Date(iso).getTime();
  assert.strictEqual(SMS.localEmergencyDue({ id: 't', status: 'active', eta }, at('2026-12-21T19:59:00Z')), null);
  assert.strictEqual(SMS.localEmergencyDue({ id: 't', status: 'alarm', eta }, at('2026-12-21T20:00:00Z')), 'no_confirmo');
  assert.strictEqual(SMS.localEmergencyDue({ id: 't', status: 'returning', eta }, at('2026-12-21T20:20:00Z')), null);
  assert.strictEqual(SMS.localEmergencyDue({ id: 't', status: 'returning', eta }, at('2026-12-21T20:30:00Z')), 'no_llego');
  assert.strictEqual(
    SMS.localEmergencyDue({ id: 't', status: 'returning', eta, returnDeadline: '2026-12-21T21:00:00Z' }, at('2026-12-21T20:40:00Z')),
    null,
  );
  assert.strictEqual(SMS.localEmergencyDue({ id: 't', status: 'emergency', eta }, at('2026-12-22T00:00:00Z')), null);
  assert.strictEqual(SMS.localEmergencyDue({ id: 't', status: 'arrived', eta }, at('2026-12-22T00:00:00Z')), null);
  assert.strictEqual(SMS.localEmergencyDue(null), null);
});

test('Aviso de actualización: sólo con versión nueva y no descartada', async () => {
  const U = await import('../src/updateLogic.js');
  const check = { available: true, release: { tag: 'v1.0.0-17' } };
  assert.strictEqual(U.showUpdateBadge(check, null), true);
  assert.strictEqual(U.showUpdateBadge(check, 'v1.0.0-17'), false);
  assert.strictEqual(U.showUpdateBadge(check, 'v0.9.3-15'), true);
  assert.strictEqual(U.showUpdateBadge({ available: false, release: check.release }, null), false);
});

test('Prueba de 15 días: bloquea extras al terminar, nunca la seguridad; sin datos no bloquea', () => {
  const ended = AC.parseAccess({ premium: false, trialDaysLeft: 0, priceClp: 5000 });
  const trial = AC.parseAccess({ kayak_access: { premium: true, trialDaysLeft: 3 } });
  for (const s of ['map', 'chat', 'logbook', 'pique', 'spots', 'tides', 'game']) assert.strictEqual(AC.isScreenLocked(s, ended), true, s);
  for (const s of ['trip', 'zarpe', 'contacts', 'settings', 'offline', 'returnHome', 'subscription']) assert.strictEqual(AC.isScreenLocked(s, ended), false, s);
  assert.strictEqual(AC.isScreenLocked('map', trial), false);
  assert.strictEqual(AC.isScreenLocked('map', null), false);
  assert.strictEqual(AC.isMenuLocked('zarpe', ended), false);
  assert.strictEqual(AC.isMenuLocked('contactos', ended), false);
  assert.strictEqual(AC.isMenuLocked('pique', ended), true);
  assert.strictEqual(AC.formatClp(5000), '$5.000');
  assert.strictEqual(AC.trialNotice(trial), 'Te quedan 3 días de prueba gratis.');
  assert.strictEqual(AC.trialNotice(AC.parseAccess({ premium: true, trialDaysLeft: 12 })), null);
  assert.strictEqual(AC.trialNotice(AC.parseAccess({ premium: true, admin: true, trialDaysLeft: 1 })), null);
});
