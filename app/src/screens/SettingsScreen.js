// Configuración: a qué proyecto de Supabase se conecta la app, prueba de conexión y mensajes enviados.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { BigButton, Card, Header } from '../components/ui';
import { colors, sizes } from '../theme';
import { api, supabaseUrl, testConnection } from '../data';
import { OUTBOX_KIND_ES, OUTBOX_STATUS_ES } from '../supabaseLogic';
import { formatClockDay, formatPhone } from '../logic';

export default function SettingsScreen({ onBack, loggedIn }) {
  const [result, setResult] = useState(null);
  const [testing, setTesting] = useState(false);
  const [settings, setSettings] = useState(null);
  const [messages, setMessages] = useState(null);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [msgError, setMsgError] = useState(null);
  const [open, setOpen] = useState({});

  useEffect(() => {
    if (loggedIn) api.settings().then(setSettings).catch(() => {});
  }, [loggedIn]);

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

        <Text style={styles.small}>Kayak Seguro {(Constants.expoConfig && Constants.expoConfig.version) || ''}</Text>
        {loadingMsgs ? <ActivityIndicator color={colors.navy} /> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40 },
  label: { fontSize: sizes.fontSmall, fontWeight: '800', color: colors.textSoft, textTransform: 'uppercase', marginBottom: 6 },
  value: { fontSize: sizes.font, fontWeight: '800', color: colors.navy, marginBottom: 6 },
  p: { fontSize: sizes.font, color: colors.textSoft, lineHeight: 25, marginBottom: 6 },
  result: { fontSize: sizes.font, fontWeight: '900', marginTop: 6 },
  msg: { borderTopWidth: 1, borderTopColor: '#DCE5EF', paddingVertical: 10 },
  msgHead: { fontSize: sizes.fontSmall, fontWeight: '900', color: colors.navy },
  msgMeta: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 2 },
  msgBody: { fontSize: sizes.fontSmall, color: colors.text, marginTop: 4, lineHeight: 20 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, textAlign: 'center', marginTop: 12 },
});
