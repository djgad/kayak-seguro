// Tarjeta de viento y oleaje (pronóstico de Open-Meteo vía la Edge Function "weather" o directo como respaldo).
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Card } from './ui';
import { colors, sizes, toneColors, type } from '../theme';
import { formatClock, weatherRiskInfo } from '../logic';
import { weatherTiles, worstLine } from '../weatherTiles';

// v0.9: fichas con íconos (viento con flecha hacia donde sopla, ráfagas, olas, período) en vez de párrafos.
function Tile({ t, wide }) {
  return (
    <View style={[styles.tile, wide && styles.tileWide]} accessible accessibilityLabel={`${t.label}: ${t.value} ${t.unit}, ${t.sub}`}>
      <View style={styles.tileHead}>
        <Text style={styles.tileIcon}>{t.icon}</Text>
        <Text style={styles.tileLabel} numberOfLines={1}>
          {t.label}
        </Text>
        {t.arrowDeg !== null ? <Text style={[styles.arrow, { transform: [{ rotate: `${Math.round(t.arrowDeg)}deg` }] }]}>↑</Text> : null}
      </View>
      <Text style={styles.tileValue} numberOfLines={1}>
        {t.value}
        {t.unit ? <Text style={styles.tileUnit}> {t.unit}</Text> : null}
      </Text>
      <Text style={styles.tileSub} numberOfLines={2}>
        {t.sub}
      </Text>
    </View>
  );
}

export default function WeatherCard({ weather, loading, error, title = 'Viento y oleaje' }) {
  // 4 fichas en una fila si la tarjeta es ancha (teléfono horizontal); si no, 2 x 2
  const [boxW, setBoxW] = useState(0);
  const wide = boxW >= 480;
  if (loading) {
    return (
      <Card>
        <Text style={styles.label}>{title}</Text>
        <View style={styles.row}>
          <ActivityIndicator color={colors.navy} />
          <Text style={[styles.text, { marginLeft: 10 }]}>Consultando pronóstico…</Text>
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
      <View style={styles.tiles} onLayout={(e) => setBoxW(Math.round(e.nativeEvent.layout.width))}>
        {weatherTiles(weather).map((t) => (
          <Tile key={t.key} t={t} wide={wide} />
        ))}
      </View>
      {worstLine(weather) ? <Text style={styles.line}>{worstLine(weather)}</Text> : null}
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
  label: { ...type.section, fontSize: 16, color: colors.text, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  text: { fontSize: sizes.font, color: colors.text },
  none: { fontSize: 18, fontWeight: '700', color: colors.muted },
  risk: { borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 8 },
  riskText: { fontSize: 16, fontWeight: '700' },
  line: { ...type.secondary, color: colors.text, marginTop: 8, lineHeight: 20 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  tile: { width: '48.5%', backgroundColor: colors.bg, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, borderColor: colors.borderSoft },
  tileWide: { width: '24%' },
  tileHead: { flexDirection: 'row', alignItems: 'center' },
  tileIcon: { fontSize: 16, width: 22 },
  tileLabel: { ...type.caption, color: colors.textSoft, textTransform: 'uppercase', letterSpacing: 0.4, flex: 1 },
  arrow: { fontSize: 18, lineHeight: 20, fontWeight: '800', color: colors.sea, width: 20, textAlign: 'center' },
  tileValue: { fontSize: 24, fontWeight: '700', color: colors.text, marginTop: 2, fontVariant: ['tabular-nums'] },
  tileUnit: { fontSize: 14, fontWeight: '600', color: colors.textSoft },
  tileSub: { ...type.small, color: colors.textSoft },
  reasons: { marginTop: 6 },
  reason: { fontSize: sizes.fontSmall, fontWeight: '600', marginVertical: 1 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 6, lineHeight: 19 },
});
