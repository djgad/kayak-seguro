# Kayak Seguro en Supabase (sin PC servidor)

Con esta carpeta, la app Android habla **sólo con Supabase**: cuentas, zarpes, posiciones, vigilante de alarmas,
avisos a kayakistas cercanos, mensajes de WhatsApp, informe para la Gobernación Marítima y pronóstico.
Ya no hace falta dejar un PC encendido con el servidor Node.

> **Quién lo instala:** las migraciones y las funciones las aplicará Claude con el conector de Supabase cuando
> exista el proyecto. Aquí todo se construyó y probó en una base PostgreSQL local (ver "Pruebas").

## Qué hay en cada archivo

| Archivo | Qué hace |
|---|---|
| `migrations/0001_kayak.sql` | Tablas, seguridad (RLS), funciones RPC, textos de los avisos y el vigilante. Se puede ejecutar más de una vez. |
| `migrations/0002_cron.sql` | Agenda el vigilante cada 30 s (pg_cron) y, sólo en modo WhatsApp real, la llamada a `send-whatsapp` (pg_net). Va aparte porque necesita extensiones que la base local de pruebas no tiene. |
| `migrations/0006_email_alerts.sql` | Correo opcional en los contactos y aviso por **correo** (Resend) en emergencia / a salvo / llegada: tabla `email_outbox`, `settings.email_mode` y trabajo pg_cron `kayak-send-email`. Ver `EMAIL_SETUP.md`. |
| `functions/send-email/` | Envía por Resend los correos pendientes (con la ruta GPX adjunta). Sólo con `email_mode = 'resend'` y `RESEND_API_KEY`. |
| `functions/report/` | Informe público del zarpe (link que reciben los contactos): texto, `&format=html` (página con mapa) y `&format=gpx`. |
| `functions/weather/` | Viento y oleaje desde Open-Meteo (sin clave), mismos umbrales y textos que el servidor. Requiere sesión. |
| `functions/send-whatsapp/` | Envía por WhatsApp Business Cloud API los mensajes pendientes. Sólo se usa en modo `cloud`. |
| `functions/_shared/*.mjs` | Lógica de las tres funciones (JavaScript puro, probado en Node). |
| `config.toml` | Qué funciones validan sesión (`report` y `send-whatsapp` no; `weather` sí). |
| `tests/` | Pruebas locales (ver abajo). |

### Base de datos (0001)
- **Tablas:** `profiles` (nombre), `contacts` (contactos de emergencia, teléfono en formato +56…), `trips` (zarpes,
  con todos los campos del servidor: estado, horas, plazo de llegada, SOS, última posición, pronóstico al zarpar, clave del informe…),
  `positions` (ruta), `catches` (bitácora de pesca), `alerts` (avisos dentro de la app: alarma propia, "¿ya llegaste?",
  emergencia cercana y "ya está bien"), `outbox` (mensajes de WhatsApp) y `settings` (minutos de alarma, radio, modo WhatsApp).
- **Seguridad (RLS):** cada persona sólo ve y modifica lo suyo. Nadie ve la ruta, los contactos ni la bitácora de otro.
  Los avisos sólo los ve quien los recibe. Los mensajes de WhatsApp sólo los ve el dueño del zarpe ("mensajes enviados").
  Los zarpes sólo cambian mediante las funciones RPC (que validan todo, con los mismos mensajes en español del servidor).
- **RPC que usa la app:** `kayak_me`, `set_contacts`, `start_trip`, `get_active_trip`, `get_trip`, `add_positions`,
  `confirm_trip`, `arrive_trip`, `sos_trip`, `safe_trip`, `nearby_kayakers`, `my_trip_history`.
  `nearby_kayakers` entrega sólo nombre, última posición, hora, estado y distancia de **otros** kayakistas en el mar,
  y sólo a quien tiene un zarpe abierto (radio máximo 50 km).
- **Vigilante:** `kayak_watchdog()` aplica exactamente las reglas del servidor: alarma 20 min antes de la hora de arribo,
  emergencia "no confirmó" a la hora de arribo, "¿ya llegaste?" 10 min antes del plazo y emergencia "no llegó" al vencer el plazo
  (hora de arribo + 30 min). En una emergencia (vigilante o SOS) se crea un mensaje de WhatsApp por contacto con el mismo texto
  del servidor (UTM, lat/lon, horas de Chile, link al informe, Armada 137) y un aviso a cada kayakista en el mar a ≤ 5 km.
  "Estoy a salvo" y "Llegué a tierra" avisan que todo está bien. Nunca repite envíos.
- **Realtime:** `trips` y `alerts` se publican en `supabase_realtime`; la app escucha su zarpe y sus avisos
  (y consulta cada 15 s por si Realtime se corta).

## Después de crear el proyecto

1. Aplicar `0001_kayak.sql` y luego `0002_cron.sql` (Claude lo hace con el conector).
2. Publicar las funciones: `report` y `send-whatsapp` **sin** verificación de JWT; `weather` **con** verificación.
3. Guardar la URL pública del proyecto para que los links del informe en los WhatsApp sean completos:
   `update public.settings set public_url = 'https://<ref>.supabase.co';`
