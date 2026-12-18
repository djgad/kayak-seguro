# Servidor Kayak Seguro (prototipo local)

Servidor para la app **Kayak Seguro**: cuentas de usuario, zarpes con hora estimada de arribo, posiciones GPS en vivo,
mapa de kayakistas cercanos, vigilante que dispara la alarma y la emergencia, avisos por WhatsApp (simulados por defecto)
e informe con la ruta para la Gobernación Marítima.

> **Estado:** prototipo para probar en la red local (WiFi de la casa u oficina). No reemplaza los canales oficiales:
> ante una emergencia en el mar llama a la Armada, **137**.

---

## 1. Instalar y arrancar en Windows

1. Instala **Node.js LTS** (versión 22 o superior) desde <https://nodejs.org>. Acepta las opciones por defecto.
   Para comprobar, abre *PowerShell* y escribe `node --version` (debe mostrar `v22.9` o más nuevo).
2. Abre PowerShell en la carpeta `server` del proyecto (en el Explorador: clic derecho en la carpeta → *Abrir en Terminal*).
3. Instala las dependencias (solo la primera vez):
   ```powershell
   npm install
   ```
4. (Opcional) Copia la configuración de ejemplo y edítala con el Bloc de notas:
   ```powershell
   copy .env.example .env
   notepad .env
   ```
5. Arranca el servidor:
   ```powershell
   npm start
   ```
   Verás algo como:
   ```
   🛶  Servidor Kayak Seguro iniciado
      Abre la app y usa http://192.168.1.50:4000   (Wi-Fi)
   ```
   Esa dirección es la que se escribe en la app del celular. Para detenerlo: `Ctrl + C`.

   Para desarrollo, `npm run dev` reinicia el servidor solo cada vez que cambias un archivo.

### Permitir el puerto 4000 en el Firewall de Windows

La primera vez que arranca, Windows puede mostrar *“Firewall de Windows Defender bloqueó algunas características”*:
marca **Redes privadas** y pulsa **Permitir acceso**.

Si no apareció el aviso, o el celular no logra conectarse, abre **PowerShell como administrador** y ejecuta:

```powershell
New-NetFirewallRule -DisplayName "Kayak Seguro 4000" -Direction Inbound -Protocol TCP -LocalPort 4000 -Action Allow -Profile Private
```

Además, la red WiFi debe estar marcada como **Privada** en Windows (Configuración → Red e Internet → Wi-Fi → la red → *Tipo de perfil de red: Privada*).

### Encontrar la IP del PC

El servidor la imprime al arrancar. Si quieres verla a mano: en PowerShell escribe `ipconfig` y busca
**Dirección IPv4** del adaptador Wi-Fi (o Ethernet), por ejemplo `192.168.1.50`.
El celular y el PC deben estar **en la misma red WiFi**.

Prueba rápida desde el navegador del celular: abre `http://192.168.1.50:4000` (con tu IP).
Debe decir *“Servidor Kayak Seguro funcionando”*.

---

## 2. Simulación de otros kayakistas (demo)

Con el servidor corriendo, abre **otra** ventana de PowerShell en la carpeta `server`:

```powershell
npm run simulate
```

Crea (o reutiliza) 3 kayakistas de demostración — **Demo Juan, Demo Carla y Demo Pedro** (contraseña `demo1234`) —,
les inicia un zarpe en la bahía de Quintero y los mueve cada 3 segundos. En la app verás sus puntos moverse en el mapa
si tu posición está a menos de 5 km (o si aún no tienes posición, ves a todos).

Otro lugar (por ejemplo, frente a Viña del Mar / Valparaíso):

```powershell
npm run simulate -- --lat -33.03 --lon -71.64
```

Al detener con `Ctrl + C` se marca la llegada a tierra de los 3 (con `--keep` quedan abiertos).
Nota: el punto central por defecto (-32.7790, -71.5300) y el recorrido aleatorio no se comprueban contra la línea de costa,
así que algún punto podría quedar sobre tierra; usa `--lat/--lon` para mover el centro mar adentro.

### Ver todo el flujo de emergencia

