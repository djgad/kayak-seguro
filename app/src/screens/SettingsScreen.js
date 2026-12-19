// Configuración: a qué proyecto de Supabase se conecta la app, prueba de conexión, SMS automático y mensajes enviados.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { BigButton, Card, Header } from '../components/ui';
import { colors, sizes } from '../theme';
import { api, supabaseUrl, testConnection } from '../data';
import { OUTBOX_KIND_ES, OUTBOX_STATUS_ES } from '../supabaseLogic';
import { formatClockDay, formatPhone } from '../logic';
import ShareCatchesRow from '../components/ShareCatchesRow';
import { getContactsCache, getUser } from '../storage';
import { getSmsStatus, prepareSmsAlerts, sendTestSms, setSmsEnabled, smsErrorText } from '../smsAlert';
import ZarpeMusicRow from '../components/ZarpeMusicRow';

export default function SettingsScreen({ onBack, loggedIn, share, onShareChange }) {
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
        <Card>
          <Text style={styles.label}>Servidor (Supabase)</Text>
          <Text style={styles.value} selectable>{supabaseUrl || '— sin configurar —'}</Text>
          <Text style={styles.p}>La app guarda tus zarpes en la nube: no necesitas un PC encendido. La dirección viene incluida en la app.</Text>
          <BigButton title="Probar conexión" variant="secondary" onPress={test} loading={testing} />
          {result ? (
            <Text style={[styles.result, { color: result.reachable ? colors.green : colors.red }]}>
              {result.reachable ? `✓ Conectado (${result.ms} ms)` : `✗ Sin conexión: ${result.error}. Revisa tu señal de internet.`}
            </Text>
          ) : null}
        </Card>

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

        {loggedIn ? (
          <Card>
            <Text style={styles.label}>Avisos por WhatsApp</Text>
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

        <Card>
          <Text style={styles.label}>Sonido</Text>
          <ZarpeMusicRow />
        </Card>

        <Text style={styles.small}>Kayak Seguro {(Constants.expoConfig && Constants.expoConfig.version) || ''}</Text>
        {loadingMsgs ? <ActivityIndicator color={colors.navy} /> : null}
      </ScrollView>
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
});
