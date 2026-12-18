'use strict';
const { createApp } = require('./app');
const { loadConfig, lanAddresses } = require('./config');

async function main() {
  const config = loadConfig(process.env);
  if (config.jwtSecretIsDefault) {
    console.warn('⚠️  JWT_SECRET no está definido: se usa una clave de desarrollo. Defínelo en .env antes de usar la app con más personas.');
  }
  const srv = createApp({ config });
  let port;
  try {
    port = await srv.listen();
  } catch (err) {
    if (err.code === 'EADDRINUSE') console.error(`❌ El puerto ${config.port} ya está en uso. Cierra el otro programa o cambia PORT en .env.`);
    else console.error('❌ No se pudo iniciar el servidor:', err.message);
    process.exit(1);
  }
  const ips = lanAddresses();
  console.log('\n🛶  Servidor Kayak Seguro iniciado');
  console.log(`   Puerto: ${port}   ·   WhatsApp: ${config.whatsappMode === 'simulate' ? 'SIMULADO (no se envía nada)' : 'Cloud API de Meta (envíos reales)'}`);
  console.log(`   Alarma ${config.alarmMinutesBefore} min antes del arribo · emergencia ${config.escalationGraceMinutes} min después · radio cercanos ${config.nearbyRadiusKm} km · vigilante cada ${config.watchdogIntervalMs / 1000} s`);
  console.log(`   Si confirmó "voy de regreso": plazo de llegada ${config.returnGraceMinutes} min después del arribo (aviso ${config.returnCheckMinutesBefore} min antes) · pronóstico: ${config.weatherMode === 'mock' ? 'SIMULADO (WEATHER_MODE=mock)' : 'Open-Meteo'}`);
  console.log(`   Login con Google: ${config.googleClientIds.length ? 'configurado' : 'NO configurado (falta GOOGLE_CLIENT_ID)'}`);
  if (ips.length) {
    for (const ip of ips) console.log(`   Abre la app y usa http://${ip.address}:${port}   (${ip.name})`);
  } else {
    console.log(`   No se encontró una IP de red local. En este PC: http://localhost:${port}`);
  }
  console.log(`   Links de informe: ${srv.ctx.baseUrl()}/report/...`);
  if (config.whatsappMode === 'simulate') console.log(`   Mensajes simulados: http://localhost:${port}/dev/outbox`);
  console.log('   Datos en:', config.dataFile);
  console.log('   (Ctrl+C para detener)\n');

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    console.log('\nDeteniendo servidor, guardando datos…');
    const t = setTimeout(() => process.exit(0), 3000);
    try { await srv.close(); } catch { /* nada */ }
    clearTimeout(t);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
