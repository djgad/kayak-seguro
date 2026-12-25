// v1.3.4 — Barra "Tu zona" con el botón "Obtener mi posición": pide una posición GPS nueva (no la guardada) y la
// pantalla muestra los datos de la zona donde estás. compact: una fila para encima de un mapa.
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, shadow, sizes } from '../theme';
import { zoneSummary } from '../zoneLogic';

export default function LocateBar({ position, onLocate, compact = false, style }) {
  const [busy, setBusy] = useState(false);
  const z = zoneSummary(position);
  const go = async () => {
    if (busy || !onLocate) return;
    setBusy(true);
    try {
      await onLocate();
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={[styles.box, compact && styles.boxCompact, style]}>
      <View style={{ flex: 1, marginRight: 8 }}>
        <Text style={styles.title} numberOfLines={1}>
          📍 {z ? z.title : 'Sin posición GPS'}
        </Text>
        {z ? (
          <Text style={[styles.detail, z.stale && { color: colors.orangeText }]} numberOfLines={compact ? 1 : 2}>
            {compact ? z.coords : `${z.detail}\n${z.coords}`}
          </Text>
        ) : (
          <Text style={styles.detail} numberOfLines={2}>
            Toca el botón para ver la información de tu zona.
          </Text>
        )}
      </View>
      <Pressable onPress={go} disabled={busy} style={({ pressed }) => [styles.btn, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel="Obtener mi posición">
        {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.btnText}>{compact ? '◎ Mi posición' : '◎ Obtener mi posición'}</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 14, padding: 12, marginBottom: 10, ...shadow },
  boxCompact: { borderRadius: 0, marginBottom: 0, paddingVertical: 8, elevation: 0, shadowOpacity: 0 },
  title: { fontSize: 16, fontWeight: '700', color: colors.navy },
  detail: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 18, marginTop: 2 },
  btn: { backgroundColor: colors.navy, borderRadius: 12, minHeight: 48, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', minWidth: 120 },
  btnText: { color: colors.white, fontWeight: '700', fontSize: 15 },
});
