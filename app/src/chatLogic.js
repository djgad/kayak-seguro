// v0.5 — Chat con kayakistas cercanos y walkie-talkie: lógica pura (normalización de filas de chat_nearby,
// mezcla sin duplicados, no leídos, cola de reproducción automática, tiempos relativos, base64 -> bytes).
'use strict';

const CHAT_RADIUS_KM = 10;
const CHAT_MAX_CHARS = 500;
const CHAT_KEEP = 200; // mensajes que se guardan en memoria
// v1.3 — Los mensajes duran DEFAULT_CHAT_TTL_HOURS (el administrador lo cambia en Supabase: settings.chat_ttl_hours,
// entre 1 y 48 h). La app quita de la pantalla los vencidos y cada CHAT_FULL_REFRESH_MS vuelve a pedir la lista
// completa, así también desaparecen los que se borraron en el servidor.
const DEFAULT_CHAT_TTL_HOURS = 6;
const CHAT_FULL_REFRESH_MS = 5 * 60000;
const WALKIE_MAX_MS = 60000;
const WALKIE_MIN_MS = 700;
const CHAT_POLL_OPEN_MS = 5000;
const CHAT_POLL_IDLE_MS = 30000;

function toId(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
  return null;
}

// Fila de chat_nearby -> mensaje de la app
function rowToMessage(r) {
  if (!r || typeof r !== 'object') return null;
  const id = toId(r.id);
  if (id === null) return null;
  const dist = typeof r.distance_km === 'number' ? r.distance_km : typeof r.distance_km === 'string' && r.distance_km !== '' ? Number(r.distance_km) : null;
  const dur = toId(r.duration_ms);
  return {
    id,
    userName: String(r.user_name || '').trim() || 'Kayakista',
    body: typeof r.body === 'string' && r.body.trim() ? r.body : null,
    audioPath: typeof r.audio_path === 'string' && r.audio_path ? r.audio_path : null,
    durationMs: dur,
    createdAt: r.created_at || null,
    distanceKm: Number.isFinite(dist) ? dist : null,
    mine: r.mine === true || r.mine === 'true',
    avatarPath: typeof r.avatar_path === 'string' && r.avatar_path ? r.avatar_path : null,
  };
}

function parseChatTtl(r) {
  const v = Array.isArray(r) ? r[0] : r;
  const n = Number(v && typeof v === 'object' ? v.chat_ttl_hours ?? v.admin_set_chat_ttl : v);
  return Number.isInteger(n) && n >= 1 && n <= 48 ? n : DEFAULT_CHAT_TTL_HOURS;
}

// Quita los mensajes más viejos que la duración del chat. Devuelve el mismo arreglo si no cambió nada.
function pruneExpired(messages, ttlHours = DEFAULT_CHAT_TTL_HOURS, now = Date.now()) {
  const list = messages || [];
  const limit = now - (ttlHours || DEFAULT_CHAT_TTL_HOURS) * 3600000;
  const out = list.filter((m) => {
    const t = m && m.createdAt ? Date.parse(m.createdAt) : NaN;
    return !Number.isFinite(t) || t > limit;
  });
  return out.length === list.length ? list : out;
}

function ttlText(hours) {
  const h = hours || DEFAULT_CHAT_TTL_HOURS;
  return h === 1 ? '1 hora' : `${h} horas`;
}

function parseChatRows(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return list.map(rowToMessage).filter(Boolean);
}

// Une los mensajes conocidos con los nuevos (sin duplicados), en orden cronológico (id ascendente).
function mergeMessages(existing, incoming, keep = CHAT_KEEP) {
  const map = new Map();
  for (const m of existing || []) if (m && typeof m.id === 'number') map.set(m.id, m);
  for (const m of incoming || []) if (m && typeof m.id === 'number') map.set(m.id, { ...(map.get(m.id) || {}), ...m });
  const out = [...map.values()].sort((a, b) => a.id - b.id);
  return out.length > keep ? out.slice(out.length - keep) : out;
}

function maxId(messages) {
  let m = 0;
  for (const x of messages || []) if (x && typeof x.id === 'number' && x.id > m) m = x.id;
  return m;
}

// No leídos: mensajes de otros con id mayor al último visto.
function countUnread(messages, lastReadId) {
  const last = typeof lastReadId === 'number' ? lastReadId : 0;
  return (messages || []).filter((m) => m && !m.mine && m.id > last).length;
}

// Cola de reproducción automática (modo walkie): audios de otros, llegados después de abrir la pantalla
// (id > sinceId), que no se han reproducido, en orden de llegada.
function pendingAutoplay(messages, sinceId, playedIds) {
  const since = typeof sinceId === 'number' ? sinceId : 0;
  const played = playedIds instanceof Set ? playedIds : new Set(playedIds || []);
  return (messages || []).filter((m) => m && !m.mine && m.audioPath && m.id > since && !played.has(m.id)).sort((a, b) => a.id - b.id);
}

