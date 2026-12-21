// Paleta marina de alto contraste, pensada para leerse a pleno sol y usarse con manos mojadas.
// v0.8 — modo nocturno: applyTheme() (llamado desde src/Root.js antes de cargar App.js) cambia estos objetos
// en el lugar. Las claves de siempre siguen funcionando (colors.white sigue siendo blanco, etc.).
import { StyleSheet } from 'react-native';
import { DARK_COLORS, DARK_GRADIENTS, LIGHT_EXTRA, darkenStyles, normalizeThemePref, resolveScheme } from './themeLogic';

export const colors = {
  navy: '#0B2545',
  navyDark: '#071A33',
  navySoft: '#13315C',
  sea: '#1D4E89',
  orange: '#FF8A00',
  orangeDark: '#E06A00',
  bg: '#EEF3F8',
  card: '#FFFFFF',
  text: '#0B2545',
  textSoft: '#3A4B63',
  white: '#FFFFFF',
  green: '#157A3A',
  greenSoft: '#DFF3E6',
  amber: '#F4A100',
  amberSoft: '#FFF1D6',
  red: '#C1121F',
  redDark: '#8E0D17',
  redSoft: '#FDE2E4',
  border: '#C9D6E3',
  // v0.7 — antes '#6B7A90' (3,9:1 sobre el fondo): oscurecido para pasar 4,5:1 sobre fondo y tarjetas.
  muted: '#5F6E84',
  // v0.7 — tonos que antes estaban repetidos como hex sueltos en las pantallas
  borderSoft: '#DDE6EF', // borde de tarjetas y separadores de encabezados
  divider: '#DCE5EF', // líneas entre filas, pista de barras de progreso
  pressedSoft: '#E3ECF6', // fondo al presionar elementos claros / botones suaves
  surfaceMuted: '#F1F4F7', // celdas bloqueadas
  chipMuted: '#E3E9F0', // fondo de insignias neutras
  amberText: '#8A5A00', // texto de aviso (ámbar oscuro, legible sobre blanco y amberSoft)
  orangeSoft: '#FFE7C7', // burbujas propias del chat
  orangeText: '#B35400', // naranjo para texto/íconos sobre blanco (el naranjo puro no se lee)
  greenDark: '#0F5C2B',
  whatsapp: '#107C41', // verde WhatsApp oscurecido: texto blanco a 5,3:1
  whatsappDark: '#0C6A37',
  star: '#E0B000', // estrellas de "Mis puntos"
  ...LIGHT_EXTRA,
};

// v0.8 — diseño más liviano: textos y botones algo menores, aprovechando mejor la pantalla.
// Los toques siguen siendo >= 48 dp (manos mojadas en el kayak).
export const sizes = {
  touch: 52, // alto mínimo de botones (>= 48 dp)
  touchBig: 60, // botones destacados (zarpe, SOS)
  radius: 14,
  pad: 14,
  font: 16, // texto normal
  fontSmall: 14, // texto secundario
  fontBig: 17, // texto de botones / valores destacados
  title: 20, // título de pantalla
  gap: 10, // separación entre botones lado a lado (filas de botones)
  chip: 48, // alto mínimo de chips y opciones (>= 48 dp)
};

// v0.8 — escala tipográfica central. Pesos: 600 normal destacado, 700 títulos/botones, 800 solo énfasis principal.
export const type = {
  hero: { fontSize: 52, fontWeight: '600' }, // números grandes (cuenta regresiva)
  title: { fontSize: 20, fontWeight: '700' }, // título de pantalla
  section: { fontSize: 17, fontWeight: '700' }, // título de sección / tarjeta
  body: { fontSize: 16, fontWeight: '400' },
  bodyStrong: { fontSize: 16, fontWeight: '600' },
  secondary: { fontSize: 14, fontWeight: '500' },
  small: { fontSize: 13, fontWeight: '500' },
  caption: { fontSize: 12, fontWeight: '600' },
  button: { fontSize: 17, fontWeight: '700' },
  buttonBig: { fontSize: 19, fontWeight: '800' },
  buttonSub: { fontSize: 13, fontWeight: '500' },
  overline: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
};

export const toneColors = {
  ok: { bg: colors.greenSoft, fg: colors.green },
  warn: { bg: colors.amberSoft, fg: colors.amberText },
  danger: { bg: colors.redSoft, fg: colors.red },
  muted: { bg: colors.chipMuted, fg: colors.textSoft },
};

// v0.5 — degradados (encabezados y tarjetas destacadas, dibujados con react-native-svg) y sombras.
export const gradients = {
  header: ['#071A33', '#13315C', '#1D4E89'], // azul marino -> océano
  hero: ['#0B2545', '#1D4E89', '#1F7A8C'],
  heroAlarm: ['#8A4B00', '#E06A00', '#FF8A00'],
  heroDanger: ['#5E0910', '#8E0D17', '#C1121F'],
  heroSea: ['#0F5C2B', '#157A3A', '#1F7A8C'],
  drawer: ['#071A33', '#0B2545', '#13315C'],
  gold: ['#8A6400', '#C9970C', '#F7D96B'],
};

export const shadow = {
  elevation: 3,
  shadowColor: '#071A33',
  shadowOpacity: 0.12,
  shadowRadius: 6,
  shadowOffset: { width: 0, height: 2 },
};

export const shadowSoft = {
  elevation: 1,
  shadowColor: '#071A33',
  shadowOpacity: 0.08,
  shadowRadius: 3,
  shadowOffset: { width: 0, height: 1 },
};

// ---------- v0.8: modo nocturno ----------
export const themeInfo = { pref: 'auto', scheme: 'light', system: null };

let styleSheetPatched = false;
function patchStyleSheetForDark() {
  if (styleSheetPatched) return;
  styleSheetPatched = true;
  const original = StyleSheet.create;
  StyleSheet.create = (obj) => original.call(StyleSheet, darkenStyles(obj));
}

// Llamar UNA vez al arrancar, antes de cargar las pantallas (ver src/Root.js).
export function applyTheme(pref, systemScheme) {
  const p = normalizeThemePref(pref);
  const scheme = resolveScheme(p, systemScheme);
  themeInfo.pref = p;
  themeInfo.system = systemScheme || null;
  themeInfo.scheme = scheme;
  if (scheme === 'dark') {
    Object.assign(colors, DARK_COLORS);
    Object.assign(gradients, DARK_GRADIENTS);
    patchStyleSheetForDark();
  }
  toneColors.ok.bg = colors.greenSoft;
  toneColors.ok.fg = scheme === 'dark' ? colors.successText : colors.green;
  toneColors.warn.bg = colors.amberSoft;
  toneColors.warn.fg = colors.amberText;
  toneColors.danger.bg = colors.redSoft;
  toneColors.danger.fg = scheme === 'dark' ? colors.dangerText : colors.red;
  toneColors.muted.bg = colors.chipMuted;
  toneColors.muted.fg = colors.textSoft;
  return scheme;
}

export const isDark = () => themeInfo.scheme === 'dark';
