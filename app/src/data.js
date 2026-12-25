// Capa de datos: la app habla SÓLO con Supabase (Auth, tablas con RLS, RPC, Realtime y Edge Functions).
// Expone `api` con las mismas funciones y respuestas que usaban las pantallas con el servidor Node
// (CONTRACT.md), y reemplaza Socket.io por Realtime + avisos (tabla alerts) con sondeo de respaldo cada 15 s.
import { supabase, supabaseUrl, supabaseAnonKey, isConfigured } from './supabase';
import {
  ApiError,
  alertToEvent,
  authError,
  catchToRow,
  fixTrip,
  isAlertFresh,
  mapKayaker,
  rowToCatch,
  stripMeasureColumns,
  isMissingColumnError,
  rowToTrip,
  toApiError,
} from './supabaseLogic';
import { createWeather } from './weatherLogic';
import { CHAT_RADIUS_KM, base64ToBytes, parseChatTtl, walkiePath } from './chatLogic';
import { parseAdminLive, parseIsAdmin } from './adminLogic';
import { parseTelegramLinks } from './telegramLogic';
import { parseAccess } from './accessLogic';
import { mustChangePassword } from './passwordLogic';
import { rowToSpot, spotToRow } from './spotsLogic';
import { parseRanking } from './measureLogic';
import * as FS from 'expo-file-system/legacy';

const CONFIRM_URL = 'https://djgad.github.io/kayak-seguro/cuenta-confirmada.html';
const RESET_URL = 'https://djgad.github.io/kayak-seguro/nueva-clave.html'; // v1.1.1: elegir contraseña nueva
import { mergeContactEmails, toContactPayload } from './contactLogic';
import { getContactsCache, setContactsCache } from './storage';

export { ApiError, isConfigured, supabaseUrl };

const POLL_MS = 15000;
const ONLINE_WINDOW_MS = 45000;

function ensure() {
  if (!supabase) throw new ApiError('Falta configurar Supabase en la app (app.json → expo.extra.supabaseUrl y supabaseAnonKey).', 0);
}

// ---------- Estado de conexión (Realtime suscrito o una solicitud exitosa reciente) ----------
const statusListeners = new Set();
let realtimeOk = false;
let lastOkAt = 0;
let lastConnected = false;

function emitStatus() {
  const c = realtimeOk || Date.now() - lastOkAt < ONLINE_WINDOW_MS;
  if (c !== lastConnected) {
    lastConnected = c;
    statusListeners.forEach((fn) => fn(c));
  }
}
function markOk() {
  lastOkAt = Date.now();
  emitStatus();
}
function markFail(err) {
  if (err && err.status === 0) {
    lastOkAt = 0;
    emitStatus();
  }
}

export function onConnectionStatus(fn) {
  statusListeners.add(fn);
  fn(lastConnected);
  return () => statusListeners.delete(fn);
}
export const isRealtimeConnected = () => realtimeOk;

async function run(promise) {
  ensure();
  let res;
  try {
    res = await promise;
  } catch (e) {
    const err = toApiError({ message: String((e && e.message) || e) }, 0);
    markFail(err);
    throw err;
  }
  if (res.error) {
    const err = toApiError(res.error, res.status);
    markFail(err);
    throw err;
  }
  markOk();
  return res.data;
}

const rpc = (fn, args) => run(supabase.rpc(fn, args || {}));

// v1.3.3: chat_nearby_v2 / nearby_kayakers_v2 traen datos nuevos (foto del autor; velocidad y rumbo del bote).
// Si la base todavía no las tiene, se usa la función de antes. Se recuerda para no preguntar cada 10 s.
const v2Missing = new Set();
async function rpcV2(fn, args) {
  if (!v2Missing.has(fn)) {
    try {
      return await rpc(`${fn}_v2`, args);
    } catch (e) {
      const code = e && e.data && e.data.code;
      if (code !== 'PGRST202' && code !== '42883') throw e;
      v2Missing.add(fn);
    }
  }
  return rpc(fn, args);
}

async function currentUserId() {
  ensure();
  const { data } = await supabase.auth.getSession();
  const id = data && data.session && data.session.user && data.session.user.id;
  if (!id) throw new ApiError('Tu sesión expiró. Vuelve a ingresar.', 401);
  return id;
}

// ---------- Autenticación ----------
function publicUser(u, name) {
  if (!u) return null;
  const meta = u.user_metadata || {};
  return {
    id: u.id,
    name: name || meta.name || meta.full_name || (u.email ? u.email.split('@')[0] : ''),
    email: u.email,
    provider: (u.app_metadata && u.app_metadata.provider) || 'email',
    createdAt: u.created_at,
  };
}

