// v0.8 — Modo nocturno (claro / oscuro / automático). Lógica pura, probada con node --test (test/theme.test.js).
//
// Cómo se aplica: index.js muestra primero un Root mínimo que lee la preferencia guardada y el modo del sistema,
// aplica la paleta (muta `colors` y `gradients` de theme.js) y recién entonces carga App.js. Así todos los
// StyleSheet.create de la app se crean ya con los colores del modo elegido.
//
// Algunas claves de color se usan con dos sentidos en la app (p. ej. `colors.navy` es texto sobre tarjetas
// blancas y también fondo de barras oscuras; `colors.white` es fondo de tarjetas y también texto sobre barras).
// Esas claves no se cambian: en modo oscuro `darkenStyles` corrige cada estilo según la propiedad
// (backgroundColor blanco -> tarjeta oscura, color azul marino -> texto claro, etc.).
'use strict';

const THEME_PREFS = ['auto', 'light', 'dark'];
const THEME_LABELS = { auto: 'Automático', light: 'Claro', dark: 'Oscuro' };

function normalizeThemePref(v) {
  return THEME_PREFS.includes(v) ? v : 'auto';
}

// pref: 'auto' | 'light' | 'dark'; system: lo que dice Appearance.getColorScheme() ('dark' | 'light' | null)
function resolveScheme(pref, system) {
  const p = normalizeThemePref(pref);
  if (p === 'light' || p === 'dark') return p;
  return system === 'dark' ? 'dark' : 'light';
}

// Claves semánticas nuevas (se agregan a `colors` en ambos modos).
const LIGHT_EXTRA = {
  surface: '#FFFFFF', // fondo de tarjetas / paneles
  accentText: '#1D4E89', // azul para texto destacado sobre tarjetas
  dangerText: '#C1121F', // rojo para texto sobre tarjetas
  successText: '#157A3A',
  onDarkSoft: '#BFD3EA', // texto secundario sobre barras oscuras
  barBg: '#0B2545', // fondo de barras superiores / menú
};

// Claves que sí cambian en modo oscuro (sólo tienen un sentido en la app).
const DARK_COLORS = {
  bg: '#08121F',
  card: '#122236',
  surface: '#122236',
  text: '#E8EEF6',
  textSoft: '#B4C2D3',
  muted: '#93A3B8',
  border: '#2E4563',
  borderSoft: '#22364F',
  divider: '#22364F',
  pressedSoft: '#1C3150',
  surfaceMuted: '#17283D',
  chipMuted: '#22364F',
  greenSoft: '#123A26',
  amberSoft: '#3A2C0A',
  redSoft: '#3D1216',
  orangeSoft: '#3D2710',
  amberText: '#F2C46B',
  orangeText: '#FFA64D',
  accentText: '#8DB8EE',
  dangerText: '#FF6B73',
  successText: '#5CCB86',
  onDarkSoft: '#A9BCD3',
  barBg: '#06101E',
};

const DARK_GRADIENTS = {
  header: ['#030A14', '#071A33', '#0F2A4D'],
  drawer: ['#030A14', '#071A33', '#0B2545'],
  hero: ['#071A33', '#13315C', '#155E6E'],
};

// ---------- Corrección de estilos en modo oscuro (por propiedad) ----------
const TEXT_MAP = {
  '#0B2545': '#E8EEF6',
  '#071A33': '#E8EEF6',
  '#13315C': '#C9D6E6',
  '#1D4E89': '#8DB8EE',
  '#3A4B63': '#B4C2D3',
  '#5F6E84': '#93A3B8',
  '#6B7A90': '#93A3B8',
  '#157A3A': '#5CCB86',
  '#0F5C2B': '#7AD9A0',
  '#107C41': '#5CCB86',
  '#C1121F': '#FF6B73',
  '#8E0D17': '#FF8F95',
  '#8A5A00': '#F2C46B',
  '#B35400': '#FFA64D',
  '#E06A00': '#FFA64D',
};