4. En Authentication → Sign In / Providers → Email: para el flujo "instalar el APK, crear cuenta y listo" conviene
   **desactivar "Confirm email"**. Si se deja activo, la app avisa "Confirma tu correo" y la persona ingresa después de abrir el link.
5. Completar en `app/app.json` → `expo.extra`: `supabaseUrl` (`https://<ref>.supabase.co`) y `supabaseAnonKey`
   (clave pública "anon" o "publishable"; nunca la service role) y generar el APK.

### Ajustes (tabla `settings`)
`alarm_minutes_before` (20), `escalation_grace_minutes` (0), `return_grace_minutes` (30), `return_check_minutes_before` (10),
`nearby_radius_km` (5), `whatsapp_mode` (`simulate`), `public_url`, `report_base_url` (opcional, si el informe se sirve en un dominio propio).

## Secretos opcionales (Edge Functions)

Nada de esto es necesario para empezar: sin ellos los WhatsApp quedan **simulados** (se ven en la app, en
Configuración → "Ver mensajes de mis zarpes") y la app ofrece "Avisar por WhatsApp" como respaldo manual.

| Secreto | Para qué |
|---|---|
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Business Cloud API de Meta (envío real). |
| `WHATSAPP_TEMPLATE` | Plantilla aprobada de alerta (6 variables: nombre, zarpe, arribo, UTM, lat/lon, informe). |
| `WHATSAPP_TEMPLATE_LANG` (es), `WHATSAPP_NO_LLEGO_TEMPLATE`, `WHATSAPP_SOS_TEMPLATE`, `WHATSAPP_SAFE_TEMPLATE`, `WHATSAPP_FOLLOWUP_TEMPLATE`, `WHATSAPP_API_VERSION` (v21.0) | Plantillas por motivo (opcionales). |
| `KAYAK_CRON_SECRET` | Secreto compartido con pg_cron para llamar a `send-whatsapp`. |
| `WEATHER_*_KN`, `WEATHER_*_M`, `WEATHER_MODE` | Cambiar umbrales del pronóstico (mismos nombres que el servidor). |
| `REPORT_FORMAT` (`text`), `REPORT_PUBLIC_BASE` | Formato por defecto del informe y su URL pública si se usa dominio propio. |

**Activar WhatsApp real (más adelante):** cargar los secretos de arriba, guardar en Vault
`kayak_functions_url` (`https://<ref>.supabase.co/functions/v1`) y `kayak_cron_secret` (el mismo valor de `KAYAK_CRON_SECRET`)
y luego `update public.settings set whatsapp_mode = 'cloud';`. Desde ese momento los mensajes nuevos quedan `pending`
y `send-whatsapp` los envía cada 30 s.

**Google (opcional):** activar el proveedor Google en Supabase con el *Web client ID* (y el Android client ID en
"Authorized Client IDs"), y poner los mismos IDs en `app.json` (`googleWebClientId`, `googleAndroidClientId`).

## Informe para la Gobernación Marítima
Supabase muestra como **texto** cualquier página HTML servida desde `*.supabase.co`, por eso el link del WhatsApp abre
un **informe en texto** (estado, horarios, última posición en UTM con link al mapa, SOS, trayecto, pronóstico y tabla de puntos)
más el link a la ruta GPX. La versión con mapa (`&format=html`) se ve como página sólo con un dominio propio
(`REPORT_FORMAT=html`) o con el servidor local antiguo. La bitácora de pesca nunca aparece en el informe.

## Pruebas (locales, sin Supabase)
```
bash supabase/tests/run_local.sh
```
Crea una base PostgreSQL 16 temporal en /tmp, carga una imitación mínima de Supabase (`tests/setup/`: roles, `auth.users`,
`auth.uid()`, publicación Realtime; y para 0002, pg_cron/pg_net/Vault), aplica `0001` dos veces y ejecuta:
- `01…08_*.sql`: RLS, validaciones, posiciones/UTM, vigilante (alarma → emergencia → idempotencia), regreso ("¿ya llegaste?" → no llegó),
  SOS / vuelco / a salvo / llegada, kayakistas cercanos y bitácora;
- `cron/check_cron.sql`: agenda y despacho de WhatsApp sólo en modo `cloud`;
- `crosscheck.mjs`: compara con el servidor Node los textos de WhatsApp y de los avisos (todos los motivos) y `utm_text` en 510 puntos;
- `functions.test.mjs` y `check_functions_ts.cjs`: lógica de las Edge Functions en Node y revisión de sintaxis de los `index.ts`.

No probado aquí: las Edge Functions en Deno, Realtime y pg_cron reales (necesitan el proyecto de Supabase).

## Alternativa local (sin internet)
La carpeta `server/` sigue funcionando igual que antes (PC en la misma Wi-Fi). Sirve para pruebas sin Supabase,
pero la app v0.3 ya no se conecta a ese servidor; para usarlo hay que compilar la versión anterior de la app.
