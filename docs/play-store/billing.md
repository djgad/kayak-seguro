# Suscripción Kayak Seguro Plus con Google Play Billing

Modelo confirmado por Diego (21 dic 2026): **15 días gratis**, luego **5.000 CLP al mes**. Al vencer se bloquean los
extras (mapa, chat, bitácora, mapa de pique, puntos, mareas, juego); **el zarpe y las alertas de emergencia siguen
gratis siempre**.

## Estado (22 dic 2026)
- Versión APK de GitHub: prueba de 15 días y bloqueo de extras funcionando en **modo prueba** (el administrador da
  meses a mano desde Modo administrador).
- Versión de Google Play (`KS_DIST=play`, `extra.billing = false`): **todo gratis**, sin pantalla de suscripción ni
  bloqueos. Motivo: en Play las funciones digitales sólo se pueden cobrar con Google Play Billing, y ofrecer
  "escríbenos y te activamos" sería dirigir a un pago fuera de Play (motivo de rechazo).
- Siguiente paso técnico (versión posterior, cuando la app ya esté en prueba interna de Play): integrar la compra en
  la app y verificarla en Supabase con la API de Google Play; entonces se cambia `billing: true` en `app.config.js`.

## Configuración en Play Console (la hace Diego cuando la app ya exista en Play Console)
Requisito previo: **perfil de pagos** (cuenta de comerciante) en Play Console → Configuración → Perfil de pagos.

Monetización → Productos → **Suscripciones** → Crear suscripción:

| Campo | Valor |
|---|---|
| ID del producto | `kayak_plus` (no se puede cambiar después) |
| Nombre | Kayak Seguro Plus |
| Beneficios (hasta 4) | Mapa y rutas · Chat y walkie-talkie · Bitácora y mapa de pique · Mareas y medallas |

Plan básico → Agregar plan básico:

| Campo | Valor |
|---|---|
| ID del plan básico | `mensual` |
| Tipo | Renovación automática |
| Período de facturación | 1 mes |
| Período de gracia | 7 días (predeterminado) |
| Retención de cuenta | Activada (predeterminado) |
| Cambio de precio | Precio en Chile: **CLP 5.000** (incluye IVA; Google lo muestra así). Para otros países usar "Establecer precios" → conversión automática o desactivar países. |
| Disponibilidad | Chile (y los países que se quieran) |

**Prueba gratis (recomendación):** los 15 días gratis ya los da la app desde el servidor a cada cuenta nueva, sin
pedir tarjeta. Por eso recomiendo **no** crear además una oferta de prueba gratis en Play (sumaría 30 días y Google
pide la tarjeta al empezar). Si prefieres que la prueba la maneje Google, crea una oferta:

| Campo | Valor |
|---|---|
| ID de la oferta | `prueba-15-dias` |
| Elegibilidad | Adquisición de clientes nuevos — nunca tuvo esta suscripción |
| Fase | Prueba gratis, 15 días |

y en ese caso se apaga la prueba del servidor para usuarios de Play.

Después: **Activar** el plan básico. Para probar compras sin cobro, en Configuración → Pruebas de licencia agregar
los correos de prueba.

## Lo que falta en el código (próxima versión)
1. Librería de compras (p. ej. `expo-iap` / `react-native-iap`) en la variante `play`: pantalla de suscripción con
   el precio que entrega Google y botón Suscribirme.
2. Edge Function `play-verify`: recibe el `purchaseToken`, lo valida con la *Google Play Developer API*
   (cuenta de servicio de Google Cloud vinculada en Play Console → Configuración → Acceso a la API) y guarda la fecha de
   vencimiento en `subscriptions` (la misma tabla que usa `kayak_access()`).
3. Notificaciones en tiempo real (RTDN, Pub/Sub) para renovaciones y cancelaciones.
4. Cambiar `billing: true` y actualizar Seguridad de los datos (Historial de compras) y la clasificación de contenido
   (Compras digitales: Sí).
