# Kayak Seguro — app Android (prototipo)

App Expo / React Native (JavaScript) para kayakistas de pesca: marcar zarpe, registrar la ruta por GPS, ver en un mapa en vivo a los kayakistas cercanos, cuenta regresiva a la hora estimada de arribo, alarma 20 minutos antes y aviso de emergencia.

**v0.3 (sin PC servidor):** la app habla **sólo con Supabase** (cuentas, zarpes, vigilante, avisos, WhatsApp, informe y pronóstico). Ya no hay que dejar un PC encendido ni estar en la misma Wi-Fi. Ver `../supabase/README_SUPABASE.md`.

**v0.6 (nuevo):** **Mapa de pique** (zonas de ~500 m donde están picando los peces, con las capturas anónimas de todos, por especie, período y horario), **Mareas y luna** (próxima pleamar/bajamar con curva de 48 h y fase lunar), **Mis puntos** de pesca favoritos (con "Ir con la cámara") y **Compartir seguimiento** con la familia. Ver la sección 7.

**v0.5:** interfaz renovada con **menú lateral ☰** y **barra superior fija** (hora de Chile, temperatura, viento, ráfagas, oleaje y usuarios en línea), **chat con kayakistas cercanos + walkie-talkie** (mantener para hablar), **tutorial interactivo**, **modo administrador**, **juego de capturas** con niveles, rangos y **medallas coleccionables**, y botón **Salir de la aplicación**. Ver la sección 6.

**v0.4:** **Volver a casa con la cámara** (realidad aumentada con línea verde al punto de zarpe), **alarma sonora del SOS** + **WhatsApp que se abre solo** con el mensaje listo, botón **✕ Cerrar** en las ventanas de emergencia, **capturas por especie en el mapa** y **Mapa de capturas**, **usuarios en línea**, ruta completa cada 5 s / 5 m con **Ver ruta** en la bitácora y **capas del mapa** (Calles, Satélite, Topográfico y Cartas náuticas). Ver la sección 5.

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
Incluye las pruebas v0.6 (`test/v6.test.js`: celdas y área del mapa de pique, combinación "Todas", franjas horarias, intensidad, mejor horario, histograma, extremos de marea con interpolación parabólica, curva de 48 h, fase de la luna en fechas conocidas, puntos de pesca y mensaje de seguimiento), las v0.5 (`test/v5.test.js`: reloj de Chile, códigos WMO, viento, tiempo actual, chat y walkie, puntos/niveles/medallas, geometría del tutorial, modo administrador y menú), las v2 (teselas, vuelco, viento/oleaje, cuenta regresiva), las v4 (`test/v4.test.js`: rumbo/distancia, orientación de la cámara, posición en pantalla, tiempo estimado, URLs de capas con el orden {z}/{y}/{x} de Esri, especies, usuarios en línea, resumen de ruta) y las de la capa Supabase (errores en español, conversión de filas y avisos, capturas, respaldo del pronóstico).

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
| v0.5: menú, barra superior, tutorial, juego y medallas, modo administrador | Sí | Sí |
| v0.5: **chat** y **walkie-talkie** (micrófono con expo-audio) | Sí (Expo Go trae el micrófono) | Sí (el APK v0.5 incluye el permiso RECORD_AUDIO) |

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

## 6. Funciones v0.5 y cómo probarlas

