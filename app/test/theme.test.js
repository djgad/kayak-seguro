// Pruebas v0.8: modo nocturno (preferencia, modo del sistema y corrección de estilos en modo oscuro).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/themeLogic.js');

test('resolveScheme: automático sigue al sistema; claro/oscuro fijan el modo', () => {
  assert.strictEqual(T.resolveScheme('auto', 'dark'), 'dark');
  assert.strictEqual(T.resolveScheme('auto', 'light'), 'light');
  assert.strictEqual(T.resolveScheme('auto', null), 'light');
  assert.strictEqual(T.resolveScheme('light', 'dark'), 'light');
  assert.strictEqual(T.resolveScheme('dark', 'light'), 'dark');
  assert.strictEqual(T.resolveScheme('cualquiera', 'dark'), 'dark');
  assert.strictEqual(T.normalizeThemePref(null), 'auto');
  assert.deepStrictEqual(Object.keys(T.THEME_LABELS), T.THEME_PREFS);
});

test('darkenStyles: tarjetas blancas a oscuro, texto azul marino a claro, barras oscuras y texto blanco intactos', () => {
  const src = {
    card: { backgroundColor: '#FFFFFF', borderColor: '#DDE6EF', padding: 4 },
    title: { color: '#0B2545', fontSize: 16 },
    bar: { backgroundColor: '#0B2545' },
    barText: { color: '#FFFFFF' },
    soft: { color: '#3a4b63' },
  };
  const d = T.darkenStyles(src);
  assert.strictEqual(d.card.backgroundColor, '#122236');
  assert.strictEqual(d.card.borderColor, '#22364F');
  assert.strictEqual(d.card.padding, 4);
  assert.strictEqual(d.title.color, '#E8EEF6');
  assert.strictEqual(d.bar.backgroundColor, '#0B2545');
  assert.strictEqual(d.barText.color, '#FFFFFF');
  assert.strictEqual(d.soft.color, '#B4C2D3');
  assert.strictEqual(src.card.backgroundColor, '#FFFFFF', 'no modifica el original');
});

test('darkenStyles: texto oscuro sobre botón naranjo se mantiene (pareja por nombre o hoja naranja completa)', () => {
  const d = T.darkenStyles({
    btnNext: { backgroundColor: '#FF8A00' },
    btnNextText: { color: '#0B2545' },
    sendBtn: { backgroundColor: '#FF8A00' },
    sendText: { color: '#0B2545' },
    other: { color: '#0B2545' },
  });
  assert.strictEqual(d.btnNextText.color, '#0B2545');
  assert.strictEqual(d.sendText.color, '#0B2545');
  assert.strictEqual(d.other.color, '#E8EEF6');
  const full = T.darkenStyles({ full: { flex: 1, backgroundColor: '#FF8A00' }, big: { color: '#0B2545' } });
  assert.strictEqual(full.big.color, '#0B2545');
});

test('paleta oscura: buen contraste del texto sobre fondo y tarjetas (>= 4,5:1)', () => {
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const ratio = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const D = T.DARK_COLORS;
  for (const fg of [D.text, D.textSoft, D.muted, D.accentText, D.dangerText, D.successText, D.amberText]) {
    for (const bg of [D.bg, D.card]) assert.ok(ratio(fg, bg) >= 4.5, `${fg} sobre ${bg}: ${ratio(fg, bg).toFixed(2)}`);
  }
});