async function authCall(promise) {
  ensure();
  let res;
  try {
    res = await promise;
  } catch (e) {
    throw authError({ message: String((e && e.message) || e) });
  }
  if (res.error) throw authError(res.error);
  markOk();
  return res.data;
}

export const auth = {
  async signUp(name, email, password) {
    // v0.9: el enlace del correo de confirmación lleva a una página que muestra "Cuenta confirmada"
    // (requiere GitHub Pages activo y esta dirección permitida en Supabase → Authentication → URL Configuration).
    const data = await authCall(
      supabase.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: CONFIRM_URL } }),
    );
    if (!data.session) return { needsConfirmation: true, user: publicUser(data.user, name) };
    return { token: data.session.access_token, user: publicUser(data.user, name) };
  },
  async signIn(email, password) {
    const data = await authCall(supabase.auth.signInWithPassword({ email, password }));
    return { token: data.session.access_token, user: publicUser(data.user) };
  },
  // v1.1.1: "¿Olvidaste tu contraseña?" → Supabase envía un correo con un link a nueva-clave.html.
  // Por seguridad la respuesta es la misma exista o no la cuenta.
  async requestPasswordReset(email) {
    ensure();
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: RESET_URL });
    if (error) {
      const m = String(error.message || '');
      if (/rate|limit|seconds|security purposes/i.test(m)) throw new ApiError('Ya pediste un correo hace poco. Espera un minuto e intenta de nuevo.', 429);
      if (/fetch|network|timeout|abort/i.test(m)) throw new ApiError('Sin conexión. Intenta de nuevo cuando tengas señal.', 0);
      throw new ApiError('No se pudo enviar el correo. Intenta de nuevo.', error.status);
    }
    return true;
  },
  async signInWithGoogle(idToken, nonce) {
    const data = await authCall(supabase.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce: nonce || undefined }));
    return { token: data.session.access_token, user: publicUser(data.user) };
  },
  async signOut() {
    if (!supabase) return;
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {}
  },
  async getSession() {
    if (!supabase) return null;
    try {
      const { data } = await supabase.auth.getSession();
      return (data && data.session) || null;
    } catch {
      return null;
    }
  },
  // v0.9.3: "ya vio el tutorial" se guarda en la cuenta (metadatos del usuario en Supabase Auth), así una cuenta
  // nueva lo ve aunque use un teléfono donde otra cuenta ya lo vio. null = no se pudo saber (sin sesión).
  async tutorialSeen() {
    if (!supabase) return null;
    try {
      const { data } = await supabase.auth.getSession();
      const u = data && data.session && data.session.user;
      if (!u) return null;
      return !!(u.user_metadata && u.user_metadata.tutorial_done);
    } catch {
      return null;
    }
  },
  // v1.1: el administrador puso una clave temporal → hay que elegir una nueva al entrar
  async mustChangePassword() {
    if (!supabase) return false;
    try {
      const { data } = await supabase.auth.getSession();
      const u = data && data.session && data.session.user;
      return mustChangePassword(u);
    } catch {
      return false;
    }
  },
  // v1.1: cambiar la contraseña propia (y quitar el aviso de clave temporal)
  async changePassword(password) {
    ensure();
    const { error } = await supabase.auth.updateUser({ password, data: { must_change_password: false } });
    if (error) {
      const m = String(error.message || '');
      if (/same|different/i.test(m)) throw new ApiError('La contraseña nueva debe ser distinta de la anterior.', 422);
      if (/weak|short|characters/i.test(m)) throw new ApiError('La contraseña es muy débil: mezcla letras y números.', 422);
      throw new ApiError('No se pudo cambiar la contraseña. Revisa tu conexión e intenta de nuevo.', error.status);
    }
    return true;
  },
  async markTutorialSeen() {
    if (!supabase) return false;
    try {
      const { error } = await supabase.auth.updateUser({ data: { tutorial_done: true } });
      return !error;
    } catch {
      return false;
    }
  },
  onChange(fn) {
    if (!supabase) return () => {};
    const { data } = supabase.auth.onAuthStateChange((event, session) => fn(event, session));
    return () => data.subscription.unsubscribe();
  },
};

