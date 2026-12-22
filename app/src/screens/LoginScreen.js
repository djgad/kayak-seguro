// Ingreso / registro con correo y contraseña (Supabase Auth) y "Continuar con Google" (si está configurado).
import React, { useEffect, useState } from 'react';
import {
  Alert,
  ImageBackground,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import Constants from 'expo-constants';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import * as Crypto from 'expo-crypto';
import { BigButton } from '../components/ui';
import { colors, sizes } from '../theme';
import { auth } from '../data';
import { validEmail } from '../passwordLogic';

WebBrowser.maybeCompleteAuthSession();

// v0.9 — fondo ilustrado original (kayak de pesca al atardecer; generado con tools/make_art.py)
const BG_PORTRAIT = require('../../assets/images/login-bg.jpg');
const BG_LANDSCAPE = require('../../assets/images/login-bg-land.jpg');

// Velo oscuro: deja ver el cielo y el kayak arriba y oscurece hacia abajo, donde va el formulario.
function Veil({ landscape }) {
  const stops = landscape
    ? [
        [0, 0.15],
        [0.5, 0.25],
        [1, 0.75],
      ]
    : [
        [0, 0.2],
        [0.3, 0.05],
        [0.5, 0.45],
        [1, 0.9],
      ];
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
      <Defs>
        <LinearGradient id="loginVeil" x1="0" y1="0" x2="0" y2="1">
          {stops.map(([o, a]) => (
            <Stop key={o} offset={o} stopColor="#05091C" stopOpacity={a} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#loginVeil)" />
    </Svg>
  );
}

// Campo claro sobre la tarjeta oscura (etiqueta blanca, caja blanca con texto azul marino).
function LoginField({ label, ...props }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={styles.input} accessibilityLabel={label} {...props} />
    </View>
  );
}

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
          'Ingreso con Google',
          'Muy pronto podrás entrar con tu cuenta de Google. Por ahora usa tu correo y contraseña.',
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

  // v0.9: al tocar "Abrir Kayak Seguro" en la página de confirmación del correo, la app avisa que la cuenta quedó lista
  useEffect(() => {
    const handle = (url) => {
      if (url && /cuenta-confirmada/.test(String(url))) {
        setMode('login');
        setAsAdmin(false);
        Alert.alert('¡Cuenta confirmada!', 'Tu cuenta quedó creada correctamente. Ingresa con tu correo y tu contraseña.');
      }
    };
    Linking.getInitialURL().then(handle).catch(() => {});
    const sub = Linking.addEventListener('url', (ev) => handle(ev && ev.url));
    return () => sub.remove();
  }, []);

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
        Alert.alert('¡Cuenta creada! Falta confirmar tu correo', `Te enviamos un correo a ${e}. Abre el enlace para confirmar tu cuenta y luego vuelve aquí e ingresa con tu contraseña.`);
        return;
      }
      await onLoggedIn(r.token, r.user, { asAdmin: asAdmin && mode === 'login' });
    } catch (err) {
      Alert.alert(mode === 'register' ? 'No se pudo crear la cuenta' : 'No se pudo ingresar', err.message);
    } finally {
      setBusy(false);
    }
  };

  // v1.1.1: recuperar la contraseña con un link al correo
  const forgot = () => {
    const e = email.trim().toLowerCase();
    if (!validEmail(e)) {
      Alert.alert('¿Olvidaste tu contraseña?', 'Escribe arriba el correo de tu cuenta y vuelve a tocar "¿Olvidaste tu contraseña?".');
      return;
    }
    Alert.alert('¿Olvidaste tu contraseña?', `Te enviaremos un correo a ${e} con un link para elegir una contraseña nueva.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Enviar correo',
        onPress: async () => {
          setBusy(true);
          try {
            await auth.requestPasswordReset(e);
            Alert.alert('Revisa tu correo', `Si tienes una cuenta en Kayak Seguro, te llegará un link a ${e} para elegir tu contraseña nueva. Revisa también la carpeta de spam.`);
          } catch (err) {
            Alert.alert('No se pudo enviar el correo', err.message);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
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

  const { width, height } = useWindowDimensions();
  const landscape = width > height;

  const brand = (
    <View style={[styles.hero, landscape && styles.heroLand]}>
      <Text style={styles.title}>Kayak Seguro</Text>
      <Text style={styles.subtitle}>Marca tu zarpe, comparte tu posición y vuelve a tierra tranquilo.</Text>
    </View>
  );

  const form = (
    <View style={[styles.card, landscape && styles.cardLand]}>
      {asAdmin ? (
        <View style={styles.adminBox}>
          <Text style={styles.adminTitle}>🛡️ Ingreso de administrador</Text>
          <Text style={styles.adminText}>Usa la cuenta de administrador. Verás los zarpes activos y los usuarios conectados en tiempo real.</Text>
        </View>
      ) : null}
      <View style={[styles.tabs, asAdmin && { display: 'none' }]}>
        {['login', 'register'].map((m) => (
          <Pressable
            key={m}
            onPress={() => setMode(m)}
            style={[styles.tab, mode === m && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: mode === m }}
          >
            <Text style={[styles.tabText, mode === m && styles.tabTextOn]}>{m === 'login' ? 'Ingresar' : 'Crear cuenta'}</Text>
          </Pressable>
        ))}
      </View>

      {mode === 'register' ? <LoginField label="Nombre" value={name} onChangeText={setName} placeholder="Ej: Juan Pérez" autoCapitalize="words" /> : null}
      <LoginField label="Correo" value={email} onChangeText={setEmail} placeholder="tu@correo.cl" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
      <LoginField label="Contraseña" value={password} onChangeText={setPassword} placeholder="••••••" secureTextEntry autoCapitalize="none" />

      {mode === 'login' ? (
        <Pressable onPress={forgot} disabled={busy} style={styles.forgot} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.linkText}>¿Olvidaste tu contraseña?</Text>
        </Pressable>
      ) : null}

      <BigButton title={asAdmin ? 'Ingresar como administrador' : mode === 'login' ? 'Ingresar' : 'Crear cuenta'} onPress={submit} loading={busy} style={styles.mainBtn} />
      {!asAdmin ? (
        <>
          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <Text style={styles.or}>o</Text>
            <View style={styles.orLine} />
          </View>
          {googleConfigured ? <GoogleButtonActive onToken={onGoogleToken} disabled={busy} /> : <GoogleButtonPlaceholder />}
        </>
      ) : null}

      <View style={styles.links}>
        <Pressable
          onPress={() => {
            setAsAdmin((v) => !v);
            setMode('login');
          }}
          style={styles.link}
          accessibilityRole="button"
        >
          <Text style={styles.linkText}>{asAdmin ? '‹ Volver al ingreso de pescadores' : '🛡️ Ingresar como administrador'}</Text>
        </Pressable>
        <Pressable onPress={onOpenSettings} style={styles.link} accessibilityRole="button">
          <Text style={styles.linkText}>⚙ Configuración</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <ImageBackground source={landscape ? BG_LANDSCAPE : BG_PORTRAIT} resizeMode="cover" style={styles.root}>
      <Veil landscape={landscape} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {landscape ? (
          <View style={styles.landRow}>
            <View style={styles.landLeft}>{brand}</View>
            <ScrollView style={styles.landRight} contentContainerStyle={styles.landBody} keyboardShouldPersistTaps="handled">
              {form}
            </ScrollView>
          </View>
        ) : (
          <ScrollView contentContainerStyle={[styles.body, { minHeight: height - 24 }]} keyboardShouldPersistTaps="handled">
            {brand}
            <View style={styles.spacer} />
            {form}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </ImageBackground>
  );
}

const CARD_BG = 'rgba(7, 12, 34, 0.78)';
const LINK = '#FFD9A8'; // durazno claro: 11:1 sobre la tarjeta oscura

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0E0A24' },
  flex: { flex: 1 },
  body: { padding: sizes.pad, paddingTop: 28, paddingBottom: 28 },
  spacer: { flexGrow: 1, minHeight: 150 },
  hero: { alignItems: 'center', paddingHorizontal: 8 },
  heroLand: { alignItems: 'flex-start', paddingHorizontal: 0 },
  title: {
    fontSize: 34,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: 0.3,
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  subtitle: {
    fontSize: sizes.font,
    color: '#F3E6F0',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 22,
    maxWidth: 320,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  card: {
    backgroundColor: CARD_BG,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    padding: 16,
    paddingTop: 14,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  cardLand: { maxWidth: 440 },
  landRow: { flex: 1, flexDirection: 'row' },
  landLeft: { flex: 1, padding: 24, paddingTop: 28 },
  landRight: { flex: 1.15 },
  landBody: { padding: 16, paddingBottom: 28 },
  tabs: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: sizes.radius, padding: 4, marginBottom: 6 },
  tab: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  tabOn: { backgroundColor: colors.orange },
  tabText: { fontSize: sizes.font, fontWeight: '600', color: colors.white },
  tabTextOn: { color: colors.navy, fontWeight: '700' },
  field: { marginVertical: 6 },
  label: { fontSize: 15, fontWeight: '600', color: colors.white, marginBottom: 5 },
  input: {
    minHeight: sizes.touch,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: sizes.radius,
    paddingHorizontal: 14,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.white,
  },
  mainBtn: { marginTop: 10 },
  forgot: { alignSelf: 'flex-end', minHeight: 40, justifyContent: 'center', paddingHorizontal: 4 },
  orRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 2 },
  orLine: { flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.25)' },
  or: { textAlign: 'center', fontSize: sizes.font, color: '#E6E9F2', marginHorizontal: 10 },
  adminBox: { backgroundColor: 'rgba(255,138,0,0.14)', borderRadius: sizes.radius, borderWidth: 2, borderColor: colors.orange, padding: 14, marginBottom: 8 },
  adminTitle: { fontSize: 16, fontWeight: '700', color: colors.white },
  adminText: { fontSize: 14, color: '#E6E9F2', marginTop: 4, lineHeight: 19 },
  links: { marginTop: 8 },
  link: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  linkText: { fontSize: sizes.fontSmall, color: LINK, fontWeight: '700', textDecorationLine: 'underline' },
});
