# Kayak Seguro — contrato entre app y servidor (prototipo local)

Servidor: Node.js + Express + Socket.io, puerto 4000, datos en `server/data/db.json`.
App: Expo (React Native) para Android, se conecta a `http://<IP-del-PC>:4000`.
Auth: header `Authorization: Bearer <jwt>` en REST; en Socket.io `io(url, { auth: { token } })`.
Horas: ISO 8601 UTC en el cable; la app muestra hora local (America/Santiago).
Coordenadas: siempre `{ lat, lon }` en WGS84 grados decimales. UTM se calcula con `shared/utm.js`.

## REST

| Método | Ruta | Cuerpo | Respuesta |
|---|---|---|---|
| POST | /api/auth/register | {name, email, password} | {token, user} |
| POST | /api/auth/login | {email, password} | {token, user} |
| POST | /api/auth/google | {idToken} | {token, user}  (501 + mensaje si falta GOOGLE_CLIENT_ID) |
| GET | /api/me | — | {user, contacts, activeTrip} |
| PUT | /api/me/contacts | {contacts:[{name, phone}]} (phone en formato internacional, ej. +56912345678) | {contacts} |
| POST | /api/trips | {eta, lat, lon} (eta obligatorio, futuro, ISO) | {trip} — inicia zarpe. 409 si ya hay uno activo |
| GET | /api/trips/active | — | {trip} o {trip:null} |
| POST | /api/trips/:id/positions | {points:[{lat, lon, accuracy, speed, heading, t}]} | {ok:true} (lote; la app reenvía los que no se pudieron mandar sin señal) |
| POST | /api/trips/:id/confirm | {newEta?} | {trip} — "Estoy bien, voy de regreso". Cancela la alarma; newEta opcional extiende |
| POST | /api/trips/:id/arrive | — | {trip} — llegó a tierra, cierra el zarpe |
| GET | /api/trips/:id | — | {trip} con track |
| GET | /api/nearby?lat&lon&radiusKm=5 | — | {kayakers:[{userId, name, lat, lon, t, status}]} |
| GET | /report/:tripId?k=<reportKey> | — | HTML: informe para Gobernación Marítima (mapa, ruta, tabla UTM) |
| GET | /report/:tripId.gpx?k=<reportKey> | — | GPX del trayecto |
| GET | /dev/outbox | — | JSON con mensajes WhatsApp/avisos "enviados" en modo simulado |

`reportKey`: token aleatorio por zarpe para que el link del informe funcione sin login.

## Objeto trip
```
{ id, userId, userName, status: 'active'|'alarm'|'returning'|'emergency'|'arrived',
  departedAt, eta, alarmAt (eta - 20 min), confirmedAt, arrivedAt, emergencyAt,
  lastPosition:{lat,lon,t,utm}, track:[{lat,lon,t,accuracy,speed}], reportKey, reportUrl }
```

## Reglas del vigilante (servidor, cada 15 s) — corre en el servidor para que funcione aunque el celular se moje o se apague
1. status 'active' y ahora >= eta - ALARM_MINUTES_BEFORE (20): status -> 'alarm', emite `trip:alarm` al usuario.
2. status 'alarm' y ahora >= eta + ESCALATION_GRACE_MINUTES (0 por defecto, o sea a la hora de arribo): status -> 'emergency', y:
   - emite `emergency:nearby` a todos los kayakistas con zarpe activo a <= NEARBY_RADIUS_KM (5) de la última posición;
   - manda WhatsApp a cada contacto de emergencia con: nombre, hora de zarpe, hora estimada de arribo, última posición en UTM y lat/lon, link al informe con la ruta completa.
3. 'returning' (confirmó) no escala. Si confirmó con newEta, vuelve a 'active' con la nueva eta y el ciclo se repite.
4. 'emergency' queda así hasta que el usuario marque llegada (arrive) — entonces se avisa a los contactos que llegó bien.

## Socket.io
Cliente -> servidor: `position` {tripId, lat, lon, accuracy, speed, heading, t}
Servidor -> cliente:
- `kayakers:update` {kayakers:[...]} cada vez que cambian posiciones cercanas (radio 5 km del receptor)
- `trip:update` {trip}
- `trip:alarm` {trip, minutesLeft}
- `emergency:nearby` {userName, lastPosition:{lat,lon,utm}, reportUrl, eta}

