// v0.9 — Lógica pura de diseño: chips, filas desplazables y distribución vertical/horizontal (al girar el teléfono).
// Sin imports de React Native para poder probarla con `node --test`.
'use strict';

const CHIP_H = 40; // alto visible de un chip (dp)
const TOUCH_MIN = 48; // área táctil mínima (dp)
const CHIP_HIT_SLOP = { top: (TOUCH_MIN - CHIP_H) / 2, bottom: (TOUCH_MIN - CHIP_H) / 2, left: 2, right: 2 };
const EDGE_EPS = 6; // dp de tolerancia antes de mostrar la flecha de "hay más"

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// ¿Hay más contenido a la izquierda/derecha de una fila horizontal?
function scrollAffordance({ viewW, contentW, x } = {}) {
  if (!isNum(viewW) || !isNum(contentW) || viewW <= 0 || contentW <= viewW + EDGE_EPS) return { left: false, right: false, overflow: false };
  const pos = isNum(x) ? x : 0;
  return { left: pos > EDGE_EPS, right: contentW - viewW - pos > EDGE_EPS, overflow: true };
}

// Siguiente posición al tocar la flecha: avanza el 70 % del ancho visible, sin pasarse de los bordes.
function scrollStep({ viewW, contentW, x } = {}, dir = 1) {
  if (!isNum(viewW) || !isNum(contentW)) return 0;
  const max = Math.max(0, contentW - viewW);
  const next = (isNum(x) ? x : 0) + (dir < 0 ? -1 : 1) * viewW * 0.7;
  return Math.max(0, Math.min(max, Math.round(next)));
}

// Distribución de pantallas con mapa + contenido: lado a lado cuando el teléfono está horizontal.
// Devuelve el ancho del panel lateral (o null en vertical) y si está apaisado.
function splitLayout(width, height, { minSide = 300, maxSide = 420, ratio = 0.42 } = {}) {
  if (!isNum(width) || !isNum(height) || width <= 0 || height <= 0) return { landscape: false, side: null };
  const landscape = width > height;
  if (!landscape) return { landscape: false, side: null };
  const side = Math.round(Math.max(minSide, Math.min(maxSide, width * ratio)));
  return { landscape: true, side: Math.min(side, Math.round(width * 0.6)) };
}

// Columnas de una grilla de ancho `width` con celdas de al menos `minCell` dp (para la grilla de medallas, etc.).
function gridColumns(width, { minCell = 104, gap = 10, min = 2, max = 6 } = {}) {
  if (!isNum(width) || width <= 0) return min;
  const n = Math.floor((width + gap) / (minCell + gap));
  return Math.max(min, Math.min(max, n));
}

module.exports = { CHIP_H, TOUCH_MIN, CHIP_HIT_SLOP, scrollAffordance, scrollStep, splitLayout, gridColumns };
