// v0.8 — Barra superior compacta, estilo app de mapas de pesca: menú ☰ y hora a la izquierda; a la derecha
// íconos con su valor (temperatura, viento con flecha hacia donde sopla y ráfaga, oleaje, satélites y
// kayakistas conectados). Una sola fila en teléfonos anchos / horizontal; dos filas bajas en teléfonos angostos.
// Tocar el tiempo abre el detalle (onConditionsPress); tocar los satélites o los conectados muestra el detalle.
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import Gradient from './Gradient';
import { CountBadge } from './ui';
import { colors, gradients } from '../theme';
import { conditionsTexts, formatClockSeconds, formatDayShort, isStale } from '../conditionsLogic';
import { useTutorialTarget } from './Tutorial';
import { useGnssStatus } from '../gnss';
import { gnssSummary } from '../gnssLogic';

const WHITE = '#FFFFFF';
const SOFT = '#BFD3EA';
const ICON = '#D6E4F3';
const TONE_DOT = { good: '#3DDC84', warn: '#F4A100', bad: '#FF5A5F' };

// El reloj tiene su propio intervalo: así la app completa no se redibuja cada segundo.
function LiveClock({ compact }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const iv = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(iv);
  }, []);
  const time = formatClockSeconds(now);
  const day = formatDayShort(now);
  return (
    <View style={styles.clockBox} accessible accessibilityLabel={`Hora ${time}, ${day}`}>
      <Text style={[styles.clock, compact && styles.clockCompact]}>{time}</Text>
      <Text style={styles.day}>{day}</Text>
    </View>
  );
}

