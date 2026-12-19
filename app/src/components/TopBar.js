// v0.5 — Barra superior fija en todas las pantallas principales: menú ☰, hora en vivo (Chile), tiempo actual en tu
// posición (temperatura, viento en nudos y km/h con flecha hacia donde sopla, ráfagas, oleaje) y usuarios en línea.
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Gradient from './Gradient';
import { CountBadge } from './ui';
import { colors, gradients } from '../theme';
import { conditionsTexts, formatClockSeconds, formatDayShort, isStale } from '../conditionsLogic';
import { useTutorialTarget } from './Tutorial';
import { useGnssStatus } from '../gnss';
import { gnssSummary } from '../gnssLogic';

// El reloj tiene su propio intervalo: así la app completa no se redibuja cada segundo.
function LiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);
  return (
    <View style={styles.clockBox} accessibilityLabel={`Hora ${formatClockSeconds(now)}`}>
      <Text style={styles.clock}>{formatClockSeconds(now)}</Text>
      <Text style={styles.day}>{formatDayShort(now)}</Text>
    </View>
  );
}

function WindArrow({ deg, size = 16 }) {
  return (
    <View style={{ width: size, height: size, transform: [{ rotate: `${Math.round(deg || 0)}deg` }] }}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d="M12 2 L19 20 L12 15.5 L5 20 Z" fill={colors.orange} stroke={colors.white} strokeWidth={1.2} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

export default function TopBar({ onMenu, menuBadge, conditions, conditionsLoading, onlineText, onConditionsPress }) {
  const menuTarget = useTutorialTarget('top.menu');
  const barTarget = useTutorialTarget('top.bar');
  const t = conditionsTexts(conditions);
  const stale = conditions && isStale(conditions);
  const gnss = gnssSummary(useGnssStatus(true));

  return (
    <View style={styles.wrap} {...barTarget}>
      <Gradient colors={gradients.header} />
      <View style={styles.row}>
        <View {...menuTarget}>
          <Pressable
            onPress={onMenu}
            style={({ pressed }) => [styles.menuBtn, pressed && styles.menuBtnPressed]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Abrir menú"
          >
            <View style={styles.burger}>
              <View style={styles.burgerLine} />
              <View style={styles.burgerLine} />
              <View style={styles.burgerLine} />
            </View>
            <CountBadge value={menuBadge} style={styles.menuBadge} />
          </Pressable>
        </View>
        <LiveClock />
        <View style={{ flex: 1 }} />
        {onlineText ? (
          <View style={styles.online}>
            <Text style={styles.onlineText} numberOfLines={2}>
              {onlineText}
            </Text>
          </View>
        ) : null}
      </View>
      <Pressable onPress={onConditionsPress} style={styles.weather} accessibilityRole="button" accessibilityLabel={`Tiempo: ${t.temp}. ${t.sky || ''}. Viento ${t.wind || 'sin datos'}`}>
        {conditions ? (
          <>
            <Text style={styles.wIcon}>{conditions.icon}</Text>
            <Text style={styles.wTemp}>{t.temp}</Text>
            {t.wind ? (
              <View style={styles.wGroup}>
                <WindArrow deg={conditions.arrowDeg} />
                <Text style={styles.wText}>{t.wind}</Text>
              </View>
            ) : null}
            {t.gust ? <Text style={styles.wSoft}>{t.gust}</Text> : null}
            {t.wave ? <Text style={styles.wSoft}>🌊 {t.wave}</Text> : null}
            {stale ? <Text style={styles.wStale}>(antiguo)</Text> : null}
          </>
        ) : (
          <Text style={styles.wSoft}>{conditionsLoading ? 'Consultando el tiempo…' : '🌡️ Tiempo: sin datos (sin GPS o sin internet)'}</Text>
        )}
      </Pressable>
      {gnss ? (
        <View style={styles.gnssRow} accessibilityLabel={`Satélites. ${gnss.text}. ${gnss.detail}`}>
          <View style={[styles.gnssDot, { backgroundColor: gnss.tone === 'good' ? colors.green : gnss.tone === 'warn' ? colors.amber : colors.red }]} />
          <Text style={styles.gnssText} numberOfLines={1}>
            {gnss.text}
          </Text>
          {gnss.detail ? (
            <Text style={styles.gnssDetail} numberOfLines={1}>
              {gnss.detail}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', paddingHorizontal: 10, paddingTop: 4, paddingBottom: 5 },
  row: { flexDirection: 'row', alignItems: 'center' },
  menuBtn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  menuBtnPressed: { backgroundColor: 'rgba(255,255,255,0.28)' },
  burger: { width: 22, height: 16, justifyContent: 'space-between' },
  burgerLine: { height: 3, borderRadius: 1.5, backgroundColor: colors.white },
  menuBadge: { position: 'absolute', top: -4, right: -6 },
  clockBox: { marginLeft: 10 },
  clock: { color: colors.white, fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: 0.5 },
  day: { color: '#BFD3EA', fontSize: 12, fontWeight: '600', marginTop: -1 },
  online: { backgroundColor: 'rgba(21,122,58,0.9)', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4, maxWidth: 150 },
  onlineText: { color: colors.white, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  weather: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 4, minHeight: 26, columnGap: 10, rowGap: 2 },
  wIcon: { fontSize: 16 },
  wTemp: { color: colors.white, fontSize: 15, fontWeight: '700' },
  wGroup: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  wText: { color: colors.white, fontSize: 14, fontWeight: '600' },
  wSoft: { color: '#D6E4F3', fontSize: 13, fontWeight: '500' },
  gnssRow: { flexDirection: 'row', alignItems: 'center', marginTop: 1, gap: 6, flexWrap: 'wrap' },
  gnssDot: { width: 8, height: 8, borderRadius: 4 },
  gnssText: { color: colors.white, fontSize: 13, fontWeight: '600' },
  gnssDetail: { color: '#BFD3EA', fontSize: 12, fontWeight: '500' },
  wStale: { color: colors.amber, fontSize: 13, fontWeight: '600' },
});
