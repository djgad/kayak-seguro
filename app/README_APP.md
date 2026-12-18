# Kayak Seguro — app Android (prototipo)

App Expo / React Native (JavaScript) para kayakistas de pesca: marcar zarpe, registrar la ruta por GPS, ver en un mapa en vivo a los kayakistas cercanos, cuenta regresiva a la hora estimada de arribo, alarma 20 minutos antes y aviso de emergencia.

**v0.3 (sin PC servidor):** la app habla **sólo con Supabase** (cuentas, zarpes, vigilante, avisos, WhatsApp, informe y pronóstico). Ya no hay que dejar un PC encendido ni estar en la misma Wi-Fi. Ver `../supabase/README_SUPABASE.md`.

**v0.4 (nuevo):** **Volver a casa con la cámara** (realidad aumentada con línea verde al punto de zarpe), **alarma sonora del SOS** + **WhatsApp que se abre solo** con el mensaje listo, botón **✕ Cerrar** en las ventanas de emergencia, **capturas por especie en el mapa** y **Mapa de capturas**, **usuarios en línea**, ruta completa cada 5 s / 5 m con **Ver ruta** en la bitácora y **capas del mapa** (Calles, Satélite, Topográfico y Cartas náuticas). Ver la sección 5.

**v2 (funciones extra):** alerta si confirmaste que volvías y no llegas, botón **SOS**, **viento y oleaje** antes de zarpar, **mapa sin conexión**, **detección de vuelco** y **bitácora de pesca** privada. Ver la sección 4.

> Estado: el código compila (`npx expo export --platform android` sin errores) y la lógica pura tiene pruebas, pero **todavía no se ha probado en un teléfono real** ni contra un proyecto de Supabase real (se probó contra una base PostgreSQL local). Los pasos de abajo son el procedimiento esperado.

## 1. Uso normal: instalar el APK, crear la cuenta y listo

1. Instala el APK (ver sección 3) y abre **Kayak Seguro**. Necesita internet (datos móviles o Wi-Fi) la primera vez.
2. **Crear cuenta** con nombre, correo y contraseña (mínimo 6 caracteres). Si el proyecto pide confirmar el correo, abre el link que llega y luego **Ingresar**.
3. **Contactos de emergencia**: agrega al menos uno (los móviles chilenos se pueden escribir como `9 1234 5678`; se guardan como `+56912345678`). Sin contactos la app no deja zarpar.
4. **Marcar zarpe**: acepta el permiso de ubicación, espera la posición GPS y elige la **hora estimada de arribo** (obligatoria; mínimo 30 minutos y máximo 24 horas desde ahora; si eliges una hora que ya pasó hoy se asume mañana). Acepta el permiso de notificaciones.
5. Pantalla **En el mar**: mapa con tu posición, ruta, otros kayakistas (se actualizan cada 10 s), cuenta regresiva y tu posición en UTM.
6. La alarma "¿Todo bien en el mar?" llega 20 minutos antes de la hora de arribo (notificación local + pantalla completa con vibración si la app está abierta).
7. Si no confirmas, a la hora de arribo **Supabase** (no el teléfono) pasa el zarpe a **emergencia**, avisa a los kayakistas en el mar a menos de 5 km y prepara un WhatsApp para cada contacto. Por ahora los WhatsApp quedan **simulados**: se ven en **Configuración → Ver mensajes de mis zarpes**. Usa **Avisar por WhatsApp** para mandarlo tú (respaldo manual).
8. **Llegué a tierra** cierra el zarpe.

**Configuración** (desde el ingreso o el panel) muestra a qué proyecto de Supabase está conectada la app, **Probar conexión** y los mensajes de tus zarpes.

### Para quien compila la app
- En `app.json` → `expo.extra` completar `supabaseUrl` (`https://<ref>.supabase.co`) y `supabaseAnonKey` (la clave pública "anon"/"publishable"; **nunca** la service role). Si quedan vacíos, la app muestra la pantalla "Falta configurar el servidor" en vez de cerrarse.
- Opcional: `googleAndroidClientId` / `googleWebClientId` para "Continuar con Google" (ver sección 3).

