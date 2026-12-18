'use strict';
// Avisos por WhatsApp. Modo "simulate" (por defecto): no envía nada, guarda en data/outbox.json e imprime.
// Modo "cloud": WhatsApp Business Cloud API de Meta con una plantilla aprobada.
const path = require('node:path');
const { JsonFile } = require('../store');
const { formatTime, newId } = require('../util');

function fmtCoord(n) { return Number(n).toFixed(5); }

function emergencyParams(trip, reportUrl) {
  const lp = trip.lastPosition;
  return {
    name: trip.userName,
    departure: formatTime(trip.departedAt),
    eta: formatTime(trip.eta),
    utm: lp ? lp.utm.text : 'sin posición GPS registrada',
    latlon: lp ? `lat ${fmtCoord(lp.lat)}, lon ${fmtCoord(lp.lon)} a las ${formatTime(lp.t)}` : 'sin posición GPS registrada',
    reportUrl,
  };
}

function posText(trip) {
  const p = emergencyParams(trip, '');
  return trip.lastPosition
    ? `Última posición: ${p.utm} | ${p.latlon}.`
    : 'No hay posición GPS registrada (revisar el punto de zarpe en el informe).';
}

const ARMADA = 'Si no logras comunicarte, llama a la Armada (emergencias marítimas 137).';

function buildEmergencyText(trip, reportUrl) {
  const p = emergencyParams(trip, reportUrl);
  const pos = posText(trip);
  const informe = `Ruta completa e informe para la Gobernación Marítima: ${p.reportUrl}.`;
  const reason = trip.emergencyReason || 'no_confirmo';
  if (reason === 'no_llego') {
    return `🚨 ALERTA KAYAK SEGURO: ${p.name} confirmó a las ${formatTime(trip.confirmedAt)} que volvía, debía llegar a las ${p.eta} (se esperó hasta las ${formatTime(trip.returnDeadline)}, hora de Chile) y no ha marcado su llegada a tierra. Zarpó a las ${p.departure}. ${pos} ${informe} ${ARMADA}`;
  }
  if (reason === 'sos' || reason === 'vuelco') {
    const sos = trip.sos || {};
    const head = reason === 'vuelco'
      ? `🆘 ALERTA KAYAK SEGURO: posible vuelco detectado de ${p.name} a las ${formatTime(sos.at)} (hora de Chile).`
      : `🆘 ALERTA KAYAK SEGURO: ${p.name} activó SOS a las ${formatTime(sos.at)} (hora de Chile).`;
    const note = sos.note ? ` Mensaje: "${sos.note}".` : '';
    return `${head}${note} Zarpó a las ${p.departure} y su arribo estimado era a las ${p.eta}. ${pos} ${informe} Llama a la Armada (emergencias marítimas 137) si no logras comunicarte de inmediato.`;
  }
  return `🚨 ALERTA KAYAK SEGURO: ${p.name} zarpó a las ${p.departure} y debía llegar a tierra a las ${p.eta} (hora de Chile) y no ha confirmado su regreso. ${pos} ${informe} ${ARMADA}`;
}

function buildFollowupText(trip) {
  return `✅ KAYAK SEGURO: ${trip.userName} marcó su llegada a tierra a las ${formatTime(trip.arrivedAt)} (hora de Chile). Está todo bien, la alerta anterior queda cancelada. Si ya avisaste a la Armada, infórmales que la persona apareció.`;
}

function buildSafeText(trip) {
  return `✅ KAYAK SEGURO: ${trip.userName} está a salvo (falsa alarma). Avisó a las ${formatTime(trip.safeAt)} que sigue en el mar; su nueva hora estimada de arribo es ${formatTime(trip.eta)} (hora de Chile). La alerta anterior queda cancelada. Si ya avisaste a la Armada (137), infórmales que fue una falsa alarma.`;
}