```powershell
npm run simulate -- --emergency
```

A **Demo Pedro** se le pone la hora de arribo 1 minuto adelante (cámbialo con `--emergency-minutes 3`) y no confirma:

1. En la siguiente pasada del vigilante (≤ 15 s) se activa la **alarma** (la hora de arribo ya está dentro de los
   20 minutos de aviso, así que funciona con la configuración por defecto).
2. Al llegar la hora de arribo (+ `ESCALATION_GRACE_MINUTES`) pasa a **emergencia**: Demo Juan y Demo Carla (y tú, si tienes
   un zarpe activo a menos de 5 km) reciben el aviso `emergency:nearby`, y se “envía” el WhatsApp al contacto de prueba.
3. Los mensajes simulados se ven en la consola del servidor y en `http://localhost:4000/dev/outbox`. El link del informe
   aparece en la consola de la simulación.

Por seguridad, `--emergency`, `--sos` y `--no-llego` se niegan a correr si el servidor está en `WHATSAPP_MODE=cloud`.

### Ver un SOS y un "no llegó"

```powershell
npm run simulate -- --sos           # Demo Carla activa SOS a los ~20 s (cámbialo con --sos-seconds 10)
npm run simulate -- --no-llego      # Demo Juan confirma "voy de regreso" y nunca marca su llegada
npm run simulate -- --sos --no-llego --emergency   # se pueden combinar (cada uno usa un kayakista distinto)
```

- **`--sos`**: Demo Carla manda un SOS con su posición. Pasa a emergencia de inmediato; Demo Juan y Demo Pedro (y tú, si
  estás a menos de 5 km con zarpe activo) reciben el aviso con motivo `sos`, y se “envía” el WhatsApp
  “🆘 Demo Carla activó SOS…” al contacto de prueba. No necesita ninguna configuración especial.
- **`--no-llego`**: Demo Juan confirma apenas zarpa, con hora de llegada 1 minuto adelante (`--no-llego-minutes 2` para
  cambiarla), y nunca llega. Con la configuración por defecto la emergencia saltaría 30 min después de esa hora, así que
  para verlo en ~2 minutos **arranca el servidor así** (PowerShell):
  ```powershell
  $env:RETURN_GRACE_MINUTES=1; $env:RETURN_CHECK_MINUTES_BEFORE=0.5; $env:WATCHDOG_INTERVAL_MS=5000; npm start
  ```
  A los ~1,5 min suena “¿Ya llegaste a tierra?” (evento `trip:alarm` con `kind: 'arrival_check'`) y a los ~2 min pasa a
  emergencia con motivo `no_llego`: “Demo Juan confirmó a las HH:MM que volvía, debía llegar a las HH:MM y no ha marcado
  su llegada a tierra…”.

---

## 3. Prueba rápida de la alarma con tu propio celular

Para no esperar 20 minutos, arranca el servidor con alarma de 1 minuto y vigilante cada 5 s.

En PowerShell:

```powershell
$env:ALARM_MINUTES_BEFORE=1; $env:WATCHDOG_INTERVAL_MS=5000; npm start
```

(En *cmd* sería `set ALARM_MINUTES_BEFORE=1&& set WATCHDOG_INTERVAL_MS=5000&& npm start`. También puedes ponerlo en `.env`;
las variables definidas en la consola tienen prioridad sobre el archivo `.env`.)

Luego en la app: registra un contacto de emergencia, inicia un zarpe con hora de arribo **3 minutos** adelante y espera:
a los ~2 minutos suena la alarma; si no confirmas, a los 3 minutos pasa a emergencia y aparece el WhatsApp simulado en
`/dev/outbox`. Si confirmas “Estoy bien, voy de regreso”, no se escala a la hora de arribo, pero desde la v2 tienes
`RETURN_GRACE_MINUTES` (30 por defecto) para marcar “Llegué a tierra” (ver la prueba de “no llegó” más abajo). Al marcar “Llegué a tierra” después de una
emergencia se “envía” a los contactos el aviso de que llegaste bien.

### Prueba rápida de "no llegó" con tu celular