function validateChatBody(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s) return { ok: false, error: 'Escribe un mensaje.' };
  if (s.length > CHAT_MAX_CHARS) return { ok: false, error: `Máximo ${CHAT_MAX_CHARS} caracteres (llevas ${s.length}).` };
  return { ok: true, value: s };
}

// Ruta en el bucket 'walkie': '<uid>/<timestamp>.m4a'
function walkiePath(uid, nowMs = Date.now()) {
  const id = String(uid || '').trim();
  if (!id || /[/\\]/.test(id)) throw new Error('Usuario inválido para el walkie-talkie.');
  return `${id}/${Math.round(nowMs)}.m4a`;
}

function clampDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return 0;
  return Math.min(WALKIE_MAX_MS, Math.round(ms));
}

// "0:07", "1:00"
function formatDurationMs(ms) {
  const total = Math.max(0, Math.round((typeof ms === 'number' && Number.isFinite(ms) ? ms : 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// Nivel del micrófono (metering en dBFS, -160..0) -> 0..1 para el medidor de barras.
function meterLevel(db) {
  if (typeof db !== 'number' || !Number.isFinite(db)) return 0;
  return Math.max(0, Math.min(1, (db + 60) / 60));
}

// "ahora", "hace 3 min", "hace 2 h", "18-12 14:30"
function relativeTimeEs(iso, now = Date.now()) {
  const t = iso instanceof Date ? iso.getTime() : typeof iso === 'number' ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const nowMs = now instanceof Date ? now.getTime() : now;
  const s = Math.round((nowMs - t) / 1000);
  if (s < 45) return 'ahora';
  const min = Math.round(s / 60);
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = new Date(t);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// "a 350 m", "a 1,2 km", "a 12 km"
function formatKmAway(km) {
  if (typeof km !== 'number' || !Number.isFinite(km) || km < 0) return '';
  if (km < 1) return `a ${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`;
  if (km < 10) return `a ${km.toFixed(1).replace('.', ',')} km`;
  return `a ${Math.round(km)} km`;
}

function chatErrorText(err) {
  const e = err || {};
  if (e.status === 429) return 'Estás enviando muy rápido (máximo 20 mensajes por minuto). Espera un momento.';
  if (e.status === 0) return 'Sin conexión: no se pudo enviar. Revisa tu señal.';
  if (e.status === 401) return 'Tu sesión expiró. Vuelve a ingresar.';
  return e.message || 'No se pudo enviar el mensaje.';
}

// base64 -> Uint8Array (para subir el audio grabado a Supabase Storage sin paquetes extra)
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = (() => {
  const t = new Int16Array(256).fill(-1);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  t['-'.charCodeAt(0)] = 62; // variante URL-safe
  t['_'.charCodeAt(0)] = 63;
  return t;
})();
function base64ToBytes(b64) {
  const s = String(b64 || '').replace(/[^A-Za-z0-9+/\-_]/g, '');
  const len = Math.floor((s.length * 3) / 4);
  const out = new Uint8Array(len);
  let p = 0;
  for (let i = 0; i < s.length; i += 4) {
    const a = LOOKUP[s.charCodeAt(i)];
    const b = LOOKUP[s.charCodeAt(i + 1)];
    const c = i + 2 < s.length ? LOOKUP[s.charCodeAt(i + 2)] : -1;
    const d = i + 3 < s.length ? LOOKUP[s.charCodeAt(i + 3)] : -1;
    if (a < 0 || b < 0) break;
    out[p++] = (a << 2) | (b >> 4);
    if (c >= 0) out[p++] = ((b & 15) << 4) | (c >> 2);
    if (d >= 0) out[p++] = ((c & 3) << 6) | d;
  }
  return p === len ? out : out.slice(0, p);
}

module.exports = {
  CHAT_RADIUS_KM,
  CHAT_MAX_CHARS,
  WALKIE_MAX_MS,
  WALKIE_MIN_MS,
  CHAT_POLL_OPEN_MS,
  CHAT_POLL_IDLE_MS,
  rowToMessage,
  DEFAULT_CHAT_TTL_HOURS,
  CHAT_FULL_REFRESH_MS,
  parseChatTtl,
  pruneExpired,
  ttlText,
  parseChatRows,
  mergeMessages,
  maxId,
  countUnread,
  pendingAutoplay,
  validateChatBody,
  walkiePath,
  clampDuration,
  formatDurationMs,
  meterLevel,
  relativeTimeEs,
  formatKmAway,
  chatErrorText,
  base64ToBytes,
};