// ---------- Íconos (react-native-svg) ----------
function WindArrow({ deg, size = 16 }) {
  return (
    <View style={{ width: size, height: size, transform: [{ rotate: `${Math.round(deg || 0)}deg` }] }}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d="M12 2 L19 20 L12 15.5 L5 20 Z" fill={colors.orange} stroke={WHITE} strokeWidth={1.2} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

function WaveIcon({ size = 16 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M2 9c2.5 0 2.5-2.5 5-2.5S9.5 9 12 9s2.5-2.5 5-2.5S19.5 9 22 9" stroke="#7FD3F7" strokeWidth={2.2} fill="none" strokeLinecap="round" />
      <Path d="M2 15c2.5 0 2.5-2.5 5-2.5S9.5 15 12 15s2.5-2.5 5-2.5S19.5 15 22 15" stroke="#7FD3F7" strokeWidth={2.2} fill="none" strokeLinecap="round" />
    </Svg>
  );
}

function SatelliteIcon({ size = 15 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="9" y="9" width="6" height="6" rx="1" fill={ICON} transform="rotate(45 12 12)" />
      <Rect x="2.5" y="2.5" width="6" height="4" rx="0.8" fill={ICON} transform="rotate(45 5.5 4.5)" />
      <Rect x="15.5" y="17.5" width="6" height="4" rx="0.8" fill={ICON} transform="rotate(45 18.5 19.5)" />
      <Path d="M4 15a5 5 0 0 0 5 5" stroke={ICON} strokeWidth={1.8} fill="none" strokeLinecap="round" />
    </Svg>
  );
}

function PeopleIcon({ size = 15 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="9" cy="8" r="3.6" fill={ICON} />
      <Path d="M2.5 20c0-3.6 2.9-6.2 6.5-6.2s6.5 2.6 6.5 6.2z" fill={ICON} />
      <Circle cx="17" cy="9" r="2.8" fill={ICON} opacity={0.75} />
      <Path d="M15.5 13.6c3.3 0 6 2.3 6 5.6h-4.4c0-2.2-0.6-4-1.6-5.6z" fill={ICON} opacity={0.75} />
    </Svg>
  );
}

function KayakIcon({ size = 16 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M1.5 14.5c4.5 2.6 16.5 2.6 21 0-4.5-1.8-16.5-1.8-21 0z" fill={colors.orange} />
      <Path d="M6 6.5 L18 21" stroke={ICON} strokeWidth={1.8} strokeLinecap="round" />
      <Circle cx="11.5" cy="11.4" r="1.9" fill={ICON} />
    </Svg>
  );
}

function Chip({ children }) {
  return <View style={styles.chip}>{children}</View>;
}

const round = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
const dec1 = (v) => v.toFixed(1).replace('.', ',');

// ---------- Satélites ----------
function gnssChip(raw, nowMs = Date.now()) {
  const g = gnssSummary(raw, nowMs);
  if (!g) return null;
  const fresh = raw && typeof raw.at === 'number' && nowMs - raw.at < 15000 && typeof raw.visible === 'number';
  const SAT = '🛰️';
  const plain = g.text.startsWith(SAT) ? g.text.slice(SAT.length).trim() : g.text;
  let value = '…';
  if (raw && raw.permission === false) value = '!';
  else if (raw && raw.gpsEnabled === false) value = 'off';
  else if (fresh) value = String(raw.used || 0);
  return { value, tone: g.tone, text: plain, detail: g.detail };
}

export default function TopBar({ onMenu, menuBadge, conditions, conditionsLoading, onlineText, online, onConditionsPress, update, onUpdatePress, onUpdateDismiss }) {
  const menuTarget = useTutorialTarget('top.menu');
  const barTarget = useTutorialTarget('top.bar');
  const { width } = useWindowDimensions();
  const wide = width >= 560;
  const t = conditionsTexts(conditions);
  const stale = conditions && isStale(conditions);
  const sat = gnssChip(useGnssStatus(true));

  const onlineN = online && typeof online.online === 'number' ? online.online : null;
  const atSeaN = online && typeof online.atSea === 'number' ? online.atSea : null;
  const showOnline = onlineN !== null || atSeaN !== null;
  const onlineLabel = showOnline
    ? `${onlineN || 0} kayakista${onlineN === 1 ? '' : 's'} en línea, ${atSeaN || 0} en el mar`
    : onlineText || '';

  const showSatDetail = () => {
    if (!sat) return;
    Alert.alert('Satélites GNSS', [sat.text, sat.detail ? `En uso por sistema: ${sat.detail}` : null].filter(Boolean).join('\n\n'));
  };
  const showOnlineDetail = () =>
    Alert.alert('Kayakistas conectados', `${onlineN || 0} con la app abierta ahora.\n${atSeaN || 0} con un zarpe activo en el mar.`);

  const windKn = conditions ? round(conditions.windKn) : null;
  const gustKn = conditions ? round(conditions.gustKn) : null;
  const tempC = conditions ? round(conditions.tempC) : null;
  const waveM = conditions && typeof conditions.waveM === 'number' && Number.isFinite(conditions.waveM) ? conditions.waveM : null;
  const condLabel = conditions
    ? [
        `Tiempo ahora: ${t.sky || ''}`,
        tempC !== null ? `${tempC} grados` : null,
        t.wind ? `viento ${t.wind}` : null,
        gustKn !== null ? `ráfagas de ${gustKn} nudos` : null,
        waveM !== null ? `olas de ${dec1(waveM)} metros` : null,
        stale ? 'datos antiguos' : null,
        'Toca para ver el detalle',
      ]
        .filter(Boolean)
        .join('. ')
    : conditionsLoading
      ? 'Consultando el tiempo'
      : 'Tiempo sin datos: sin GPS o sin internet';

  const conditionsChips = (
    <Pressable
      onPress={onConditionsPress}
      hitSlop={6}
      style={({ pressed }) => [styles.chipGroup, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={condLabel}
    >
      {conditions ? (
        <>
          <Chip>
            <Text style={styles.sky}>{conditions.icon}</Text>
            <Text style={styles.value}>{tempC !== null ? `${tempC}°` : '—'}</Text>
          </Chip>
          {windKn !== null ? (
            <Chip>
              <WindArrow deg={conditions.arrowDeg} />
              <Text style={styles.value}>{windKn}</Text>
              <Text style={styles.unit}>kn</Text>
              {gustKn !== null && gustKn > windKn ? <Text style={styles.gust}>↑{gustKn}</Text> : null}
            </Chip>
          ) : null}
          {waveM !== null ? (
            <Chip>
              <WaveIcon />
              <Text style={styles.value}>{dec1(waveM)}</Text>
              <Text style={styles.unit}>m</Text>
            </Chip>
          ) : null}
          {stale ? <View style={styles.staleDot} /> : null}
        </>
      ) : (
        <Text style={styles.noData} numberOfLines={1}>
          {conditionsLoading ? 'Tiempo…' : 'Tiempo: sin datos'}
        </Text>
      )}
    </Pressable>
  );

  const statusChips = (
    <View style={styles.chipGroup}>
      {sat ? (
        <Pressable onPress={showSatDetail} hitSlop={6} style={({ pressed }) => [styles.chip, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Satélites: ${sat.text}. Toca para ver el detalle`}>
          <SatelliteIcon />
          <Text style={styles.value}>{sat.value}</Text>
          <View style={[styles.dot, { backgroundColor: TONE_DOT[sat.tone] || TONE_DOT.warn }]} />
        </Pressable>
      ) : null}
      {showOnline ? (
        <Pressable onPress={showOnlineDetail} hitSlop={6} style={({ pressed }) => [styles.chip, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={onlineLabel}>
          <PeopleIcon />
          <Text style={styles.valueSmall}>{onlineN || 0}</Text>
          <KayakIcon />
          <Text style={styles.valueSmall}>{atSeaN || 0}</Text>
        </Pressable>
      ) : onlineText ? (
        <Text style={styles.noData} numberOfLines={1}>
          {onlineText}
        </Text>
      ) : null}
    </View>
  );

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
            accessibilityLabel={menuBadge ? `Abrir menú, ${menuBadge} mensajes sin leer` : 'Abrir menú'}
          >
            <View style={styles.burger}>
              <View style={[styles.burgerLine, { backgroundColor: WHITE }]} />
              <View style={[styles.burgerLine, { backgroundColor: WHITE }]} />
              <View style={[styles.burgerLine, { backgroundColor: WHITE }]} />
            </View>
            <CountBadge value={menuBadge} style={styles.menuBadge} />
          </Pressable>
        </View>
        <LiveClock compact={!wide} />
        {update ? (
          <View style={styles.updPill}>
            <Pressable
              onPress={onUpdatePress}
              hitSlop={6}
              style={({ pressed }) => [styles.updMain, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Actualización disponible, versión ${update.version}. Toca para instalar`}
            >
              <Text style={styles.updText}>⬇ {update.version}</Text>
            </Pressable>
            <Pressable
              onPress={onUpdateDismiss}
              hitSlop={8}
              style={styles.updClose}
              accessibilityRole="button"
              accessibilityLabel="Ocultar el aviso de actualización hasta la próxima versión"
            >
              <Text style={styles.updCloseText}>×</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.spacer} />
        {wide ? conditionsChips : null}
        {statusChips}
      </View>
      {!wide ? <View style={styles.row2}>{conditionsChips}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', paddingHorizontal: 8, paddingTop: 3, paddingBottom: 4, backgroundColor: '#071A33' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  row2: { flexDirection: 'row', justifyContent: 'flex-end', minHeight: 26, marginTop: -2 },
  spacer: { flex: 1, minWidth: 4 },
  // v0.9.4: aviso de actualización (pequeño, junto a la hora)
  updPill: { flexDirection: 'row', alignItems: 'center', marginLeft: 6, borderRadius: 14, backgroundColor: '#FF8A00', overflow: 'hidden' },
  updMain: { paddingLeft: 9, paddingRight: 4, paddingVertical: 4 },
  updText: { color: '#0B2545', fontWeight: '800', fontSize: 13 },
  updClose: { paddingHorizontal: 7, paddingVertical: 4, borderLeftWidth: 1, borderLeftColor: 'rgba(11,37,69,0.25)' },
  updCloseText: { color: '#0B2545', fontWeight: '800', fontSize: 15, lineHeight: 16 },
  menuBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  menuBtnPressed: { backgroundColor: 'rgba(255,255,255,0.26)' },
  burger: { width: 20, height: 14, justifyContent: 'space-between' },
  burgerLine: { height: 2.5, borderRadius: 1.25 },
  menuBadge: { position: 'absolute', top: -4, right: -6 },
  clockBox: { marginLeft: 10, justifyContent: 'center' },
  clock: { color: WHITE, fontSize: 19, lineHeight: 22, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: 0.3 },
  clockCompact: { fontSize: 18 },
  day: { color: SOFT, fontSize: 11, lineHeight: 13, fontWeight: '600' },
  chipGroup: { flexDirection: 'row', alignItems: 'center', columnGap: 10, borderRadius: 10, paddingHorizontal: 2, minHeight: 32 },
  pressed: { backgroundColor: 'rgba(255,255,255,0.14)' },
  chip: { flexDirection: 'row', alignItems: 'center', columnGap: 3, minHeight: 32, borderRadius: 8, paddingHorizontal: 2 },
  sky: { fontSize: 15, lineHeight: 18 },
  value: { color: WHITE, fontSize: 15, lineHeight: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  valueSmall: { color: WHITE, fontSize: 14, lineHeight: 18, fontWeight: '700', fontVariant: ['tabular-nums'], marginRight: 2 },
  unit: { color: SOFT, fontSize: 11, lineHeight: 18, fontWeight: '600' },
  gust: { color: '#FFD08A', fontSize: 12, lineHeight: 18, fontWeight: '700', marginLeft: 2 },
  dot: { width: 7, height: 7, borderRadius: 3.5, marginLeft: 1 },
  staleDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#F4A100' },
  noData: { color: SOFT, fontSize: 13, fontWeight: '600' },
});
