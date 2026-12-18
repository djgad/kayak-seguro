// SOS sin conexión: el aviso quedó en cola y se reintenta cada 10 s. Mientras tanto se ofrece
// WhatsApp (respaldo manual) y llamar a la Armada (137).
import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton } from './ui';
import { colors } from '../theme';
import { formatClock, formatPhone } from '../logic';

export default function SosPendingModal({ pending, visible, contacts, onWhatsApp, onCall137, onRetry, onCancelSos, onHide }) {
  const [pick, setPick] = useState(false);
  if (!pending || !visible) return null;
  const many = contacts && contacts.length > 1;
  return (
    <Modal visible animationType="fade" onRequestClose={onHide} statusBarTranslucent>
      <View style={styles.full}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.tag}>{pending.kind === 'vuelco' ? 'SOS POR POSIBLE VUELCO' : 'SOS'}</Text>
          <Text style={styles.big}>Sin conexión: el SOS aún no llega al servidor</Text>
          <Text style={styles.text}>
            Activado a las {formatClock(pending.at)}. Se reintenta cada 10 segundos automáticamente. Mientras tanto avisa por otro medio:
          </Text>
          <BigButton big variant="outline" title="Llamar a la Armada (137)" subtitle="Emergencias Marítimas" onPress={onCall137} />
          <BigButton
            big
            variant="whatsapp"
            title="Avisar por WhatsApp"
            subtitle={many ? 'Elegir contacto' : 'Mensaje SOS con tu posición'}
            onPress={() => (many ? setPick((v) => !v) : onWhatsApp(contacts && contacts[0]))}
          />
          {pick && many
            ? contacts.map((c, i) => (
                <BigButton key={`${c.phone}-${i}`} variant="outline" title={c.name} subtitle={formatPhone(c.phone)} onPress={() => onWhatsApp(c)} />
              ))
            : null}
          <BigButton variant="secondary" title="Reintentar ahora" onPress={onRetry} />
          <BigButton variant="outline" title="Ocultar (sigue reintentando)" onPress={onHide} />
          <BigButton variant="outline" title="Cancelar SOS (falsa alarma)" subtitle="Sólo si aún no se envió" onPress={onCancelSos} />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: colors.red },
  scroll: { padding: 22, paddingTop: 56, paddingBottom: 40 },
  tag: { fontSize: 16, fontWeight: '900', letterSpacing: 1, color: colors.white, marginBottom: 8 },
  big: { fontSize: 30, fontWeight: '900', color: colors.white, marginBottom: 12 },
  text: { fontSize: 19, fontWeight: '700', color: colors.white, marginBottom: 12, lineHeight: 26 },
});