### Probar con Expo Go (desarrollo)
```
cd app
npm install
npx expo start
```
Escanea el QR con **Expo Go** (versión compatible con el SDK 58). Con `supabaseUrl` y `supabaseAnonKey` completos funciona desde cualquier red; no se necesita el servidor del PC.

### Pruebas de la lógica (sin teléfono)
```
cd app
node --test test/
```
Incluye las pruebas v2 (teselas, vuelco, viento/oleaje, cuenta regresiva), las v4 (`test/v4.test.js`: rumbo/distancia, orientación de la cámara, posición en pantalla, tiempo estimado, URLs de capas con el orden {z}/{y}/{x} de Esri, especies, usuarios en línea, resumen de ruta) y las de la capa Supabase (errores en español, conversión de filas y avisos, capturas, respaldo del pronóstico).

## 2. Qué funciona en Expo Go y qué necesita una compilación propia

| Función | Expo Go | APK |
|---|---|---|
| Cuenta con correo y contraseña, contactos, zarpe, mapa, cuenta regresiva, UTM | Sí | Sí |
| Tiempo real (Supabase Realtime, con consulta de respaldo cada 15 s), cola de puntos sin señal y reenvío | Sí | Sí |
| Alarma local (notificación programada) y alarma a pantalla completa | Sí (notificaciones **locales**) | Sí |
| Ruta con la app abierta (pantalla encendida, se mantiene despierta) | Sí | Sí |
| **Ruta en segundo plano** (pantalla apagada, servicio "Kayak Seguro está registrando tu ruta") | **No** — la app muestra "En Expo Go la ruta se registra con la app abierta" | Sí (pide "Permitir todo el tiempo" para la ubicación) |
| **Ingresar con Google** | **No** | Sí, después de configurar Google Cloud y Supabase (ver abajo) |
| Notificaciones push remotas | No | No se usan en este prototipo |
| **SOS** (mantener 3 s), cola sin conexión, WhatsApp de respaldo, llamar al 137 | Sí | Sí |
| **Viento y oleaje** (función `weather` de Supabase; si no responde, Open-Meteo directo) | Sí | Sí |
| **Mapa sin conexión** (Leaflet embebido + teselas descargadas) | Sí | Sí |
| **Detección de vuelco** (acelerómetro) | Sí, **sólo con la app abierta en pantalla** | Igual: en este prototipo sólo en primer plano |
| **Bitácora de pesca** (capturas, cola sin conexión) | Sí | Sí |
| **Volver a casa (cámara)** — realidad aumentada | Sí (Expo Go trae la cámara) | Sí |
| **Alarma sonora del SOS** (expo-audio) | Sí | Sí |
| Ruta cada 5 s / 5 m **con la pantalla apagada** | No (sólo con la app abierta) | Sí (servicio "Kayak Seguro está registrando tu ruta") |

Notas:
- Los puntos GPS se guardan en el teléfono y se envían a Supabase en lotes cada ~10 s; sin señal se acumulan y se envían al volver la cobertura.
- El mapa usa **Leaflet embebido en la app** y teselas de OpenStreetMap. Sin datos el mapa igual se dibuja (tu posición, ruta, capturas) y muestra las teselas de las **zonas descargadas**.
- **Aviso sobre las teselas:** los servidores públicos de OpenStreetMap **no permiten descargas masivas** para una app publicada. La descarga sin conexión es **sólo para pruebas**: la versión final necesita un proveedor de teselas propio o con contrato (`app.json` → `expo.extra.tileUrl` / `tileAttribution`).
- Aunque el teléfono se moje o se apague, el **vigilante de Supabase** escala la emergencia por su cuenta a la hora de arribo.

## 3. Obtener el APK

- **GitHub Actions:** `.github/workflows/android-apk.yml` genera `app-release.apk` (pestaña Actions → "Run workflow").
- **Expo EAS:** `npx eas-cli@latest build -p android --profile preview` (cuenta gratuita de expo.dev) entrega un link de descarga.
- Instalar el APK en el teléfono (permitir "instalar apps de origen desconocido").

