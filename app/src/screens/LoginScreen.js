// Ingreso / registro con correo y contraseña (Supabase Auth) y "Continuar con Google" (si está configurado).
import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import * as Crypto from 'expo-crypto';
import { BigButton, Field } from '../components/ui';
import { colors, sizes } from '../theme';
import { auth } from '../data';

WebBrowser.maybeCompleteAuthSession();

const extra = (Constants.expoConfig && Constants.expoConfig.extra) || {};
const googleAndroidClientId = extra.googleAndroidClientId || '';
const googleWebClientId = extra.googleWebClientId || '';
const googleConfigured = Platform.OS === 'android' ? !!googleAndroidClientId : !!googleWebClientId;

// Supabase exige que el nonce del id_token de Google sea el SHA-256 del nonce que se le entrega a Supabase.
function GoogleButtonActive({ onToken, disabled }) {
  const [nonce, setNonce] = useState(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      const raw = Crypto.randomUUID();
      const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);
      if (alive) setNonce({ raw, hashed });
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  if (!nonce) return <BigButton title="Continuar con Google" variant="outline" disabled />;
  return <GoogleButtonInner nonce={nonce} onToken={onToken} disabled={disabled} />;
}

function GoogleButtonInner({ nonce, onToken, disabled }) {
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    androidClientId: googleAndroidClientId || undefined,
    webClientId: googleWebClientId || undefined,
    selectAccount: true,
    extraParams: { nonce: nonce.hashed },
  });
  useEffect(() => {
    if (!response) return;
    if (response.type === 'success') {
      const idToken = (response.params && response.params.id_token) || (response.authentication && response.authentication.idToken);
      if (idToken) onToken(idToken, nonce.raw);
      else Alert.alert('Google', 'Google no entregó un id_token. Revisa la configuración del cliente OAuth.');
    } else if (response.type === 'error') {
      Alert.alert('Google', 'No se pudo ingresar con Google. Intenta de nuevo.');
    }
  }, [response, onToken, nonce]);
  return <BigButton title="Continuar con Google" variant="outline" disabled={!request || disabled} onPress={() => promptAsync()} />;
}

function GoogleButtonPlaceholder() {
  return (
    <BigButton
      title="Continuar con Google"
      variant="outline"
      onPress={() =>
        Alert.alert(
          'Ingreso con Google no activado',
          'Para usar "Continuar con Google" hay que crear un cliente OAuth en Google Cloud (Android y Web), poner sus IDs en app.json (extra.googleAndroidClientId y extra.googleWebClientId), activar el proveedor Google en Supabase (Authentication → Sign In / Providers) con esos IDs y usar el APK (no funciona en Expo Go). Mientras tanto usa correo y contraseña.',
        )
      }
    />
  );
}

