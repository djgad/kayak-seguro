# Checklist para publicar Kayak Seguro en Google Play

## Resumen rápido (22 dic 2026): tus pasos en orden
Lo que puedo hacer yo ya está listo: versión 1.1.2 para Play (sin SMS automático ni ubicación en segundo plano, con
aviso de ubicación y sin cobro hasta conectar Google Play Billing), textos de la ficha en español e inglés, ícono 512,
gráfico destacado 1024x500, Seguridad de los datos, clasificación de contenido, guion del video y configuración de la
suscripción. Archivos de imagen y script: carpeta `entregas/play-store` del proyecto.

1. **Clave de subida:** ejecuta `crear-clave-subida.ps1` en tu PC y crea los 4 secretos en GitHub (el script te guía).
2. **Correo público:** dime qué correo de contacto quieres mostrar en Play y en la política de privacidad (puede ser
   uno nuevo, como kayakseguro.app@gmail.com) y lo pongo en las páginas.
3. **Cuenta de Play Console:** créala en https://play.google.com/console (US$ 25, verificación de identidad).
4. **Compilar el AAB:** GitHub → Actions → *AAB Google Play* → *Run workflow*; descarga el artefacto `.aab`.
5. **Crear la app** en Play Console y subir el `.aab` a **Prueba interna** (acepta Play App Signing).
6. **Contenido de la app:** copia las respuestas de `store-listing.md`, `data-safety.md` y `permissions.md`.
7. **Ficha de la tienda:** textos de `store-listing.md`, ícono y gráfico de `entregas/play-store`, y 4 a 6 capturas
   tomadas en tu teléfono.
8. **Prueba cerrada:** si tu cuenta es personal y nueva, 12 testers durante 14 días seguidos (ver §7).
9. **Enviar a revisión** y después pedir acceso a producción.
10. **Suscripción:** cuando la app esté en prueba interna, crea `kayak_plus` según `billing.md` y te aviso para
    conectar el cobro en la app.


Lo que ya está listo en el repositorio está marcado ✅. Lo que tienes que hacer tú (Diego) está marcado ☐.

## 0. Ya preparado en el repo
- ✅ Dos variantes: `KS_DIST=github` (APK con SMS automático) y `KS_DIST=play` (sin `SEND_SMS` ni ubicación en segundo plano) — `app/app.config.js`.
- ✅ Flujo `AAB Google Play` (`.github/workflows/android-play.yml`): compila el `.aab` firmado y lo deja como artefacto.
- ✅ Sólo HTTPS, sin copia de seguridad de Android (`allowBackup=false`), permisos innecesarios bloqueados.
- ✅ Migraciones aplicadas en Supabase (21 dic 2026): `0005` a `0011` salvo `0006` (correo con Resend).
- ✅ Alertas automáticas gratis por Telegram (servidor) + SMS automático desde el teléfono (sólo APK de GitHub).
- ✅ Prueba de 15 días y pantalla de suscripción en **modo prueba** (falta Google Play Billing, ver punto 8).
- ✅ Páginas públicas en `/docs`: política de privacidad, eliminar cuenta, normas del chat.
- ✅ Textos para Play: `store-listing.md`, `data-safety.md`, `permissions.md`.

## 1. Cuenta de desarrollador
- ☐ Crear la cuenta en https://play.google.com/console (pago único **US$ 25**). Elegir **cuenta personal** (o de organización si Meditop/empresa tiene número D-U-N-S; las de organización no tienen la regla de 12 testers).
- ☐ Verificar identidad (documento) y número de teléfono. Puede tardar unos días.
- ☐ Definir el correo de contacto público y reemplazar **`[correo de contacto]`** y **`[nombre del responsable]`** en `docs/*.html` y `store-listing.md`.

## 2. Clave de subida (upload key) y secretos de GitHub
**Forma fácil en Windows:** ejecuta `docs/play-store/crear-clave-subida.ps1` (clic derecho → Ejecutar con PowerShell).
Si no tienes Java, el script te da el comando `winget install --id Microsoft.OpenJDK.17 -e`.

Forma manual, en un computador con Java (JDK 17) instalado:
```bash
keytool -genkeypair -v -storetype JKS -keystore upload-keystore.jks \
  -alias upload -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Kayak Seguro, O=[nombre del responsable], C=CL"
# te pide la contraseña del keystore y de la clave (usa contraseñas largas y distintas)
base64 -w0 upload-keystore.jks > upload-keystore.b64     # en macOS: base64 -i upload-keystore.jks -o upload-keystore.b64
```
- ☐ Guardar `upload-keystore.jks` y las contraseñas en un lugar seguro **fuera del repositorio** (gestor de contraseñas + copia en un pendrive). El `.gitignore` ya ignora `*.keystore`; **no** subas el `.jks`.
- ☐ En GitHub → repo `djgad/kayak-seguro` → Settings → Secrets and variables → Actions → *New repository secret*:
  - `ANDROID_KEYSTORE_BASE64` = contenido de `upload-keystore.b64`
  - `ANDROID_KEYSTORE_PASSWORD` = contraseña del keystore
  - `ANDROID_KEY_ALIAS` = `upload`
  - `ANDROID_KEY_PASSWORD` = contraseña de la clave