// Prueba de conexión: el endpoint de salud de Supabase Auth (con la clave pública)
export async function testConnection() {
  if (!isConfigured) return { reachable: false, error: 'Supabase no está configurado en app.json' };
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: supabaseAnonKey }, signal: controller.signal });
    return { reachable: res.ok, status: res.status, ms: Date.now() - started, error: res.ok ? null : `Respondió con código ${res.status}` };
  } catch (e) {
    return { reachable: false, error: e && e.name === 'AbortError' ? 'Tiempo de espera agotado' : 'Sin respuesta' };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Viento y oleaje: Edge Function "weather" y, si no responde, Open-Meteo directo ----------
let directWeather = null;
async function weatherDirect(lat, lon, until) {
  directWeather = directWeather || createWeather({
    config: { weatherMode: 'live', weatherWindCautionKn: 12, weatherWindDangerKn: 18, weatherGustDangerKn: 25, weatherWaveCautionM: 1.5, weatherWaveDangerM: 2.5, weatherCacheMinutes: 15 },
  });
  return directWeather.get({ lat, lon, until });
}

async function weather(lat, lon, until) {
  ensure();
  const { data } = await supabase.auth.getSession();
  const token = data && data.session ? data.session.access_token : supabaseAnonKey;
  const qs = `lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}${until ? `&until=${encodeURIComponent(until)}` : ''}`;
  let fnError = null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const res = await fetch(`${supabaseUrl}/functions/v1/weather?${qs}`, {
      headers: { Authorization: `Bearer ${token}`, apikey: supabaseAnonKey, Accept: 'application/json' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    const body = await res.json().catch(() => null);
    if (res.ok && body && body.current) {
      markOk();
      return body;
    }
    if (res.status === 400) throw new ApiError((body && body.message) || 'Datos inválidos para el pronóstico.', 400, body);
    fnError = new ApiError((body && body.message) || `La función de pronóstico respondió ${res.status}.`, res.status, body);
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) throw e;
    fnError = e;
  }
  // Respaldo: la función no está publicada, no responde o falló Open-Meteo desde Supabase
  try {
    return await weatherDirect(lat, lon, until);
  } catch (e) {
    throw e instanceof ApiError ? e : new ApiError((fnError && fnError.message) || 'No se pudo obtener el pronóstico.', 502);
  }
}

// ---------- API con la misma forma que el servidor Node ----------
const fix = (t) => fixTrip(t, supabaseUrl);

export const api = {
  async me() {
    const r = await rpc('kayak_me');
    // v0.7: correo opcional; si Supabase aún no tiene contacts.email (0006) se usa el que recuerda el teléfono
    const contacts = mergeContactEmails(r.contacts || [], await getContactsCache().catch(() => []));
    setContactsCache(contacts).catch(() => {});
    return { user: r.user, contacts, activeTrip: fix(r.activeTrip) };
  },
  async saveContacts(contacts) {
    const saved = (await rpc('set_contacts', { p_contacts: toContactPayload(contacts) })) || [];
    const merged = mergeContactEmails(saved, contacts);
    setContactsCache(merged).catch(() => {});
    return { contacts: merged };
  },
  async startTrip(eta, lat, lon, weatherObj) {
    const args = { p_eta: eta, p_lat: typeof lat === 'number' ? lat : null, p_lon: typeof lon === 'number' ? lon : null };
    if (weatherObj) args.p_weather = weatherObj;
    return { trip: fix(await rpc('start_trip', args)) };
  },
  async activeTrip() {
    return { trip: fix(await rpc('get_active_trip')) };
  },
  async getTrip(id) {
    return { trip: fix(await rpc('get_trip', { p_trip: id })) };
  },
  sendPositions: (id, points) => rpc('add_positions', { p_trip: id, p_points: points }),
  async confirm(id, newEta) {
    return { trip: fix(await rpc('confirm_trip', { p_trip: id, p_new_eta: newEta || null })) };
  },
  async arrive(id) {
    return { trip: fix(await rpc('arrive_trip', { p_trip: id })) };
  },
  async nearby(lat, lon, radiusKm = 5) {
    const rows = await rpcV2('nearby_kayakers', { p_lat: lat, p_lon: lon, p_radius_km: radiusKm });
    return { kayakers: (rows || []).map(mapKayaker) };
  },
  async sos(id, { lat, lon, kind = 'manual', note } = {}) {
    const hasPos = typeof lat === 'number' && typeof lon === 'number';
    return {
      trip: fix(await rpc('sos_trip', { p_trip: id, p_lat: hasPos ? lat : null, p_lon: hasPos ? lon : null, p_kind: kind, p_note: note || null })),
    };
  },
  async safe(id, eta) {
    return { trip: fix(await rpc('safe_trip', { p_trip: id, p_eta: eta })) };
  },
  weather,
  async addCatch(tripId, data) {
    const uid = await currentUserId();
    const d = { ...(data || {}) };
    // v1.3: la foto de la medida se sube primero (catch-photos/<uid>/<hora>.jpg); si ya se subió en un intento
    // anterior (cola sin señal), se reutiliza la ruta.
    if (d.sizeSource === 'foto' && d.photoLocalUri && !d.photoPath) {
      try {
        d.photoPath = await this.uploadCatchPhoto(d.photoLocalUri);
        data.photoPath = d.photoPath;
      } catch (e) {
        // sin señal: la captura queda en cola con la foto; otro error (p. ej. falta la carpeta en Supabase): se
        // guarda la talla igual, pero como manual (sin foto no cuenta para el ranking)
        if (!e || !e.status || e.status >= 500 || e.status === 401 || e.status === 429) throw e;
        d.sizeSource = 'manual';
        d.measure = null;
      }
    }
    const localUri = d.photoLocalUri;
    delete d.photoLocalUri;
    const row = catchToRow(tripId, uid, d);
    let saved;
    try {
      saved = await run(supabase.from('catches').insert(row).select().single());
    } catch (e) {
      if (!isMissingColumnError(e)) throw e;
      saved = await run(supabase.from('catches').insert(stripMeasureColumns(row)).select().single());
    }
    if (localUri && d.photoPath) FS.deleteAsync(localUri, { idempotent: true }).catch(() => {});
    return { catch: rowToCatch(saved) };
  },
  async uploadCatchPhoto(uri) {
    const uid = await currentUserId();
    let bytes;
    try {
      bytes = base64ToBytes(await FS.readAsStringAsync(uri, { encoding: FS.EncodingType.Base64 }));
    } catch (e) {
      throw new ApiError('No se pudo leer la foto del pez en el teléfono.', 400, e);
    }
    if (!bytes.length) throw new ApiError('La foto del pez quedó vacía.', 400);
    if (bytes.length > 3 * 1024 * 1024) throw new ApiError('La foto del pez es muy pesada (máximo 3 MB).', 413);
    const path = `${uid}/${Date.now()}.jpg`;
    await storageRun(supabase.storage.from('catch-photos').upload(path, bytes.buffer, { contentType: 'image/jpeg', upsert: false }));
    return path;
  },
  async tripCatches(tripId) {
    const rows = await run(supabase.from('catches').select('*').eq('trip_id', tripId).order('t', { ascending: true }));
    return { catches: (rows || []).map(rowToCatch) };
  },
  async deleteCatch(catchId) {
    const rows = await run(supabase.from('catches').delete().eq('id', catchId).select('id'));
    if (!rows || !rows.length) throw new ApiError('Captura no encontrada.', 404);
    return { ok: true };
  },
  async trips(limit = 20) {
    return { trips: (await rpc('my_trip_history', { p_limit: limit })) || [] };
  },
  async catches(limit = 200) {
    const rows = await run(supabase.from('catches').select('*').order('t', { ascending: false }).limit(limit));
    return { catches: (rows || []).map(rowToCatch) };
  },
  // "Mensajes enviados" de mis zarpes (WhatsApp simulados o reales)
  async outbox(limit = 30) {
    const rows = await run(
      supabase.from('outbox').select('id, trip_id, kind, reason, to_name, to_phone, body, status, error, created_at, sent_at').order('id', { ascending: false }).limit(limit),
    );
    return { messages: rows || [] };
  },
  async settings() {
    return run(supabase.from('settings').select('*').limit(1).maybeSingle());
  },
  // v4: "latido" de la app abierta → { online: usuarios vistos en los últimos 3 min, atSea: zarpes activos, at }
  heartbeat: () => rpc('kayak_heartbeat'),

  // ---------- v0.5: chat con kayakistas cercanos y walkie-talkie ----------
  // Exige posición GPS. Texto (máx. 500) o audio ya subido al bucket 'walkie'. Límite: 20 por minuto (PT429).
  chatSend: (lat, lon, { body, audioPath, durationMs } = {}) =>
    rpc('chat_send', {
      p_lat: lat,
      p_lon: lon,
      p_body: body || null,
      p_audio_path: audioPath || null,
      p_duration_ms: typeof durationMs === 'number' ? Math.round(durationMs) : null,
    }),
  // Mensajes vigentes (v1.3: duran chat_ttl_hours, 6 h por defecto) a menos de radiusKm, más nuevos primero (máx. 100); afterId: sólo los posteriores a ese id.
  chatNearby: (lat, lon, afterId = 0, radiusKm = CHAT_RADIUS_KM) =>
    rpcV2('chat_nearby', { p_lat: lat, p_lon: lon, p_radius_km: radiusKm, p_after_id: afterId || 0 }),
  // Sube la grabación (archivo local .m4a) a walkie/<uid>/<timestamp>.m4a y devuelve la ruta.
  async uploadWalkie(uri) {
    const uid = await currentUserId();
    const path = walkiePath(uid);
    let bytes;
    try {
      const b64 = await FS.readAsStringAsync(uri, { encoding: FS.EncodingType.Base64 });
      bytes = base64ToBytes(b64);
    } catch (e) {
      throw new ApiError('No se pudo leer la grabación del teléfono.', 400, e);
    }
    if (!bytes.length) throw new ApiError('La grabación quedó vacía. Intenta de nuevo.', 400);
    if (bytes.length > 2 * 1024 * 1024) throw new ApiError('La grabación es muy larga (máximo 2 MB).', 413);
    await storageRun(supabase.storage.from('walkie').upload(path, bytes.buffer, { contentType: 'audio/mp4', upsert: false }));
    return path;
  },
  // ---------- v1.3: duración de los mensajes del chat y foto de perfil ----------
  async chatTtl() {
    return parseChatTtl(await rpc('chat_ttl_hours'));
  },
  async adminSetChatTtl(hours) {
    return parseChatTtl(await rpc('admin_set_chat_ttl', { p_hours: hours }));
  },
  async myAvatar() {
    const r = await rpc('my_avatar');
    const v = Array.isArray(r) ? r[0] : r;
    const p = v && typeof v === 'object' ? v.my_avatar : v;
    return typeof p === 'string' && p ? p : null;
  },
  // Sube la foto (ya recortada y achicada a JPEG en base64) a avatars/<uid>/<hora>.jpg, la deja como foto del
  // perfil y borra la anterior. Devuelve la ruta nueva.
  async uploadAvatar(base64, oldPath) {
    const uid = await currentUserId();
    const bytes = base64ToBytes(base64 || '');
    if (!bytes.length) throw new ApiError('No se pudo leer la foto.', 400);
    if (bytes.length > 1024 * 1024) throw new ApiError('La foto es muy pesada (máximo 1 MB).', 413);
    const path = `${uid}/${Date.now()}.jpg`;
    await storageRun(supabase.storage.from('avatars').upload(path, bytes.buffer, { contentType: 'image/jpeg', upsert: false }));
    await rpc('set_avatar', { p_path: path });
    if (oldPath && oldPath !== path && oldPath.startsWith(`${uid}/`)) supabase.storage.from('avatars').remove([oldPath]).catch(() => {});
    avatarCache.delete(path);
    return path;
  },
  async removeAvatar(oldPath) {
    const uid = await currentUserId();
    await rpc('set_avatar', { p_path: null });
    if (oldPath && oldPath.startsWith(`${uid}/`)) supabase.storage.from('avatars').remove([oldPath]).catch(() => {});
    return true;
  },
  // Link firmado (1 h) para mostrar una foto de perfil (el bucket es privado: sólo usuarios con sesión).
  async avatarUrl(path) {
    if (!path) return null;
    const hit = avatarCache.get(path);
    if (hit && Date.now() - hit.at < 50 * 60000) return hit.url;
    const data = await storageRun(supabase.storage.from('avatars').createSignedUrl(path, 3600));
    const url = data && data.signedUrl;
    if (!url) return null;
    avatarCache.set(path, { url, at: Date.now() });
    if (avatarCache.size > 300) avatarCache.delete(avatarCache.keys().next().value);
    return url;
  },
  // ---------- v1.3: ranking del pez más grande ----------
  async myRankingOptIn() {
    const r = await rpc('my_ranking_opt_in');
    const v = Array.isArray(r) ? r[0] : r;
    return (v && typeof v === 'object' ? v.my_ranking_opt_in : v) === true;
  },
  async setRankingOptIn(value) {
    const r = await rpc('set_ranking_opt_in', { p_value: !!value });
    const v = Array.isArray(r) ? r[0] : r;
    return (v && typeof v === 'object' ? v.set_ranking_opt_in : v) === true;
  },
  // species: 'corvina'… o null (todas); from/to: 'AAAA-MM-DD' o null
  async catchRanking({ species = null, from = null, to = null, limit = 30 } = {}) {
    const rows = await rpc('catch_ranking', { p_species: species, p_from: from, p_to: to, p_limit: limit });
    return parseRanking(rows);
  },
  async adminHideRanking(catchId) {
    return rpc('admin_hide_ranking', { p_catch: catchId, p_hidden: true });
  },
  // Link firmado (1 h) de la foto de una captura (bucket privado 'catch-photos')
  async catchPhotoUrl(path) {
    if (!path) return null;
    const key = `cp:${path}`;
    const hit = avatarCache.get(key);
    if (hit && Date.now() - hit.at < 50 * 60000) return hit.url;
    const data = await storageRun(supabase.storage.from('catch-photos').createSignedUrl(path, 3600));
    const url = data && data.signedUrl;
    if (url) avatarCache.set(key, { url, at: Date.now() });
    return url || null;
  },
  // Link firmado (10 min) para reproducir un audio del walkie-talkie.
  async walkieUrl(path) {
    const hit = signedCache.get(path);
    if (hit && Date.now() - hit.at < 8 * 60000) return hit.url;
    const data = await storageRun(supabase.storage.from('walkie').createSignedUrl(path, 600));
    const url = data && data.signedUrl;
    if (!url) throw new ApiError('No se pudo abrir el audio.', 404);
    signedCache.set(path, { url, at: Date.now() });
    if (signedCache.size > 300) signedCache.delete(signedCache.keys().next().value);
    return url;
  },

  // ---------- v0.8: reportar / bloquear en el chat (migración 0009; exigido por Google Play) ----------
  // messageId = id que entrega chatNearby. Errores: 404 mensaje borrado, 400 propio, 429 demasiados reportes.
  chatReport: (messageId, reason) => rpc('chat_report', { p_message_id: messageId, p_reason: reason || null }),
  // Deja de mostrar los mensajes de quien escribió ese mensaje → { ok, blocked }
  chatBlockAuthor: (messageId) => rpc('chat_block_author', { p_message_id: messageId }),
  chatUnblockAll: () => rpc('chat_unblock_all'),

  // ---------- v0.9.4: alertas automáticas por Telegram ----------
  // { bot: 'NombreBot' | null, contacts: [{ name, phone, code, linked }] }
  async telegramLinks() {
    const r = await rpc('telegram_contact_links');
    return parseTelegramLinks(r);
  },
  // Administrador: action 'status' | 'setup' | 'test' (Edge Function telegram-setup)
  async telegramAdmin(action) {
    ensure();
    const { data, error } = await supabase.functions.invoke('telegram-setup', { body: { action } });
    if (error) throw new ApiError((error && error.message) || 'No se pudo contactar al servidor.', error && error.context && error.context.status);
    return data || {};
  },

  // ---------- v1.1: administrador → contraseñas de usuarios ----------
  // action: 'lookup' | 'reset_link' | 'temp_password'. La clave temporal sólo viaja a la Edge Function.
  async adminPassword(action, email, password) {
    ensure();
    const body = { action, email };
    if (action === 'temp_password') body.password = password;
    const { data, error } = await supabase.functions.invoke('admin-password', { body });
    if (error) {
      let msg = null;
      try {
        const j = error.context && typeof error.context.json === 'function' ? await error.context.json() : null;
        msg = j && j.error;
      } catch {}
      throw new ApiError(msg || 'No se pudo contactar al servidor.', error.context && error.context.status);
    }
    if (data && data.ok === false) throw new ApiError(data.error || 'No se pudo completar.', 400);
    return data || {};
  },

  // ---------- v1.2: medallas por talla y conectados de hoy ----------
  async sizeStats() {
    return rpc('species_size_stats');
  },
  // v1.3.5: aviso por correo al administrador cuando un usuario se conecta
  async adminNotifyGet() {
    const r = await rpc('admin_notify_get');
    const v = Array.isArray(r) ? r[0] : r;
    const c = v && v.admin_notify_get ? v.admin_notify_get : v || {};
    return { email: c.email || null, mode: c.mode || 'off', pending: Number(c.pending) || 0, sentToday: Number(c.sentToday) || 0, lastError: c.lastError || null, lastSentAt: c.lastSentAt || null };
  },
  async adminNotifySet(email, mode) {
    await rpc('admin_notify_set', { p_email: email || '', p_mode: mode });
    return this.adminNotifyGet();
  },
  async adminSeenToday() {
    const r = await rpc('admin_seen_today');
    const v = Array.isArray(r) && r.length && r[0] && r[0].admin_seen_today !== undefined ? r[0].admin_seen_today : r;
    return Array.isArray(v) ? v : [];
  },

  // ---------- v1.0: prueba gratis y suscripción ----------
  async access() {
    return parseAccess(await rpc('kayak_access'));
  },
  async adminSetSubscription(email, months) {
    return rpc('admin_set_subscription', { p_email: email, p_months: months });
  },

  // ---------- v0.5: modo administrador ----------
  async isAdmin() {
    return parseIsAdmin(await rpc('kayak_is_admin'));
  },
  // Sin permiso: ApiError 403 (PT403)
  async adminLive() {
    return parseAdminLive(await rpc('admin_live'));
  },

  // ---------- v0.6: mapa de pique (zonas anónimas) y puntos de pesca favoritos ----------
  // q: { minLat, minLon, maxLat, maxLon } (máx. 2° por lado). Filas: { cell_lat, cell_lon, species, catches,
  // fishers, hours[24], best_hour, last_at }. Si la migración 0005 aún no está, falla con PGRST202 (ver isNotLiveError).
  catchZones: (q, { species = null, days = 30, minCount = 2 } = {}) =>
    rpc('catch_zones', {
      p_min_lat: q.minLat,
      p_min_lon: q.minLon,
      p_max_lat: q.maxLat,
      p_max_lon: q.maxLon,
      p_species: species || null,
      p_days: days,
      p_min_count: minCount,
    }),
  // profiles.share_catches (true por defecto)
  async getShareCatches() {
    const uid = await currentUserId();
    const row = await run(supabase.from('profiles').select('share_catches').eq('id', uid).maybeSingle());
    return !row || row.share_catches !== false;
  },
  async setShareCatches(value) {
    const uid = await currentUserId();
    const rows = await run(supabase.from('profiles').update({ share_catches: !!value }).eq('id', uid).select('share_catches'));
    if (!rows || !rows.length) throw new ApiError('No se pudo guardar la preferencia (perfil no encontrado).', 400);
    return rows[0].share_catches !== false;
  },
  async listSpots() {
    const rows = await run(supabase.from('fishing_spots').select('id, name, lat, lon, note, created_at').order('created_at', { ascending: false }).limit(500));
    return (rows || []).map(rowToSpot).filter(Boolean);
  },
  async addSpot(data) {
    const saved = await run(supabase.from('fishing_spots').insert(spotToRow(data)).select('id, name, lat, lon, note, created_at').single());
    return rowToSpot(saved);
  },
  async updateSpot(id, patch) {
    const p = {};
    if (patch.name !== undefined) p.name = patch.name;
    if (patch.note !== undefined) p.note = patch.note || null;
    const rows = await run(supabase.from('fishing_spots').update(p).eq('id', id).select('id, name, lat, lon, note, created_at'));
    if (!rows || !rows.length) throw new ApiError('Ese punto ya no existe.', 410);
    return rowToSpot(rows[0]);
  },
  async deleteSpot(id) {
    await run(supabase.from('fishing_spots').delete().eq('id', id));
    return { ok: true };
  },

  // ---------- v0.8: eliminar mi cuenta (obligatorio en Google Play) ----------
  // Borra los audios del walkie-talkie (Storage), luego todos los datos y la cuenta (RPC delete_my_account,
  // migración 0007) y cierra la sesión en este teléfono. Después la pantalla debe llamar storage.clearSession().
  // Devuelve { ok, deleted: {tabla: filas}, audiosRemoved }. Errores: ApiError (0 = sin conexión).
  async deleteMyAccount() {
    const uid = await currentUserId();
    const audiosRemoved = await removeMyWalkieAudios(uid);
    await removeMyWalkieAudios(uid, 'avatars'); // v1.3: foto de perfil
    await removeMyWalkieAudios(uid, 'catch-photos'); // v1.3: fotos de las medidas
    const res = await rpc('delete_my_account');
    await setContactsCache(null).catch(() => {});
    await auth.signOut();
    return { ok: true, deleted: (res && res.deleted) || {}, audiosRemoved };
  },
};

export const deleteMyAccount = () => api.deleteMyAccount();

// Borra walkie/<uid>/* con la API de Storage (la base no puede borrar los archivos, sólo su registro).
// Si falla (sin política de borrado o sin señal) se sigue: delete_my_account borra igual los registros.
async function removeMyWalkieAudios(uid, bucket = 'walkie') {
  let removed = 0;
  try {
    for (let round = 0; round < 50; round++) {
      const { data, error } = await supabase.storage.from(bucket).list(uid, { limit: 100, offset: 0 });
      if (error || !data || !data.length) break;
      const paths = data.filter((f) => f && f.name && f.id !== null).map((f) => `${uid}/${f.name}`);
      if (!paths.length) break;
      const r = await supabase.storage.from(bucket).remove(paths);
      if (r.error || !r.data || !r.data.length) break;
      removed += r.data.length;
    }
  } catch {}
  return removed;
}

const signedCache = new Map();
const avatarCache = new Map();

// Supabase Storage responde { data, error } con error.status / statusCode (no SQLSTATE)
async function storageRun(promise) {
  ensure();
  let res;
  try {
    res = await promise;
  } catch (e) {
    markFail({ status: 0 });
    throw new ApiError('No se pudo conectar con Supabase. Revisa tu señal de internet.', 0, e);
  }
  if (res && res.error) {
    const e = res.error;
    const status = Number(e.status || e.statusCode) || 0;
    const raw = String(e.message || '');
    if (!status && /network|fetch|abort|timeout/i.test(raw)) {
      markFail({ status: 0 });
      throw new ApiError('No se pudo conectar con Supabase. Revisa tu señal de internet.', 0, e);
    }
    if (status === 413 || /size|too large/i.test(raw)) throw new ApiError('El archivo es muy pesado para subirlo.', 413, e);
    if (status === 401 || status === 403 || /row-level security|unauthorized/i.test(raw)) throw new ApiError('No tienes permiso para subir o escuchar este audio.', 403, e);
    if (/bucket not found/i.test(raw)) throw new ApiError('Falta instalar la actualización de Kayak Seguro en Supabase (versión 1.3). Avísale al administrador.', 404, e);
    throw new ApiError(raw || 'Error al subir o leer el audio.', status || 400, e);
  }
  markOk();
  return res ? res.data : null;
}

// ---------- Tiempo real: cambios de MI zarpe y MIS avisos (reemplaza Socket.io) ----------
let channel = null;
let pollTimer = null;
let handlers = {};
let alarmMinutesBefore = 20;
const processed = new Set();

function dispatchAlert(row) {
  if (!row || processed.has(row.id) || row.seen_at) return;
  processed.add(row.id);
  // Se marca como visto para no mostrarlo de nuevo (ni aquí ni en otro teléfono con la misma cuenta)
  supabase.from('alerts').update({ seen_at: new Date().toISOString() }).eq('id', row.id).then(() => {}, () => {});
  if (!isAlertFresh(row)) return;
  const ev = alertToEvent(row, supabaseUrl);
  if (!ev) return;
  if (ev.type === 'trip:alarm' && handlers.onTripAlarm) handlers.onTripAlarm(ev.trip, ev.minutesLeft, ev.kind);
  else if (ev.type === 'emergency:nearby' && handlers.onEmergencyNearby) handlers.onEmergencyNearby(ev.payload);
  else if (ev.type === 'emergency:resolved' && handlers.onEmergencyResolved) handlers.onEmergencyResolved(ev.payload);
}

export async function pollAlerts() {
  if (!supabase) return;
  try {
    const rows = await run(supabase.from('alerts').select('*').is('seen_at', null).order('id', { ascending: true }).limit(50));
    (rows || []).forEach(dispatchAlert);
  } catch {}
}

// handlers: { onConnect, onTripChange(trip), onTripAlarm(trip, minutesLeft, kind), onEmergencyNearby(p), onEmergencyResolved(p), onPoll }
export function connectRealtime(userId, h = {}) {
  disconnectRealtime();
  if (!supabase || !userId) return;
  handlers = h;
  api.settings().then((s) => { if (s && typeof s.alarm_minutes_before === 'number') alarmMinutesBefore = s.alarm_minutes_before; }).catch(() => {});
  channel = supabase
    .channel(`kayak-${userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trips', filter: `user_id=eq.${userId}` }, (p) => {
      const row = p && (p.new && p.new.id ? p.new : null);
      if (row && handlers.onTripChange) handlers.onTripChange(rowToTrip(row, { baseUrl: supabaseUrl, alarmMinutesBefore }));
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts', filter: `recipient_id=eq.${userId}` }, (p) => {
      if (p && p.new) dispatchAlert(p.new);
    })
    .subscribe((status) => {
      const ok = status === 'SUBSCRIBED';
      const was = realtimeOk;
      realtimeOk = ok;
      emitStatus();
      if (ok && !was) {
        pollAlerts();
        if (handlers.onConnect) handlers.onConnect();
      }
    });
  pollAlerts();
  pollTimer = setInterval(() => {
    pollAlerts();
    emitStatus();
    if (handlers.onPoll) handlers.onPoll();
  }, POLL_MS);
}

export function disconnectRealtime() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  if (channel && supabase) {
    try {
      supabase.removeChannel(channel);
    } catch {}
  }
  channel = null;
  handlers = {};
  realtimeOk = false;
  emitStatus();
}
