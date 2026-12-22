// v1.1 — Idioma de la app: español (por defecto) o inglés. Los textos de la app están escritos en español y se
// traducen al dibujarse (ver jsx-runtime.js): primero por coincidencia exacta y, para textos con datos
// variables ("En 3 h 20 min"), reemplazando los trozos fijos conocidos. Lógica pura para probarla con node --test.
'use strict';

const LANGS = ['es', 'en'];
let lang = 'es';
let dict = {};
let fragments = []; // [[es, en]] ordenados del más largo al más corto
const listeners = new Set();

function setDictionary(d, frags) {
  dict = d || {};
  fragments = Object.entries(frags || {})
    .filter(([es, en]) => es && en && es.length >= 3)
    .sort((a, b) => b[0].length - a[0].length);
}

function getLang() {
  return lang;
}

function setLangRaw(l) {
  const next = LANGS.includes(l) ? l : 'es';
  if (next === lang) return false;
  lang = next;
  listeners.forEach((fn) => {
    try {
      fn(lang);
    } catch {}
  });
  return true;
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Traduce un texto en español al idioma actual (sin cambios en español o si no hay traducción)
function tr(s) {
  if (lang === 'es' || typeof s !== 'string' || !s) return s;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  const core = m[2];
  if (!core || !/[A-Za-zÁÉÍÓÚÑáéíóúñ¿¡]/.test(core)) return s;
  const exact = dict[core];
  if (typeof exact === 'string') return m[1] + exact + m[3];
  // Los trozos cortos ("hace ", " min") se usan sólo si el texto trae números, para no tocar lo que escriben
  // las personas (por ejemplo un mensaje del chat); los largos son frases propias de la app.
  const hasNumber = /\d/.test(core);
  let out = core;
  let changed = false;
  for (const [es, en] of fragments) {
    if (es.length < 12 && !hasNumber) continue;
    if (out.indexOf(es) >= 0) {
      out = out.split(es).join(en);
      changed = true;
    }
  }
  return changed ? m[1] + out + m[3] : s;
}

module.exports = { LANGS, tr, getLang, setLangRaw, subscribe, setDictionary };