### 6.1 Menú lateral, barra superior y panel nuevo
- **☰ arriba a la izquierda** abre el menú lateral (se cierra tocando fuera, con ✕ o con el botón atrás): Inicio, **Marcar zarpe / Volver al mar**, Mapa, **Chat y walkie-talkie** (con contador de no leídos), Bitácora, **Juego y medallas**, Contactos de emergencia, Mapas sin conexión, **Tutorial**, Configuración, **Modo administrador** (sólo cuentas administradoras), Cerrar sesión y **Salir de la aplicación**.
- **Salir de la aplicación** cierra la app. Si hay un zarpe activo avisa antes: la app debe quedar abierta (o en segundo plano) para seguir registrando la ruta; la alarma igual funciona en el servidor y avisará a tus contactos si no confirmas.
- **Barra superior** (en todas las pantallas principales, menos la cámara de "Volver a casa"): **hora en vivo** HH:MM:SS (America/Santiago) y fecha, **tiempo actual en tu posición**: ícono y temperatura, viento en **nudos y km/h** con **flecha hacia donde sopla** y punto cardinal de donde viene, **ráfagas**, **olas** (si Open-Meteo marino tiene datos para ese punto) y **"🟢 N en línea · M en el mar"**. El tiempo se consulta directo a Open-Meteo cada 10 min (o si te mueves ~5 km) y queda guardado en el teléfono: sin internet se muestra el último valor ("antiguo" si tiene más de 3 h) o "sin datos". Tócala para ver el detalle y **Actualizar**.
  - Sin zarpe se usa la última posición conocida del teléfono; si nunca diste permiso de ubicación, toca la barra → Actualizar para darlo.
- **Panel**: tarjeta destacada con tu estado y el botón grande **⛵ Marcar zarpe**, **accesos rápidos** (Mapa, Chat y walkie, Bitácora, Medallas, Volver a casa, SOS), tarjeta **Mi nivel**, contactos y mapas sin conexión. Botones de 56 dp o más y alto contraste.
- **Mapa** sin zarpe: tu posición y tus capturas con las capas del mapa. Con zarpe activo abre la pantalla del zarpe.

### 6.2 Chat y walkie-talkie
- Menú → **Chat y walkie-talkie** (o el acceso rápido). Ves los mensajes de los **kayakistas a menos de 10 km** de las **últimas 24 h** (RPC `chat_nearby`): burbujas (las tuyas a la derecha), nombre, distancia ("a 1,2 km") y hace cuánto.
- **Texto**: escribe (máx. 500 caracteres) y toca **Enviar** (RPC `chat_send`). Límite del servidor: 20 mensajes por minuto.
- **Walkie-talkie**: **mantén presionado** el botón redondo **🎙️ Mantén para hablar**; mientras hablas ves el tiempo (máx. 1:00) y un medidor del micrófono. **Al soltar se envía**: el audio (.m4a) se sube al almacenamiento privado `walkie` de Supabase y se publica con `chat_send`. Toque corto (< 0,7 s) = no se envía nada.
- Los audios tienen botón **▶** para escucharlos. Con **"Reproducir audios automáticamente"** (activado por defecto) los audios **nuevos** que llegan con la pantalla abierta suenan solos, en orden, como una radio.
- La primera vez pide el **permiso de micrófono** ("Kayak Seguro usa el micrófono para el walkie-talkie con kayakistas cercanos."). Sólo graba mientras mantienes el botón. Necesita tu **posición GPS** (si no hay, la pide).
- La pantalla del chat consulta cada **5 s**; el resto de la app cada **30 s** para el **contador de no leídos** (en el menú ☰ y en el acceso rápido).
- **Probar (se necesitan dos teléfonos con cuentas distintas, a menos de 10 km):** A escribe "hola" → B lo ve en ≤ 5 s con la distancia; B mantiene el botón, habla 3 s y suelta → en A suena solo (si está activado "Reproducir audios automáticamente") o con ▶. Prueba también con A fuera del chat: debe aparecer el contador rojo en ☰.

### 6.3 Tutorial interactivo
- Se muestra **una vez** después del primer ingreso y siempre desde **Menú → Tutorial**. Oscurece la pantalla y **resalta con un borde naranja** cada elemento con una tarjeta: **Paso N de M**, **‹ Atrás**, **Siguiente ›** y **Saltar** (también el botón atrás de Android lo cierra).
- Recorre: menú lateral, barra superior (hora/tiempo/viento/en línea), Marcar zarpe, contactos de emergencia, chat/walkie, Mi nivel y, con un zarpe activo, en la pantalla del zarpe: mapa y capas, cuenta regresiva, Estoy bien / Llegué a tierra, botón SOS, Volver a casa con cámara y Registrar captura. Sin zarpe, esos pasos resaltan el acceso rápido equivalente o se explican en una tarjeta centrada.
- **Probar:** instala, ingresa → empieza solo. Ciérralo, abre ☰ → Tutorial con un zarpe activo y revisa que cada recuadro quede sobre el botón correcto (la pantalla del zarpe se desplaza sola).

