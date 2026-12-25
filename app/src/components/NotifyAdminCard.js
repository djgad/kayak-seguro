// v1.3.5 — Administrador: aviso por correo cuando un usuario se conecta (sólo nombre y hora, nunca ubicación).
// Modos: apagado, un aviso por usuario al día, o cada vez que vuelve tras 30 min. Lo envía Supabase con Resend.
import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { BigButton, Card, Chip, Field } from './ui';
import { colors, sizes } from '../theme';
import { api } from '../data';

const MODES = [
  { id: 'off', label: 'Apagado' },
  { id: 'daily', label: '1 por usuario al día' },
  { id: 'every', label: 'Cada conexión' },
];

export default function NotifyAdminCard() {
  const [cfg, setCfg] = useState(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const load = () =>
    api
      .adminNotifyGet()
      .then((c) => {
        setCfg(c);
        setEmail(c.email || '');
        setErr(null);
      })
      .catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);

  const save = async (mode) => {
    setBusy(true);
    try {
      const c = await api.adminNotifySet(email, mode || (cfg && cfg.mode) || 'daily');
      setCfg(c);
      setEmail(c.email || '');
    } catch (e) {
      Alert.alert('Aviso por correo', e.message);
    } finally {
      setBusy(false);
    }
  };

  const notConfigured = cfg && cfg.pending > 0 && !cfg.lastSentAt;
  return (
    <Card>
      <Text style={styles.title}>📧 Aviso por correo cuando alguien se conecta</Text>
      <Text style={styles.small}>Te llega el nombre y la hora (Chile), nunca la ubicación. Tus propias conexiones de administrador no avisan.</Text>
      {err ? <Text style={styles.error}>{err}</Text> : null}
      <Field label="Correo" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" placeholder="tu@correo.cl" />
      <View style={styles.chips}>
        {MODES.map((m) => (
          <Chip key={m.id} label={m.label} on={!!cfg && cfg.mode === m.id} onPress={() => save(m.id)} disabled={busy} />
        ))}
      </View>
      <BigButton title="Guardar correo" variant="secondary" onPress={() => save()} loading={busy} disabled={busy} />
      {cfg ? (
        <Text style={styles.small}>
          Enviados hoy: {cfg.sentToday} · en cola: {cfg.pending}
          {cfg.lastError ? `\nÚltimo error: ${cfg.lastError}` : ''}
        </Text>
      ) : null}
      {notConfigured ? <Text style={styles.warn}>Los avisos quedan en cola hasta que se agregue la clave de Resend en Supabase (Edge Functions → Secrets → RESEND_API_KEY).</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 16, fontWeight: '700', color: colors.navy, marginBottom: 4 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  error: { color: colors.red, fontSize: sizes.fontSmall, marginBottom: 6 },
  warn: { color: colors.orangeText, fontSize: sizes.fontSmall, lineHeight: 19, marginTop: 4 },
});