- ☐ Borrar `upload-keystore.b64` del computador.
- ☐ Actions → **AAB Google Play** → *Run workflow* (dejar `version_code` vacío o poner un número mayor al último subido). Descargar el artefacto `KayakSeguro-play-aab-…`.

## 3. Play App Signing
- ☐ Al crear la primera versión, aceptar **Play App Signing** (Google guarda la clave final de firma; tú sólo usas la clave de subida). Si pierdes la clave de subida, se puede pedir un cambio a Google; si no usaras Play App Signing, perderla sería perder la app.
- ☐ Nota: la app de Play y el APK de GitHub quedan firmados distinto → **no se actualizan entre sí**. Quien tenga el APK debe desinstalarlo antes de instalar desde Play.

## 4. Supabase (antes de subir la primera versión)
- ✅ Migraciones aplicadas. ☐ Probar con una cuenta de prueba: crear zarpe, terminarlo, *Eliminar mi cuenta*.
- ☐ Auth → Settings: activar **Leaked password protection** y longitud mínima 8; dejar **confirmación de correo** activada.
- ☐ Auth → URL Configuration: revisar que no haya *Redirect URLs* con comodines amplios.
- ☐ La cuenta de administrador de ejemplo **no** debe tener una contraseña publicada en el repositorio ni en la ficha. Para los revisores de Google crear una cuenta **normal** de prueba.

## 5. GitHub Pages (URL de la política de privacidad y de eliminación de cuenta)
- ✅ Repo → Settings → Pages → rama `main`, carpeta **`/docs`** (activado el 21 dic 2026).
- ☐ Comprobar que abren (puede tardar unos minutos):
  - https://djgad.github.io/kayak-seguro/privacy-policy.html
  - https://djgad.github.io/kayak-seguro/delete-account.html
  - https://djgad.github.io/kayak-seguro/terms.html

## 6. Play Console → crear la app y "Contenido de la app"
- ☐ Crear app: nombre *Kayak Seguro*, español (Latinoamérica), App, Gratis; aceptar declaraciones.
- ☐ **Política de privacidad**: URL de arriba.
- ☐ **Acceso a la app**: cuenta de prueba normal + instrucciones (ver `store-listing.md`).
- ☐ **Anuncios**: No.
- ☐ **Clasificación de contenido**: cuestionario IARC (respuestas en `store-listing.md`).
- ☐ **Público objetivo**: 18+.
- ☐ **Seguridad de los datos**: según `data-safety.md`.
- ☐ **Eliminación de cuenta**: marcar que la app permite crear cuentas y dar la URL `delete-account.html`.
- ☐ **Permisos de servicios en primer plano**: declarar `location` y `mediaPlayback` con el video (`permissions.md` §3).
- ☐ **Ficha de Play Store**: textos y gráficos (`store-listing.md`).

## 7. Pruebas antes de producción
- ☐ **Prueba interna** (hasta 100 testers por correo, disponible en minutos): subir el `.aab`, agregar tu correo y probar en 2–3 teléfonos (Samsung y Xiaomi si es posible) con pantalla apagada durante un zarpe real corto.
- ☐ **Prueba cerrada obligatoria para cuentas personales nuevas**: al menos **12 testers** que estén **inscritos (opt-in) durante 14 días seguidos** antes de poder pedir acceso a producción. Consejos: invita a 15–20 personas (club de pesca, amigos) con una lista de correos o un Grupo de Google; pídeles que instalen desde el enlace de prueba y abran la app varios días; sube 1–2 versiones con mejoras durante esos 14 días (Google mira que haya actividad).
- ☐ Después: *Solicitar acceso a producción* (responder el cuestionario sobre la prueba) → revisión de Google (normalmente 1–7 días).

## 8. Después de publicar
- ☐ Cada versión nueva: subir `version` en `app/app.json` y correr el flujo con un `version_code` mayor.
- ☐ Revisar los reportes del chat (tabla `chat_reports` en Supabase) al menos una vez por semana.
- ☐ Mantener la política de privacidad al día si se agregan funciones (login con Google, analíticas, etc.).


## 8. Pendientes para la versión de Play (después de compartir el APK)
- ☐ **Ubicación en segundo plano**: en Play Console → Contenido de la app → Permisos de ubicación, declarar el uso
  ("seguridad del pescador durante el zarpe: registra la ruta y avisa a sus contactos si no vuelve") y subir un video
  corto (30–60 s) que muestre: marcar zarpe → aviso fijo de "registrando tu ruta" → pantalla apagada → alerta.
- ☐ **SMS automático**: la variante `play` no lo incluye. Si se quiere en Play, pedir la excepción
  *Alertas de seguridad física / emergencia* del permiso SMS (Google la revisa y puede rechazarla). Telegram cubre
  la alerta automática sin ese permiso.
- ☐ **Suscripción $5.000/mes**: crear el producto de suscripción en Play Console (Monetizar → Suscripciones), luego
  integrar Google Play Billing en la app y verificar el recibo en una Edge Function que escriba en
  `public.subscriptions` (source `google_play`). Mientras tanto el administrador activa suscripciones a mano
  (Modo administrador → Suscripciones).
- ☐ **Cuenta personal nueva**: prueba cerrada con al menos 12 testers durante 14 días antes de poder publicar.
- ☐ Completar `[nombre del responsable]` y `[correo de contacto]` en `docs/*.html`.