### 6.4 Modo administrador
- Aparece en el menú **sólo si** `kayak_is_admin()` es verdadero (está habilitado para la cuenta del dueño del proyecto). Si el servidor responde sin permiso (PT403) la opción se oculta.
- Muestra totales (zarpes abiertos, en línea, zarpes y emergencias de hoy, usuarios), la lista de **zarpes abiertos en tiempo real** (cada 10 s; **emergencias primero**, en rojo): nombre, estado, zarpe/arribo/plazo, última posición UTM y "hace X min", puntos, con **Ver en el mapa** y **Abrir informe**; un **mapa con todos los zarpes abiertos** ("⤢ Ver todos"), **Usuarios en línea ahora** y **Zarpes de las últimas 24 h** (RPC `admin_live`).
- **Probar:** entra con la cuenta administradora → ☰ → Modo administrador; desde otro teléfono marca un zarpe y mira que aparezca en ≤ 10 s; activa un SOS de prueba y revisa que quede primero y en rojo. Con una cuenta normal la opción no debe aparecer.

### 6.5 Juego de capturas, niveles y medallas
- Cada captura suma **puntos (XP)**: pejerrey 10, jurel 10, cabinza 15, rollizo 15, vieja 20, sierra 25, corvina 30, lenguado 35, congrio 40, otra 10; **+5 si la devuelves al mar** y **+1 por cada 10 cm** de talla. El total sale de **todas tus capturas** (no necesita servidor nuevo).
- **Niveles**: el nivel *n* necesita 100·(n−1)^1,5 XP acumulados (nivel 2 = 100, 3 = 283, 5 = 800, 10 = 2 700… hasta el nivel 20). **Rangos**: Grumete, Remero, Pescador de orilla, Navegante, Pescador de altura, Contramaestre, Capitán, Lobo de mar, Almirante y Leyenda del Pacífico.
- **Medallas**: por especie **bronce (1), plata (5) y oro (15 capturas)** y una **medalla de rango por cada nivel**. Son dibujos propios (medalla redonda con cinta, anillo según el metal, olas y un pez con el color de la especie; los rangos son escudos con estrella, remos cruzados y el número de nivel). Menú → **Juego y medallas**: barra de nivel, tabla de puntos y la colección (las bloqueadas en gris; toca una para ver **"¿Cómo se gana?"**).
- Al guardar una captura aparece **"+N XP"** y, si subes de nivel o ganas una medalla, una **celebración con confeti** (una sola vez por medalla; se recuerda en el teléfono). La primera vez en un teléfono, las medallas que ya tenías se marcan sin celebrar.
- **Probar:** en un zarpe registra 1 jurel → medalla Jurel bronce; registra capturas hasta superar 100 XP → "¡Subiste al nivel 2!". Borra capturas en la bitácora y vuelve: el XP se recalcula.

## 7. Funciones v0.6 y cómo probarlas

> **Servidor:** el mapa de pique, el interruptor "Compartir mis capturas" y los puntos de pesca usan la migración `../supabase/migrations/0005_pique_spots.sql` (RPC `catch_zones`, columna `profiles.share_catches` y tabla `fishing_spots`). Mientras no esté aplicada, esas partes muestran **"Esta función se activa pronto"** y el resto de la app funciona igual; los puntos que guardes quedan en el teléfono y se suben solos cuando la tabla exista. Mareas y luna no necesitan el servidor.

