// v0.9.4 — Alertas por Telegram (gratis): utilidades comunes de las Edge Functions telegram-*.
// El único secreto es TELEGRAM_BOT_TOKEN (Supabase → Edge Functions → Secrets). El secreto del webhook se deriva
// del token, así no hay que configurar nada más.

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-kayak-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

export async function webhookSecret(token) {
  const data = new TextEncoder().encode(`kayak-seguro-webhook:${token}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function tg(token, method, payload, fetchImpl = fetch) {
  const r = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  let body = null;
  try {
    body = await r.json();
  } catch {
    body = null;
  }
  if (!r.ok || !body || body.ok !== true) {
    const desc = (body && body.description) || `HTTP ${r.status}`;
    const err = new Error(desc);
    err.code = body && body.error_code;
    err.retryAfter = body && body.parameters && body.parameters.retry_after;
    throw err;
  }
  return body.result;
}

const KIND_TITLE = {
  emergency: '🚨 ALERTA DE EMERGENCIA',
  sos: '🚨 SOS',
  followup: '📍 Actualización de la emergencia',
  safe: '✅ Está a salvo',
  arrived: '✅ Llegó a tierra',
};

export function alertText(row) {
  const title = KIND_TITLE[row.kind] || '⚓ Kayak Seguro';
  return `${title} · Kayak Seguro\n\n${row.body}`;
}

// Envía las filas tomadas de la cola. finish(id, patch) guarda el resultado.
export async function sendRows({ token, rows, finish, fetchImpl = fetch, log = () => {} }) {
  let sent = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await tg(token, 'sendMessage', { chat_id: row.chat_id, text: alertText(row), disable_web_page_preview: false }, fetchImpl);
      if (typeof row.lat === 'number' && typeof row.lon === 'number' && row.kind !== 'safe' && row.kind !== 'arrived') {
        try {
          await tg(token, 'sendLocation', { chat_id: row.chat_id, latitude: row.lat, longitude: row.lon }, fetchImpl);
        } catch (e) {
          log(`[Telegram] sin mapa para ${row.id}: ${e.message}`);
        }
      }
      await finish(row.id, { status: 'sent', sent_at: new Date().toISOString(), error: null });
      sent++;
    } catch (e) {
      failed++;
      // 403 = el contacto bloqueó el bot: no se reintenta
      const permanent = e.code === 403 || e.code === 400;
      await finish(row.id, { status: 'failed', error: String(e.message || e).slice(0, 300), ...(permanent ? { attempts: 99 } : {}) });
      log(`[Telegram] falló ${row.id}: ${e.message}`);
    }
  }
  return { sent, failed };
}

// "/start CODIGO" -> "CODIGO"; "/start" -> ""; otro texto -> null
export function parseStart(text) {
  const m = /^\/start(?:@\w+)?(?:\s+(\S+))?\s*$/i.exec(String(text || '').trim());
  if (!m) return null;
  return m[1] || '';
}
