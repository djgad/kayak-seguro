// Panel principal del kayakista.
import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Badge, Banner, BigButton, Card } from '../components/ui';
import { ConnectionBadge } from '../components/Alerts';
import { colors, sizes } from '../theme';
import { emergencyReasonText, formatClockDay, formatPhone, statusInfo } from '../logic';

function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 12) return 'Buenos días';
  if (h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

export default function DashboardScreen({
  user,
  contacts,
  trip,
  connected,
  queued,
  refreshing,
  onRefresh,
  onZarpe,
  onOpenTrip,
  onContacts,
  onSettings,
  onLogout,
  onLogbook,
  onOfflineMaps,
  offlineZones,
  onlineText,
}) {
  const st = statusInfo(trip ? trip.status : 'none');
  const firstName = ((user && user.name) || '').split(' ')[0];
  const noContacts = !contacts || contacts.length === 0;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} />}
    >
      <View style={styles.top}>
        <Text style={styles.hello}>
          {greeting()}
          {firstName ? `, ${firstName}` : ''}
        </Text>
        <ConnectionBadge connected={connected} queued={queued} />
        {onlineText ? (
          <View style={styles.online}>
            <Text style={styles.onlineText}>{onlineText}</Text>
          </View>
        ) : null}
      </View>

      <Card>
        <Text style={styles.cardLabel}>Estado</Text>
        <Badge text={st.label} tone={st.tone} style={styles.badge} />
        <Text style={styles.cardText}>{st.description}</Text>
        {trip && trip.status === 'emergency' ? <Text style={[styles.cardText, styles.danger]}>{emergencyReasonText(trip.emergencyReason)}</Text> : null}
        {trip && trip.status === 'returning' && trip.returnDeadline ? (
          <Text style={styles.cardText}>Marca tu llegada antes de las {formatClockDay(trip.returnDeadline)}</Text>
        ) : trip ? (
          <Text style={styles.cardText}>Hora estimada de arribo: {formatClockDay(trip.eta)}</Text>
        ) : null}
      </Card>

      {noContacts ? <Banner tone="danger" text="Agrega al menos un contacto de emergencia antes de zarpar." /> : null}

      {trip ? (
        <BigButton big title="Ver mi zarpe" subtitle="Mapa, cuenta regresiva y confirmaciones" onPress={onOpenTrip} />
      ) : (
        <BigButton big title="Marcar zarpe" subtitle={noContacts ? 'Primero agrega un contacto' : 'Salir al mar'} onPress={onZarpe} disabled={noContacts} />
      )}

      <Card>
        <Text style={styles.cardLabel}>Contactos de emergencia</Text>
        {noContacts ? (
          <Text style={styles.cardText}>Aún no tienes contactos. Recibirán un WhatsApp con tu última posición si no confirmas tu regreso.</Text>
        ) : (
          contacts.map((c, i) => (
            <Text key={`${c.phone}-${i}`} style={styles.contact}>
              • {c.name} — {formatPhone(c.phone)}
            </Text>
          ))
        )}
        <BigButton title={noContacts ? 'Agregar contactos' : 'Editar contactos'} variant="secondary" onPress={onContacts} />
      </Card>

      <BigButton title="Bitácora de pesca" subtitle="Tus zarpes y capturas (privado)" variant="secondary" onPress={onLogbook} />
      <BigButton
        title="Mapas sin conexión"
        subtitle={offlineZones ? `${offlineZones} zona(s) descargada(s)` : 'Descarga el mapa de tu zona antes de salir'}
        variant="outline"
        onPress={onOfflineMaps}
      />

      <View style={styles.row}>
        <BigButton title="Configuración" variant="outline" onPress={onSettings} style={styles.half} />
        <BigButton title="Cerrar sesión" variant="outline" onPress={onLogout} style={styles.half} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingTop: 20, paddingBottom: 40 },
  top: { marginBottom: 6 },
  hello: { fontSize: sizes.title, fontWeight: '900', color: colors.navy, marginBottom: 8 },
  cardLabel: { fontSize: sizes.fontSmall, fontWeight: '800', color: colors.textSoft, textTransform: 'uppercase', marginBottom: 6 },
  badge: { marginBottom: 8 },
  cardText: { fontSize: sizes.font, color: colors.text, lineHeight: 25 },
  danger: { color: colors.red, fontWeight: '800' },
  contact: { fontSize: sizes.font, color: colors.text, fontWeight: '600', marginVertical: 3 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  online: { alignSelf: 'flex-start', backgroundColor: colors.navy, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, marginTop: 8 },
  onlineText: { color: colors.white, fontSize: 15, fontWeight: '800' },
  half: { flex: 1, marginHorizontal: 4 },
});