const BG_MAP = {
  '#FFFFFF': '#122236',
  '#FFF': '#122236',
  WHITE: '#122236',
  '#EEF3F8': '#08121F',
  '#E3ECF6': '#1C3150',
  '#D3E0EE': '#24406A',
  '#CFE0EF': '#24406A',
  '#F1F4F7': '#17283D',
  '#E3E9F0': '#22364F',
  '#DFF3E6': '#123A26',
  '#FFF1D6': '#3A2C0A',
  '#FDE2E4': '#3D1216',
  '#FFE7C7': '#3D2710',
  '#DDE6EF': '#22364F',
  '#DCE5EF': '#22364F',
  '#C9D6E3': '#2E4563',
};

const BORDER_MAP = {
  '#C9D6E3': '#2E4563',
  '#DDE6EF': '#22364F',
  '#DCE5EF': '#22364F',
  '#EEF3F8': '#22364F',
  '#0B2545': '#5C7BA3',
  '#13315C': '#5C7BA3',
};

// Fondos que siguen claros en modo oscuro (naranjo, ámbar): el texto oscuro encima se deja como está.
const KEEP_LIGHT_BG = new Set(['#FF8A00', '#E06A00', '#F4A100', '#E0B000', '#FFD08A', '#F7D96B']);

const TEXT_PROPS = ['color', 'textDecorationColor', 'tintColor'];
const BORDER_PROPS = ['borderColor', 'borderTopColor', 'borderBottomColor', 'borderLeftColor', 'borderRightColor', 'borderStartColor', 'borderEndColor'];

const keyOf = (v) => (typeof v === 'string' ? v.trim().toUpperCase() : null);

function mapValue(map, v) {
  const k = keyOf(v);
  return k && Object.prototype.hasOwnProperty.call(map, k) ? map[k] : v;
}

function hasLightBg(style) {
  return !!style && typeof style === 'object' && KEEP_LIGHT_BG.has(keyOf(style.backgroundColor));
}

// Estilo de texto "pareja" de un fondo claro: btnNextText <-> btnNext, sendText <-> sendBtn, avatarText <-> avatar.
function partnerKeys(name) {
  const out = [];
  const m = /^(.*?)(Text|Label|Icon)$/.exec(name);
  if (m && m[1]) out.push(m[1], `${m[1]}Btn`, `${m[1]}Button`);
  return out;
}

// obj: el argumento de StyleSheet.create. Devuelve un objeto nuevo (no modifica el original).
function darkenStyles(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const names = Object.keys(obj);
  // Hoja "a pantalla completa sobre naranjo" (p. ej. aviso de vuelco): no se toca el color de los textos.
  const fullLight = names.some((n) => {
    const s = obj[n];
    return hasLightBg(s) && (s.flex === 1 || (s.position === 'absolute' && s.top === 0 && s.bottom === 0));
  });
  const out = {};
  for (const name of names) {
    const s = obj[name];
    if (!s || typeof s !== 'object' || Array.isArray(s)) {
      out[name] = s;
      continue;
    }
    const onLight = fullLight || hasLightBg(s) || partnerKeys(name).some((p) => hasLightBg(obj[p]));
    const n = { ...s };
    if (!onLight) for (const p of TEXT_PROPS) if (p in n) n[p] = mapValue(TEXT_MAP, n[p]);
    if ('backgroundColor' in n) n.backgroundColor = mapValue(BG_MAP, n.backgroundColor);
    for (const p of BORDER_PROPS) if (p in n) n[p] = mapValue(BORDER_MAP, n[p]);
    out[name] = n;
  }
  return out;
}

module.exports = {
  THEME_PREFS,
  THEME_LABELS,
  normalizeThemePref,
  resolveScheme,
  LIGHT_EXTRA,
  DARK_COLORS,
  DARK_GRADIENTS,
  darkenStyles,
};