### 7.1 Mapa de pique (dónde están picando)
- Menú ☰ → **Mapa de pique** o el acceso rápido **🔥 Mapa de pique**. Arriba: *"Zonas de ~500 m con capturas de todos los pescadores, sin nombres ni puntos exactos."*
- Cada zona es un **cuadrado de 0,005°** (~500 m) con el **color de la especie** y más intenso mientras **más capturas** tenga (leyenda **pocas → muchas** arriba a la derecha). Sólo aparecen zonas con **2 o más capturas** (así nadie puede ver una captura suelta).
- **Filtros:** chips de **especie** ("Todas" por defecto: una zona por cuadrado, con el color de la especie dominante), **período 7 / 30 / 90 días** y **horario** por franjas de 3 h (**00–03 … 21–24**, hora de Chile): sólo se muestran las zonas con capturas en esa franja.
- **Toca una zona**: especie(s), **capturas**, **pescadores**, **mejor horario** (p. ej. "19:00–20:00"), **histograma de 24 horas** (la mejor hora en naranjo) y la **fecha de la última captura**. Toca fuera o ✕ para cerrar.
- Se consulta el **área visible del mapa** al dejar de moverlo (600 ms; máximo 2° por lado: si alejas mucho se muestra el centro y un aviso). Necesita internet.
- **Privacidad:** interruptor **"Compartir mis capturas en el mapa de pique (anónimo)"** en esta pantalla y en **Configuración** (`profiles.share_catches`, activado por defecto). Tu **bitácora sigue privada**: sólo se suma un conteo anónimo a la zona (especie y hora). Apágalo y tus capturas dejan de sumar.
- **Probar (se necesitan 2 cuentas):** con A y B registra 2+ capturas de jurel en el mismo lugar (a menos de ~500 m) → en el mapa de pique aparece un cuadrado azul (jurel); toca → "2 capturas · 2 pescadores", mejor horario y el histograma. Elige la franja horaria en que no pescaste → la zona desaparece. Apaga "Compartir" en A → tras recargar, la zona baja a las capturas de B (y desaparece si queda con menos de 2).

### 7.2 Mareas y luna
- Tarjeta **🌊 Mareas y luna** en el panel (fase de la luna + próxima pleamar y bajamar) y pantalla de detalle (menú ☰ o acceso rápido).
- **Marea**: API marina de **Open-Meteo** (`sea_level_height_msl`, sin clave), 3 días, en tu posición. Pleamares y bajamares = máximos y mínimos de la serie horaria, **afinados al minuto** con interpolación parabólica. Se muestra la altura ahora (subiendo/bajando), la **próxima pleamar y bajamar** (hora y altura respecto del nivel medio) y una **curva de 48 h** con la línea roja **"ahora"**. Se guarda en el teléfono **6 h por zona (~5 km)**; sin internet se usa lo último guardado.
- *"Pronóstico de marea modelado (Open-Meteo), referencial; para navegación usa las tablas del SHOA."* Si el modelo no tiene datos en ese punto (tierra adentro o muy pegado a la costa) se avisa.
- **Luna**: se calcula en el teléfono (también sin internet): **fase** (Luna nueva, Creciente, Cuarto creciente, Gibosa creciente, Luna llena, Gibosa menguante, Cuarto menguante, Menguante), **% iluminada**, días a la próxima luna llena y nueva, y un ícono dibujado como se ve desde Chile (hemisferio sur: la creciente iluminada a la izquierda). Precisión ± 1 día.
- **Probar:** en la costa abre Mareas y luna → compara la próxima pleamar con la tabla del SHOA del puerto más cercano (puede diferir algunos minutos o centímetros: es un modelo). Pon el teléfono en modo avión y vuelve a entrar → se ve lo guardado y la luna.

### 7.3 Mis puntos de pesca
- Menú ☰ → **Mis puntos** o acceso rápido **⭐**. **📍 Mi posición** guarda donde estás; **🗺 En el mapa** abre un mapa con una cruz para elegir el punto. En **cualquier mapa** (Mapa, zarpe, mapa de pique) **mantén presionado** un lugar para guardarlo.
- Cada punto tiene **nombre** (hasta 60 caracteres) y **nota** opcional (hasta 300). Son **privados** (tabla `fishing_spots`, sólo el dueño) y se ven como **estrellas ★** en tus mapas (toca una estrella → Editar / Ir con la cámara).
- La lista muestra la **distancia y el rumbo** desde ti ("2,4 km · 135° SE"), ordenada por cercanía, con **🧭 Ir con la cámara** (la pantalla de realidad aumentada con la línea verde hacia ese punto en vez del punto de zarpe; funciona también sin zarpe), **🗺 Ver en el mapa**, **✏️ Editar** y **🗑 Eliminar**.
- Sin señal, el punto queda en el teléfono ("pendiente de envío") y se sube solo al volver la conexión (igual que las capturas).
- **Probar:** guarda tu posición como "Prueba", muévete 100 m → la distancia cambia; "Ir con la cámara" → la línea verde apunta al punto y al llegar dice "¡Llegaste a Prueba!". En modo avión guarda otro punto → "pendiente"; quita el modo avión → se sube en ≤ 30 s.

