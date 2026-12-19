// Tarjeta de viento y oleaje (pronóstico de Open-Meteo vía la Edge Function "weather" o directo como respaldo).
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Card } from './ui';
import { colors, sizes, toneColors } from '../theme';
import { formatClock, weatherLines, weatherRiskInfo } from '../logic';

export default function WeatherCard({ weather, loading, error, title = 'Viento y oleaje' }) {
  if (loading) {
    return (
      <Card>
        <Text style={styles.label}>{title}</Text>
        <View style={styles.row}>
          <ActivityIndicator color={colors.navy} />
          <Text style={styles.text}>  Consultando pronóstico…</Text>
        </View>
      </Card>
    );
  }
  if (!weather) {
    return (
      <Card>
        <Text style={styles.label}>{title}</Text>
        <Text style={styles.none}>Sin pronóstico</Text>
        <Text style={styles.small}>{error ? `${error} ` : ''}Puedes zarpar igual: revisa el viento y el mar por tu cuenta.</Text>
      </Card>
    );
  }
  const risk = weatherRiskInfo(weather.risk);
  const tc = toneColors[risk.tone] || toneColors.muted;
  return (
    <Card style={{ borderColor: tc.fg, borderWidth: 3 }}>
      <Text style={styles.label}>{title}</Text>
      <View style={[styles.risk, { backgroundColor: tc.bg }]}>
        <Text style={[styles.riskText, { color: tc.fg }]}>{risk.label}</Text>
      </View>
      {weatherLines(weather).map((l, i) => (
        <Text key={i} style={styles.line}>
          {l}
        </Text>
      ))}
      {weather.reasons && weather.reasons.length ? (
        <View style={styles.reasons}>
          {weather.reasons.map((r, i) => (
            <Text key={i} style={[styles.reason, { color: tc.fg }]}>
              • {r}
            </Text>
          ))}
        </View>
      ) : null}
      {error ? <Text style={[styles.small, { color: colors.amberText, fontWeight: '600' }]}>No se pudo actualizar: {error}</Text> : null}
      <Text style={styles.small}>
        Fuente: {weather.source === 'open-meteo' ? 'Open-Meteo' : weather.source || '—'}
        {weather.fetchedAt ? ` · actualizado ${formatClock(weather.fetchedAt)}` : ''}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: sizes.font, fontWeight: '700', color: colors.navy, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  text: { fontSize: sizes.font, color: colors.text },
  none: { fontSize: 18, fontWeight: '700', color: colors.muted },
  risk: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8 },
  riskText: { fontSize: 17, fontWeight: '700' },
  line: { fontSize: sizes.font, color: colors.text, fontWeight: '600', marginVertical: 2, lineHeight: 21 },
  reasons: { marginTop: 6 },
  reason: { fontSize: sizes.fontSmall, fontWeight: '600', marginVertical: 1 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 6, lineHeight: 19 },
});