Antes de la versión final:
- **Google**: crear en Google Cloud Console un cliente OAuth tipo **Android** (paquete `cl.kayakseguro.app` + huella SHA-1 del certificado de firma) y uno tipo **Web**; poner los IDs en `app.json` → `expo.extra.googleAndroidClientId` / `googleWebClientId` y activar el proveedor **Google** en Supabase con el Web client ID (y el Android en "Authorized Client IDs"). Mientras estén vacíos, el botón sólo muestra un aviso.
- **Ubicación en segundo plano en Google Play**: publicar con `ACCESS_BACKGROUND_LOCATION` exige una declaración y un video explicando el uso.
- **WhatsApp automático**: Supabase necesita la WhatsApp Business Cloud API de Meta con una plantilla aprobada (ver `../supabase/README_SUPABASE.md`).

## 4. Funciones v2 y cómo probarlas

### 4.1 Alerta si confirmaste y no llegas
- Al tocar **"Estoy bien, voy de regreso"** el zarpe queda **De regreso** y la cuenta regresiva cambia a **"Tiempo para marcar llegada"** (hasta `returnDeadline` = hora de arribo + 30 min, lo calcula Supabase).
- 10 minutos antes del plazo: notificación local y pantalla **"¿Ya llegaste a tierra?"** con **Llegué a tierra**, **Necesito más tiempo** (elige nueva hora; extiende el plazo) y **Todavía no llego** (recuerda en 5 min).
- Si no marcas la llegada, Supabase activa la emergencia con motivo **"no llegó"**. En la app el motivo se muestra en palabras ("Confirmaste que volvías, pero no marcaste tu llegada…").
- **Probar:** zarpa con arribo a ~35 min, confirma regreso, espera el aviso (o baja `return_grace_minutes` en la tabla `settings` de Supabase para acortarlo).

### 4.2 SOS
- Botón rojo **SOS** siempre visible abajo en la pantalla del zarpe. Hay que **mantenerlo presionado 3 segundos** (la barra se llena; si sueltas antes, no pasa nada).
- Con señal: Supabase pasa a **emergencia** de inmediato y avisa a contactos (WhatsApp) y kayakistas cercanos. Sin señal: el SOS queda en cola y **se reintenta cada 10 s**; al tiro se ofrece **Avisar por WhatsApp** (mensaje SOS con tu posición) y **Llamar a la Armada (137)**.
- En emergencia: **"Estoy a salvo (falsa alarma)"** → eliges nueva hora de arribo → se avisa a todos que estás bien.
- Los demás kayakistas ven el motivo ("activó SOS", "posible vuelco", "no confirmó", "no llegó"); cuando se resuelve, el aviso se pone **verde**.
- **Probar:** con dos teléfonos en zarpe cerca, mantén SOS 3 s en uno; mira el aviso en el otro y los mensajes en **Configuración → Ver mensajes de mis zarpes**. Luego "Estoy a salvo". Para la cola: activa modo avión, mantén SOS y vuelve a activar los datos.

### 4.3 Viento y oleaje
- En **Marcar zarpe**, con tu posición y la hora de arribo elegida, se muestra viento y ráfagas (nudos y km/h), dirección (de dónde viene), olas y período, el **máximo hasta tu arribo** y un color: **verde / amarillo / rojo** con los motivos.
- En **rojo** hay que confirmar dos veces: **"Zarpo igual bajo mi responsabilidad"**. Si el pronóstico falla se muestra **"Sin pronóstico"** y se puede zarpar igual. Lo mostrado se guarda en el zarpe (`weather`) y sale en el informe.
- Recordatorio: la **Capitanía de Puerto** puede cerrar el puerto; revisa su estado oficial antes de salir.
- En el mar: botón **Ver pronóstico** para actualizarlo.
- El pronóstico lo entrega la función `weather` de Supabase (Open-Meteo); si no responde, la app consulta Open-Meteo directamente con la misma lógica.

