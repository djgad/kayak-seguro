// v0.9.2 — Checklist de equipo antes de zarpar. Lógica pura (sin React Native) para probarla con node --test.
// Seguridad: hay que marcarlo todo para el botón principal; si falta algo se puede zarpar igual confirmando.
// Pesca: sólo recordatorio, no bloquea.
'use strict';

const SAFETY_ITEMS = [
  { id: 'chaleco', icon: '🦺', label: 'Chaleco salvavidas puesto y abrochado' },
  { id: 'radio', icon: '📻', label: 'Radio VHF o portátil cargada' },
  { id: 'telefono', icon: '📱', label: 'Teléfono cargado en bolsa estanca' },
  { id: 'silbato', icon: '📣', label: 'Silbato a mano' },
  { id: 'agua', icon: '💧', label: 'Botella de agua' },
  { id: 'bloqueador', icon: '🧴', label: 'Bloqueador solar, gorro y lentes' },
  { id: 'ropa', icon: '🧥', label: 'Ropa según el clima (cortaviento o neopreno)' },
  { id: 'remo', icon: '🛶', label: 'Remo con amarra (o remo de repuesto)' },
  { id: 'luz', icon: '🔦', label: 'Linterna o luz para el kayak' },
  { id: 'botiquin', icon: '🩹', label: 'Botiquín básico' },
];

const FISHING_ITEMS = [
  { id: 'canas', icon: '🎣', label: 'Cañas y carretes' },
  { id: 'senuelos', icon: '🐟', label: 'Señuelos, anzuelos y plomos' },
  { id: 'carnada', icon: '🦐', label: 'Carnada' },
  { id: 'comida', icon: '🥪', label: 'Comida o colación' },
  { id: 'herramientas', icon: '✂️', label: 'Cuchillo y alicate' },
  { id: 'sacadera', icon: '🥅', label: 'Red sacadera o bichero' },
  { id: 'cooler', icon: '🧊', label: 'Cooler o bolsa para la captura' },
  { id: 'ancla', icon: '⚓', label: 'Ancla o ancla flotante' },
];

const ALL_IDS = new Set([...SAFETY_ITEMS, ...FISHING_ITEMS].map((i) => i.id));

function toggleItem(checked, id) {
  const next = { ...(checked || {}) };
  if (!ALL_IDS.has(id)) return next;
  if (next[id]) delete next[id];
  else next[id] = true;
  return next;
}

function missingSafety(checked) {
  return SAFETY_ITEMS.filter((i) => !(checked && checked[i.id]));
}

function checklistProgress(checked) {
  const c = checked || {};
  return {
    safetyDone: SAFETY_ITEMS.filter((i) => c[i.id]).length,
    safetyTotal: SAFETY_ITEMS.length,
    fishingDone: FISHING_ITEMS.filter((i) => c[i.id]).length,
    fishingTotal: FISHING_ITEMS.length,
    safetyComplete: missingSafety(c).length === 0,
  };
}

// Texto del aviso cuando se quiere zarpar con equipo de seguridad sin marcar
function missingText(checked) {
  const m = missingSafety(checked);
  if (!m.length) return '';
  const list = m.map((i) => `• ${i.label}`).join('\n');
  return `Te falta marcar ${m.length === 1 ? 'este elemento' : `estos ${m.length} elementos`} de seguridad:\n${list}`;
}

module.exports = { SAFETY_ITEMS, FISHING_ITEMS, toggleItem, missingSafety, checklistProgress, missingText };
