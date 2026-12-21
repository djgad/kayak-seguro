// v0.9.4 — Alertas automáticas GRATIS por Telegram: el contacto de emergencia abre una vez el link personal
// (t.me/<bot>?start=<código>) y desde ahí el servidor le avisa solo, aunque el teléfono del pescador se apague.
// Lógica pura para probarla con node --test.
'use strict';

function parseTelegramLinks(r) {
  const v = Array.isArray(r) ? r[0] : r;
  const obj = v && typeof v === 'object' ? (v.telegram_contact_links || v) : {};
  const bot = typeof obj.bot === 'string' && /^[A-Za-z0-9_]{5,64}$/.test(obj.bot) ? obj.bot : null;
  const contacts = (Array.isArray(obj.contacts) ? obj.contacts : [])
    .filter((c) => c && typeof c.code === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(c.code))
    .map((c) => ({ name: String(c.name || ''), phone: String(c.phone || ''), code: c.code, linked: c.linked === true }));
  return { bot, contacts };
}

function telegramLink(bot, code) {
  if (!bot || !code) return null;
  return `https://t.me/${bot}?start=${encodeURIComponent(code)}`;
}

// Mensaje que el pescador le manda a su contacto (por WhatsApp, SMS…) para que active los avisos
function inviteMessage({ bot, code, contactName }) {
  const link = telegramLink(bot, code);
  if (!link) return null;
  const hola = contactName ? `Hola ${String(contactName).trim().split(/\s+/)[0]}` : 'Hola';
  return (
    `${hola}, te agregué como mi contacto de emergencia en Kayak Seguro 🛶.\n\n` +
    `Abre este link y toca "Iniciar" en Telegram (una sola vez):\n${link}\n\n` +
    'Así, si no confirmo que estoy bien al volver del mar, te llegará solo un aviso con mi última ubicación. Es gratis.'
  );
}

function linkedSummary(contacts) {
  const list = contacts || [];
  const n = list.filter((c) => c.linked).length;
  return { linked: n, total: list.length, allLinked: list.length > 0 && n === list.length };
}

module.exports = { parseTelegramLinks, telegramLink, inviteMessage, linkedSummary };