### 4.4 Mapa sin conexión
- **Mapas sin conexión** (desde el panel o el zarpe): elige centro (**Mi posición** o **Centro del mapa**, la cruz), radio **3 / 5 / 10 km**; muestra cuántas teselas y MB (zooms 10–15, tope ~1500). Descarga de a 2, con barra de progreso y **Cancelar**; salta las que ya están.
- Se guardan en el teléfono (`{documentos}/tiles/{z}/{x}/{y}.png`); el mapa usa la tesela local si existe y si no la pide por internet. Lista de zonas con tamaño y **Borrar**.
- **Probar:** con Wi-Fi descarga 3 km alrededor tuyo, activa **modo avión** y abre el zarpe: el mapa debe verse en esa zona (hasta zoom 15).
- Recordatorio: sólo para pruebas con OpenStreetMap (ver nota de la sección 2).
- Si cambias la versión de Leaflet: `node scripts/build-leaflet-inline.js` regenera `src/components/leafletAssets.js`.

### 4.5 Detección de vuelco
- Con zarpe activo y la app **abierta en pantalla**, el acelerómetro vigila: golpe fuerte (> ~2,5 g en sensibilidad media), teléfono dado vuelta por más de 2 s, o tumbos violentos sostenidos.
- Aparece **"¿Estás bien?"** a pantalla completa con vibración fuerte y **60 s** de cuenta regresiva: **Estoy bien** / **Necesito ayuda**. Sin respuesta o con "Necesito ayuda" se envía **SOS por posible vuelco** (misma cola sin conexión que el SOS).
- Interruptor **Detección de vuelco** (activado por defecto) y **sensibilidad baja / media / alta** en la pantalla del zarpe; se recuerdan en el teléfono.
- **Probar:** con zarpe activo, da vuelta el teléfono (pantalla hacia abajo) y déjalo así 3 s; o dale un golpe seco contra la palma. Toca "Estoy bien". Para probar el SOS automático, espera los 60 s.

### 4.6 Bitácora de pesca (privada)
- En el zarpe: **Registrar captura** → especie (corvina, lenguado, cabinza, rollizo, jurel, pejerrey, sierra, vieja, congrio u otra), talla en cm, peso opcional, **devuelto al mar**, nota. Usa tu posición GPS actual. Sin señal queda guardada y se envía después.
- Las capturas salen como 🐟 **sólo en tu mapa** y en la lista del zarpe.
- **Bitácora** (desde el panel): historial de zarpes y todas tus capturas con **totales por especie**; se pueden borrar.
- La bitácora es **privada**: no se comparte con otros kayakistas ni va en el informe de emergencia.

## 5. Funciones v0.4 y cómo probarlas

### 5.1 Volver a casa con la cámara (realidad aumentada)
- En la pantalla del zarpe: botón verde **🧭 Volver a casa (cámara)**. La primera vez explica para qué es y pide el **permiso de cámara** (las imágenes no se graban ni se envían).
- Sostén el teléfono **vertical**, apuntando al horizonte. Sobre la cámara en vivo aparece una **franja verde** en perspectiva desde abajo de la pantalla hasta el **punto de zarpe** (🏁 Zarpe). Si el punto queda fuera de la vista, una **flecha verde** grande dice **"Gira a la izquierda / derecha"** y cuántos grados.
- Arriba: **distancia** (m / km), **rumbo** en grados y punto cardinal (N, NE, SO…) y **tiempo estimado** a tu velocidad actual (o a 5 km/h si estás quieto o no hay velocidad). A menos de 15 m: "¡Llegaste al punto de zarpe!".
- El punto de zarpe es la posición al marcar el zarpe (o el primer punto de la ruta).
- Si la brújula está poco precisa: **"Mueve el teléfono en forma de 8 para calibrar la brújula"**. Siempre: **"Ruta directa por el agua: revisa rocas y rompientes"** (es una línea recta, no evita obstáculos).
- Cómo calcula la dirección: en Android usa el sensor de rotación (DeviceMotion) para saber hacia dónde mira la **cámara**, corregido al norte verdadero con la declinación de la brújula de `expo-location`; si no hay, usa la brújula (`trueHeading`, o `magHeading`). Campo de visión supuesto: 55° horizontal en una vista de cámara 3:4 (`AR_HFOV_DEG` en `src/arLogic.js`).
- **Probar:** marca un zarpe en un lugar, camina 100–300 m, abre **Volver a casa (cámara)** y gira sobre ti mismo: la línea verde debe apuntar al lugar del zarpe y la flecha debe aparecer al darle la espalda. Compara el rumbo con una brújula. Lejos de autos y objetos metálicos.

