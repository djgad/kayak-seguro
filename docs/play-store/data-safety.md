# Formulario "Seguridad de los datos" (Data safety) — Kayak Seguro (variante Play)

Play Console → Contenido de la app → Seguridad de los datos. Respuestas basadas en el código actual (v1.1.2, variante `KS_DIST=play`, revisado el 22 dic 2026). Si se agregan analíticas, publicidad, crash reporting o login con Google, hay que actualizar esto.

## Preguntas generales
| Pregunta | Respuesta |
|---|---|
| ¿Tu app recopila o comparte alguno de los tipos de datos requeridos? | **Sí** |
| ¿Todos los datos se encriptan en tránsito? | **Sí** (sólo HTTPS; `usesCleartextTraffic=false`) |
| ¿Los usuarios pueden solicitar que se borren sus datos? | **Sí** — en la app (Configuración → Eliminar mi cuenta) y en la web: `https://djgad.github.io/kayak-seguro/delete-account.html` |
| ¿Revisión de seguridad independiente (MASA)? | No (opcional) |

## Tipos de datos

> "Compartido" = enviado a un tercero. Los proveedores que procesan por nuestra cuenta (Supabase, Open-Meteo, y Telegram como canal para entregar el aviso al contacto) **no** cuentan como compartir. Enviar la ubicación a los contactos de emergencia y a kayakistas cercanos es una acción que el usuario configura y espera; Google la permite como excepción, pero **recomendamos declararla como compartida** para evitar rechazos.

| Categoría → tipo | Recopilado | Compartido | ¿Opcional? | Finalidad | Notas |
|---|---|---|---|---|---|
| Ubicación → **Ubicación precisa** | Sí | **Sí** (contactos de emergencia; kayakistas cercanos con zarpe abierto) | No (necesaria para zarpar) | Funcionalidad de la app | Incluye ubicación durante el zarpe con pantalla apagada (servicio en primer plano). |
| Ubicación → **Ubicación aproximada** | Sí | Sí (igual que arriba) | No | Funcionalidad de la app | Android la concede junto con la precisa. |
| Información personal → **Nombre** | Sí | Sí (aparece en avisos a contactos, en el mapa de cercanos y en el chat) | No | Funcionalidad de la app, Gestión de la cuenta | |
| Información personal → **Dirección de correo electrónico** | Sí | No | No | Gestión de la cuenta | Correo de la cuenta y, opcional, de contactos de emergencia. |
| Información personal → **ID de usuario** | Sí | No | No | Gestión de la cuenta | Identificador interno de la cuenta en Supabase. |
| Información personal → **Número de teléfono** | Sí | No | No (al menos un contacto) | Funcionalidad de la app | Son los teléfonos de los **contactos de emergencia** que ingresa el usuario. |
| Mensajes → **Otros mensajes en la app** | Sí | No (los ven otros usuarios dentro de la app) | Sí | Funcionalidad de la app | Chat con kayakistas cercanos. v1.3: se borran solos a las 6 h (configurable 1–48 h), salvo los reportados. |
| Fotos y videos → **Fotos** | Sí | No (dentro de la app: la foto de perfil la ven otros usuarios; la foto del pez sólo si el usuario activa "Participar en el ranking") | Sí | Funcionalidad de la app | v1.3: foto de perfil (320 px) y foto de la medida del pez (respaldo para el ranking). Nunca se muestra el lugar de la captura. Se borran al eliminar la cuenta. |
| Audio → **Grabaciones de voz o sonido** | Sí | No | Sí | Funcionalidad de la app | Clips del walkie-talkie (máx. 2 MB). |
| Actividad en la app → **Otro contenido generado por el usuario** | Sí | No | Sí | Funcionalidad de la app | Bitácora de capturas, puntos de pesca, reportes del chat. El mapa de pique muestra sólo agregados anónimos (≥ 2 capturas por celda de ~500 m). |
| Actividad en la app → **Otras acciones** | Sí | No | No | Funcionalidad de la app | Zarpes (hora de salida, ETA, estado), "en línea" (último latido). |

**Aviso por Telegram:** cuando el contacto de emergencia abre su link y toca *Iniciar*, se guarda el identificador de chat de Telegram de **ese contacto** para enviarle la alerta. Va dentro de "Número de teléfono"/contactos de emergencia (finalidad: funcionalidad de la app).

**Compras:** ninguna por ahora. Cuando se active Google Play Billing, agregar *Información financiera → Historial de compras* (recopilado, no compartido, finalidad: funcionalidad de la app).

**No se recopila:** fotos o videos (la cámara es sólo vista previa en el teléfono), contactos de la libreta, SMS/registro de llamadas, salud y actividad física, información financiera, historial web, identificadores de dispositivo o de publicidad, diagnósticos/crash logs, archivos y documentos, calendario.

**Sensores** (acelerómetro/brújula para vuelco y realidad aumentada): procesados sólo en el teléfono → no se declaran.

## Política de privacidad
URL pública (GitHub Pages desde `/docs`): `https://djgad.github.io/kayak-seguro/privacy-policy.html`. Debe ser la misma en la ficha de Play y dentro de la app (Configuración → Política de privacidad).
