// v1.0 — Pantalla de suscripción (al terminar la prueba de 15 días). Cobro en MODO PRUEBA: Google Play Billing
// se activa cuando la app esté publicada en Play Console. La seguridad sigue gratis siempre.
import React from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton, Card, Header } from '../components/ui';
import { colors, sizes } from '../theme';
import { formatClp } from '../accessLogic';

const PREMIUM = ['🗺️ Mapa en vivo y capas', '🔥 Mapa de pique', '📻 Chat y walkie-talkie', '📒 Bitácora y capturas', '⭐ Mis puntos de pesca', '🌊 Mareas y luna', '🏅 Juego y medallas'];
const FREE = ['⛵ Marcar zarpe y hora de regreso', '🚨 SOS y alerta automática a tus contactos', '📨 Avisos por Telegram y SMS', '🏠 Volver a casa', '📥 Mapas sin conexión'];

export default function SubscriptionScreen({ access, onBack }) {
  const price = formatClp((access && access.priceClp) || 5000);
  const subscribe = () =>
    Alert.alert('Suscripción', 'Muy pronto podrás suscribirte desde Google Play. Mientras tanto, escríbenos y activamos tu suscripción a mano.');
  return (
    <View style={styles.root}>
      <Header title="Kayak Seguro Plus" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body}>
        <Card>
          <Text style={styles.h}>Tu prueba gratis de {(access && access.trialDays) || 15} días terminó</Text>
          <Text style={styles.p}>Suscríbete por {price} al mes para seguir usando:</Text>
          {PREMIUM.map((t) => (
            <Text key={t} style={styles.li}>
              {t}
            </Text>
          ))}
          <BigButton big title={`Suscribirme · ${price}/mes`} onPress={subscribe} />
        </Card>
        <Card>
          <Text style={styles.h2}>Tu seguridad sigue gratis, siempre</Text>
          {FREE.map((t) => (
            <Text key={t} style={styles.li}>
              {t}
            </Text>
          ))}
          <Text style={styles.small}>Nunca bloqueamos el zarpe ni las alertas de emergencia, aunque no estés suscrito.</Text>
        </Card>
        <View style={{ height: 12 }} />
        <BigButton variant="outline" title="Volver" onPress={onBack} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40, width: '100%', maxWidth: 720, alignSelf: 'center' },
  h: { fontSize: 20, fontWeight: '800', color: colors.text, marginBottom: 6 },
  h2: { fontSize: sizes.font, fontWeight: '800', color: colors.green, marginBottom: 6 },
  p: { fontSize: sizes.font, color: colors.textSoft, marginBottom: 8 },
  li: { fontSize: sizes.font, color: colors.text, marginBottom: 6 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 6 },
});
