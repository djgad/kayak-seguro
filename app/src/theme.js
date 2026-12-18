// Paleta marina de alto contraste, pensada para leerse a pleno sol y usarse con manos mojadas.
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
  muted: '#6B7A90',
};

export const sizes = {
  touch: 60, // alto mínimo de botones (>= 56 dp)
  radius: 14,
  pad: 16,
  font: 18,
  fontSmall: 15,
  fontBig: 22,
  title: 28,
};

export const toneColors = {
  ok: { bg: colors.greenSoft, fg: colors.green },
  warn: { bg: colors.amberSoft, fg: '#8A5A00' },
  danger: { bg: colors.redSoft, fg: colors.red },
  muted: { bg: '#E3E9F0', fg: colors.textSoft },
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
  elevation: 5,
  shadowColor: '#071A33',
  shadowOpacity: 0.18,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 3 },
};

export const shadowSoft = {
  elevation: 2,
  shadowColor: '#071A33',
  shadowOpacity: 0.12,
  shadowRadius: 4,
  shadowOffset: { width: 0, height: 1 },
};
