# Kayak Seguro — prototipo (Android primero)

App para pescadores en kayak: marcas tu zarpe, pones la hora estimada de arribo, ves en un mapa en vivo
a los kayakistas cercanos y, si no confirmas tu regreso, se avisa a los cercanos y a tus contactos de
emergencia con tu última posición en UTM y la ruta completa (informe para la Gobernación Marítima).

**Desde la versión 0.3 no se necesita un PC servidor:** todo corre en **Supabase** (en la nube).

## Carpetas
- `app/` — app Android hecha con Expo (React Native). Ver `app/README_APP.md`.
- `supabase/` — base de datos, seguridad, vigilante de alarmas, informe, pronóstico y WhatsApp en Supabase. Ver `supabase/README_SUPABASE.md`.
- `server/` — servidor Node.js anterior: alternativa local / sin internet (ver más abajo).
- `shared/utm.js` — conversión WGS84 → UTM (la misma fórmula está en la base de datos y en la app).
- `CONTRACT.md` — cómo se hablan la app y el servidor (v1, v2 y su equivalente en Supabase).

## Cómo se usa (sin PC)
1. Instala el APK en el teléfono Android (ver "Cómo obtener el APK").
2. Abre Kayak Seguro y **crea tu cuenta** (nombre, correo y contraseña).
3. Agrega al menos un **contacto de emergencia**, marca **zarpe** y elige tu hora de arribo. Listo.

El vigilante corre en Supabase cada 30 segundos, así que avisa aunque el celular se moje o se apague.
Por ahora los WhatsApp a los contactos quedan **simulados** (se ven en la app en Configuración → "Ver mensajes de mis zarpes")
hasta conectar WhatsApp Business; la app siempre ofrece "Avisar por WhatsApp" para mandarlo a mano.

**Una sola vez, antes del primer APK:** crear el proyecto de Supabase, aplicar `supabase/migrations` y publicar
`supabase/functions` (lo hace Claude con el conector de Supabase), y completar en `app/app.json` → `expo.extra`
los valores `supabaseUrl` y `supabaseAnonKey`.

## Funciones (versión 0.2, siguen en 0.3)
- **Alerta si confirmó y no llega:** si dices "voy de regreso" y no marcas "Llegué a tierra" dentro de 30 min después de la hora de arribo, se avisa igual (10 min antes te pregunta "¿Ya llegaste?").
- **Botón SOS:** mantener apretado 3 segundos. Sin señal, ofrece WhatsApp y llamar a la Armada (137). "Estoy a salvo" cancela una falsa alarma.
- **Viento y oleaje al zarpar:** pronóstico de Open-Meteo (gratis y sin clave para uso no comercial) con semáforo verde/amarillo/rojo.
- **Mapa sin conexión:** el mapa funciona sin internet y puedes descargar la zona antes de salir (pantalla "Mapas sin conexión").
- **Detección de vuelco:** si el celular registra un golpe fuerte o se da vuelta, pregunta "¿Estás bien?" y a los 60 s manda SOS solo.
- **Bitácora de pesca:** registra capturas en tu ruta. Es privada: no la ven otros kayakistas ni va al informe.

## Cómo obtener el APK
No se pudo compilar aquí (este entorno no tiene acceso a las descargas del Android SDK de Google).
El proyecto ya trae lo necesario para compilarlo en GitHub sin instalar nada en tu PC:
el archivo `.github/workflows/android-apk.yml` genera `app-release.apk` en la pestaña Actions del repositorio.
Alternativa: Expo EAS (`npx eas build -p android --profile preview`), que pide una cuenta gratuita de expo.dev.

## Google Play (versión 0.8)
Hay dos compilaciones, elegidas con la variable `KS_DIST` (ver `app/app.config.js`):
- `KS_DIST=github` (por defecto) → el APK de siempre (`android-apk.yml`), con SMS automático de emergencia.
- `KS_DIST=play` → el `.aab` para Google Play (`android-play.yml`, se ejecuta a mano y necesita la clave de subida
  en los secretos del repo). Sin `SEND_SMS` ni ubicación "todo el tiempo", que Play no aprueba para esta app:
  el SMS se abre listo en la app de Mensajes y la ruta se sigue registrando con el servicio en primer plano.

Todo lo necesario para publicar está en `docs/play-store/` (empieza por `checklist.md`). La política de privacidad,
la página para eliminar la cuenta y las normas del chat están en `docs/` y se publican con GitHub Pages.
Migraciones nuevas, **aún sin aplicar**: `0007_delete_account.sql` (eliminar mi cuenta), `0008_security_hardening.sql`
y `0009_chat_moderation.sql` (reportar y bloquear en el chat).

## Alternativa local: servidor en el PC (sin internet)
La carpeta `server/` sigue funcionando como antes para pruebas en una red Wi-Fi local, sin Supabase
(ver `server/README_SERVIDOR.md`: `npm install`, `npm start`, `npm run simulate`, outbox en `/dev/outbox`).
La app 0.3 ya no se conecta a ese servidor; para usarlo se compila la versión 0.2 de la app.
