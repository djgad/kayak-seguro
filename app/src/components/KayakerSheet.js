// v1.3.1 — Ficha del bote de otro kayakista (al tocarlo en el mapa). Se actualiza sola cada vez que llega su
// posición (cada 10 s mientras se ve el zarpe). Sólo se ven kayakistas con zarpe abierto, como antes.
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton } from './ui';
import { colors, shadow, sizes } from '../theme';
import { kayakerInfo } from '../kayakerInfoLogic';

const TONE = {
  ok: { bg: '#E3F6EA', fg: '#157A3A' },
  info: { bg: '#E3ECF8', fg: '#1D4E89' },
  warn: { bg: '#FFF3D6', fg: '#8A5A00' },
  danger: { bg: '#FDE3E5', fg: '#C1121F' },
};

function Row({ label, value, strong }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, strong && styles.rowStrong]}>{value}</Text>
    </View>
  );
}

export default function KayakerSheet({ kayaker, me, now, onClose, onCenter }) {
  const info = kayakerInfo(kayaker, me, now);
  if (!kayaker) return null;
  const tone = TONE[(info && info.statusTone) || 'ok'];
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cerrar" />
      <View style={styles.sheet}>
        {info ? (
          <ScrollView>
            <View style={styles.head}>
              <Text style={styles.boat}>🛶</Text>
              <View style={{ flex: 1 }}>
                <Text notr style={styles.name} numberOfLines={1}>
                  {info.name}
                </Text>
                <View style={[styles.pill, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.pillText, { color: tone.fg }]}>{info.statusText}</Text>
                </View>
              </View>
            </View>
            <Row label="Distancia desde ti" value={info.distanceText} strong />
            <Row label="Hacia dónde está" value={info.bearingText} />
            <Row label="Llegar hasta él" value={info.reachText} />
            <Row label="Velocidad" value={info.speedText} />
            <Row label="Rumbo" value={info.headingText} />
            <Row label="Coordenada" value={info.latLonText} />
            <Row label="UTM" value={info.utmText} />
            <Row label="Precisión del GPS" value={info.accuracyText} />
            <Row label="Última posición" value={info.updatedText} />
            <Row label="Tiempo en el agua" value={info.onWaterText} />
            {info.stale ? <Text style={styles.warn}>Su última posición tiene más de 5 minutos: puede haberse movido o estar sin señal.</Text> : null}
            {onCenter ? <BigButton title="Ver en el mapa" variant="secondary" onPress={() => onCenter(info)} /> : null}
            <BigButton title="Cerrar" variant="outline" onPress={onClose} />
          </ScrollView>
        ) : (
          <>
            <Text style={styles.warn}>Este kayakista ya no aparece cerca (llegó a tierra o se alejó).</Text>
            <BigButton title="Cerrar" variant="outline" onPress={onClose} />
          </>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)' },
  sheet: { backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: sizes.pad, paddingBottom: 28, maxHeight: '80%', ...shadow },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  boat: { fontSize: 34, marginRight: 10 },
  name: { fontSize: 20, fontWeight: '800', color: colors.navy },
  pill: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, marginTop: 2 },
  pillText: { fontSize: 13, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#C9D6E3' },
  rowLabel: { fontSize: sizes.fontSmall, color: colors.textSoft, flexShrink: 0, marginRight: 10 },
  rowValue: { fontSize: sizes.font, color: colors.text, fontWeight: '600', flex: 1, textAlign: 'right' },
  rowStrong: { fontSize: 18, fontWeight: '800', color: colors.navy },
  warn: { fontSize: sizes.fontSmall, color: '#8A5A00', marginVertical: 8, lineHeight: 19 },
});