### 5.2 SOS: alarma, WhatsApp y ✕ Cerrar
- Al activar el SOS (mantener 3 s, o por **posible vuelco** sin respuesta) suena una **alarma fuerte en bucle** (`assets/sounds/sos_alarm.wav`) además de la vibración. Está configurada para sonar aunque el teléfono esté **en silencio**; usa el volumen **multimedia** (súbelo antes de salir). Se apaga con **🔇 Detener alarma** o **✕ Cerrar**.
- En ese mismo momento la app **abre WhatsApp** con el mensaje SOS listo para tu **primer contacto** (nombre, "activó SOS", UTM, lat/lon, link de Google Maps y OpenStreetMap, informe con la ruta): **sólo tienes que presionar Enviar**. Al volver a la app aparecen botones **"Enviar también a …"** para los demás contactos.
- La app **nunca envía mensajes sola**. El envío automático por WhatsApp (sin abrir WhatsApp) lo haría Supabase y necesita configurar **WhatsApp Business** (Meta), que aún no está; mientras tanto los mensajes del servidor quedan "simulados" (ver Configuración → Ver mensajes de mis zarpes). Esto explica por qué "no llegaba el WhatsApp".
- Las ventanas **SOS enviado**, **SOS sin enviar** y **kayakista cercano en emergencia** tienen un botón grande **✕ Cerrar** abajo. Cerrar **sólo oculta** la ventana: la emergencia sigue activa y en la pantalla del zarpe queda un **aviso rojo** arriba para volver a abrirla.
- **Probar:** zarpe activo, mantén SOS 3 s → suena la alarma y se abre WhatsApp con el mensaje (no lo envíes si es prueba, o envíalo a un contacto avisado) → vuelve a la app → "Enviar también a …" → ✕ Cerrar → aviso rojo arriba → tócalo para reabrir → "Estoy a salvo". Prueba también con el teléfono en silencio.

### 5.3 Capturas por especie en el mapa
- Cada captura se dibuja con un **color y sigla por especie** (CO corvina, LE lenguado, CA cabinza, RO rollizo, JU jurel, PE pejerrey, SI sierra, VI vieja, CG congrio, ? otra) y una **leyenda** con las especies presentes. Toca un punto para ver especie, talla y hora.
- En el zarpe se ven las capturas de ese zarpe. En **Bitácora → Mapa de capturas** se ven **todas** tus capturas con **filtros por especie**.
- Siguen siendo **privadas**: sólo las ves tú.

### 5.4 Usuarios en línea
- En el panel y en la pantalla del zarpe: **"🟢 N en línea · M en el mar"** (RPC `kayak_heartbeat()` al abrir y cada 60 s con la app en pantalla; si falla se mantiene el último valor).

### 5.5 Trayectoria completa
- La app pide un punto GPS **cada 5 s o 5 m**. En el APK, el registro corre como **servicio en primer plano** de Android (notificación "Kayak Seguro está registrando tu ruta") y sigue con la **pantalla apagada**; funciona incluso con el permiso "Sólo mientras se usa la app", pero conviene **"Permitir todo el tiempo"**. Sin señal los puntos quedan en el teléfono (hasta ~10 000, unas 14 h) y se envían después.
- Algunas marcas (Xiaomi, Huawei, Samsung…) cortan las apps en segundo plano: en Ajustes → Batería, deja Kayak Seguro **sin restricciones**.
- **Bitácora → Zarpes → 🗺 Ver ruta**: ruta completa del zarpe (`get_trip`) con **inicio** (verde) y **fin** (rojo), **distancia**, **duración**, cantidad de puntos y las **capturas** de ese zarpe.
- **Probar:** zarpe activo, apaga la pantalla 10 minutos mientras caminas, vuelve y mira que la ruta no tenga saltos; luego "Llegué a tierra" y revisa **Ver ruta** en la bitácora.

