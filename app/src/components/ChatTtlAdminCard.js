// v1.3 — Administrador: cuántas horas duran los mensajes del chat antes de borrarse solos (1 a 48 h).
import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Card, Chip } from './ui';
import { colors, sizes } from '../theme';
import { api } from '../data';
import { ttlText } from '../chatLogic';

const OPTIONS = [2, 6, 12, 24, 48];

export default function ChatTtlAdminCard() {
  const [hours, setHours] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .chatTtl()
      .then(setHours)
      .catch(() => {});
  }, []);
  const pick = async (h) => {
    if (busy || h === hours) return;
    setBusy(true);
    try {
      setHours(await api.adminSetChatTtl(h));
    } catch (e) {
      Alert.alert('Duración del chat', e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Text style={styles.title}>💬 Duración de los mensajes del chat</Text>
      <Text style={styles.small}>Los mensajes y audios se borran solos pasado este tiempo (salvo los reportados). Ahora: {hours ? ttlText(hours) : '…'}.</Text>
      <View style={styles.chips}>
        {OPTIONS.map((h) => (
          <Chip key={h} label={`${h} h`} on={hours === h} onPress={() => pick(h)} />
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 16, fontWeight: '700', color: colors.navy, marginBottom: 4 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
