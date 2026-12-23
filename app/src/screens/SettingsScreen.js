// Configuración: a qué proyecto de Supabase se conecta la app, prueba de conexión, SMS automático y mensajes enviados.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Appearance, BackHandler, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { reloadAppAsync } from 'expo';
import { BigButton, Card, Header } from '../components/ui';
import { colors, sizes, themeInfo } from '../theme';
import { THEME_LABELS, THEME_PREFS, resolveScheme } from '../themeLogic';
import { api, supabaseUrl, testConnection } from '../data';
import { settingsCards } from '../adminLogic';
import { OUTBOX_KIND_ES, OUTBOX_STATUS_ES } from '../supabaseLogic';
import { formatClockDay, formatPhone } from '../logic';
import ShareCatchesRow from '../components/ShareCatchesRow';
import { getContactsCache, getThemePref, getUser, setThemePref } from '../storage';
import { getSmsStatus, prepareSmsAlerts, sendTestSms, setSmsEnabled, smsErrorText } from '../smsAlert';
import ZarpeMusicRow from '../components/ZarpeMusicRow';
import UpdateCard from '../components/UpdateCard';
import ChangePasswordModal from '../components/ChangePasswordModal';
import ProfileCard from '../components/ProfileCard';
import { LANG_OPTIONS, getLang, setLang } from '../i18n';

const PRIVACY_URL = 'https://djgad.github.io/kayak-seguro/privacy-policy.html';

// v0.8 — Modo nocturno: Automático (como el teléfono) / Claro / Oscuro. Se aplica al volver a abrir la app.
const THEME_ICONS = { auto: '📱', light: '☀️', dark: '🌙' };

function restartApp() {
  reloadAppAsync('Modo nocturno').catch(() => BackHandler.exitApp());
}