Arranca el servidor como en el punto anterior pero además con plazo corto:

```powershell
$env:ALARM_MINUTES_BEFORE=1; $env:RETURN_GRACE_MINUTES=1; $env:RETURN_CHECK_MINUTES_BEFORE=0.5; $env:WATCHDOG_INTERVAL_MS=5000; npm start
```

Inicia un zarpe con arribo 3 minutos adelante y, cuando suene la alarma, toca “Estoy bien, voy de regreso” **sin** marcar
“Llegué a tierra”. A la hora de arribo + 30 s te pregunta “¿Ya llegaste a tierra?”, y a la hora de arribo + 1 min se declara
la emergencia “no llegó” (WhatsApp simulado en `/dev/outbox`).

### Prueba rápida del SOS con tu celular

No requiere configuración: con un zarpe activo toca **SOS** en la app (o, si la app aún no lo tiene, llama a
`POST /api/trips/<id>/sos` con `{"kind":"manual"}`). La emergencia es inmediata. Para probar la **falsa alarma**, toca
“Estoy a salvo” (`POST /api/trips/<id>/safe` con una nueva hora de arribo `{"eta": "..."}`): se “envía” a tus contactos
“✅ … está a salvo (falsa alarma)”, los cercanos reciben `emergency:resolved` y el zarpe sigue con la nueva hora
(si vuelve a vencer, se avisa de nuevo).

---

## 4. Variables de configuración (`.env`)

| Variable | Por defecto | Qué hace |
|---|---|---|
| `PORT` | `4000` | Puerto del servidor. |
| `JWT_SECRET` | clave de desarrollo (con advertencia) | Clave para firmar las sesiones. Pon un texto largo y aleatorio. Si la cambias, todos deben volver a iniciar sesión. |
| `GOOGLE_CLIENT_ID` | vacío | ID(s) de cliente OAuth de Google, separados por coma. Sin esto, “Iniciar sesión con Google” responde 501 y solo funciona correo + contraseña. |
| `PUBLIC_BASE_URL` | `http://<IP local>:PORT` | Base de los links del informe que van en el WhatsApp. Con la IP local el link **solo abre desde la misma red**; para uso real debe ser una dirección pública. |
| `ALARM_MINUTES_BEFORE` | `20` | Minutos antes de la hora de arribo en que suena la alarma. |
| `ESCALATION_GRACE_MINUTES` | `0` | Minutos después de la hora de arribo antes de declarar emergencia. |
| `NEARBY_RADIUS_KM` | `5` | Radio para el mapa de cercanos y para avisar a otros kayakistas. |
| `RETURN_GRACE_MINUTES` | `30` | Si confirmó “voy de regreso”, minutos después de su hora de arribo para marcar “Llegué a tierra” antes de declarar emergencia “no llegó”. Acepta decimales. |
| `RETURN_CHECK_MINUTES_BEFORE` | `10` | Minutos antes de ese plazo en que se pregunta “¿Ya llegaste a tierra?” (una vez). |
| `WATCHDOG_INTERVAL_MS` | `15000` | Cada cuánto revisa el vigilante (ms). |
| `WHATSAPP_MODE` | `simulate` | `simulate`: no envía nada (outbox). `cloud`: envía con la API de Meta. |
| `WHATSAPP_TOKEN` | — | Token de acceso de Meta (modo cloud). |
| `WHATSAPP_PHONE_NUMBER_ID` | — | ID del número de WhatsApp Business en Meta (modo cloud). |
| `WHATSAPP_TEMPLATE` | — | Nombre de la plantilla aprobada para la alerta (modo cloud). |
| `WHATSAPP_TEMPLATE_LANG` | `es` | Idioma con que se aprobó la plantilla. |
| `WHATSAPP_FOLLOWUP_TEMPLATE` | — | (Opcional) Plantilla para el aviso “llegó bien”. |
| `WHATSAPP_NO_LLEGO_TEMPLATE` | — | (Opcional) Plantilla para la alerta “no llegó” (mismas 6 variables). Si falta se usa `WHATSAPP_TEMPLATE`. |
| `WHATSAPP_SOS_TEMPLATE` | — | (Opcional) Plantilla para SOS / vuelco (mismas 6 variables). Si falta se usa `WHATSAPP_TEMPLATE`. |
| `WHATSAPP_SAFE_TEMPLATE` | — | (Opcional) Plantilla para “está a salvo (falsa alarma)”: `{{1}}` nombre, `{{2}}` nueva hora. |
| `WEATHER_MODE` | `live` | `live`: consulta Open-Meteo (necesita internet). `mock`: datos de ejemplo fijos para demos sin internet. |
| `WEATHER_WIND_CAUTION_KN` | `12` | Viento (nudos) desde el que se marca “precaución”. |
| `WEATHER_WIND_DANGER_KN` | `18` | Viento (nudos) desde el que se marca “no recomendado”. Las ráfagas sobre este valor marcan “precaución”. |
| `WEATHER_GUST_DANGER_KN` | `25` | Ráfagas (nudos) desde las que se marca “no recomendado”. |
| `WEATHER_WAVE_CAUTION_M` | `1.5` | Altura de ola (m) desde la que se marca “precaución”. |
| `WEATHER_WAVE_DANGER_M` | `2.5` | Altura de ola (m) desde la que se marca “no recomendado”. |
| `DATA_FILE` | `data/db.json` | Archivo de datos. El outbox queda al lado (`data/outbox.json`). |

