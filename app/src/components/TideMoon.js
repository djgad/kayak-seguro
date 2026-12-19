// v0.6 — Ícono de la luna (SVG), curva de marea de 48 h y tarjeta "Mareas y luna" del panel.
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { colors, shadow } from '../theme';
import { formatClock, formatClockDay } from '../logic';
import { daysText, moonPath, tideCurve, tideHeightText } from '../tideMoonLogic';

export function MoonIcon({ fraction, size = 56 }) {
  const r = size / 2 - 2;
  const c = size / 2;
  const d = moonPath(fraction, c, c, r, { south: true });
  return (
    <Svg width={size} height={size} accessibilityRole="image" accessibilityLabel="Fase de la luna">
      <Circle cx={c} cy={c} r={r} fill="#1B2A44" stroke="#8FA3BF" strokeWidth={1.5} />
      {d ? <Path d={d} fill="#F5EFC8" /> : null}
    </Svg>
  );
}

export function TideChart({ series, now = Date.now(), width = 320, height = 150 }) {
  const from = Math.floor(now / 3600000) * 3600000 - 6 * 3600000;
  const chartH = height - 34;
  const curve = tideCurve(series, { from, hours: 48, width, height: chartH, pad: 14 });
  if (!curve) return null;
  const nowX = curve.x(now);
  return (
    <Svg width={width} height={height} accessibilityRole="image" accessibilityLabel="Curva de marea de 48 horas">
      {curve.ticks.map((t) => (
        <React.Fragment key={t.t}>
          <Line x1={t.x} y1={0} x2={t.x} y2={chartH} stroke={colors.divider} strokeWidth={1} />
          <SvgText x={t.x} y={height - 4} fontSize={11} fontWeight="700" fill={colors.textSoft} textAnchor="middle">
            {formatClock(t.t)}
          </SvgText>
        </React.Fragment>
      ))}
      <Path d={curve.path} stroke={colors.sea} strokeWidth={3} fill="none" />
      {curve.marks.map((m) => (
        <React.Fragment key={`${m.type}-${m.t}`}>
          <Circle cx={m.x} cy={m.y} r={4} fill={m.type === 'high' ? colors.sea : colors.orange} />
          <SvgText x={m.x} y={m.type === 'high' ? m.y - 8 : m.y + 16} fontSize={11} fontWeight="900" fill={colors.navy} textAnchor="middle">
            {formatClock(m.t)}
          </SvgText>
        </React.Fragment>
      ))}
      {nowX >= 0 && nowX <= width ? (
        <>
          <Line x1={nowX} y1={0} x2={nowX} y2={chartH} stroke={colors.red} strokeWidth={2} strokeDasharray="4 3" />
          <SvgText x={Math.min(width - 18, Math.max(18, nowX))} y={chartH + 14} fontSize={12} fontWeight="900" fill={colors.red} textAnchor="middle">
            ahora
          </SvgText>
        </>
      ) : null}
    </Svg>
  );
}

// Tarjeta del panel: luna (siempre, se calcula en el teléfono) + próxima pleamar y bajamar (si hay datos)
export function TideMoonCard({ moon, tides, loading, onPress, target }) {
  const sum = tides && tides.summary;
  let tideText;
  if (sum && (sum.nextHigh || sum.nextLow)) tideText = null;
  else if (loading) tideText = 'Cargando mareas…';
  else if (tides && tides.noData) tideText = 'Sin pronóstico de marea para este punto.';
  else if (tides && tides.error) tideText = tides.error;
  else tideText = 'Mareas: necesita tu posición e internet.';
  return (
    <View {...(target || {})}>
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.pressedSoft }]} accessibilityRole="button" accessibilityLabel="Mareas y luna">
        <MoonIcon fraction={moon.fraction} size={58} />
        <View style={styles.body}>
          <Text style={styles.title}>🌊 Mareas y luna</Text>
          <Text style={styles.moon}>
            {moon.name} · {moon.illuminationPct}%
          </Text>
          {tideText ? (
            <Text style={styles.small} numberOfLines={2}>
              {tideText}
            </Text>
          ) : (
            <View style={styles.tideRow}>
              {sum.nextHigh ? <Text style={styles.tide}>▲ Pleamar {formatClockDay(sum.nextHigh.t)}</Text> : null}
              {sum.nextLow ? <Text style={styles.tide}>▼ Bajamar {formatClockDay(sum.nextLow.t)}</Text> : null}
            </View>
          )}
        </View>
        {loading ? <ActivityIndicator color={colors.navy} /> : <Text style={styles.chev}>›</Text>}
      </Pressable>
    </View>
  );
}

export function TideRow({ label, icon, ext, color }) {
  return (
    <View style={styles.extRow}>
      <Text style={[styles.extIcon, { color }]}>{icon}</Text>
      <View style={{ flex: 1 }}>
        <Text style={styles.extLabel}>{label}</Text>
        <Text style={styles.extValue}>{ext ? `${formatClockDay(ext.t)} · ${tideHeightText(ext.h)}` : '—'}</Text>
      </View>
    </View>
  );
}

export { daysText };

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderRadius: 14, padding: 12, minHeight: 68, marginVertical: 6, borderWidth: 1, borderColor: colors.borderSoft, ...shadow, elevation: 2 },
  body: { flex: 1, marginLeft: 12 },
  title: { fontSize: 16, fontWeight: '700', color: colors.navy },
  moon: { fontSize: 15, fontWeight: '600', color: colors.textSoft, marginTop: 1 },
  tideRow: { marginTop: 2 },
  tide: { fontSize: 15, fontWeight: '600', color: colors.sea },
  small: { fontSize: 14, fontWeight: '700', color: colors.textSoft, marginTop: 2 },
  chev: { fontSize: 24, color: colors.navy, fontWeight: '700', marginLeft: 6 },
  extRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 4 },
  extIcon: { fontSize: 20, fontWeight: '700', width: 36 },
  extLabel: { fontSize: 13, fontWeight: '700', color: colors.textSoft, textTransform: 'uppercase' },
  extValue: { fontSize: 17, fontWeight: '700', color: colors.navy },
});