function ThemeRow() {
  const [pref, setPref] = useState(themeInfo.pref);
  useEffect(() => {
    getThemePref().then(setPref).catch(() => {});
  }, []);
  const choose = async (p) => {
    if (p === pref) return;
    setPref(p);
    await setThemePref(p).catch(() => {});
    let system = null;
    try {
      system = Appearance.getColorScheme();
    } catch {}
    if (resolveScheme(p, system) === themeInfo.scheme) return;
    Alert.alert('Modo nocturno', 'Se aplica al volver a abrir la app. Si tienes un zarpe activo, se mantiene.', [
      { text: 'Más tarde', style: 'cancel' },
      { text: 'Reiniciar ahora', onPress: restartApp },
    ]);
  };
  return (
    <View style={styles.themeRow} accessibilityRole="radiogroup">
      {THEME_PREFS.map((p) => {
        const on = pref === p;
        return (
          <Pressable
            key={p}
            onPress={() => choose(p)}
            style={({ pressed }) => [styles.themeChip, on && styles.themeChipOn, pressed && !on && styles.themeChipPressed]}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`Modo ${THEME_LABELS[p]}`}
          >
            <Text style={styles.themeIcon}>{THEME_ICONS[p]}</Text>
            <Text style={[styles.themeText, on && styles.themeTextOn]} numberOfLines={1}>
              {THEME_LABELS[p]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// v1.1 — Idioma: español (por defecto) o inglés. Se aplica al instante (la app se vuelve a dibujar).
// Los avisos que reciben tus contactos de emergencia siguen en español.
function LanguageRow() {
  const [lang, setL] = useState(getLang());
  const choose = (l) => {
    if (l === lang) return;
    setL(l);
    setLang(l).catch(() => {});
  };
  return (
    <View style={styles.themeRow} accessibilityRole="radiogroup">
      {LANG_OPTIONS.map((o) => {
        const on = lang === o.id;
        return (
          <Pressable
            key={o.id}
            onPress={() => choose(o.id)}
            style={({ pressed }) => [styles.themeChip, on && styles.themeChipOn, pressed && !on && styles.themeChipPressed]}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
          >
            <Text style={styles.themeIcon}>{o.id === 'es' ? '🇨🇱' : '🇬🇧'}</Text>
            <Text style={[styles.themeText, on && styles.themeTextOn]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function SettingsScreen({ onBack, loggedIn, share, onShareChange, onAccountDeleted, isAdmin = false }) {
  // v0.9.3: lo técnico (servidor, registro de WhatsApp) sólo para quien entró como administrador
  const cards = new Set(settingsCards({ isAdmin, loggedIn }));
  // v0.7 (Play Store): eliminar la cuenta desde la app
  const [deleting, setDeleting] = useState(false);
  const [pwOpen, setPwOpen] = useState(false); // v1.1
  const [me, setMe] = useState(null); // v1.3: para la tarjeta Mi perfil
  useEffect(() => {
    getUser()
      .then(setMe)
      .catch(() => {});
  }, []);
  const confirmDelete = () =>
    Alert.alert(
      'Eliminar mi cuenta',
      'Se borrarán tu cuenta, tus zarpes, rutas, capturas, puntos, contactos y mensajes. No se puede deshacer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Eliminar',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await api.deleteMyAccount();
              Alert.alert('Cuenta eliminada', 'Tu cuenta y tus datos fueron borrados.');
              if (onAccountDeleted) await onAccountDeleted();
            } catch (e) {
              const busy = e && e.status === 409;
              Alert.alert('No se pudo eliminar', busy ? 'Primero cierra tu zarpe activo ("Llegué a tierra").' : (e && e.message) || 'Intenta de nuevo con conexión a internet.');
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  const [result, setResult] = useState(null);
  const [testing, setTesting] = useState(false);
  const [settings, setSettings] = useState(null);
  const [messages, setMessages] = useState(null);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [msgError, setMsgError] = useState(null);
  const [open, setOpen] = useState({});
  // v0.7: SMS automático
  const [sms, setSms] = useState(null); // { enabled, available, supported, permission }
  const [smsContacts, setSmsContacts] = useState(null); // lista para "Probar SMS" (null = cerrada)
  const [smsBusy, setSmsBusy] = useState(false);
  const [smsResult, setSmsResult] = useState(null); // { ok, text }

  useEffect(() => {
    if (loggedIn) api.settings().then(setSettings).catch(() => {});
  }, [loggedIn]);

  useEffect(() => {
    getSmsStatus().then(setSms).catch(() => {});
  }, []);

  const toggleSms = async (on) => {
    setSms((s) => ({ ...(s || {}), enabled: on }));
    setSms(await setSmsEnabled(on).catch(() => getSmsStatus()));
  };

  const askSmsPermission = async () => setSms(await prepareSmsAlerts());

  const openSmsTest = async () => {
    setSmsResult(null);
    let list = await getContactsCache().catch(() => []);
    if ((!list || !list.length) && loggedIn) {
      try {
        list = (await api.me()).contacts || [];
      } catch (e) {
        list = [];
      }
    }
    setSmsContacts(list || []);
  };

  const confirmSmsTest = (c) => {
    Alert.alert('Probar SMS', `¿Enviar un SMS de prueba a ${c.name} (${formatPhone(c.phone)})? Se usa el saldo o plan de SMS de tu teléfono.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Enviar',
        onPress: async () => {
          setSmsBusy(true);
          setSmsResult(null);
          const me = await getUser().catch(() => null);
          const r = await sendTestSms({ contact: c, name: (me && me.name) || undefined }).catch((e) => ({ ok: false, error: e.message }));
          setSmsBusy(false);
          setSms(await getSmsStatus().catch(() => sms));
          setSmsResult(
            r.ok
              ? { ok: true, text: r.confirmed ? `✓ SMS de prueba enviado a ${c.name}.` : `✓ SMS entregado a Android para enviar a ${c.name} (sin confirmación de la red todavía).` }
              : { ok: false, text: smsErrorText(r.error) },
          );
          setSmsContacts(null);
        },
      },
    ]);
  };

  const test = async () => {
    setTesting(true);
    setResult(null);
    setResult(await testConnection());
    setTesting(false);
  };

  const loadMessages = useCallback(async () => {
    setLoadingMsgs(true);
    setMsgError(null);
    try {
      const r = await api.outbox(30);
      setMessages(r.messages);
    } catch (e) {
      setMsgError(e.message);
    } finally {
      setLoadingMsgs(false);
    }
  }, []);

  const simulated = !settings || settings.whatsapp_mode !== 'cloud';

  return (
    <View style={styles.root}>
      <Header title="Configuración" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body}>
        {cards.has('server') ? (
        <Card>
          <Text style={styles.label}>Servidor (Supabase) · sólo administrador</Text>
          <Text style={styles.value} selectable>{supabaseUrl || '— sin configurar —'}</Text>
          <Text style={styles.p}>La app guarda tus zarpes en la nube: no necesitas un PC encendido. La dirección viene incluida en la app.</Text>
          <BigButton title="Probar conexión" variant="secondary" onPress={test} loading={testing} />
          {result ? (
            <Text style={[styles.result, { color: result.reachable ? colors.green : colors.red }]}>
              {result.reachable ? `✓ Conectado (${result.ms} ms)` : `✗ Sin conexión: ${result.error}. Revisa tu señal de internet.`}
            </Text>
          ) : null}
        </Card>
        ) : null}

        {loggedIn ? (
          <Card>
            <Text style={styles.label}>Privacidad · mapa de pique</Text>
            <ShareCatchesRow share={share} onChange={onShareChange} />
            <Text style={styles.p}>
              Tu bitácora sigue siendo privada. Si está activado, cada captura suma +1 al conteo anónimo de su zona de ~500 m (especie y hora),
              sin tu nombre ni el punto exacto; las zonas se muestran sólo con 2 o más capturas. Puedes apagarlo cuando quieras.
            </Text>
          </Card>
        ) : null}

        <Card>
          <Text style={styles.label}>SMS automático de emergencia</Text>
          <View style={styles.switchRow}>
            <Text style={styles.switchText}>Enviar SMS automático a mis contactos</Text>
            <Switch
              value={!sms || sms.enabled !== false}
              onValueChange={toggleSms}
              disabled={!sms || !sms.available}
              trackColor={{ true: colors.green, false: colors.border }}
              thumbColor={colors.white}
              accessibilityLabel="Enviar SMS automático a mis contactos"
            />
          </View>
          <Text style={styles.p}>
            {!sms
              ? ' '
              : !sms.available
                ? 'Disponible en la app instalada (APK) en Android.'
                : !sms.supported
                  ? 'Este equipo no puede enviar SMS (no tiene SIM o telefonía).'
                  : !sms.enabled
                    ? 'Apagado: si hay una emergencia no se envía SMS (siguen el WhatsApp y el correo).'
                    : !sms.permission
                      ? 'Falta el permiso para enviar SMS: sin él no se envía nada.'
                      : 'Si activas SOS, hay posible vuelco o no confirmas tu regreso, tu teléfono envía solo un SMS a cada contacto con tu posición UTM, lat/lon, link de Google Maps y la hora. Usa tu saldo o plan de SMS.'}
          </Text>
          {sms && sms.available && sms.supported && sms.enabled && !sms.permission ? (
            <BigButton title="Dar permiso de SMS" variant="secondary" onPress={askSmsPermission} />
          ) : null}
          {sms && sms.available && sms.supported ? (
            <BigButton title="Probar SMS" variant="outline" onPress={openSmsTest} loading={smsBusy} disabled={smsBusy} />
          ) : null}
          {smsContacts && !smsContacts.length ? <Text style={styles.p}>Primero agrega un contacto de emergencia.</Text> : null}
          {smsContacts && smsContacts.length ? <Text style={styles.p}>¿A quién le envías el SMS de prueba?</Text> : null}
          {(smsContacts || []).map((c, i) => (
            <BigButton key={`${c.phone}-${i}`} title={`${c.name} · ${formatPhone(c.phone)}`} variant="secondary" onPress={() => confirmSmsTest(c)} disabled={smsBusy} />
          ))}
          {smsContacts && smsContacts.length ? <BigButton title="Cancelar" variant="outline" onPress={() => setSmsContacts(null)} /> : null}
          {smsResult ? <Text style={[styles.result, { color: smsResult.ok ? colors.green : colors.red }]}>{smsResult.text}</Text> : null}
        </Card>

        {cards.has('outbox') ? (
          <Card>
            <Text style={styles.label}>Avisos por WhatsApp · sólo administrador</Text>
            <Text style={styles.p}>
              {simulated
                ? 'Modo de prueba: los WhatsApp a tus contactos NO se envían de verdad; quedan registrados abajo. Usa también "Avisar por WhatsApp" en el zarpe como respaldo manual.'
                : 'Modo real: los avisos se envían por WhatsApp Business a tus contactos de emergencia.'}
            </Text>
            <BigButton title="Ver mensajes de mis zarpes" variant="outline" onPress={loadMessages} loading={loadingMsgs} />
            {msgError ? <Text style={[styles.p, { color: colors.red }]}>{msgError}</Text> : null}
            {messages && !messages.length ? <Text style={styles.p}>Todavía no se ha generado ningún mensaje.</Text> : null}
            {(messages || []).map((m) => (
              <Pressable key={m.id} onPress={() => setOpen((o) => ({ ...o, [m.id]: !o[m.id] }))} style={styles.msg} accessibilityRole="button">
                <Text style={styles.msgHead}>
                  {OUTBOX_KIND_ES[m.kind] || m.kind} → {m.to_name} ({formatPhone(m.to_phone)})
                </Text>
                <Text style={styles.msgMeta}>
                  {formatClockDay(m.created_at)} · {OUTBOX_STATUS_ES[m.status] || m.status}
                  {m.error ? ` · ${m.error}` : ''}
                </Text>
                <Text style={styles.msgBody} numberOfLines={open[m.id] ? undefined : 3}>
                  {m.body}
                </Text>
              </Pressable>
            ))}
          </Card>
        ) : null}

        {loggedIn ? <ProfileCard name={me && me.name} /> : null}

        <Card>
          <Text style={styles.label}>Idioma · Language</Text>
          <LanguageRow />
          <Text style={styles.p}>Los avisos de emergencia a tus contactos se envían en español.</Text>
        </Card>

        <Card>
          <Text style={styles.label}>Modo nocturno</Text>
          <ThemeRow />
          <Text style={styles.p}>Automático usa el modo claro u oscuro de tu teléfono. El modo oscuro cansa menos la vista de noche.</Text>
        </Card>

        <Card>
          <Text style={styles.label}>Sonido</Text>
          <ZarpeMusicRow />
        </Card>

        <UpdateCard />

        <Card>
          <Text style={styles.label}>Privacidad y cuenta</Text>
          <BigButton variant="outline" title="Política de privacidad" onPress={() => Linking.openURL(PRIVACY_URL).catch(() => {})} />
          {loggedIn ? <BigButton variant="outline" title="Cambiar mi contraseña" onPress={() => setPwOpen(true)} /> : null}
          {loggedIn ? (
            <BigButton
              variant="danger"
              title="Eliminar mi cuenta"
              subtitle="Borra tu cuenta y todos tus datos"
              loading={deleting}
              onPress={confirmDelete}
            />
          ) : null}
        </Card>

        <Text style={styles.small}>Kayak Seguro {(Constants.expoConfig && Constants.expoConfig.version) || ''}</Text>
        {loadingMsgs ? <ActivityIndicator color={colors.navy} /> : null}
      </ScrollView>
      <ChangePasswordModal
        visible={pwOpen}
        onCancel={() => setPwOpen(false)}
        onDone={() => {
          setPwOpen(false);
          Alert.alert('Contraseña cambiada', 'La próxima vez entra con tu contraseña nueva.');
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40 },
  label: { fontSize: 13, fontWeight: '600', color: colors.textSoft, textTransform: 'uppercase', marginBottom: 6 },
  value: { fontSize: sizes.font, fontWeight: '600', color: colors.navy, marginBottom: 6 },
  p: { fontSize: sizes.font, color: colors.textSoft, lineHeight: 22, marginBottom: 6 },
  result: { fontSize: sizes.font, fontWeight: '700', marginTop: 6 },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, marginBottom: 4 },
  switchText: { flex: 1, fontSize: sizes.font, fontWeight: '600', color: colors.navy, marginRight: 10 },
  msg: { borderTopWidth: 1, borderTopColor: colors.divider, paddingVertical: 10, minHeight: 48 },
  msgHead: { fontSize: sizes.fontSmall, fontWeight: '700', color: colors.navy },
  msgMeta: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 2 },
  msgBody: { fontSize: sizes.fontSmall, color: colors.text, marginTop: 4, lineHeight: 18 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, textAlign: 'center', marginTop: 12 },
  themeRow: { flexDirection: 'row', gap: sizes.gap, marginBottom: 8 },
  themeChip: {
    flex: 1,
    minHeight: sizes.chip,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 6,
  },
  themeChipOn: { borderColor: colors.orange, backgroundColor: colors.pressedSoft },
  themeChipPressed: { backgroundColor: colors.pressedSoft },
  themeIcon: { fontSize: 16 },
  themeText: { fontSize: 15, fontWeight: '600', color: colors.text },
  themeTextOn: { fontWeight: '700' },
});