Los datos son archivos JSON en `data/`. Para empezar de cero, detén el servidor y borra esa carpeta.

---

## 5. Funciones v2 (resumen)

- **“Voy de regreso” ya no vuelve a “activo”.** Al confirmar, el zarpe queda en `returning` con un plazo
  `returnDeadline` = hora de arribo (o la nueva hora, si la indicó) + `RETURN_GRACE_MINUTES`. Si no marca “Llegué a tierra”
  dentro del plazo se avisa igual que en una emergencia normal, con el motivo `no_llego`.
- **SOS** (`POST /api/trips/:id/sos`, `kind: 'manual' | 'vuelco'`): emergencia inmediata, con la posición del SOS en el
  informe y en el WhatsApp. Un segundo SOS no repite los envíos.
- **Estoy a salvo** (`POST /api/trips/:id/safe` con `{eta}`): cancela la emergencia como falsa alarma y el zarpe sigue.
- **Informe**: muestra el motivo de la alerta, la hora y posición del SOS, el plazo de llegada, “Sin señal desde las HH:MM”
  si el último punto GPS tiene más de 10 minutos, y las condiciones de viento y oleaje al zarpar.
- **Bitácora de pesca** (`/api/trips/:id/catches`, `/api/catches`): privada. Nunca se muestra a otros kayakistas ni va
  en el informe para la Gobernación ni en los WhatsApp. `GET /api/trips` entrega el historial propio.

### Viento y oleaje (Open-Meteo)

`GET /api/weather?lat=..&lon=..&until=<hora de arribo>` consulta en el servidor a **Open-Meteo**
(`api.open-meteo.com` para el viento y `marine-api.open-meteo.com` para el oleaje), sin clave. Guarda cada respuesta
15 minutos por celda de 0,05° (~5 km), así muchos kayakistas en la misma caleta no repiten la consulta.
El semáforo (`ok`, `precaucion`, `no_recomendado`) toma el peor valor entre ahora y la hora de arribo, con los umbrales de
arriba, y entrega los motivos en español (ej. “Ráfagas de 27 nudos a las 16:00”, hora de Chile). Cerca de la costa el
modelo de oleaje a veces no tiene datos: entonces responde “Sin datos de oleaje para este punto” y calcula el riesgo solo
con el viento. Si Open-Meteo no responde, la API devuelve 502 y la app deja zarpar igual avisando que no hay pronóstico.