### 7.4 Compartir seguimiento con la familia
- En la pantalla del zarpe: **📡 Compartir seguimiento** → muestra el mensaje *"Estoy en el mar con Kayak Seguro. Mira mi posición y ruta aquí: <link> (se actualiza al recargar). Hora estimada de arribo HH:MM."* con **Compartir…** (WhatsApp u otra app) y un botón **WhatsApp a <contacto>** por cada contacto de emergencia (wa.me).
- El link es el **informe del zarpe**: una página de texto con la última posición, la hora estimada de arribo y un link a OpenStreetMap; se actualiza al recargar. **La app nunca envía sola**: se abre WhatsApp o el menú Compartir y tú presionas Enviar.
- **Probar:** con un zarpe activo toca Compartir seguimiento → WhatsApp a tu contacto → envíalo; ábrelo en otro teléfono y recarga después de moverte.

### 7.5 Tutorial
- El tutorial agrega pasos para **Mapa de pique**, **Mareas y luna**, **Mis puntos** y **Compartir seguimiento** (este último resalta el botón en la pantalla del zarpe; sin zarpe se explica sobre "Marcar zarpe").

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
src/conditionsLogic.js v0.5: reloj de Chile, códigos WMO -> texto e ícono, viento (kn/km/h, flecha), tiempo actual (lógica pura)
src/conditions.js      v0.5: tiempo actual desde Open-Meteo con caché + posición rápida
src/chatLogic.js       v0.5: chat/walkie (mensajes, no leídos, cola de audios, tiempos, base64) (lógica pura)
src/gameLogic.js       v0.5: puntos, niveles, rangos y medallas (lógica pura)
src/tutorialLogic.js   v0.5: pasos del tutorial y geometría del recuadro y la tarjeta (lógica pura)
src/adminLogic.js      v0.5: modo administrador y menú lateral (lógica pura)
src/piqueLogic.js      v0.6: mapa de pique: celdas, área consultada, "Todas", franjas, intensidad, mejor horario, histograma (lógica pura)
src/tideMoonLogic.js   v0.6: extremos de marea, curva de 48 h, fase de la luna e ícono (lógica pura)
src/spotsLogic.js      v0.6: puntos de pesca (validación, distancia/rumbo, estrellas) y mensaje de seguimiento (lógica pura)
src/tides.js           v0.6: mareas desde Open-Meteo con caché de 6 h por zona
src/spots.js           v0.6: puntos de pesca con cola sin conexión
src/lib/utm.js         copia de shared/utm.js
src/components/        MapView (WebView + Leaflet embebido, capas), alarmas, SOS, panel de WhatsApp, visor de ruta, pronóstico, vuelco, captura,
                       v0.5: TopBar, Drawer (menú), Tutorial (coach marks), Medal (SVG), Celebration (confeti), Gradient (SVG)
                       v0.6: HourHistogram, TideMoon (luna, curva de marea, tarjeta), SpotForm, ShareCatchesRow
src/screens/           Ingreso, Configuración, Falta configurar, Panel, Contactos, Zarpe, En el mar, Volver a casa (cámara), Mapas sin conexión, Bitácora,
                       v0.5: Chat y walkie-talkie, Juego y medallas, Modo administrador, Mapa
                       v0.6: Mapa de pique, Mareas y luna, Mis puntos
scripts/build-leaflet-inline.js   genera src/components/leafletAssets.js desde node_modules/leaflet
test/                  pruebas con node --test test/
```

## Alternativa local: el servidor del PC
La carpeta `../server` (Node.js) sigue disponible como opción **sin internet / pruebas locales** (PC en la misma Wi-Fi; ver `../server/README_SERVIDOR.md`). La app v0.3 ya no se conecta a él: para usarlo hay que compilar la versión anterior de la app (0.2).
