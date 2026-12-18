// Compara la base local (migración 0001) con el servidor Node original:
//  - textos de WhatsApp y del aviso a cercanos (server/src/notify/whatsapp.js) para cada motivo
//  - variables de la plantilla de alerta
//  - utm_text() contra shared/utm.js en cientos de puntos (al centímetro)
// Lo ejecuta run_local.sh con PGHOST/PGPORT ya apuntando a la base temporal.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const wa = require(path.join(ROOT, 'server/src/notify/whatsapp.js'));
const utm = require(path.join(ROOT, 'shared/utm.js'));

function sql(q, uid) {
  const pre = uid ? `select set_config('request.jwt.claim.sub', '${uid}', false) \\g /dev/null\n` : '';
  return execFileSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { input: pre + q, encoding: 'utf8' }).trim();
}
const json = (q, uid) => JSON.parse(sql(q, uid));

let checks = 0;
function eq(actual, expected, label) {
  try {
    assert.equal(actual, expected);
    checks++;
  } catch {
    console.error(`  ✗ ${label}\n    base:     ${actual}\n    servidor: ${expected}`);
    process.exitCode = 1;
  }
}

const U = {
  jose: '00000000-0000-0000-0000-0000000000e1',
  vecino: '00000000-0000-0000-0000-0000000000e2',
  zoe: '00000000-0000-0000-0000-0000000000e3',
  wal: '00000000-0000-0000-0000-0000000000e4',
  vic: '00000000-0000-0000-0000-0000000000e5',
};
sql(`insert into auth.users (id, email, raw_user_meta_data) values
  ('${U.jose}', 'jose@example.cl', '{"name":"José Ñúñez"}'),
  ('${U.vecino}', 'vecino@example.cl', '{"name":"Vecino"}'),
  ('${U.zoe}', 'zoe@example.cl', '{"name":"Zoe O''Higgins"}'),
  ('${U.wal}', 'wal@example.cl', '{"name":"Wal"}'),
  ('${U.vic}', 'vic@example.cl', '{"name":"Vic"}')`);
for (const id of Object.values(U)) sql(`select public.set_contacts('[{"name":"Contacto","phone":"912345678"},{"name":"Otro","phone":"+56987654321"}]')`, id);
sql(`update public.settings set public_url = 'https://demo.supabase.co'`);

// Vecino en el mar a <1 km para recibir avisos
sql(`select public.start_trip(now() + interval '6 hours', -33.0400, -71.6100)`, U.vecino);

const tripJson = (id) => json(`select public._trip_json(t) from public.trips t where id = '${id}'`);
const bodies = (id, kind, since = 0) => sql(`select string_agg(body, E'\\x1e' order by id) from public.outbox where trip_id = '${id}' and kind = '${kind}' and id > ${since}`).split('\x1e');
const lastOutboxId = () => Number(sql('select coalesce(max(id), 0) from public.outbox'));
const lastNearbyText = (id) => sql(`select payload ->> 'text' from public.alerts where trip_id = '${id}' and kind = 'emergency_nearby' order by id desc limit 1`);

function checkEmergency(id, label, since = 0) {
  const t = tripJson(id);
  for (const b of bodies(id, 'emergency', since)) eq(b, wa.buildEmergencyText(t, t.reportUrl), `${label}: texto WhatsApp`);
  eq(lastNearbyText(id), wa.buildNearbyText(t, t.reportUrl), `${label}: texto aviso a cercanos`);
  const p = wa.emergencyParams(t, t.reportUrl);
  eq(sql(`select template_params::text from public.outbox where trip_id = '${id}' and kind = 'emergency' order by id desc limit 1`),
    JSON.stringify([p.name, p.departure, p.eta, p.utm, p.latlon, p.reportUrl]).replace(/","/g, '", "'), `${label}: variables de plantilla`);
  return t;
}

// 1. No confirmó (con posiciones)
let id = json(`select public.start_trip(now() + interval '60 minutes', -33.0472, -71.6127)`, U.jose).id;
sql(`select public.add_positions('${id}', '[{"lat":-33.04123,"lon":-71.60555,"accuracy":6}]')`, U.jose);
sql(`select public.kayak_watchdog(now() + interval '60 minutes')`);
checkEmergency(id, 'no_confirmo');

// 2. Confirmó y no llegó
id = json(`select public.start_trip(now() + interval '60 minutes', -33.0450, -71.6150)`, U.zoe).id;
sql(`select public.confirm_trip('${id}')`, U.zoe);
sql(`select public.kayak_watchdog(now() + interval '91 minutes')`);
checkEmergency(id, 'no_llego');

// 3. SOS con nota -> a salvo -> vuelco -> llegó
id = json(`select public.start_trip(now() + interval '2 hours', -33.0480, -71.6110)`, U.wal).id;
sql(`select public.sos_trip('${id}', -33.0481, -71.6111, 'manual', 'Se cortó el remo, "ayuda"')`, U.wal);
checkEmergency(id, 'sos');
let mark = lastOutboxId();
sql(`select public.safe_trip('${id}', now() + interval '3 hours')`, U.wal);
let t = tripJson(id);
for (const b of bodies(id, 'safe', mark)) eq(b, wa.buildSafeText(t), 'safe: texto');
mark = lastOutboxId();
sql(`select public.sos_trip('${id}', null, null, 'vuelco')`, U.wal);
checkEmergency(id, 'vuelco', mark);
mark = lastOutboxId();
sql(`select public.arrive_trip('${id}')`, U.wal);
t = tripJson(id);
for (const b of bodies(id, 'followup', mark)) eq(b, wa.buildFollowupText(t), 'followup: texto');

// 4. SOS sin ninguna posición GPS
id = json(`select public.start_trip(now() + interval '2 hours')`, U.vic).id;
sql(`select public.sos_trip('${id}')`, U.vic);
t = tripJson(id);
for (const b of bodies(id, 'emergency')) eq(b, wa.buildEmergencyText(t, t.reportUrl), 'sos sin GPS: texto');

// 5. UTM: puntos de Chile y del mundo
const pts = [[-33.0472, -71.6127], [-18.4783, -70.3126], [-53.1638, -70.9171], [-27.1127, -109.3497], [0, 0], [60.5, 5.3], [78, 15], [-79.9, 179.9], [83.9, -179.9], [-41.4693, -72.9424]];
let seed = 42;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
for (let i = 0; i < 300; i++) pts.push([-56 + rnd() * 39, -76 + rnd() * 10]);
for (let i = 0; i < 200; i++) pts.push([-80 + rnd() * 164, -180 + rnd() * 359.99]);
const values = pts.map(([la, lo]) => `(${la}::float8, ${lo}::float8)`).join(',');
const rows = sql(`select public.utm_text(v.la, v.lo) from (values ${values}) v(la, lo)`).split('\n');
pts.forEach(([la, lo], i) => eq(rows[i], utm.formatUTM(la, lo), `utm ${la},${lo}`));

if (!process.exitCode) console.log(`  ${checks} comparaciones idénticas al servidor Node (textos de avisos y UTM)`);
