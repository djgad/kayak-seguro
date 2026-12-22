// v1.1 — Contraseñas: reglas de la clave nueva / temporal y lectura del aviso "debe cambiarla al entrar".
// Lógica pura (se prueba con node --test). Ninguna contraseña se guarda en el teléfono ni en Supabase en texto.
'use strict';

const MIN = 8;
const MAX = 72;

// Error en español o null si sirve
function passwordProblem(a, b) {
  const p = typeof a === 'string' ? a : '';
  if (p.length < MIN) return `Usa al menos ${MIN} caracteres.`;
  if (p.length > MAX) return `Usa como máximo ${MAX} caracteres.`;
  if (/\s/.test(p)) return 'Sin espacios.';
  if (b !== undefined && p !== b) return 'Las dos contraseñas no son iguales.';
  return null;
}

function mustChangePassword(user) {
  return !!(user && user.user_metadata && user.user_metadata.must_change_password === true);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function validEmail(e) {
  return typeof e === 'string' && EMAIL_RE.test(e.trim());
}

module.exports = { MIN, MAX, passwordProblem, mustChangePassword, validEmail };