## WhatsApp
Modo `WHATSAPP_MODE=simulate` (por defecto): no envía nada, guarda el mensaje en el outbox y lo imprime en consola.
Modo `WHATSAPP_MODE=cloud`: WhatsApp Business Cloud API de Meta (requiere WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID y una plantilla aprobada WHATSAPP_TEMPLATE).
Además la app ofrece "Avisar por WhatsApp" que abre WhatsApp con el mensaje listo (respaldo manual).

---
# v2 — funciones extra (2026-12-18). Todo lo de arriba sigue igual; esto se agrega.

## Objeto trip: campos nuevos
- `emergencyReason`: 'no_confirmo' (regla 2 original) | 'no_llego' | 'sos' | 'vuelco' | null
- `returnDeadline`: ISO, solo en 'returning' = (newEta || eta) + RETURN_GRACE_MINUTES (30 por defecto)
- `returnCheckAt`: ISO = returnDeadline - RETURN_CHECK_MINUTES_BEFORE (10)
- `sos`: { at, lat, lon, kind: 'manual'|'vuelco', note } | null
- `lastSeenAt`: ISO del último punto recibido (para "sin señal desde")
- `weatherAtDeparture`: el objeto de /api/weather guardado al zarpar (si la app lo mandó), o null
- `catchCount`: número de capturas del zarpe

## 1. Alerta si confirmó y no llega (watchdog)
- Al confirmar ("voy de regreso") el estado queda 'returning' y se calcula `returnDeadline`.
- Si newEta viene en el confirm: queda 'returning' igual pero returnDeadline = newEta + RETURN_GRACE_MINUTES. (Cambio respecto de v1: confirmar nunca vuelve a 'active'; la alarma de confirmación ya se respondió.)
- now >= returnCheckAt y no llegó: emite `trip:alarm` {trip, minutesLeft, kind:'arrival_check'} ("¿Ya llegaste a tierra?"), una sola vez.
- now >= returnDeadline y no llegó: status 'emergency', emergencyReason 'no_llego', mismos avisos que la regla 2 (cercanos + WhatsApp), con texto propio: "<nombre> confirmó a las HH:MM que volvía, debía llegar a las HH:MM y no ha marcado su llegada a tierra."
- POST /api/trips/:id/confirm durante 'returning' (antes del plazo) con newEta: extiende returnDeadline.

## 2. SOS
- POST /api/trips/:id/sos {lat?, lon?, kind:'manual'|'vuelco', note?} → status 'emergency' de inmediato, emergencyReason 'sos' o 'vuelco', mismos avisos (cercanos + WhatsApp) con texto "🆘 <nombre> activó SOS" / "posible vuelco detectado". Si ya está en 'emergency' no repite los envíos (200 con el trip).
- POST /api/trips/:id/safe → solo desde 'emergency': "estoy a salvo, sigo en el mar" (falsa alarma). status vuelve a 'active' (o 'returning' si ya había confirmado) con una eta que debe venir en el cuerpo {eta} (obligatoria, futura). Manda a los contactos y a los cercanos avisados: "✅ <nombre> está a salvo (falsa alarma)". Evento socket `emergency:resolved` {tripId, userName, reason:'safe'}.
- arrive en 'emergency' sigue igual (mensaje "llegó bien" + emergency:resolved).

## 3. Viento y oleaje
- GET /api/weather?lat&lon&until=<ISO eta opcional> (con auth) → el servidor consulta Open-Meteo (sin clave) y cachea 15 min por celda de 0,05°:
  - viento: https://api.open-meteo.com/v1/forecast?latitude&longitude&current=wind_speed_10m,wind_gusts_10m,wind_direction_10m&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m&wind_speed_unit=kn&timezone=UTC&forecast_days=2
  - oleaje: https://marine-api.open-meteo.com/v1/marine?latitude&longitude&current=wave_height,wave_direction,wave_period,swell_wave_height&hourly=wave_height,wave_period,swell_wave_height&timezone=UTC&forecast_days=2
