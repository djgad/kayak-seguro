// v1.0 — Modo administrador: activar a mano la suscripción de una cuenta (modo prueba / pagos manuales),
// mientras Google Play Billing no esté activo.
import React, { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { BigButton, ButtonRow, Card, Field } from './ui';
import { colors, sizes } from '../theme';
import { api } from '../data';
import { formatClockDay } from '../logic';

export default function SubscriptionAdminCard() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const run = async (months) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.adminSetSubscription(email.trim(), months);
      const until = r && (r.until || (r.admin_set_subscription && r.admin_set_subscription.until));
      setMsg({ ok: true, text: months > 0 ? `✓ Suscripción activa hasta ${until ? formatClockDay(until) : '—'}.` : '✓ Suscripción quitada.' });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Text style={styles.title}>💳 Suscripciones (modo prueba)</Text>
      <Text style={styles.p}>Cada cuenta tiene 15 días gratis. Aquí puedes activar a mano 1 mes de suscripción a una cuenta por su correo.</Text>
      <Field label="Correo de la cuenta" value={email} onChangeText={setEmail} placeholder="pescador@correo.cl" autoCapitalize="none" keyboardType="email-address" />
      <ButtonRow>
        <BigButton title="Dar 1 mes" variant="secondary" onPress={() => run(1)} loading={busy} disabled={busy || !email.trim()} />
        <BigButton title="Quitar" variant="outline" onPress={() => run(0)} disabled={busy || !email.trim()} />
      </ButtonRow>
      {msg ? <Text style={[styles.p, { color: msg.ok ? colors.green : colors.red, fontWeight: '700' }]}>{msg.text}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: sizes.font, fontWeight: '700', color: colors.text, marginBottom: 6 },
  p: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginBottom: 6 },
});
