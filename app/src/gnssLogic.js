// v0.6 — Texto del estado de los satélites GNSS del teléfono (lógica pura, probada en test/v6b.test.js).
const NAMES = { gps: 'GPS', galileo: 'Galileo', glonass: 'GLONASS', beidou: 'BeiDou', qzss: 'QZSS', sbas: 'SBAS', otros: 'otros' };
const ORDER = ['gps', 'galileo', 'glonass', 'beidou', 'qzss', 'sbas', 'otros'];

// Devuelve { text, detail, tone } o null si no hay que mostrar nada (módulo no disponible).
export function gnssSummary(s, nowMs = Date.now()) {
  if (!s) return null;
  if (s.permission === false) return { text: '🛰️ Satélites: falta el permiso de ubicación', detail: '', tone: 'warn' };
  if (s.gpsEnabled === false) return { text: '🛰️ GPS apagado: actívalo en los ajustes del teléfono', detail: '', tone: 'bad' };
  const fresh = typeof s.at === 'number' && nowMs - s.at < 15000;
  if (!fresh || typeof s.visible !== 'number') return { text: '🛰️ Buscando satélites…', detail: '', tone: 'warn' };
  const used = s.used || 0;
  const acc = typeof s.accuracy === 'number' && s.accuracy > 0 && (s.fixAgeMs == null || s.fixAgeMs < 20000) ? s.accuracy : null;
  let tone = 'bad';
  if (used >= 8 && (acc == null || acc <= 10)) tone = 'good';
  else if (used >= 4) tone = 'warn';
  const quality = tone === 'good' ? 'señal buena' : tone === 'warn' ? 'señal regular' : used > 0 ? 'señal débil' : 'sin posición';
  const accText = acc != null ? ` · ±${acc < 10 ? acc.toFixed(1).replace('.', ',') : Math.round(acc)} m` : '';
  const text = `🛰️ ${used} de ${s.visible} satélites en uso${accText} · ${quality}`;
  const by = s.usedBy || {};
  const detail = ORDER.filter((k) => by[k] > 0).map((k) => `${NAMES[k]} ${by[k]}`).join(' · ');
  return { text, detail, tone };
}