function buildNearbyText(trip, reportUrl) {
  const lp = trip.lastPosition;
  const pos = lp ? `${lp.utm.text} | lat ${fmtCoord(lp.lat)}, lon ${fmtCoord(lp.lon)}` : 'sin posición registrada';
  const reason = trip.emergencyReason || 'no_confirmo';
  const tail = `Última posición: ${pos}. Informe: ${reportUrl}. Emergencias marítimas: Armada 137.`;
  if (reason === 'sos') return `🆘 ${trip.userName} activó SOS cerca de ti a las ${formatTime(trip.sos && trip.sos.at)}. ${tail}`;
  if (reason === 'vuelco') return `🆘 Posible vuelco detectado de ${trip.userName} cerca de ti a las ${formatTime(trip.sos && trip.sos.at)}. ${tail}`;
  if (reason === 'no_llego') return `⚠️ Kayakista cerca de ti no ha llegado a tierra: ${trip.userName} confirmó a las ${formatTime(trip.confirmedAt)} que volvía y debía llegar a las ${formatTime(trip.eta)}. ${tail}`;
  return `⚠️ Kayakista cerca de ti sin confirmar regreso: ${trip.userName} (debía llegar a las ${formatTime(trip.eta)}). Última posición: ${pos}. Informe: ${reportUrl}`;
}

