// Envío real por WhatsApp Business Cloud API (Meta) de los mensajes 'pending' de public.outbox.
// Misma lógica que deliver() de server/src/notify/whatsapp.js: plantilla por motivo si existe,
// si no la plantilla general (6 variables), y como último recurso texto libre.
// Si faltan WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID los mensajes se marcan 'simulated' (no se envía nada).
import { jsonResponse, CORS } from './format.mjs';

export function whatsappConfigFromEnv(get) {
  const s = (k, d = '') => String(get(k) || d).trim();
  return {
    token: s('WHATSAPP_TOKEN'),
    phoneNumberId: s('WHATSAPP_PHONE_NUMBER_ID'),
    template: s('WHATSAPP_TEMPLATE'),
    templateLang: s('WHATSAPP_TEMPLATE_LANG', 'es'),
    followupTemplate: s('WHATSAPP_FOLLOWUP_TEMPLATE'),
    noLlegoTemplate: s('WHATSAPP_NO_LLEGO_TEMPLATE'),
    sosTemplate: s('WHATSAPP_SOS_TEMPLATE'),
    safeTemplate: s('WHATSAPP_SAFE_TEMPLATE'),
    apiVersion: s('WHATSAPP_API_VERSION', 'v21.0'),
  };
}

export const cloudReady = (cfg) => !!(cfg.token && cfg.phoneNumberId);

export function templateNameFor(row, cfg) {
  if (row.kind === 'safe') return cfg.safeTemplate;
  if (row.kind === 'followup') return cfg.followupTemplate;
  const reason = row.reason || 'no_confirmo';
  const specific = reason === 'no_llego' ? cfg.noLlegoTemplate : (reason === 'sos' || reason === 'vuelco' ? cfg.sosTemplate : '');
  return specific || cfg.template;
}

export function buildCloudBody(row, cfg) {
  const to = String(row.to_phone).replace(/^\+/, '');
  const name = templateNameFor(row, cfg);
  const params = Array.isArray(row.template_params) ? row.template_params : [];
  if (name) {
    return {
      messaging_product: 'whatsapp', to, type: 'template',
      template: { name, language: { code: cfg.templateLang }, components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p) })) }] },
    };
  }
  // Texto libre: Meta sólo lo entrega dentro de la ventana de 24 h abierta por el contacto.
  return { messaging_product: 'whatsapp', to, type: 'text', text: { body: row.body } };
}

// claim(limit) => filas tomadas (status 'sending'); finish(id, patch) guarda el resultado.
export async function processOutbox({ claim, finish, cfg, fetchImpl = (...a) => fetch(...a), log = () => {}, limit = 20 }) {
  const rows = await claim(limit);
  const out = { processed: rows.length, sent: 0, failed: 0, simulated: 0 };
  for (const row of rows) {
    if (!cloudReady(cfg)) {
      await finish(row.id, { status: 'simulated', error: 'Faltan WHATSAPP_TOKEN o WHATSAPP_PHONE_NUMBER_ID: no se envió (simulado).' });
      out.simulated++;
      continue;
    }
    try {
      const url = `https://graph.facebook.com/${cfg.apiVersion}/${encodeURIComponent(cfg.phoneNumberId)}/messages`;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(buildCloudBody(row, cfg)),
        signal: AbortSignal.timeout(15000),
      });
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* respuesta no JSON */ }
      if (!res.ok) throw new Error(`Meta respondió ${res.status}: ${(json && json.error && json.error.message) || text.slice(0, 300)}`);
      const waId = json && json.messages && json.messages[0] && json.messages[0].id;
      await finish(row.id, { status: 'sent', sent_at: new Date().toISOString(), wa_message_id: waId || null, error: null });
      log(`[WhatsApp] Enviado a ${row.to_name} id=${waId || '?'}`);
      out.sent++;
    } catch (err) {
      await finish(row.id, { status: 'failed', error: String((err && err.message) || err).slice(0, 500) });
      log(`[WhatsApp] ERROR enviando a ${row.to_name}: ${err && err.message}`);
      out.failed++;
    }
  }
  return out;
}

// Sólo la llama pg_cron (0002_cron.sql) con el encabezado x-kayak-cron-secret.
export function createSendHandler({ secret, run, log = () => {} }) {
  return async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return jsonResponse(405, { error: 'Método no permitido.' });
    const got = req.headers.get('x-kayak-cron-secret') || '';
    if (!secret || got.length !== secret.length || got !== secret) return jsonResponse(401, { error: 'No autorizado.' });
    try {
      return jsonResponse(200, await run());
    } catch (err) {
      log(`[WhatsApp] ${err && err.stack}`);
      return jsonResponse(500, { error: 'No se pudo procesar la cola de mensajes.' });
    }
  };
}
