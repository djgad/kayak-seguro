// v1.1 — Modo administrador: ayudar a un usuario que no puede entrar a su cuenta.
//   · "Enviar link": le llega un correo de Supabase para que él mismo elija una contraseña nueva (lo recomendado).
//   · "Poner clave temporal": tú escribes una clave provisoria, se la dices por otro medio y la app le pide
//     cambiarla apenas entra. La clave no se guarda en ninguna parte ni se vuelve a mostrar.
// Siempre se busca primero la cuenta para confirmar a quién se le cambia.
import React, { useState } from 'react';
import { Alert, StyleSheet, Text } from 'react-native';
import { BigButton, ButtonRow, Card, Field } from './ui';
import { colors, sizes } from '../theme';
import { api } from '../data';
import { passwordProblem, validEmail } from '../passwordLogic';

export default function PasswordAdminCard() {
  const [email, setEmail] = useState('');
  const [found, setFound] = useState(null); // { name, email }
  const [temp, setTemp] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const changeEmail = (v) => {
    setEmail(v);
    setFound(null);
    setMsg(null);
  };

  const lookup = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.adminPassword('lookup', email.trim());
      setFound({ name: r.name || '', email: r.email || email.trim() });
    } catch (e) {
      setFound(null);
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const run = async (action) => {
    setBusy(true);
    setMsg(null);
    try {
      await api.adminPassword(action, found.email, action === 'temp_password' ? temp : undefined);
      setTemp('');
      setMsg({
        ok: true,
        text:
          action === 'reset_link'
            ? `✓ Se envió el correo para elegir contraseña a ${found.email}.`
            : `✓ Clave temporal puesta a ${found.email}. Al entrar se le pedirá elegir una nueva.`,
      });
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = () =>
    Alert.alert('Enviar link de contraseña', `Se enviará un correo a ${found.email} para que elija una contraseña nueva.`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Enviar', onPress: () => run('reset_link') },
    ]);

  const confirmTemp = () => {
    const p = passwordProblem(temp);
    if (p) {
      setMsg({ ok: false, text: p });
      return;
    }
    Alert.alert('Poner clave temporal', `La contraseña actual de ${found.email} dejará de servir. Dile la clave temporal por otro medio (en persona o por teléfono).`, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Poner clave', style: 'destructive', onPress: () => run('temp_password') },
    ]);
  };

  return (
    <Card>
      <Text style={styles.title}>🔑 Contraseñas de usuarios</Text>
      <Text style={styles.p}>Si alguien no puede entrar, búscalo por su correo. Lo mejor es enviarle un link para que elija él mismo su contraseña nueva.</Text>
      <Field label="Correo de la cuenta" value={email} onChangeText={changeEmail} placeholder="pescador@correo.cl" autoCapitalize="none" keyboardType="email-address" />
      {!found ? (
        <BigButton title="Buscar cuenta" variant="secondary" onPress={lookup} loading={busy} disabled={busy || !validEmail(email)} />
      ) : (
        <>
          <Text style={styles.found}>Cuenta: {found.name ? `${found.name} · ` : ''}{found.email}</Text>
          <BigButton title="Enviar link para elegir contraseña" variant="secondary" onPress={confirmReset} loading={busy} disabled={busy} />
          <Field
            label="Clave temporal (opcional)"
            hint="Mínimo 8 caracteres. No se guarda: anótala y díselo tú. Al entrar, la app le pedirá cambiarla."
            value={temp}
            onChangeText={setTemp}
            placeholder="Ej. Kayak2026x"
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
          <ButtonRow>
            <BigButton title="Poner clave temporal" variant="outline" onPress={confirmTemp} disabled={busy || !temp} />
          </ButtonRow>
        </>
      )}
      {msg ? <Text style={[styles.p, { color: msg.ok ? colors.green : colors.red, fontWeight: '700' }]}>{msg.text}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: sizes.font, fontWeight: '700', color: colors.text, marginBottom: 6 },
  p: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginBottom: 6 },
  found: { fontSize: sizes.font, fontWeight: '700', color: colors.navy, marginBottom: 8 },
});
