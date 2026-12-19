// Envío real por correo (Resend, https://resend.com) de los correos 'pending' de public.email_outbox (0006_email_alerts.sql).
// Sin RESEND_API_KEY no hace nada (no toma filas) y responde { configured: false }.
// Cada correo se intenta como máximo 3 veces (kayak_claim_email_outbox suma el intento al tomarlo).
// Los correos de emergencia llevan adjunta la ruta en GPX (si hay puntos); si el GPX falla, se envían igual.
import { escapeHtml } from './format.mjs';
import { renderGpx } from './report.mjs';

export const RESEND_URL = 'https://api.resend.com/emails';
export const DEFAULT_FROM = 'Kayak Seguro <onboarding@resend.dev>';
export const MAX_ATTEMPTS = 3;

export function emailConfigFromEnv(get) {
  const s = (k, d = '') => String(get(k) || d).trim();
  return {
    apiKey: s('RESEND_API_KEY'),
    from: s('EMAIL_FROM') || DEFAULT_FROM,
    replyTo: s('EMAIL_REPLY_TO'),
  };
}

export const emailReady = (cfg) => !!(cfg && cfg.apiKey);

// Texto plano -> HTML simple: escapa todo, convierte links https en <a> y saltos de línea en <br>.
export function textToHtml(text) {
  const safe = escapeHtml(text);
  const linked = safe.replace(/https?:\/\/[^\s<]+/g, (u) => {
    const m = u.match(/^(.*?)([.,;:)]*)$/); // no incluir la puntuación final en el link
    return `<a href="${m[1]}">${m[1]}</a>${m[2]}`;
  });
  const paras = linked.split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`);
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.45;color:#0B2545">${paras.join('')}</div>`;
}

// base64 de un texto UTF-8 (sin Buffer, funciona en Deno y Node)
export function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(String(str));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function gpxAttachment(trip) {
  if (!trip || !Array.isArray(trip.track) || !trip.track.length) return null;
  const day = String(trip.departedAt || '').slice(0, 10) || 'zarpe';
  return { filename: `ruta-kayak-${day}.gpx`, content: utf8ToBase64(renderGpx(trip)), content_type: 'application/gpx+xml' };
}

export function buildResendPayload(row, cfg, attachment) {
  const body = attachment ? `${row.body}\n\nSe adjunta la ruta completa en GPX (${attachment.filename}).` : row.body;
  const p = { from: cfg.from, to: [row.to_email], subject: row.subject, text: body, html: textToHtml(body) };
  if (cfg.replyTo) p.reply_to = cfg.replyTo;
  if (attachment) p.attachments = [attachment];
  return p;
}

// Errores que no se arreglan reintentando (correo inválido, remitente no verificado, etc.)
const permanent = (status) => status >= 400 && status < 500 && status !== 408 && status !== 429;

// claim(limit) => filas tomadas (status 'sending', attempts ya sumado); finish(id, patch) guarda el resultado;
// loadTrip(tripId) => trip con track (para el GPX), opcional.
export async function processEmailOutbox({ claim, finish, loadTrip, cfg, fetchImpl = (...a) => fetch(...a), log = () => {}, limit = 20 }) {
  if (!emailReady(cfg)) return { configured: false };
  const rows = await claim(limit);
  const out = { configured: true, processed: rows.length, sent: 0, failed: 0, retry: 0 };
  const gpxCache = new Map();
  for (const row of rows) {
    let attachment = null;
    if (row.kind === 'emergency' && row.trip_id && loadTrip) {
      if (!gpxCache.has(row.trip_id)) {
        let a = null;
        try {
          a = gpxAttachment(await loadTrip(row.trip_id));
        } catch (err) {
          log(`[Correo] No se pudo armar el GPX del zarpe ${row.trip_id}: ${err && err.message}`);
        }
        gpxCache.set(row.trip_id, a);
      }
      attachment = gpxCache.get(row.trip_id);
    }
    try {
      const res = await fetchImpl(RESEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(buildResendPayload(row, cfg, attachment)),
        signal: AbortSignal.timeout(15000),
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* respuesta no JSON */ }
      if (!res.ok) {
        const e = new Error(`Resend respondió ${res.status}: ${(json && (json.message || (json.error && json.error.message))) || text.slice(0, 300)}`);
        e.permanent = permanent(res.status);
        throw e;
      }
      await finish(row.id, { status: 'sent', sent_at: new Date().toISOString(), provider_id: (json && json.id) || null, error: null });
      log(`[Correo] Enviado a ${row.to_name} id=${(json && json.id) || '?'}`);
      out.sent++;
    } catch (err) {
      const msg = String((err && err.message) || err).slice(0, 500);
      const last = (err && err.permanent) || (Number(row.attempts) || 0) >= MAX_ATTEMPTS;
      await finish(row.id, { status: last ? 'failed' : 'pending', error: msg });
      log(`[Correo] ERROR enviando a ${row.to_name} (intento ${row.attempts}): ${msg}`);
      if (last) out.failed++;
      else out.retry++;
    }
  }
  return out;
}