- Es una **ayuda**, no un parte oficial: revisa también los avisos de la Armada / Capitanía de Puerto antes de salir.
- **Licencia / condiciones:** según la página de condiciones de Open-Meteo, la API gratuita sin clave es para uso
  **no comercial**, y los datos piden atribución (“Datos meteorológicos: Open-Meteo.com”, licencia CC BY 4.0; la
  respuesta trae el campo `attribution`). Si la app se publica como producto comercial (de pago, con publicidad o de una
  empresa) correspondería su **plan pagado con clave de API**. Esto es lo que entendemos de su página de términos:
  **confírmalo tú en <https://open-meteo.com/en/terms>** antes de lanzar.
- Para demos sin internet: `WEATHER_MODE=mock` devuelve datos de ejemplo (campo `source: "mock"`). No sirven para decidir
  si salir al mar.
- Nota: el servidor de desarrollo donde se armó esto no tenía acceso a Open-Meteo, así que la consulta real
  **todavía no se ha probado**; las pruebas usan respuestas simuladas con el formato documentado. Prueba
  `http://localhost:4000/api/weather?...` (con sesión) la primera vez que lo corras con internet.

---

## 6. Pruebas automáticas

```powershell
npm test
```

Levantan el servidor en un puerto aleatorio con datos temporales y un reloj falso (no esperan minutos reales),
y nunca llaman a Meta ni a Open-Meteo.

---

## 7. Pasar a WhatsApp real (más adelante)

El código para la **WhatsApp Business Cloud API** de Meta ya existe (`src/notify/whatsapp.js`), pero **no se ha probado
contra Meta**. Lo que se necesitaría (revisa los pasos actuales en la documentación de Meta, cambian seguido):

1. Una cuenta de **Meta for Developers** y una **cuenta comercial de Meta** (Business Manager).
2. Una app en Meta for Developers con el producto **WhatsApp** agregado.
3. Un **número de teléfono** dedicado para WhatsApp Business (normalmente no puede seguir usándose en la app común de WhatsApp).
   Meta entrega un número de prueba con límites para hacer ensayos.
4. El **Phone number ID** de ese número → `WHATSAPP_PHONE_NUMBER_ID`.
5. Un **token de acceso** con permiso para enviar mensajes (para uso continuo, uno permanente de un *usuario del sistema*) → `WHATSAPP_TOKEN`.
6. Una **plantilla de mensaje aprobada** por Meta, porque los mensajes que inicia la empresa deben usar plantilla.
   El servidor envía 6 variables en este orden. Ejemplo de cuerpo:
   ```
   🚨 ALERTA KAYAK SEGURO: {{1}} zarpó a las {{2}} y debía llegar a tierra a las {{3}} (hora de Chile) y no ha confirmado su regreso. Última posición: {{4}} | {{5}}. Ruta completa e informe para la Gobernación Marítima: {{6}}. Si no logras comunicarte, llama a la Armada (emergencias marítimas 137).
   ```
   Su nombre va en `WHATSAPP_TEMPLATE` y su idioma en `WHATSAPP_TEMPLATE_LANG`. Opcionalmente, otra plantilla para el
   aviso “llegó bien” con `{{1}}` nombre y `{{2}}` hora → `WHATSAPP_FOLLOWUP_TEMPLATE`.
   Para los motivos nuevos conviene aprobar plantillas propias (`WHATSAPP_NO_LLEGO_TEMPLATE`, `WHATSAPP_SOS_TEMPLATE`,
   con las mismas 6 variables, y `WHATSAPP_SAFE_TEMPLATE` con 2). Si no existen, la alerta “no llegó” y el SOS salen con
   la plantilla general, cuyo texto dice “no ha confirmado su regreso”, y el aviso “a salvo” se intenta como texto libre.
7. Cambiar `WHATSAPP_MODE=cloud` y reiniciar. Los envíos (y errores que devuelva Meta) quedan registrados en `data/outbox.json`.

Meta cobra por los mensajes iniciados por la empresa según su tarifa vigente. Y para que los contactos puedan abrir el
informe desde sus celulares, `PUBLIC_BASE_URL` tiene que ser una dirección pública (servidor en internet o túnel), no la IP local.

Mientras tanto, la app ofrece el respaldo manual **“Avisar por WhatsApp”**, que abre WhatsApp con el mensaje listo.
