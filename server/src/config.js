'use strict';
// Configuración desde variables de entorno (ver .env.example).
const os = require('node:os');
const path = require('node:path');

const DEV_JWT_SECRET = 'kayak-seguro-dev-secret-NO-USAR-EN-PRODUCCION';

function num(v, def) {
  if (v === undefined || v === null || String(v).trim() === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

// IPv4 de la red local, priorizando 192.168.x.x, luego 10.x y 172.16-31.x
function lanAddresses() {
  const out = [];
  const ifaces = os.networkInterfaces();
  for (const [name, list] of Object.entries(ifaces)) {
    for (const i of list || []) {
      const fam = typeof i.family === 'string' ? i.family : (i.family === 4 ? 'IPv4' : 'IPv6');
      if (fam !== 'IPv4' || i.internal) continue;
      if (i.address.startsWith('169.254.')) continue; // link-local, no sirve
      out.push({ name, address: i.address });
    }
  }
  const rank = (a) => {
    if (a.startsWith('192.168.')) return 0;
    if (a.startsWith('10.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(a)) return 2;
    return 3;
  };
  // Adaptadores virtuales (VirtualBox, Hyper-V, WSL, Docker) al final
  const virt = (n) => /virtual|vbox|vmware|vethernet|wsl|docker|hyper-v|loopback/i.test(n) ? 1 : 0;
  out.sort((x, y) => virt(x.name) - virt(y.name) || rank(x.address) - rank(y.address));
  return out;
}

function loadConfig(env = process.env, overrides = {}) {
  const cfg = {
    port: num(env.PORT, 4000),
    host: env.HOST || '0.0.0.0',
    jwtSecret: env.JWT_SECRET || DEV_JWT_SECRET,
    jwtSecretIsDefault: !env.JWT_SECRET,
    googleClientIds: String(env.GOOGLE_CLIENT_ID || '').split(',').map((s) => s.trim()).filter(Boolean),
    publicBaseUrl: (env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, ''),
    alarmMinutesBefore: num(env.ALARM_MINUTES_BEFORE, 20),
    escalationGraceMinutes: num(env.ESCALATION_GRACE_MINUTES, 0),
    nearbyRadiusKm: num(env.NEARBY_RADIUS_KM, 5),
    // v2: "confirmó que volvía y no llega"
    returnGraceMinutes: num(env.RETURN_GRACE_MINUTES, 30),
    returnCheckMinutesBefore: num(env.RETURN_CHECK_MINUTES_BEFORE, 10),
    // v2: viento y oleaje (Open-Meteo)
    weatherMode: (env.WEATHER_MODE || 'live').trim().toLowerCase() === 'mock' ? 'mock' : 'live',
    weatherWindCautionKn: num(env.WEATHER_WIND_CAUTION_KN, 12),
    weatherWindDangerKn: num(env.WEATHER_WIND_DANGER_KN, 18),
    weatherGustDangerKn: num(env.WEATHER_GUST_DANGER_KN, 25),
    weatherWaveCautionM: num(env.WEATHER_WAVE_CAUTION_M, 1.5),
    weatherWaveDangerM: num(env.WEATHER_WAVE_DANGER_M, 2.5),
    weatherCacheMinutes: 15,
    watchdogIntervalMs: num(env.WATCHDOG_INTERVAL_MS, 15000),
    whatsappMode: (env.WHATSAPP_MODE || 'simulate').trim().toLowerCase() === 'cloud' ? 'cloud' : 'simulate',
    whatsappToken: env.WHATSAPP_TOKEN || '',
    whatsappPhoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
    whatsappTemplate: env.WHATSAPP_TEMPLATE || '',
    whatsappTemplateLang: env.WHATSAPP_TEMPLATE_LANG || 'es',
    whatsappFollowupTemplate: env.WHATSAPP_FOLLOWUP_TEMPLATE || '',
    whatsappNoLlegoTemplate: env.WHATSAPP_NO_LLEGO_TEMPLATE || '',
    whatsappSosTemplate: env.WHATSAPP_SOS_TEMPLATE || '',
    whatsappSafeTemplate: env.WHATSAPP_SAFE_TEMPLATE || '',
    whatsappApiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
    dataFile: path.resolve(env.DATA_FILE || path.join(__dirname, '..', 'data', 'db.json')),
    // Internos (no documentados como env de usuario; útiles para pruebas)
    kayakersThrottleMs: 2000,
    bcryptRounds: 10,
    saveDebounceMs: 200,
    quiet: false,
  };
  Object.assign(cfg, overrides);
  return cfg;
}

module.exports = { loadConfig, lanAddresses, DEV_JWT_SECRET };