- Respuesta: { source:'open-meteo', fetchedAt, current:{windKn, gustKn, windDirDeg, waveM, wavePeriodS, swellM}, maxUntil:{windKn, gustKn, waveM, at}, hours:[{t, windKn, gustKn, waveM}] (desde ahora hasta until, máx 24), risk:'ok'|'precaucion'|'no_recomendado', reasons:[texto español] }
- Umbrales (env, nudos/metros): WEATHER_WIND_CAUTION_KN=12, WEATHER_WIND_DANGER_KN=18, WEATHER_GUST_DANGER_KN=25, WEATHER_WAVE_CAUTION_M=1.5, WEATHER_WAVE_DANGER_M=2.5. risk = peor valor entre ahora y until.
- Si Open-Meteo falla: 502 {error, message:"No se pudo obtener el pronóstico..."}; la app deja zarpar igual mostrando que no hay pronóstico.
- POST /api/trips acepta además `weather` (lo que la app mostró) y lo guarda en weatherAtDeparture; el informe lo muestra.
- WEATHER_MODE=live|mock (mock devuelve datos fijos para pruebas sin internet; tests siempre con fetch simulado).

## 4. Mapa sin conexión (solo app)
- Leaflet va embebido en la app (no desde unpkg). Teselas descargadas al celular por zona.

## 5. Detección de vuelco (app) → usa POST /sos con kind 'vuelco'.

## 6. Bitácora de pesca (privada: nunca se comparte con otros kayakistas ni va al informe de la Gobernación)
- POST /api/trips/:id/catches {species, sizeCm?, weightKg?, released?: bool, note?, lat, lon, t} → {catch}
- GET /api/trips/:id/catches → {catches}
- DELETE /api/catches/:catchId → {ok:true}
- GET /api/trips?limit=20 → {trips:[{id, departedAt, arrivedAt, status, distanceKm, durationMin, catchCount, emergencyReason}]} (historial propio)
- GET /api/catches?limit=200 → {catches} (todas las propias, más nuevas primero)
- catch = {id, tripId, userId, species, sizeCm, weightKg, released, note, lat, lon, t, utmText}

---
# v3 — Supabase (2026-12-18). La app ya no usa el servidor Node: mismo comportamiento, otro transporte.
Detalle en `supabase/README_SUPABASE.md`. Equivalencias (la app las usa a través de `app/src/data.js`):

| Antes (REST / Socket.io) | Supabase |
|---|---|
| /api/auth/register, login, google | `supabase.auth.signUp`, `signInWithPassword`, `signInWithIdToken({provider:'google'})` |
| GET /api/me | RPC `kayak_me()` → {user, contacts, activeTrip} |
| PUT /api/me/contacts | RPC `set_contacts(p_contacts)` |
| POST /api/trips | RPC `start_trip(p_eta, p_lat, p_lon, p_weather)` (además exige ≥ 1 contacto) |
| GET /api/trips/active, /api/trips/:id | RPC `get_active_trip()`, `get_trip(p_trip)` (con track) |
| POST …/positions | RPC `add_positions(p_trip, p_points)` (lotes desde la cola del teléfono) |
| POST …/confirm, /arrive, /sos, /safe | RPC `confirm_trip`, `arrive_trip`, `sos_trip`, `safe_trip` |
| GET /api/nearby | RPC `nearby_kayakers(p_lat, p_lon, p_radius_km)` → {marker_id, name, lat, lon, t, status, distance_km}; sólo con zarpe abierto |
| GET /api/trips (historial) | RPC `my_trip_history(p_limit)` |
| capturas | tabla `catches` (insert/select/delete con RLS; un trigger valida) |
| GET /api/weather | Edge Function `weather` (respaldo en la app: Open-Meteo directo) |
| /report/:id, .gpx | Edge Function `report?trip=<id>&k=<clave>[&format=html|gpx]` (texto por defecto) |
| /dev/outbox | tabla `outbox` (el dueño ve los de sus zarpes) |
| socket `trip:update` | Realtime `postgres_changes` en `trips` (fila propia) + consulta cada 15 s |
| socket `trip:alarm` | tabla `alerts` kind `trip_alarm` / `arrival_check` |
| socket `emergency:nearby` / `emergency:resolved` | tabla `alerts` kind `emergency_nearby` / `emergency_resolved` |
| socket `kayakers:update` | la app llama `nearby_kayakers` cada 10 s en la pantalla del zarpe |
| vigilante cada 15 s | `kayak_watchdog()` cada 30 s con pg_cron |
Errores: SQLSTATE `PTnnn` = HTTP nnn con el mismo mensaje en español del servidor.

