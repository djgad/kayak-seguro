// v0.9.4 — Contactos de emergencia: activar los avisos automáticos por Telegram (gratis).
// Cada contacto recibe un link personal; al abrirlo y tocar "Iniciar" queda vinculado y el servidor le avisa solo.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Share, StyleSheet, Text, View } from 'react-native';
import { BigButton, Card } from './ui';
import { colors, sizes } from '../theme';
import { api } from '../data';
import { inviteMessage, linkedSummary } from '../telegramLogic';
import { formatPhone } from '../logic';

export default function TelegramContacts({ contactsKey }) {
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setState(await api.telegramLinks());
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, contactsKey]);

  if (loading && !state) {
    return (
      <Card>
        <ActivityIndicator color={colors.navy} />
      </Card>
    );
  }
  // Sin bot configurado todavía: no se muestra nada al usuario
  if (!state || !state.bot || !state.contacts.length) {
    return null;
  }

  const sum = linkedSummary(state.contacts);
  const share = async (c) => {
    const message = inviteMessage({ bot: state.bot, code: c.code, contactName: c.name });
    if (!message) return;
    try {
      await Share.share({ message });
    } catch (e) {
      Alert.alert('Compartir', e.message);
    }
  };

  return (
    <Card>
      <Text style={styles.title}>📨 Avisos automáticos por Telegram (gratis)</Text>
      <Text style={styles.p}>
        Si no confirmas tu regreso o activas SOS, el servidor les envía solo un aviso con tu última ubicación, aunque tu teléfono se moje o se apague.
        Cada contacto debe abrir su link una vez y tocar "Iniciar" en Telegram.
      </Text>
      <Text style={[styles.summary, sum.allLinked ? { color: colors.green } : null]}>
        {sum.linked} de {sum.total} {sum.total === 1 ? 'contacto activado' : 'contactos activados'}
      </Text>
      {state.contacts.map((c) => (
        <View key={c.phone} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{c.name}</Text>
            <Text style={styles.small}>{formatPhone(c.phone)}</Text>
          </View>
          {c.linked ? (
            <Text style={styles.ok}>✓ Activado</Text>
          ) : (
            <BigButton compact title="Enviar link" variant="secondary" onPress={() => share(c)} style={styles.btn} />
          )}
        </View>
      ))}
      <BigButton title="Actualizar estado" variant="outline" onPress={load} loading={loading} />
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: sizes.font, fontWeight: '700', color: colors.text, marginBottom: 6 },
  p: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginBottom: 6 },
  summary: { fontSize: sizes.fontSmall, fontWeight: '700', color: colors.amberText, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.divider, paddingVertical: 8, minHeight: 56 },
  name: { fontSize: sizes.font, fontWeight: '600', color: colors.text },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft },
  ok: { fontSize: sizes.font, fontWeight: '700', color: colors.green },
  btn: { minWidth: 130 },
});
