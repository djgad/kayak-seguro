// Panel principal del kayakista (v0.5: tarjeta destacada con el estado y el botón de zarpe, accesos rápidos,
// "Mi nivel" y contactos de emergencia).
import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Banner, BigButton, Card, CountBadge, SectionTitle } from '../components/ui';
import { ConnectionBadge } from '../components/Alerts';
import Gradient from '../components/Gradient';
import { LevelCard } from './GameScreen';
import { TideMoonCard } from '../components/TideMoon';
import { useTutorialTarget } from '../components/Tutorial';
import LocateBar from '../components/LocateBar';
import { colors, gradients, shadow, shadowSoft, sizes, type } from '../theme';
import { emergencyReasonText, formatClockDay, formatPhone, statusInfo } from '../logic';

function greeting(now = new Date()) {
  const h = now.getHours();
  if (h < 12) return 'Buenos días';
  if (h < 20) return 'Buenas tardes';
  return 'Buenas noches';
}

const HERO = { none: gradients.hero, active: gradients.heroSea, returning: gradients.heroSea, alarm: gradients.heroAlarm, emergency: gradients.heroDanger };

// v0.8: columnas de accesos rápidos según el ancho (3 vertical; 5 en horizontal o tablet; 9 en pantallas muy anchas)
function gridColumns(width) {
  if (width >= 1000) return 9;
  if (width >= 600) return 5;
  return 3;
}

function Tile({ icon, label, sub, onPress, badge, target, tone, disabled, width }) {
  return (
    <View style={[styles.tileWrap, { width }]} {...(target || {})}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.tile, tone === 'danger' && styles.tileDanger, disabled && styles.tileDisabled, pressed && styles.tilePressed]}
        accessibilityRole="button"
        accessibilityLabel={badge ? `${label}, ${badge} sin leer` : label}
      >
        <Text style={styles.tileIcon}>{icon}</Text>
        <Text style={[styles.tileLabel, tone === 'danger' && { color: colors.dangerText }]} numberOfLines={2}>
          {label}
        </Text>
        {sub ? (
          <Text style={styles.tileSub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
        <CountBadge value={badge} style={styles.tileBadge} />
      </Pressable>
    </View>
  );
}

// v0.8.2: "Ver mi zarpe" parpadea con un punto verde mientras hay un zarpe activo
// (para no olvidar marcar "Llegué a tierra" al volver).
function ActiveTripButton({ trip, onPress, style }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: false }),
        Animated.timing(pulse, { toValue: 0, duration: 800, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const emergency = trip.status === 'emergency';
  const glow = emergency ? '#FF4D5A' : '#3BE37A';
  const sub = emergency
    ? 'Emergencia activa: abre tu zarpe'
    : trip.status === 'returning' && trip.returnDeadline
      ? `Activo · marca tu llegada antes de las ${formatClockDay(trip.returnDeadline)}`
      : `Activo · al llegar marca "Llegué a tierra"`;
  return (
    <Animated.View
      style={[
        banner.btnWrap,
        style,
        {
          borderColor: pulse.interpolate({ inputRange: [0, 1], outputRange: ['rgba(59,227,122,0.15)', glow] }),
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }),
        },
      ]}
    >
      <BigButton big variant="success" title="⛵ Ver mi zarpe" subtitle={sub} onPress={onPress} accessibilityLabel={`Ver mi zarpe. Zarpe activo. ${sub}`} />
      <View style={banner.dotBox} pointerEvents="none">
        <Animated.View style={[banner.ring, { backgroundColor: glow, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.2, 0.75] }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1.6] }) }] }]} />
        <View style={banner.dot} />
      </View>
    </Animated.View>
  );
}

const banner = StyleSheet.create({
  btnWrap: { borderWidth: 3, borderRadius: 18, padding: 2 },
  wrap: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 10, gap: 12, elevation: 3 },
  dotBox: { position: 'absolute', right: 16, top: 16, width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 22, height: 22, borderRadius: 11, backgroundColor: '#B8F5C8' },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#FFFFFF' },
  title: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  sub: { color: '#E3F7E9', fontSize: 13, fontWeight: '600', marginTop: 2 },
  go: { color: '#FFFFFF', fontSize: 28, fontWeight: '700', marginLeft: 4 },
});

