# Correo automático de emergencia (Resend)

Cuando hay una emergencia (SOS, posible vuelco, no confirmó su regreso o no llegó a tierra), Supabase envía un
**correo a cada contacto de emergencia que tenga correo**. El correo lleva:

- el mismo texto del WhatsApp (nombre, horas, motivo),
- la última posición en **UTM (WGS84)** y en **lat/lon**, con link a **Google Maps**,
- el link al **informe del zarpe** y a la **ruta GPX**, y la ruta GPX **adjunta** (si hay puntos GPS),
- la hora de la alerta y el número de la Armada (137).

También avisa por correo cuando la persona marca "Estoy a salvo" (falsa alarma) o "Llegué a tierra".

El correo de cada contacto se escribe en la app: **Contactos de emergencia → Editar → "Correo (opcional)"**.
Mientras no se active el envío, los correos quedan **simulados** (se guardan en la tabla `email_outbox`, no se envía nada).

## Lo que tienes que hacer tú (una sola vez)

1. **Crear una cuenta gratuita en Resend**: https://resend.com (botón *Sign up*). El plan gratis alcanza de sobra
   para avisos de emergencia (revisa los límites actuales en https://resend.com/pricing).
2. **Crear una clave (API key)**: en Resend → *API Keys* → *Create API Key*, permiso **Sending access**.
   Cópiala (empieza con `re_`); se muestra una sola vez.
3. **Verificar un dominio (muy recomendado)**: Resend → *Domains* → *Add Domain*, y agregar en tu proveedor de DNS
   los registros que Resend muestra (SPF/DKIM). Conviene usar un subdominio, por ejemplo `alertas.tudominio.cl`.
   - **Sin dominio verificado** sólo se puede enviar desde `onboarding@resend.dev` y **sólo al correo con el que
     creaste la cuenta de Resend** (sirve para probar, no para avisar a otras personas).
   - Con el dominio verificado, el remitente puede ser, por ejemplo, `Kayak Seguro <alertas@alertas.tudominio.cl>`.

## Los 2 secretos de la Edge Function

En Supabase → *Edge Functions* → *Secrets* (o `supabase secrets set ...`):

| Secreto | Valor |
|---|---|
| `RESEND_API_KEY` | la clave `re_...` del paso 2 |
| `EMAIL_FROM` | el remitente, ej. `Kayak Seguro <alertas@alertas.tudominio.cl>`. Si no se pone: `Kayak Seguro <onboarding@resend.dev>` (sólo pruebas) |

Opcional: `EMAIL_REPLY_TO` (a qué correo llegan las respuestas).

Sin `RESEND_API_KEY` la función no hace nada y responde `{"configured": false}`.

## Instalación técnica (la hace Claude con el conector de Supabase)

1. Aplicar `migrations/0006_email_alerts.sql` (después de 0001…0005). Agrega `contacts.email`, la tabla `email_outbox`,
   `settings.email_mode` y el trabajo de pg_cron `kayak-send-email` (cada 30 s).
2. Publicar la función `send-email` **sin verificación de JWT** (`verify_jwt = false`, ya está en `config.toml`).
3. Si todavía no existen (son los mismos que usa WhatsApp): el secreto `KAYAK_CRON_SECRET` en las Edge Functions y en Vault
   `kayak_functions_url` (`https://<ref>.supabase.co/functions/v1`) y `kayak_cron_secret` (el mismo valor):
   ```sql
   select vault.create_secret('https://<ref>.supabase.co/functions/v1', 'kayak_functions_url');
   select vault.create_secret('<secreto-largo-al-azar>', 'kayak_cron_secret');
   ```
4. Con los secretos de Resend ya cargados, activar el envío:
   ```sql
   update public.settings set email_mode = 'resend';
   ```
   Desde ese momento los correos **nuevos** quedan `pending` y `send-email` los envía cada 30 s
   (máximo 3 intentos; un correo inválido se marca `failed` de inmediato). Para apagarlo: `email_mode = 'off'`.

## Revisar qué pasó

```sql
select created_at, kind, reason, to_name, to_email, status, attempts, error
from public.email_outbox order by id desc limit 20;
```
`simulated` = no se envió (modo `off`) · `pending` = por enviar · `sent` = Resend lo aceptó · `failed` = falló (ver `error`).
