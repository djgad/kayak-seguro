// Lógica pura de los contactos de emergencia: correo opcional y compatibilidad con un Supabase
// que todavía no tiene la columna contacts.email (migración 0006): el correo se recuerda en el teléfono.
'use strict';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// '' => { ok: true, email: null }; inválido => { ok: false, error }
function normalizeEmail(input) {
  const e = String(input == null ? '' : input).trim().toLowerCase();
  if (!e) return { ok: true, email: null };
  if (e.length > 254 || !EMAIL_RE.test(e)) return { ok: false, error: 'Correo no válido. Ejemplo: nombre@gmail.com' };
  return { ok: true, email: e };
}

// Lo que se envía a set_contacts: {name, phone} y email sólo si tiene
function toContactPayload(contacts) {
  return (Array.isArray(contacts) ? contacts : []).map((c) => {
    const o = { name: c.name, phone: c.phone };
    const e = normalizeEmail(c.email);
    if (e.ok && e.email) o.email = e.email;
    return o;
  });
}

// Lista del servidor + correos conocidos en el teléfono (por teléfono) cuando el servidor no trae el correo
function mergeContactEmails(serverList, localList) {
  const local = new Map();
  for (const c of Array.isArray(localList) ? localList : []) {
    if (c && c.phone && typeof c.email === 'string' && c.email) local.set(c.phone, c.email);
  }
  return (Array.isArray(serverList) ? serverList : []).map((c) => {
    if (!c || typeof c !== 'object') return c;
    if (typeof c.email === 'string' && c.email) return c;
    const { email, ...rest } = c;
    const known = local.get(c.phone);
    return known ? { ...rest, email: known } : rest;
  });
}

module.exports = { normalizeEmail, toContactPayload, mergeContactEmails };