export default function DashboardScreen({
  user,
  contacts,
  trip,
  connected,
  queued,
  refreshing,
  onRefresh,
  onZarpe,
  onOpenTrip,
  onContacts,
  onSettings,
  onExit,
  onLogbook,
  onOfflineMaps,
  offlineZones,
  game,
  onGame,
  onChat,
  chatUnread,
  onMap,
  onReturnHome,
  onSosInfo,
  // v0.6
  onPique,
  onSpots,
  spotsCount,
  onTides,
  onForecast,
  moon,
  tides,
  tidesLoading,
  position,
  onLocate,
}) {
  const st = statusInfo(trip ? trip.status : 'none');
  const firstName = ((user && user.name) || '').split(' ')[0];
  const noContacts = !contacts || contacts.length === 0;
  const tZarpe = useTutorialTarget('dash.zarpe');
  const tContacts = useTutorialTarget('dash.contacts');
  const tChat = useTutorialTarget('dash.chat');
  const tLevel = useTutorialTarget('dash.level');
  const tMap = useTutorialTarget('dash.map');
  const tSos = useTutorialTarget('dash.sos');
  const tHome = useTutorialTarget('dash.returnHome');
  const tLog = useTutorialTarget('dash.logbook');
  const tPique = useTutorialTarget('dash.pique');
  const tSpots = useTutorialTarget('dash.spots');
  const tTides = useTutorialTarget('dash.tides');
  const heroColors = HERO[trip ? trip.status : 'none'] || gradients.hero;
  const win = useWindowDimensions();
  const wide = win.width > win.height && win.width >= 640; // horizontal: tarjeta principal y mareas/nivel lado a lado
  const tileW = `${100 / gridColumns(win.width)}%`;

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} />}>
      <View style={wide ? styles.topRow : null}>
        <View style={wide ? styles.topMain : null}>
          <View style={[styles.hero, { backgroundColor: heroColors[1] || '#1D4E89' }]}>
            <Gradient colors={heroColors} radius={18} />
            {game ? (
              <Pressable onPress={onGame} style={styles.xpRow} accessibilityRole="button" accessibilityLabel={`Nivel ${game.level}, ${game.rank}. Abrir juego y medallas`}>
                <Text style={styles.xpText} numberOfLines={1}>
                  🏅 Nivel {game.level} · {game.rank}
                </Text>
                <View style={styles.xpTrack}>
                  <View style={[styles.xpFill, { width: `${Math.max(3, Math.round((game.progress || 0) * 100))}%` }]} />
                </View>
                <Text style={styles.xpPct}>{game.maxed ? 'máx.' : `${Math.round((game.progress || 0) * 100)}%`}</Text>
              </Pressable>
            ) : null}
            <Text style={styles.hello}>
              {greeting()}
              {firstName ? `, ${firstName}` : ''} 👋
            </Text>
            <ConnectionBadge connected={connected} queued={queued} />
            <Text style={styles.heroText}>{st.description}</Text>
            {trip && trip.status === 'emergency' ? <Text style={[styles.heroText, styles.heroStrong]}>{emergencyReasonText(trip.emergencyReason)}</Text> : null}
            {trip && trip.status === 'returning' && trip.returnDeadline ? (
              <Text style={styles.heroText}>Marca tu llegada antes de las {formatClockDay(trip.returnDeadline)}</Text>
            ) : trip ? (
              <Text style={styles.heroText}>Hora estimada de arribo: {formatClockDay(trip.eta)}</Text>
            ) : null}
            <View {...tZarpe}>
              {trip ? (
                <ActiveTripButton trip={trip} onPress={onOpenTrip} style={styles.heroBtn} />
              ) : (
                <BigButton
                  big
                  title="⛵ Marcar zarpe"
                  subtitle={noContacts ? 'Primero agrega un contacto de emergencia' : 'Salir al mar con aviso automático'}
                  onPress={onZarpe}
                  disabled={noContacts}
                  style={styles.heroBtn}
                />
              )}
            </View>
          </View>
        </View>
        {wide ? (
          <View style={styles.topSide}>
            {moon ? <TideMoonCard moon={moon} tides={tides} loading={tidesLoading} onPress={onTides} target={tTides} /> : null}
            <View {...tLevel}>
              <LevelCard game={game} onPress={onGame} compact />
            </View>
          </View>
        ) : null}
      </View>

      {noContacts ? <Banner tone="danger" text="Agrega al menos un contacto de emergencia antes de zarpar." /> : null}

      {/* v1.3.4: tu zona; el botón actualiza el GPS, el tiempo de la barra superior y la marea */}
      {onLocate ? <LocateBar position={position} onLocate={onLocate} /> : null}
      {!wide && moon ? <TideMoonCard moon={moon} tides={tides} loading={tidesLoading} onPress={onTides} target={tTides} /> : null}

      <SectionTitle>Accesos rápidos</SectionTitle>
      <View style={styles.grid}>
        <Tile width={tileW} icon="🗺️" label="Mapa" sub={trip ? 'en vivo' : 'tu zona'} onPress={onMap} target={tMap} />
        <Tile width={tileW} icon="📻" label="Chat y walkie" sub="a 10 km" onPress={onChat} badge={chatUnread} target={tChat} />
        <Tile width={tileW} icon="🔥" label="Mapa de pique" sub="dónde pican" onPress={onPique} target={tPique} />
        <Tile width={tileW} icon="⭐" label="Mis puntos" sub={spotsCount ? `${spotsCount} guardado(s)` : 'favoritos'} onPress={onSpots} target={tSpots} />
        <Tile width={tileW} icon="📒" label="Bitácora" sub="privada" onPress={onLogbook} target={tLog} />
        <Tile width={tileW} icon="🏅" label="Medallas" sub={game ? `${game.unlockedCount}/${game.totalMedals}` : null} onPress={onGame} />
        <Tile width={tileW} icon="🧭" label="Volver a casa" sub={trip ? 'cámara' : 'en el zarpe'} onPress={onReturnHome} target={tHome} disabled={!trip} />
        <Tile width={tileW} icon="🌊" label="Mareas y luna" sub={moon ? `${moon.emoji} ${moon.illuminationPct}%` : null} onPress={onTides} />
        {onForecast ? <Tile width={tileW} icon="🗓️" label="Pronóstico" sub="lunes a domingo" onPress={onForecast} /> : null}
        <Tile width={tileW} icon="🆘" label="SOS" sub="cómo funciona" onPress={onSosInfo} target={tSos} tone="danger" />
      </View>

      {!wide ? (
        <View {...tLevel}>
          <LevelCard game={game} onPress={onGame} compact />
        </View>
      ) : null}

      <View {...tContacts}>
        <Card>
          <Text style={styles.cardLabel}>🆘 Contactos de emergencia</Text>
          {noContacts ? (
            <Text style={styles.cardText}>Aún no tienes contactos. Recibirán un WhatsApp con tu última posición si no confirmas tu regreso.</Text>
          ) : (
            contacts.map((c, i) => (
              <View key={`${c.phone}-${i}`} style={styles.contactRow}>
                <View style={styles.contactAvatar}>
                  <Text style={styles.contactInitial}>{String(c.name || '?').slice(0, 1).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.contact}>{c.name}</Text>
                  <Text style={styles.contactPhone}>{formatPhone(c.phone)}</Text>
                </View>
              </View>
            ))
          )}
          <BigButton title={noContacts ? 'Agregar contactos' : 'Editar contactos'} variant="secondary" onPress={onContacts} />
        </Card>
      </View>

      <Pressable onPress={onOfflineMaps} style={({ pressed }) => [styles.offline, pressed && { opacity: 0.9 }]} accessibilityRole="button">
        <Text style={styles.offlineIcon}>📥</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.offlineTitle}>Mapas sin conexión</Text>
          <Text style={styles.offlineSub}>{offlineZones ? `${offlineZones} zona(s) descargada(s)` : 'Descarga el mapa de tu zona antes de salir'}</Text>
        </View>
        <Text style={styles.chev}>›</Text>
      </Pressable>

      <View style={styles.row}>
        <BigButton title="⚙️ Configuración" variant="outline" onPress={onSettings} style={styles.half} />
        <BigButton title="🚪 Salir" variant="outline" onPress={onExit} style={styles.half} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingTop: 12, paddingBottom: 32 },
  hero: { borderRadius: 18, padding: 14, overflow: 'hidden', ...shadow },
  topRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  topMain: { flex: 1.2 },
  topSide: { flex: 1 },
  hello: { ...type.title, color: colors.white },
  // v1.2: barra de progreso del juego sobre el saludo
  xpRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  xpText: { color: '#FFE2B0', fontSize: 13, fontWeight: '700', flexShrink: 1, maxWidth: '55%' },
  xpTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden' },
  xpFill: { height: 8, borderRadius: 4, backgroundColor: colors.orange },
  xpPct: { color: colors.white, fontSize: 12, fontWeight: '700', minWidth: 32, textAlign: 'right' },
  statusRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  statusPill: { backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
  statusPillText: { color: colors.white, fontSize: 15, fontWeight: '700' },
  heroText: { fontSize: 15, color: colors.white, lineHeight: 21, marginTop: 6, fontWeight: '500' },
  heroStrong: { fontWeight: '700' },
  heroBtn: { marginTop: 12, ...shadowSoft },
  cardLabel: { ...type.overline, fontSize: 13, color: colors.textSoft, marginBottom: 6 },
  cardText: { fontSize: 15, color: colors.text, lineHeight: 21 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  tileWrap: { padding: 3 },
  tile: { minHeight: 76, borderRadius: 14, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 6, borderWidth: 1, borderColor: colors.borderSoft, ...shadowSoft },
  tileDanger: { borderColor: colors.red, borderWidth: 1.5 },
  tileDisabled: { opacity: 0.55 },
  tilePressed: { backgroundColor: colors.pressedSoft },
  tileIcon: { fontSize: 24 },
  tileLabel: { fontSize: 14, fontWeight: '700', color: colors.text, textAlign: 'center', marginTop: 3 },
  tileSub: { fontSize: 12, fontWeight: '500', color: colors.textSoft, marginTop: 1 },
  tileBadge: { position: 'absolute', top: 5, right: 5 },
  contactRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 4 },
  contactAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.sea, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  contactInitial: { color: colors.white, fontWeight: '700', fontSize: 16 },
  contact: { fontSize: 16, color: colors.text, fontWeight: '600' },
  contactPhone: { fontSize: 14, color: colors.textSoft, fontWeight: '500' },
  offline: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56, marginVertical: 6, borderWidth: 1, borderColor: colors.borderSoft, ...shadowSoft },
  offlineIcon: { fontSize: 22, marginRight: 10 },
  offlineTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  offlineSub: { fontSize: 13, fontWeight: '500', color: colors.textSoft },
  chev: { fontSize: 24, color: colors.text, fontWeight: '600' },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, gap: sizes.gap },
  half: { flex: 1 },
});
