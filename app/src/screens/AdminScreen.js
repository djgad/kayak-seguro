// v0.5 — Modo administrador (sólo cuentas con kayak_is_admin()): zarpes abiertos en tiempo real (cada 10 s),
// mapa con todos los zarpes, usuarios en línea y zarpes de las últimas 24 h.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { BigButton, Card, Header, SectionTitle } from '../components/ui';
import TelegramAdminCard from '../components/TelegramAdminCard';
import SubscriptionAdminCard from '../components/SubscriptionAdminCard';
import PasswordAdminCard from '../components/PasswordAdminCard';
import ChatTtlAdminCard from '../components/ChatTtlAdminCard';
import NotifyAdminCard from '../components/NotifyAdminCard';
import Gradient from '../components/Gradient';
import KayakMap from '../components/MapView';
import { colors, gradients, shadow, sizes } from '../theme';
import { api, supabaseUrl } from '../data';
import { formatUTM } from '../lib/utm';
import { emergencyReasonShort, formatClockDay } from '../logic';
import { lastSeenText, openTripsToMarkers, sortOpenTrips, statusChip } from '../adminLogic';
import { relativeTimeEs } from '../chatLogic';

const REFRESH_MS = 10000;

// v1.2 — Ventana de conectados: "En vivo" (app abierta en los últimos minutos, se actualiza cada 10 s) y
// "Hoy" (todos los que entraron desde las 00:00 de Chile, con cuántos zarpes hicieron).
function ConnectedModal({ visible, online, now, onClose }) {
  const [tab, setTab] = useState('live');
  const [today, setToday] = useState(null);
  const [err, setErr] = useState(null);
  const loadToday = useCallback(async () => {
    setErr(null);
    try {
      setToday(await api.adminSeenToday());
    } catch (e) {
      setErr(e.message);
    }
  }, []);
  useEffect(() => {
    if (!visible || tab !== 'today') return undefined;
    loadToday();
    const iv = setInterval(loadToday, 30000);
    return () => clearInterval(iv);
  }, [visible, tab, loadToday]);
  const list = tab === 'live' ? online || [] : today || [];
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={styles.root}>
        <Header title="Conectados" icon="👥" onBack={onClose} />
        <View style={styles.tabs}>
          {[
            { id: 'live', label: `En vivo (${(online || []).length})` },
            { id: 'today', label: `Hoy${today ? ` (${today.length})` : ''}` },
          ].map((t) => (
            <Pressable key={t.id} onPress={() => setTab(t.id)} style={[styles.tab, tab === t.id && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === t.id }}>
              <Text style={[styles.tabText, tab === t.id && styles.tabTextOn]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.small}>
            {tab === 'live' ? 'Con la app abierta en los últimos 3 minutos. Se actualiza cada 10 s.' : 'Entraron a la app desde las 00:00 (hora de Chile). Se actualiza cada 30 s.'}
          </Text>
          {err ? <Text style={styles.error}>⚠ {err}</Text> : null}
          {tab === 'today' && !today && !err ? <ActivityIndicator size="large" color={colors.navy} style={{ margin: 20 }} /> : null}
          <Card>
            {list.length ? (
              list.map((u, i) => (
                <View key={`${u.name}-${i}`} style={styles.userRow}>
                  <View style={[styles.dot, { backgroundColor: u.atSea ? colors.sea : colors.green }]} />
                  <Text style={styles.userName} numberOfLines={1}>
                    {u.name || 'Kayakista'}
                  </Text>
                  <Text style={styles.userMeta}>
                    {u.atSea ? '⛵ en el mar · ' : ''}
                    {tab === 'today' && u.tripsToday ? `${u.tripsToday} zarpe${u.tripsToday === 1 ? '' : 's'} · ` : ''}
                    {relativeTimeEs(u.lastSeenAt, now)}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={styles.small}>{tab === 'live' ? 'Nadie con la app abierta en los últimos minutos.' : today ? 'Nadie ha entrado hoy todavía.' : ''}</Text>
            )}
          </Card>
          <BigButton title="Cerrar" variant="secondary" onPress={onClose} />
        </ScrollView>
      </View>
    </Modal>
  );
}

function Chip({ status, reason }) {
  const c = statusChip(status);
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      <Text style={[styles.chipText, { color: c.fg }]}>
        {c.label}
        {status === 'emergency' && reason ? ` · ${emergencyReasonShort(reason)}` : ''}
      </Text>
    </View>
  );
}

function Tile({ label, value, tone }) {
  return (
    <View style={[styles.tile, tone === 'danger' && value > 0 && styles.tileDanger]}>
      <Text style={[styles.tileValue, tone === 'danger' && value > 0 && { color: colors.white }]}>{value}</Text>
      <Text style={[styles.tileLabel, tone === 'danger' && value > 0 && { color: colors.white }]}>{label}</Text>
    </View>
  );
}

export default function AdminScreen({ onBack, onForbidden, offlineRanges }) {
  const [showConnected, setShowConnected] = useState(false); // v1.2
  // v1.3.5: cuántas personas abrieron la app hoy (desde las 00:00 de Chile), a la vista en el panel
  const [todayCount, setTodayCount] = useState(null);
  useEffect(() => {
    let alive = true;
    const loadToday = () =>
      api
        .adminSeenToday()
        .then((l) => alive && setTodayCount(l.length))
        .catch(() => {});
    loadToday();
    const iv = setInterval(loadToday, 60000);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, []);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const mapRef = useRef(null);
  const scrollRef = useRef(null);
  const [mapY, setMapY] = useState(0);
  const [fit, setFit] = useState(0);
  const win = useWindowDimensions();
  // v0.9: con el teléfono horizontal el mapa queda fijo a la derecha y la lista se desplaza a la izquierda
  const land = win.width > win.height && win.width >= 560;
  const landRef = useRef(land);
  landRef.current = land;
  const firstFit = useRef(false);
  // La app se redibuja cada segundo durante un zarpe: el callback va en una referencia para no reiniciar la consulta
  const forbiddenRef = useRef(onForbidden);
  forbiddenRef.current = onForbidden;

  const load = useCallback(async () => {
    try {
      const r = await api.adminLive();
      setData(r);
      setError(null);
      setNow(Date.now());
    } catch (e) {
      if (e.status === 403) {
        if (forbiddenRef.current) forbiddenRef.current();
        return;
      }
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = AppState.currentState === 'active';
    load();
    const iv = setInterval(() => {
      if (active) load();
    }, REFRESH_MS);
    const sub = AppState.addEventListener('change', (s) => {
      active = s === 'active';
      if (active) load();
    });
    return () => {
      clearInterval(iv);
      sub.remove();
    };
  }, [load]);

  const open = useMemo(() => sortOpenTrips(data ? data.openTrips : []), [data]);
  const markers = useMemo(() => openTripsToMarkers(open), [open]);
  useEffect(() => {
    if (markers.length && !firstFit.current) {
      firstFit.current = true;
      setFit((f) => f + 1);
    }
  }, [markers.length]);

  const showOnMap = (t) => {
    const p = t.lastPosition;
    if (!p || typeof p.lat !== 'number') {
      Alert.alert('Sin posición', 'Este zarpe todavía no envía posición GPS.');
      return;
    }
    if (scrollRef.current && !landRef.current) scrollRef.current.scrollTo({ y: Math.max(0, mapY - 10), animated: true });
    setTimeout(() => mapRef.current && mapRef.current.focus(p.lat, p.lon, `${t.userName || 'Kayakista'} · ${statusChip(t.status).label}`), 350);
  };

  const openReport = (t) => {
    if (!t.reportUrl) {
      Alert.alert('Informe', 'Este zarpe no tiene link de informe.');
      return;
    }
    Linking.openURL(t.reportUrl).catch(() => Alert.alert('Informe', 'No se pudo abrir el informe.'));
  };

  const totals = (data && data.totals) || { users: 0, tripsToday: 0, emergenciesToday: 0 };
  const emergencies = open.filter((t) => t.status === 'emergency').length;

  const mapView = (
    <View
      style={[styles.map, land ? styles.mapSide : { height: Math.max(280, Math.round(win.height * 0.45)) }]}
      onLayout={(e) => setMapY(e.nativeEvent.layout.y)}
    >
      <KayakMap
        ref={mapRef}
        track={[]}
        kayakers={markers}
        follow={false}
        baseUrl={supabaseUrl}
        fitKey={fit ? `a${fit}` : null}
        offlineRanges={offlineRanges}
      />
      <Pressable onPress={() => setFit((f) => f + 1)} style={styles.fitBtn} accessibilityRole="button">
        <Text style={styles.fitText}>⤢ Ver todos</Text>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.root}>
      <Header title="Modo administrador" icon="🛡️" onBack={onBack} />
      <View style={land ? styles.split : styles.flex}>
      <ScrollView ref={scrollRef} style={styles.flex} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
        {/* v1.2: fondo sólido bajo el degradado: si la tarjeta crecía, el texto blanco de abajo quedaba sobre blanco */}
        <View style={[styles.hero, { backgroundColor: emergencies ? '#8E0D17' : '#14335C' }]}>
          <Gradient colors={emergencies ? gradients.heroDanger : gradients.hero} radius={20} />
          <Text style={styles.heroTitle}>{emergencies ? `🚨 ${emergencies} ${emergencies === 1 ? 'emergencia activa' : 'emergencias activas'}` : '✅ Sin emergencias activas'}</Text>
          <Text style={styles.heroSub}>
            Actualiza cada 10 s{data && data.at ? ` · último dato ${relativeTimeEs(data.at, now)}` : ''}
            {loading ? ' · cargando…' : ''}
          </Text>
        </View>
        {error ? <Text style={styles.error}>⚠ {error} (se reintenta solo)</Text> : null}

        <View style={styles.tiles}>
          <Tile label="Entraron hoy" value={todayCount === null ? '…' : todayCount} />
          <Tile label="Zarpes abiertos" value={open.length} />
          <Tile label="En línea" value={data ? data.online.length : 0} />
          <Tile label="Zarpes hoy" value={totals.tripsToday} />
          <Tile label="Emergencias hoy" value={totals.emergenciesToday} tone="danger" />
          <Tile label="Usuarios" value={totals.users} />
        </View>

        <BigButton title="👥 Ver conectados (en vivo y hoy)" variant="secondary" onPress={() => setShowConnected(true)} style={{ marginTop: 10 }} />

        <TelegramAdminCard />
        <SubscriptionAdminCard />
        <PasswordAdminCard />
        <ChatTtlAdminCard />
        <NotifyAdminCard />
        <SectionTitle>Zarpes abiertos ({open.length})</SectionTitle>
        {loading && !data ? <ActivityIndicator size="large" color={colors.navy} style={{ margin: 20 }} /> : null}
        {data && !open.length ? <Text style={styles.small}>No hay zarpes abiertos en este momento.</Text> : null}
        {open.map((t) => {
          const p = t.lastPosition || null;
          let utm = p && p.utmText;
          if (!utm && p && typeof p.lat === 'number') {
            try {
              utm = formatUTM(p.lat, p.lon);
            } catch {}
          }
          return (
            <Card key={t.id} style={t.status === 'emergency' ? styles.tripEmergency : null}>
              <View style={styles.tripHead}>
                <Text style={styles.tripName} numberOfLines={1}>
                  {t.userName || 'Kayakista'}
                </Text>
                <Chip status={t.status} reason={t.emergencyReason} />
              </View>
              <Text style={styles.line}>
                Zarpe {formatClockDay(t.departedAt)} · Arribo {formatClockDay(t.eta)}
              </Text>
              {t.returnDeadline ? <Text style={styles.line}>Plazo de llegada: {formatClockDay(t.returnDeadline)}</Text> : null}
              <Text style={styles.line}>📍 {utm || 'sin posición'}</Text>
              <Text style={styles.lineSoft}>
                Última señal {lastSeenText(t, now)} · {t.pointCount || 0} puntos
              </Text>
              <View style={styles.btns}>
                <Pressable onPress={() => showOnMap(t)} style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]} accessibilityRole="button">
                  <Text style={styles.btnText}>🗺 Ver en el mapa</Text>
                </Pressable>
                <Pressable onPress={() => openReport(t)} style={({ pressed }) => [styles.btn, styles.btnAlt, pressed && styles.btnPressed]} accessibilityRole="button">
                  <Text style={[styles.btnText, { color: colors.text }]}>📄 Abrir informe</Text>
                </Pressable>
              </View>
            </Card>
          );
        })}

        {!land ? (
          <>
            <SectionTitle>Mapa de zarpes abiertos</SectionTitle>
            {mapView}
          </>
        ) : null}

        <SectionTitle>Usuarios en línea ahora ({data ? data.online.length : 0})</SectionTitle>
        <Card>
          {data && data.online.length ? (
            data.online.map((u, i) => (
              <View key={`${u.name}-${i}`} style={styles.userRow}>
                <View style={[styles.dot, { backgroundColor: u.atSea ? colors.sea : colors.green }]} />
                <Text style={styles.userName} numberOfLines={1}>
                  {u.name || 'Kayakista'}
                </Text>
                <Text style={styles.userMeta}>
                  {u.atSea ? '⛵ en el mar · ' : ''}
                  {relativeTimeEs(u.lastSeenAt, now)}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.small}>Nadie con la app abierta en los últimos minutos.</Text>
          )}
        </Card>

        <SectionTitle>Zarpes de las últimas 24 h</SectionTitle>
        <Card>
          {data && data.recentTrips.length ? (
            data.recentTrips.map((t) => (
              <View key={t.id} style={styles.recent}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.userName} numberOfLines={1}>
                    {t.userName || 'Kayakista'}
                  </Text>
                  <Text style={styles.userMeta}>
                    {formatClockDay(t.departedAt)}
                    {t.arrivedAt ? ` → ${formatClockDay(t.arrivedAt)}` : ''}
                  </Text>
                </View>
                <Chip status={t.status} reason={t.emergencyReason} />
              </View>
            ))
          ) : (
            <Text style={styles.small}>Sin zarpes en las últimas 24 horas.</Text>
          )}
        </Card>
      </ScrollView>
      {land ? <View style={{ width: Math.round(win.width * 0.48) }}>{mapView}</View> : null}
      </View>
      <ConnectedModal visible={showConnected} online={data ? data.online : []} now={now} onClose={() => setShowConnected(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40 },
  hero: { borderRadius: 20, padding: 14, overflow: 'hidden', ...shadow },
  tabs: { flexDirection: 'row', margin: sizes.pad, marginBottom: 0, backgroundColor: colors.surfaceMuted, borderRadius: 14, padding: 4 },
  tab: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  tabOn: { backgroundColor: colors.navy },
  tabText: { fontSize: 15, fontWeight: '700', color: colors.text },
  tabTextOn: { color: colors.white },
  heroTitle: { color: colors.white, fontSize: 18, fontWeight: '700' },
  heroSub: { color: '#D6E4F3', fontSize: 14, fontWeight: '500', marginTop: 4 },
  error: { color: colors.red, fontWeight: '600', fontSize: 15, marginTop: 8 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  tile: { flexGrow: 1, minWidth: '30%', backgroundColor: colors.card, borderRadius: 16, padding: 12, alignItems: 'center', borderWidth: 1, borderColor: colors.borderSoft },
  tileDanger: { backgroundColor: colors.red, borderColor: colors.red },
  tileValue: { fontSize: 22, fontWeight: '700', color: colors.text },
  tileLabel: { fontSize: 13, fontWeight: '600', color: colors.textSoft, textAlign: 'center' },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft },
  tripEmergency: { borderColor: colors.red, borderWidth: 3, backgroundColor: colors.redSoft },
  tripHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  tripName: { flex: 1, fontSize: 17, fontWeight: '700', color: colors.text, marginRight: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  chipText: { fontSize: 13, fontWeight: '700' },
  line: { fontSize: 15, color: colors.text, fontWeight: '600', marginTop: 2 },
  lineSoft: { fontSize: 14, color: colors.textSoft, fontWeight: '500', marginTop: 2 },
  btns: { flexDirection: 'row', gap: 8, marginTop: 10 },
  btn: { flex: 1, minHeight: 52, borderRadius: 14, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  btnAlt: { backgroundColor: colors.card, borderWidth: 2, borderColor: colors.text },
  btnPressed: { opacity: 0.8 },
  btnText: { color: colors.white, fontSize: 15, fontWeight: '700' },
  map: { borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: colors.borderSoft },
  mapSide: { flex: 1, borderRadius: 0, borderWidth: 0, borderLeftWidth: 1 },
  split: { flex: 1, flexDirection: 'row' },
  flex: { flex: 1 },
  fitBtn: { position: 'absolute', right: 10, top: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.card, borderWidth: 2, borderColor: colors.navy, justifyContent: 'center', elevation: 4 },
  fitText: { fontSize: 15, fontWeight: '700', color: colors.text },
  userRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  dot: { width: 12, height: 12, borderRadius: 6, marginRight: 10 },
  userName: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.text },
  userMeta: { fontSize: 14, color: colors.textSoft, fontWeight: '500' },
  recent: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.divider },
});
