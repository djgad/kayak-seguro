# Permisos de Android y políticas de Google Play — Kayak Seguro

Hay dos compilaciones (ver `app/app.config.js`):

| | `KS_DIST=github` (APK, `android-apk.yml`) | `KS_DIST=play` (AAB, `android-play.yml`) |
|---|---|---|
| Dónde se instala | Descarga directa desde GitHub Releases | Google Play |
| `SEND_SMS` | Sí (SMS automático) | **No** (se abre la app de Mensajes; el usuario toca Enviar) |
| `ACCESS_BACKGROUND_LOCATION` | Sí ("Permitir todo el tiempo") | **No** (basta el servicio en primer plano) |
| Servicio en primer plano de ubicación | Sí | Sí |

Permisos bloqueados en **las dos** variantes (no se usan): `SYSTEM_ALERT_WINDOW`, `READ/WRITE_EXTERNAL_STORAGE`, `ACTIVITY_RECOGNITION`.

## 1. Por qué la versión de Play no lleva SEND_SMS

Google Play trata `SEND_SMS` (junto con READ/RECEIVE_SMS y el Registro de llamadas) como **permiso de alto riesgo**. Sólo lo acepta si la app es la **app de SMS predeterminada** del teléfono o si su caso de uso está en la lista de **excepciones** de la política "Uso de permisos de SMS o Registro de llamadas", y hay que llenar la *Declaración de permisos* en Play Console. Las excepciones permitidas son acotadas (p. ej. apps de copia de seguridad, de bloqueo de spam, "Proxy calls"...). Existe una de "emergencia/seguridad", pero Google la evalúa caso a caso, pide un video y suele rechazar apps nuevas de desarrolladores sin historial; además mientras se revisa, la versión queda bloqueada.

Conclusión: la variante `play` quita `SEND_SMS` y usa alternativas que no necesitan permiso:
- WhatsApp con el mensaje listo (ya existe).
- Avisos del servidor por WhatsApp Cloud API / correo (outbox / email_outbox), que no dependen del teléfono.
- **App de Mensajes con el texto y los contactos listos** (`expo-sms` o el enlace `sms:`), el usuario toca Enviar. `sendEmergencySms()` lo hace solo si `expo-sms` está instalado (`npx expo install expo-sms`) y la app está abierta; si no, `openEmergencySmsComposer()` lo hace desde un botón.

Si más adelante se quiere pedir la excepción, se puede compilar `play` con `SEND_SMS` (quitarlo de `PLAY_BLOCKED` en `app.config.js`), llenar la declaración y adjuntar el video. **Recomendación: publicar primero sin SMS automático.**

## 2. Por qué la versión de Play no lleva ACCESS_BACKGROUND_LOCATION

La política "Ubicación en segundo plano" exige: que sea la función principal, una declaración en Play Console, un **video** mostrando el aviso previo y el uso, y una revisión manual que puede tardar semanas y suele rechazar si existe otra forma de hacerlo.

En Kayak Seguro sí hay otra forma: el registro de la ruta se inicia **con la app abierta** cuando el usuario marca el zarpe y corre en un **servicio en primer plano de tipo `location`** con notificación permanente ("Kayak Seguro está registrando tu ruta"). Android permite recibir ubicaciones en ese servicio aunque la pantalla se apague o se use otra app **sin** `ACCESS_BACKGROUND_LOCATION` (el permiso "Sólo mientras se usa la app" alcanza). `expo-location` lo confirma: `startLocationUpdatesAsync` con `foregroundService` no exige el permiso de segundo plano. Por eso la variante `play` lo quita (y `location.js` ya no lo pide ni muestra el consejo de "Permitir todo el tiempo").

Riesgo conocido: algunos fabricantes (Xiaomi, Huawei, Samsung con ahorro agresivo) pueden cortar servicios en primer plano. Mitigación: pedir al usuario quitar la optimización de batería (texto en la app) — no requiere permiso especial si sólo se abre la pantalla de ajustes.

## 3. Declaraciones que SÍ hay que llenar en Play Console

