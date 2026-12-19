// v0.6 — Interruptor "Compartir mis capturas en el mapa de pique (anónimo)" (profiles.share_catches).
// share: { value: true|false|null, loading, saving, notLive, error }
import React from 'react';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import { colors } from '../theme';
import { NOT_LIVE_TEXT } from '../piqueLogic';

export default function ShareCatchesRow({ share, onChange, compact }) {
  const s = share || {};
  return (
    <View style={[styles.shareRow, compact && styles.shareRowCompact]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.shareTitle}>Compartir mis capturas en el mapa de pique (anónimo)</Text>
        <Text style={styles.shareSub}>
          {s.notLive
            ? NOT_LIVE_TEXT
            : s.error
              ? s.error
              : s.value === false
                ? 'Apagado: tus capturas no suman a las zonas.'
                : 'Sólo se suman conteos por zona de ~500 m; nadie ve tu nombre ni tus puntos.'}
        </Text>
      </View>
      {s.saving || s.loading ? (
        <ActivityIndicator color={colors.navy} style={{ marginLeft: 10 }} />
      ) : (
        <Switch
          value={s.value !== false}
          disabled={!!s.notLive || s.value === null || s.value === undefined}
          onValueChange={onChange}
          trackColor={{ true: colors.green, false: colors.border }}
          thumbColor={colors.white}
          style={styles.switch}
          accessibilityLabel="Compartir mis capturas en el mapa de pique"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  shareRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  shareRowCompact: { paddingVertical: 2 },
  shareTitle: { fontSize: 15, fontWeight: '700', color: colors.navy },
  shareSub: { fontSize: 13, fontWeight: '600', color: colors.textSoft, marginTop: 1 },
  switch: { transform: [{ scaleX: 1.2 }, { scaleY: 1.2 }], marginLeft: 10 },
});
