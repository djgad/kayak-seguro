// Alarmas a pantalla completa: la propia ("¿Todo bien en el mar?") y la de un kayakista cercano en emergencia.
import React, { useEffect } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, Vibration, View } from 'react-native';
import { BigButton, ButtonRow } from './ui';
import { colors } from '../theme';
import { emergencyReasonShort, emergencyReasonText, formatClock, formatCountdown, formatDistance, nearbyEmergencyTitle } from '../logic';

// v0.9: las ventanas también funcionan con el teléfono horizontal (en iOS el Modal es vertical por defecto)
const ORIENTATIONS = ['portrait', 'landscape'];

const ALARM_PATTERN = [0, 800, 500, 800, 500, 800, 1500];

function useLoopVibration(active, pattern) {
  useEffect(() => {
    if (!active) return undefined;
    Vibration.vibrate(pattern, true);
    return () => Vibration.cancel();
  }, [active, pattern]);
}

// mode: 'confirm' (¿Todo bien en el mar?) | 'arrival_check' (¿Ya llegaste a tierra?) | 'emergency'
// v4: en emergencia hay un botón grande "✕ Cerrar" abajo (sólo oculta la ventana: la emergencia sigue activa),
// "Detener alarma" si suena la alarma del SOS y el panel de WhatsApp (waPanel).
export function AlarmModal({ visible, mode, trip, now, onConfirm, onConfirmNewEta, onExtend, onArrive, onSafe, onCall137, onHide, onSnooze, busy, alarmPlaying, onStopAlarm, waPanel, sosSession }) {
  // En un SOS la vibración la maneja src/sosAlarm.js (y se apaga con "Detener alarma")
  useLoopVibration(visible && !alarmPlaying && !(mode === 'emergency' && sosSession), ALARM_PATTERN);
  if (!trip) return null;
  const emergency = mode === 'emergency';
  const arrival = mode === 'arrival_check';
  const target = arrival && trip.returnDeadline ? trip.returnDeadline : trip.eta;
  const cd = formatCountdown(new Date(target).getTime() - now.getTime());
  let title = '¿Todo bien en el mar?';
  let text = `Tu hora estimada de arribo es a las ${formatClock(trip.eta)}. Si no confirmas, se avisará a tus contactos de emergencia y a los kayakistas cercanos.`;
  if (arrival) {
    title = '¿Ya llegaste a tierra?';
    text = `Confirmaste que volvías. Tienes hasta las ${formatClock(trip.returnDeadline)} para marcar tu llegada; si no, se avisará a tus contactos de emergencia y a los kayakistas cercanos.`;
  } else if (emergency) {
    title = trip.emergencyReason === 'sos' || trip.emergencyReason === 'vuelco' ? '¡SOS ENVIADO!' : '¡EMERGENCIA ACTIVADA!';
    text = `${emergencyReasonText(trip.emergencyReason)} Se avisó a tus contactos de emergencia y a los kayakistas cercanos. Si estás bien, avísalo ahora.`;
  }
  return (
    <Modal visible={visible} animationType="fade" transparent={false} onRequestClose={() => (emergency && onHide ? onHide() : null)} statusBarTranslucent supportedOrientations={ORIENTATIONS}>
      <View style={[styles.full, { backgroundColor: emergency ? colors.red : colors.orange }]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={[styles.big, emergency && styles.light]}>{title}</Text>
          <Text style={[styles.text, emergency && styles.light]}>{text}</Text>
          {!emergency ? (
            <Text style={styles.countdown}>{cd.overdue ? `Atrasado ${cd.text}` : `Quedan ${cd.text}`}</Text>
          ) : null}
          {mode === 'confirm' ? (
            <>
              <BigButton big variant="success" title="Estoy bien, voy de regreso" onPress={onConfirm} loading={busy} />
              {onExtend ? (
                <>
                  <Text style={styles.quickLabel}>Llego en…</Text>
                  <ButtonRow>
                    <BigButton variant="secondary" title="30 min" onPress={() => onExtend(30)} disabled={busy} />
                    <BigButton variant="secondary" title="1 hora" onPress={() => onExtend(60)} disabled={busy} />
                    <BigButton variant="secondary" title="2 horas" onPress={() => onExtend(120)} disabled={busy} />
                  </ButtonRow>
                </>
              ) : null}
              <BigButton variant="outline" title="Otra hora…" subtitle="Elegir la hora exacta de arribo" onPress={onConfirmNewEta} disabled={busy} />
              <BigButton big variant="outline" title="Llegué a tierra" onPress={onArrive} disabled={busy} />
            </>
          ) : null}
          {arrival ? (
            <>
              <BigButton big variant="success" title="Llegué a tierra" onPress={onArrive} loading={busy} />
              {onExtend ? (
                <>
                  <Text style={styles.quickLabel}>Llego en…</Text>
                  <ButtonRow>
                    <BigButton variant="secondary" title="30 min" onPress={() => onExtend(30)} disabled={busy} />
                    <BigButton variant="secondary" title="1 hora" onPress={() => onExtend(60)} disabled={busy} />
                    <BigButton variant="secondary" title="2 horas" onPress={() => onExtend(120)} disabled={busy} />
                  </ButtonRow>
                </>
              ) : null}
              <BigButton variant="outline" title="Otra hora…" subtitle="Elegir la hora exacta de llegada" onPress={onConfirmNewEta} disabled={busy} />
              <BigButton variant="outline" title="Todavía no llego" subtitle="Recordarme en 5 minutos" onPress={onSnooze} disabled={busy} />
            </>
          ) : null}
          {emergency ? (
            <>
              {alarmPlaying ? <BigButton big variant="outline" title="🔇 Detener alarma" subtitle="Sólo apaga el sonido" onPress={onStopAlarm} /> : null}
              {waPanel || null}
              <BigButton big variant="success" title="Estoy a salvo (falsa alarma)" subtitle="Elegir nueva hora de arribo y avisar" onPress={onSafe} loading={busy} />
              <BigButton big variant="outline" title="Llegué a tierra" onPress={onArrive} disabled={busy} />
              <BigButton variant="secondary" title="Llamar a la Armada (137)" subtitle="Emergencias Marítimas" onPress={onCall137} />
              <CloseButton onPress={onHide} hint="La emergencia sigue activa" />
            </>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

// Botón grande para cerrar una ventana a pantalla completa (siempre abajo).
export function CloseButton({ onPress, hint = 'Ocultar esta ventana' }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.close, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel={`Cerrar. ${hint}`}>
      <Text style={styles.closeText}>✕ Cerrar</Text>
      <Text style={styles.closeSub}>{hint}</Text>
    </Pressable>
  );
}

// Aviso de un kayakista cercano en emergencia. Si llega `emergency:resolved`, alert.resolved se marca y se pone verde.
// onHide: ✕ Cerrar (se puede volver a abrir desde el aviso rojo de la pantalla del zarpe).
export function EmergencyModal({ alert, onShowMap, onShowReport, onDismiss, onHide }) {
  const resolved = !!(alert && alert.resolved);
  useLoopVibration(!!alert && !resolved, [0, 1000, 400, 1000, 400]);
  if (!alert) return null;
  const pos = alert.lastPosition || {};
  if (resolved) {
    const r = alert.resolved;
    return (
      <Modal visible animationType="fade" onRequestClose={onDismiss} statusBarTranslucent supportedOrientations={ORIENTATIONS}>
        <View style={[styles.full, { backgroundColor: colors.green }]}>
          <ScrollView contentContainerStyle={styles.scroll}>
            <Text style={[styles.tag, styles.light]}>EMERGENCIA RESUELTA</Text>
            <Text style={[styles.big, styles.light]}>
              ✅ {alert.userName || 'El kayakista'} {r.reason === 'safe' ? 'está a salvo (falsa alarma)' : 'llegó bien a tierra'}
            </Text>
            {r.arrivedAt ? <Text style={[styles.text, styles.light]}>Llegó a las {formatClock(r.arrivedAt)}.</Text> : null}
            <CloseButton onPress={onDismiss} hint="Cerrar aviso" />
          </ScrollView>
        </View>
      </Modal>
    );
  }
  return (
    <Modal visible animationType="fade" onRequestClose={onDismiss} statusBarTranslucent supportedOrientations={ORIENTATIONS}>
      <View style={[styles.full, { backgroundColor: colors.red }]}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={[styles.tag, styles.light]}>KAYAKISTA CERCANO EN EMERGENCIA · {emergencyReasonShort(alert.reason).toUpperCase()}</Text>
          <Text style={[styles.big, styles.light]}>{nearbyEmergencyTitle(alert.userName, alert.reason)}</Text>
          {alert.eta ? <Text style={[styles.text, styles.light]}>Hora estimada de arribo: {formatClock(alert.eta)}</Text> : null}
          <View style={styles.box}>
            <Text style={styles.boxLabel}>Última posición (UTM)</Text>
            <Text style={styles.boxValue}>{pos.utmText || '—'}</Text>
            {typeof pos.lat === 'number' ? (
              <Text style={styles.boxSmall}>
                Lat/Lon {pos.lat.toFixed(6)}, {pos.lon.toFixed(6)}
              </Text>
            ) : null}
            {typeof alert.distanceM === 'number' ? (
              <Text style={styles.boxDistance}>A {formatDistance(alert.distanceM)} de ti</Text>
            ) : null}
          </View>
          <BigButton big variant="primary" title="Ver en el mapa" onPress={onShowMap} />
          {alert.reportUrl ? <BigButton variant="secondary" title="Ver informe" onPress={onShowReport} /> : null}
          <Text style={[styles.small, styles.light]}>Si puedes ayudar sin ponerte en riesgo, acércate. Emergencias marítimas: 137.</Text>
          <CloseButton onPress={onHide || onDismiss} hint="Podrás volver a abrir este aviso" />
        </ScrollView>
      </View>
    </Modal>
  );
}

export function ConnectionBadge({ connected, queued }) {
  // v0.6: sólo aparece cuando NO hay internet (con conexión no muestra nada)
  if (connected && !(queued > 0)) return null;
  return (
    <View style={[styles.conn, { backgroundColor: connected ? colors.greenSoft : colors.amberSoft }]}>
      <View style={[styles.dot, { backgroundColor: connected ? colors.green : colors.amber }]} />
      <Text style={[styles.connText, { color: connected ? colors.green : colors.amberText }]}>
        {connected ? 'Enviando puntos guardados' : 'Sin internet: tus posiciones se guardan y se envían después'}
        {queued > 0 ? ` (${queued} pendientes)` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1 },
  // v0.9: ancho máximo centrado para que en horizontal los botones no queden de lado a lado de la pantalla
  scroll: { padding: 16, paddingTop: 44, paddingBottom: 40, width: '100%', maxWidth: 680, alignSelf: 'center' },
  big: { fontSize: 28, fontWeight: '800', color: colors.navy, marginBottom: 12 },
  tag: { fontSize: 15, fontWeight: '700', letterSpacing: 1, marginBottom: 8 },
  text: { fontSize: 17, fontWeight: '500', color: colors.navy, marginBottom: 12, lineHeight: 24 },
  quickLabel: { fontSize: 15, fontWeight: '600', color: colors.navy, marginTop: 6, marginBottom: 6 },
  countdown: { fontSize: 30, fontWeight: '600', color: colors.navy, marginBottom: 14, fontVariant: ['tabular-nums'] },
  light: { color: colors.white },
  small: { fontSize: 14, marginTop: 12, fontWeight: '500' },
  box: { backgroundColor: colors.card, borderRadius: 14, padding: 14, marginBottom: 14 },
  boxLabel: { fontSize: 14, fontWeight: '600', color: colors.textSoft },
  boxValue: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: 4 },
  boxSmall: { fontSize: 14, color: colors.textSoft, marginTop: 4 },
  boxDistance: { fontSize: 18, fontWeight: '700', color: colors.red, marginTop: 8 },
  close: {
    minHeight: 64,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: colors.white,
    backgroundColor: 'rgba(0,0,0,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 18,
    paddingVertical: 8,
  },
  closeText: { color: colors.white, fontSize: 22, fontWeight: '700' },
  closeSub: { color: colors.white, fontSize: 14, fontWeight: '600' },
  conn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start' },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 6 },
  connText: { fontSize: 13, fontWeight: '600' },
});
