// SOS sin conexión: el aviso quedó en cola y se reintenta cada 10 s. Mientras tanto se ofrece
// WhatsApp (se abre con el mensaje listo) y llamar a la Armada (137).
// v4: "Detener alarma" mientras suena y "✕ Cerrar" abajo (sólo oculta; el SOS sigue reintentándose).
import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton } from './ui';
import { CloseButton } from './Alerts';
import { colors } from '../theme';
import { formatClock } from '../logic';

// v0.9: las ventanas también funcionan con el teléfono horizontal (en iOS el Modal es vertical por defecto)
const ORIENTATIONS = ['portrait', 'landscape'];

export default function SosPendingModal({ pending, visible, onCall137, onRetry, onCancelSos, onHide, alarmPlaying, onStopAlarm, waPanel }) {
  if (!pending || !visible) return null;
  return (
    <Modal visible animationType="fade" onRequestClose={onHide} statusBarTranslucent supportedOrientations={ORIENTATIONS}>
      <View style={styles.full}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.tag}>{pending.kind === 'vuelco' ? 'SOS POR POSIBLE VUELCO' : 'SOS ACTIVADO'}</Text>
          <Text style={styles.big}>Sin conexión: el SOS aún no llega al servidor</Text>
          <Text style={styles.text}>
            Activado a las {formatClock(pending.at)}. Se reintenta cada 10 segundos automáticamente. Mientras tanto avisa por otro medio:
          </Text>
          {alarmPlaying ? <BigButton big variant="outline" title="🔇 Detener alarma" subtitle="Sólo apaga el sonido" onPress={onStopAlarm} /> : null}
          <BigButton big variant="outline" title="Llamar a la Armada (137)" subtitle="Emergencias Marítimas" onPress={onCall137} />
          {waPanel || null}
          <BigButton variant="secondary" title="Reintentar ahora" onPress={onRetry} />
          <BigButton variant="outline" title="Cancelar SOS (falsa alarma)" subtitle="Sólo si aún no se envió" onPress={onCancelSos} />
          <CloseButton onPress={onHide} hint="El SOS se sigue reintentando" />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: colors.red },
  scroll: { padding: 16, paddingTop: 44, paddingBottom: 40, width: '100%', maxWidth: 680, alignSelf: 'center' },
  tag: { fontSize: 15, fontWeight: '700', letterSpacing: 1, color: colors.white, marginBottom: 8 },
  big: { fontSize: 24, fontWeight: '700', color: colors.white, marginBottom: 12 },
  text: { fontSize: 17, fontWeight: '700', color: colors.white, marginBottom: 12, lineHeight: 22 },
});