### 5.6 Capas del mapa
- Botón **🗺** abajo a la izquierda en **todos** los mapas: **Calles** (OpenStreetMap), **Satélite** (Esri World Imagery, imagen raster), **Topográfico** (OpenTopoMap) y el agregado **Cartas náuticas** (marcas náuticas de OpenSeaMap, sólo con internet). La elección se recuerda.
- **Mapas sin conexión**: ahora eliges **qué capa descargar** (por defecto Calles). Cada zona guarda su capa (`tiles/<capa>/{z}/{x}/{y}.png`); las zonas descargadas antes de v0.4 siguen funcionando como "Calles". Las teselas guardadas se usan sólo con la capa con que se descargaron.
- Los servicios públicos de mapas (OpenStreetMap, Esri, OpenTopoMap) **no permiten descargas masivas** para una app publicada: la descarga es sólo para pruebas.

## Estructura
```
App.js                 raíz: sesión, zarpe, tiempo real y navegación por estado
index.js               registra la tarea de ubicación en segundo plano y la app
src/supabase.js        cliente de Supabase (sesión en AsyncStorage, URL y clave desde app.json)
src/data.js            capa de datos: Auth, tablas, RPC, Realtime + avisos, pronóstico (mismas funciones que usaban las pantallas)
src/supabaseLogic.js   lógica pura de la capa de datos (errores en español, filas -> objetos, avisos -> eventos)
src/weatherLogic.js    pronóstico directo a Open-Meteo (respaldo; copia de la lógica del servidor)
src/storage.js         AsyncStorage: usuario, zarpe en curso, colas sin enviar
src/location.js        GPS primer/segundo plano + cola de puntos (envío en lotes a Supabase)
src/notifications.js   canal "alarma-arribo" y alarmas locales
src/logic.js           lógica pura (hora de arribo, cuenta regresiva, teléfonos, WhatsApp, viento, teselas, bitácora)
src/capsizeLogic.js    lógica pura de detección de vuelco
src/capsize.js         acelerómetro (expo-sensors) → detector
src/sos.js             SOS con cola sin conexión (reintento cada 10 s)
src/catches.js         capturas con cola sin conexión
src/tiles.js           descarga/borrado de teselas por capa (expo-file-system/legacy)
src/arLogic.js         lógica pura de "Volver a casa (cámara)": rumbo, distancia, ángulos, posición en pantalla, tiempo
src/sosAlarm.js        alarma sonora del SOS (expo-audio) + vibración
src/mapPrefs.js        capa del mapa elegida (compartida por todos los mapas, guardada en el teléfono)
src/catchMarkers.js    capturas -> marcadores con color por especie + leyenda
src/lib/utm.js         copia de shared/utm.js
src/components/        MapView (WebView + Leaflet embebido, capas), alarmas, SOS, panel de WhatsApp, visor de ruta, pronóstico, vuelco, captura
src/screens/           Ingreso, Configuración, Falta configurar, Panel, Contactos, Zarpe, En el mar, Volver a casa (cámara), Mapas sin conexión, Bitácora
scripts/build-leaflet-inline.js   genera src/components/leafletAssets.js desde node_modules/leaflet
test/                  pruebas con node --test test/
```

## Alternativa local: el servidor del PC
La carpeta `../server` (Node.js) sigue disponible como opción **sin internet / pruebas locales** (PC en la misma Wi-Fi; ver `../server/README_SERVIDOR.md`). La app v0.3 ya no se conecta a él: para usarlo hay que compilar la versión anterior de la app (0.2).