function createNotifier({ config, log = console.log, fetchImpl }) {
  const outboxFile = path.join(path.dirname(config.dataFile), 'outbox.json');
  const outbox = new JsonFile(outboxFile, [], config.saveDebounceMs);
  if (!Array.isArray(outbox.data)) outbox.data = [];
  const doFetch = fetchImpl || ((...a) => globalThis.fetch(...a));

  function record(entry) {
    const e = { id: newId('msg'), createdAt: new Date().toISOString(), mode: config.whatsappMode, ...entry };
    outbox.data.push(e);
    outbox.save();
    return e;
  }

  function cloudReady() {
    return config.whatsappMode === 'cloud' && config.whatsappToken && config.whatsappPhoneNumberId;
  }

  async function postCloud(body) {
    const url = `https://graph.facebook.com/${config.whatsappApiVersion}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;
    const res = await doFetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.whatsappToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* respuesta no JSON */ }
    if (!res.ok) throw new Error(`Meta respondió ${res.status}: ${(json && json.error && json.error.message) || text.slice(0, 300)}`);
    return json;
  }

  function templateBody(to, templateName, params) {
    return {
      messaging_product: 'whatsapp',
      to: to.replace(/^\+/, ''),
      type: 'template',
      template: {
        name: templateName,
        language: { code: config.whatsappTemplateLang },
        components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p) })) }],
      },
    };
  }

  async function deliver({ type, reason, trip, contact, text, template }) {
    const base = { type, ...(reason ? { reason } : {}), tripId: trip.id, to: contact.phone, toName: contact.name, text };
    if (config.whatsappMode !== 'cloud') {
      log(`\n[WhatsApp SIMULADO] Para ${contact.name} (${contact.phone}):\n${text}\n`);
      return record({ ...base, status: 'simulado' });
    }
    if (!cloudReady()) {
      log(`[WhatsApp] Modo cloud sin WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID: no se envió a ${contact.name}.`);
      return record({ ...base, status: 'error', error: 'Faltan WHATSAPP_TOKEN o WHATSAPP_PHONE_NUMBER_ID' });
    }
    try {
      let body;
      if (template && template.name) {
        body = templateBody(contact.phone, template.name, template.params);
      } else {
        // Texto libre: Meta solo lo entrega dentro de la ventana de 24 h de conversación abierta por el contacto.
        body = { messaging_product: 'whatsapp', to: contact.phone.replace(/^\+/, ''), type: 'text', text: { body: text } };
      }
      const resp = await postCloud(body);
      const waId = resp && resp.messages && resp.messages[0] && resp.messages[0].id;
      log(`[WhatsApp] Enviado a ${contact.name} (${contact.phone}) id=${waId || '?'}`);
      return record({ ...base, status: 'enviado', waMessageId: waId || null });
    } catch (err) {
      log(`[WhatsApp] ERROR enviando a ${contact.name} (${contact.phone}): ${err.message}`);
      return record({ ...base, status: 'error', error: err.message });
    }
  }

  return {
    outboxFile,
    async sendEmergency(trip, contacts, reportUrl) {
      const text = buildEmergencyText(trip, reportUrl);
      const p = emergencyParams(trip, reportUrl);
      const reason = trip.emergencyReason || 'no_confirmo';
      // Plantilla propia por motivo si existe; si no, la plantilla general de alerta (mismas 6 variables).
      const specific = reason === 'no_llego' ? config.whatsappNoLlegoTemplate : (reason === 'sos' || reason === 'vuelco' ? config.whatsappSosTemplate : '');
      const templateName = specific || config.whatsappTemplate;
      if (config.whatsappMode === 'cloud' && !templateName) {
        log('[WhatsApp] Falta WHATSAPP_TEMPLATE: se intentará texto libre (Meta normalmente lo rechaza fuera de la ventana de 24 h).');
      } else if (config.whatsappMode === 'cloud' && reason !== 'no_confirmo' && !specific) {
        log(`[WhatsApp] No hay plantilla propia para el motivo "${reason}": se usa WHATSAPP_TEMPLATE (su texto puede no calzar con el motivo).`);
      }
      const template = { name: templateName, params: [p.name, p.departure, p.eta, p.utm, p.latlon, p.reportUrl] };
      const results = [];
      for (const c of contacts) results.push(await deliver({ type: 'emergency', reason, trip, contact: c, text, template }));
      return results;
    },
    async sendSafe(trip, contacts) {
      const text = buildSafeText(trip);
      const template = { name: config.whatsappSafeTemplate, params: [trip.userName, formatTime(trip.eta)] };
      const results = [];
      for (const c of contacts) results.push(await deliver({ type: 'safe', trip, contact: c, text, template }));
      return results;
    },
    nearbyText: buildNearbyText,
    recordResolvedNearby(trip, userIds, reason) {
      const text = reason === 'safe' ? `✅ ${trip.userName} está a salvo (falsa alarma).` : `✅ ${trip.userName} llegó a tierra.`;
      for (const userId of userIds) record({ type: 'nearby_resolved', channel: 'socket', tripId: trip.id, toUserId: userId, reason, text, status: 'emitido' });
    },
    async sendFollowup(trip, contacts) {
      const text = buildFollowupText(trip);
      const template = { name: config.whatsappFollowupTemplate, params: [trip.userName, formatTime(trip.arrivedAt)] };
      const results = [];
      for (const c of contacts) results.push(await deliver({ type: 'followup', trip, contact: c, text, template }));
      return results;
    },
    recordNearby(trip, recipients, reportUrl) {
      const text = buildNearbyText(trip, reportUrl);
      for (const r of recipients) {
        record({ type: 'nearby', channel: 'socket', reason: trip.emergencyReason || 'no_confirmo', tripId: trip.id, toUserId: r.userId, toName: r.name, distanceKm: r.distanceKm, text, status: r.connected ? 'emitido' : 'sin conexión' });
      }
      if (recipients.length) log(`[Aviso cercanos] ${recipients.length} kayakista(s) cerca de ${trip.userName} recibieron la alerta: ${recipients.map((r) => r.name).join(', ')}`);
      else log(`[Aviso cercanos] No hay kayakistas activos a menos de ${config.nearbyRadiusKm} km de ${trip.userName}.`);
    },
    getOutbox: () => outbox.data,
    flush: () => outbox.flush(),
  };
}

module.exports = { createNotifier, buildEmergencyText, buildFollowupText, buildSafeText, buildNearbyText, emergencyParams };
