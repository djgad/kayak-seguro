// v0.6 — "Mareas y luna": próxima pleamar y bajamar, curva de 48 h con "ahora" (Open-Meteo, modelo referencial)
// y fase de la luna calculada en el teléfono (funciona sin internet).
import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import LocateBar from '../components/LocateBar';
import { Banner, BigButton, Card, Header } from '../components/ui';
import { MoonIcon, TideChart, TideRow } from '../components/TideMoon';
import { colors, sizes, type } from '../theme';
import { formatClockDay } from '../logic';
import { formatUTM } from '../lib/utm';
import { TIDE_NOTE, daysText, moonInfo, tideHeightText, tideSummary } from '../tideMoonLogic';
import { relativeTimeEs } from '../chatLogic';

export default function TidesScreen({ tides, loading, position, onRefresh, onRequestPosition, onLocate, onOpenForecast, onBack }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(iv);
  }, []);
  const moon = useMemo(() => moonInfo(new Date(now)), [now]);
  const series = tides && tides.series;
  const sum = useMemo(() => (series ? tideSummary(series, now) : null), [series, now]);
  const win = useWindowDimensions();
  // v0.9: con el teléfono horizontal, marea a la izquierda y luna a la derecha
  const land = win.width > win.height && win.width >= 560;
  const colW = land ? (win.width - 3 * sizes.pad) / 2 : win.width - 2 * sizes.pad;
  const width = Math.max(200, Math.floor(colW - 2 * sizes.pad - 2));
  let where = null;
  if (tides && typeof tides.lat === 'number') {
    try {
      where = formatUTM(tides.lat, tides.lon);
    } catch {}
  }

  return (
    <View style={styles.root}>
      <Header title="Mareas y luna" icon="🌊" onBack={onBack} />
      <ScrollView contentContainerStyle={[styles.body, land && styles.bodyLand]} refreshControl={<RefreshControl refreshing={!!loading} onRefresh={onRefresh} />}>
        <View style={land ? { width: '100%' } : null}>
          <LocateBar position={position} onLocate={onLocate || onRequestPosition} />
        </View>
        {onOpenForecast ? (
          <View style={land ? { width: '100%' } : null}>
            <BigButton title="🗓️ Mareas, luna y tiempo de lunes a domingo en todo Chile" variant="secondary" onPress={onOpenForecast} />
          </View>
        ) : null}
        <View style={land ? styles.col : null}>
          <Card>
            <Text style={styles.label}>Marea</Text>
            {!position && !tides ? (
              <>
                <Text style={styles.p}>Se necesita tu posición GPS para el pronóstico de marea de tu zona: toca «Obtener mi posición».</Text>
              </>
            ) : loading && !tides ? (
              <Text style={styles.p}>Cargando pronóstico de marea…</Text>
            ) : tides && tides.error && !series ? (
              <>
                <Text style={[styles.p, { color: colors.red }]}>{tides.error}</Text>
                <BigButton title="Reintentar" variant="outline" onPress={onRefresh} />
              </>
            ) : !series ? (
              <Text style={styles.p}>Open-Meteo no tiene pronóstico de marea para este punto (puede pasar tierra adentro o muy pegado a la costa). Prueba desde el agua o más cerca del mar.</Text>
            ) : (
              <>
                <View style={styles.nowRow}>
                  <Text style={styles.nowValue}>{tideHeightText(sum && sum.height)}</Text>
                  <Text style={styles.nowTrend}>{sum && sum.trend ? (sum.trend === 'sube' ? '↗ subiendo' : '↘ bajando') : ''}</Text>
                </View>
                <TideRow label="Próxima pleamar" icon="▲" color={colors.sea} ext={sum && sum.nextHigh} />
                <TideRow label="Próxima bajamar" icon="▼" color={colors.orangeText} ext={sum && sum.nextLow} />
                <View style={styles.chart}>
                  <TideChart series={series} now={now} width={width} height={160} />
                </View>
                <Text style={styles.small}>
                  Nivel respecto del nivel medio del mar. {where ? `Punto: ${where}. ` : ''}
                  {tides.at ? `Actualizado ${relativeTimeEs(tides.at, now)}${tides.stale ? ' (sin internet: dato antiguo)' : ''}.` : ''}
                </Text>
              </>
            )}
          </Card>
          {!land ? <Banner tone="warn" text={`⚓ ${TIDE_NOTE}`} /> : null}
        </View>
        <View style={land ? styles.col : null}>
          <Card>
            <Text style={styles.label}>Luna</Text>
            <View style={styles.moonRow}>
              <MoonIcon fraction={moon.fraction} size={land ? 80 : 96} />
              <View style={{ flex: 1, marginLeft: 16 }}>
                <Text style={styles.moonName}>{moon.name}</Text>
                <Text style={styles.moonLine}>Iluminada {moon.illuminationPct}%</Text>
                <Text style={styles.moonLine}>Edad {String(moon.age).replace('.', ',')} días</Text>
              </View>
            </View>
            <View style={styles.moonStats}>
              <View style={styles.stat}>
                <Text style={styles.statIcon}>🌕</Text>
                <Text style={styles.statValue}>{daysText(moon.daysToFull)}</Text>
                <Text style={styles.statLabel}>próxima luna llena</Text>
              </View>
              <View style={styles.stat}>
                <Text style={styles.statIcon}>🌑</Text>
                <Text style={styles.statValue}>{daysText(moon.daysToNew)}</Text>
                <Text style={styles.statLabel}>próxima luna nueva</Text>
              </View>
            </View>
            <Text style={styles.small}>
              Calculada en el teléfono (también sin internet). Fechas: llena {formatClockDay(now + moon.daysToFull * 86400000).replace(/ \d\d:\d\d$/, '')}, nueva{' '}
              {formatClockDay(now + moon.daysToNew * 86400000).replace(/ \d\d:\d\d$/, '')} (± 1 día).
            </Text>
          </Card>
          {land ? <Banner tone="warn" text={`⚓ ${TIDE_NOTE}`} /> : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40 },
  bodyLand: { flexDirection: 'row', alignItems: 'flex-start', gap: sizes.pad },
  col: { flex: 1, minWidth: 0 },
  label: { ...type.overline, color: colors.textSoft, marginBottom: 6 },
  p: { ...type.body, color: colors.text, lineHeight: 22 },
  small: { ...type.small, color: colors.textSoft, marginTop: 6, lineHeight: 18 },
  nowRow: { flexDirection: 'row', alignItems: 'baseline', marginBottom: 4 },
  nowValue: { fontSize: 26, fontWeight: '700', color: colors.text },
  nowTrend: { fontSize: 17, fontWeight: '700', color: colors.sea, marginLeft: 10 },
  chart: { marginTop: 8, alignItems: 'center' },
  moonRow: { flexDirection: 'row', alignItems: 'center' },
  moonName: { ...type.section, fontSize: 19, color: colors.text },
  moonLine: { ...type.secondary, fontSize: 15, color: colors.textSoft, marginTop: 2 },
  moonStats: { flexDirection: 'row', gap: sizes.gap, marginTop: 12 },
  stat: { flex: 1, backgroundColor: colors.bg, borderRadius: 14, padding: 10, alignItems: 'center' },
  statIcon: { fontSize: 20 },
  statValue: { fontSize: 17, fontWeight: '700', color: colors.text },
  statLabel: { fontSize: 13, fontWeight: '600', color: colors.textSoft, textAlign: 'center' },
});