### 3.1 Servicios en primer plano (Política de "Foreground service permissions")
Como la app apunta a Android 14+ (targetSdk 36), Play pide declarar cada tipo:

| Tipo | Permiso | Justificación para el formulario |
|---|---|---|
| `location` | `FOREGROUND_SERVICE_LOCATION` | "Registro de la ruta GPS durante un zarpe en kayak iniciado por el usuario. Si el usuario no confirma su regreso a la hora indicada o activa SOS, su última posición se envía a sus contactos de emergencia. El servicio empieza cuando el usuario toca *Zarpar* y termina cuando marca *Llegué a tierra*; muestra una notificación permanente." Tipo de tarea: *Navegación/seguimiento de ubicación iniciado por el usuario*. |
| `mediaPlayback` | `FOREGROUND_SERVICE_MEDIA_PLAYBACK` (de `expo-audio`, `enableBackgroundPlayback`) | "Alarma sonora de SOS/posible vuelco que debe seguir sonando con la pantalla apagada hasta que el usuario la detenga, y reproducción de mensajes de voz del walkie-talkie." |

Para cada uno se pide un **enlace a video** (YouTube no listado o Drive público).

### 3.2 Guion del video (60–90 s, grabado en un teléfono real con la versión `play`)
1. (0–10 s) Abrir Kayak Seguro, iniciar sesión, mostrar contactos de emergencia ya cargados.
2. (10–25 s) Tocar **Zarpar**, elegir hora de regreso. Aparece el diálogo de Android "Permitir ubicación: Mientras se usa la app" → aceptar. Mostrar la notificación "Kayak Seguro está registrando tu ruta".
3. (25–40 s) Bloquear la pantalla / abrir otra app 20 s; volver y mostrar que la ruta siguió dibujándose en el mapa.
4. (40–55 s) Mantener presionado **SOS** 3 s: suena la alarma, bloquear la pantalla y mostrar que sigue sonando (servicio `mediaPlayback`); tocar "Detener alarma".
5. (55–70 s) Tocar **Estoy a salvo** y luego **Llegué a tierra**: la notificación desaparece (el servicio termina).
6. (70–80 s) Mostrar Configuración → Política de privacidad y **Eliminar mi cuenta**.

### 3.3 Otros permisos (no requieren declaración, sí explicación en la app y en Seguridad de los datos)
| Permiso | Para qué | Cuándo se pide |
|---|---|---|
| `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` | Zarpe, mapa, chat cercano, pronóstico | Al zarpar o abrir el mapa |
| `CAMERA` | Vista "Volver con realidad aumentada" (sólo vista previa, no graba) | Al abrir esa pantalla |
| `RECORD_AUDIO` | Walkie-talkie (sólo mientras se mantiene presionado el botón) | Al grabar el primer audio |
| `POST_NOTIFICATIONS` | Alarma de regreso, "¿ya llegaste?", avisos de emergencia cercana | Al primer zarpe |
| `VIBRATE`, `MODIFY_AUDIO_SETTINGS`, `RECEIVE_BOOT_COMPLETED`, `INTERNET`, `FOREGROUND_SERVICE` | Normales (sin diálogo) | — |

Sensores (acelerómetro, brújula): no tienen permiso en Android y se procesan sólo en el teléfono.

### 3.4 Aviso destacado (Prominent disclosure)
Antes del diálogo de ubicación, Play exige un aviso **dentro de la app** que diga qué datos, para qué y que se usan también con la pantalla apagada. Texto sugerido (pantalla/modal antes de pedir permiso al primer zarpe):

> **Kayak Seguro usa tu ubicación durante el zarpe**
> Mientras tengas un zarpe abierto, la app registra tu posición GPS — también con la pantalla apagada o usando otras apps — para guardar tu ruta y enviar tu última posición a tus contactos de emergencia si no confirmas tu regreso o activas SOS. Otros kayakistas con zarpe abierto cerca verán tu nombre y posición en el mapa. El registro termina cuando marcas "Llegué a tierra".
> [Continuar] [Ahora no]
