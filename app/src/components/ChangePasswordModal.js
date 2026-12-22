// v1.1 — Cambiar la contraseña propia. Obligatorio (sin "Cancelar") cuando el administrador puso una clave
// temporal; también se abre desde Configuración → "Cambiar mi contraseña". La contraseña va directo a Supabase.
import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton, Field } from './ui';
import { colors, sizes } from '../theme';
import { auth } from '../data';
import { passwordProblem } from '../passwordLogic';
const ORIENTATIONS = ['portrait', 'landscape'];

export default function ChangePasswordModal({ visible, required = false, onDone, onCancel }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  const save = async () => {
    const p = passwordProblem(a, b);
    if (p) {
      setErr(p);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await auth.changePassword(a);
      setA('');
      setB('');
      onDone && onDone();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={!!visible} animationType="slide" onRequestClose={() => (!required && onCancel ? onCancel() : null)} supportedOrientations={ORIENTATIONS}>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.icon}>🔑</Text>
          <Text style={styles.title}>{required ? 'Elige tu contraseña nueva' : 'Cambiar mi contraseña'}</Text>
          <Text style={styles.p}>
            {required
              ? 'Entraste con una clave temporal que te dio el administrador. Elige ahora una contraseña tuya para seguir.'
              : 'Escribe tu contraseña nueva dos veces.'}
          </Text>
          <Field label="Contraseña nueva" hint="Mínimo 8 caracteres." value={a} onChangeText={setA} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="password-new" />
          <Field label="Repítela" value={b} onChangeText={setB} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="password-new" />
          {err ? <Text style={styles.err}>{err}</Text> : null}
          <View style={{ height: 8 }} />
          <BigButton title="Guardar contraseña" onPress={save} loading={busy} disabled={busy || !a || !b} />
          {!required ? <BigButton title="Cancelar" variant="outline" onPress={onCancel} disabled={busy} /> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingTop: 48, paddingBottom: 40 },
  icon: { fontSize: 46, textAlign: 'center' },
  title: { fontSize: 22, fontWeight: '700', color: colors.navy, textAlign: 'center', marginVertical: 8 },
  p: { fontSize: sizes.font, color: colors.textSoft, lineHeight: 22, marginBottom: 12, textAlign: 'center' },
  err: { fontSize: sizes.font, color: colors.red, fontWeight: '700', marginTop: 4 },
});