export default function LoginScreen({ onLoggedIn, onOpenSettings }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [asAdmin, setAsAdmin] = useState(false); // v0.6: ingreso al modo administrador

  const submit = async () => {
    const e = email.trim().toLowerCase();
    if (!e || !password || (mode === 'register' && !name.trim())) {
      Alert.alert('Faltan datos', mode === 'register' ? 'Completa nombre, correo y contraseña.' : 'Completa correo y contraseña.');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      Alert.alert('Contraseña', 'Usa al menos 6 caracteres.');
      return;
    }
    setBusy(true);
    try {
      const r = mode === 'register' ? await auth.signUp(name.trim(), e, password) : await auth.signIn(e, password);
      if (r.needsConfirmation) {
        setMode('login');
        Alert.alert('Confirma tu correo', `Te enviamos un correo a ${e}. Abre el link para confirmar tu cuenta y luego vuelve aquí e ingresa con tu contraseña.`);
        return;
      }
      await onLoggedIn(r.token, r.user, { asAdmin: asAdmin && mode === 'login' });
    } catch (err) {
      Alert.alert(mode === 'register' ? 'No se pudo crear la cuenta' : 'No se pudo ingresar', err.message);
    } finally {
      setBusy(false);
    }
  };

  const onGoogleToken = async (idToken, rawNonce) => {
    setBusy(true);
    try {
      const r = await auth.signInWithGoogle(idToken, rawNonce);
      await onLoggedIn(r.token, r.user);
    } catch (err) {
      Alert.alert('Google', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <Text style={styles.logo}>🛶</Text>
          <Text style={styles.title}>Kayak Seguro</Text>
          <Text style={styles.subtitle}>Marca tu zarpe, comparte tu posición y vuelve a tierra tranquilo.</Text>
        </View>

        {asAdmin ? (
          <View style={styles.adminBox}>
            <Text style={styles.adminTitle}>🛡️ Ingreso de administrador</Text>
            <Text style={styles.adminText}>Usa la cuenta de administrador. Verás los zarpes activos y los usuarios conectados en tiempo real.</Text>
          </View>
        ) : null}
        <View style={[styles.tabs, asAdmin && { display: 'none' }]}>
          {['login', 'register'].map((m) => (
            <Pressable key={m} onPress={() => setMode(m)} style={[styles.tab, mode === m && styles.tabOn]} accessibilityRole="button">
              <Text style={[styles.tabText, mode === m && styles.tabTextOn]}>{m === 'login' ? 'Ingresar' : 'Crear cuenta'}</Text>
            </Pressable>
          ))}
        </View>

        {mode === 'register' ? <Field label="Nombre" value={name} onChangeText={setName} placeholder="Ej: Juan Pérez" autoCapitalize="words" /> : null}
        <Field label="Correo" value={email} onChangeText={setEmail} placeholder="tu@correo.cl" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
        <Field label="Contraseña" value={password} onChangeText={setPassword} placeholder="••••••" secureTextEntry autoCapitalize="none" />

        <BigButton title={asAdmin ? 'Ingresar como administrador' : mode === 'login' ? 'Ingresar' : 'Crear cuenta'} onPress={submit} loading={busy} />
        {!asAdmin ? (
          <>
            <Text style={styles.or}>o</Text>
            {googleConfigured ? <GoogleButtonActive onToken={onGoogleToken} disabled={busy} /> : <GoogleButtonPlaceholder />}
          </>
        ) : null}

        <Pressable
          onPress={() => {
            setAsAdmin((v) => !v);
            setMode('login');
          }}
          style={styles.serverLink}
          accessibilityRole="button"
        >
          <Text style={styles.serverText}>{asAdmin ? '‹ Volver al ingreso de pescadores' : '🛡️ Ingresar como administrador'}</Text>
        </Pressable>

        <Pressable onPress={onOpenSettings} style={styles.serverLink} accessibilityRole="button">
          <Text style={styles.serverText}>⚙ Configuración</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingTop: 24, paddingBottom: 40 },
  hero: { backgroundColor: colors.navy, borderRadius: 14, padding: 16, marginBottom: 16, alignItems: 'center' },
  logo: { fontSize: 38 },
  title: { fontSize: 26, fontWeight: '700', color: colors.white, marginTop: 4 },
  subtitle: { fontSize: sizes.font, color: '#D8E4F0', textAlign: 'center', marginTop: 6, lineHeight: 21 },
  tabs: { flexDirection: 'row', backgroundColor: '#DCE5EF', borderRadius: sizes.radius, padding: 4, marginBottom: 6 },
  tab: { flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  tabOn: { backgroundColor: colors.navy },
  tabText: { fontSize: sizes.font, fontWeight: '600', color: colors.navy },
  tabTextOn: { color: colors.white },
  or: { textAlign: 'center', fontSize: sizes.font, color: colors.textSoft, marginVertical: 4 },
  adminBox: { backgroundColor: colors.white, borderRadius: sizes.radius, borderWidth: 2, borderColor: colors.navy, padding: 14, marginBottom: 8 },
  adminTitle: { fontSize: 16, fontWeight: '700', color: colors.navy },
  adminText: { fontSize: 14, color: colors.textSoft, marginTop: 4, lineHeight: 18 },
  serverLink: { minHeight: 52, justifyContent: 'center', alignItems: 'center', marginTop: 18 },
  serverText: { fontSize: sizes.fontSmall, color: colors.sea, fontWeight: '700', textDecorationLine: 'underline' },
});
