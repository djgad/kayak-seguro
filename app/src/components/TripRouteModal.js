// "Ver ruta" de un zarpe del historial: ruta completa (get_trip) en el mapa con inicio y fin, distancia,
// duración y las capturas de ese zarpe (privadas).
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import KayakMap from './MapView';
import { Banner, Card } from './ui';
import { CloseButton } from './Alerts';
import { colors, sizes } from '../theme';
import { api, supabaseUrl } from '../data';
import { catchMapData } from '../catchMarkers';
import { formatClockDay, formatDistance, formatDuration, routeSummary, statusInfo } from '../logic';

// v0.9: las ventanas también funcionan con el teléfono horizontal (en iOS el Modal es vertical por defecto)
const ORIENTATIONS = ['portrait', 'landscape'];

export default function TripRouteModal({ trip, onClose, offlineRanges }) {
  const [full, setFull] = useState(null);
  const [catches, setCatches] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!trip) return undefined;
    let alive = true;
    setFull(null);
    setCatches([]);
    setError(null);
    setLoading(true);
    Promise.all([api.getTrip(trip.id), api.tripCatches(trip.id).catch(() => ({ catches: [] }))])
      .then(([t, c]) => {
        if (!alive) return;
        setFull((t && t.trip) || null);
        setCatches((c && c.catches) || []);
      })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [trip]);

  const track = useMemo(
    () => ((full && full.track) || []).filter((p) => typeof p.lat === 'number' && typeof p.lon === 'number'),
    [full],
  );
  const summary = useMemo(() => routeSummary({ ...(trip || {}), ...(full || {}) }, track), [trip, full, track]);
  const pins = useMemo(() => {
    const out = [];
    if (summary.start && typeof summary.start.lat === 'number') out.push({ lat: summary.start.lat, lon: summary.start.lon, kind: 'start', short: 'I', label: 'Inicio' });
    if (summary.end && typeof summary.end.lat === 'number' && track.length > 1) out.push({ lat: summary.end.lat, lon: summary.end.lon, kind: 'end', short: 'F', label: 'Fin' });
    return out;
  }, [summary, track.length]);
  const map = useMemo(() => catchMapData(catches), [catches]);
  // Todos los hooks antes del "return null" (si no, React se cae con "Rendered more hooks…")
  const win = useWindowDimensions();
  if (!trip) return null;
  const st = statusInfo((full && full.status) || trip.status);
  // v0.9: con el teléfono horizontal, mapa a la izquierda y resumen a la derecha
  const land = win.width > win.height && win.width >= 560;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent supportedOrientations={ORIENTATIONS}>
      <View style={styles.root}>
        <View style={[styles.header, land && styles.headerLand]}>
          <Text style={styles.title}>Ruta del {formatClockDay(trip.departedAt)}</Text>
        </View>
        <View style={land ? styles.split : styles.flex}>
        <View style={land ? styles.flex : styles.mapBox}>
          <KayakMap
            track={track}
            kayakers={[]}
            follow={false}
            baseUrl={supabaseUrl}
            catches={map.markers}
            catchLegend={map.legend}
            pins={pins}
            fitKey={full ? `${trip.id}-${track.length}-${map.markers.length}` : null}
            offlineRanges={offlineRanges}
          />
          {loading ? (
            <View style={styles.loading} pointerEvents="none">
              <ActivityIndicator size="large" color={colors.navy} />
            </View>
          ) : null}
        </View>
        <ScrollView style={land ? { width: Math.round(win.width * 0.42), flexGrow: 0 } : styles.flex} contentContainerStyle={styles.body}>
          {error ? <Banner tone="warn" text={`No se pudo cargar la ruta: ${error}`} /> : null}
          <Card>
            <Text style={styles.big}>
              {formatDistance(summary.distanceM) || '0 m'}
              {summary.durationMs !== null ? ` · ${formatDuration(summary.durationMs)}` : ''}
            </Text>
            <Text style={styles.small}>
              {st.label} · {summary.points} puntos GPS · {catches.length} {catches.length === 1 ? 'captura' : 'capturas'}
            </Text>
            {!loading && full && track.length < 2 ? <Text style={styles.small}>Este zarpe no tiene ruta registrada (o tiene un solo punto).</Text> : null}
            {catches.map((c) => (
              <Text key={c.id} style={styles.line}>
                • {formatClockDay(c.t)} {c.species}
                {typeof c.sizeCm === 'number' ? ` ${c.sizeCm} cm` : ''}
                {c.released ? ' · devuelto' : ''}
              </Text>
            ))}
            <Text style={styles.small}>Verde = inicio · rojo = fin · naranjo = tu ruta. Las capturas son privadas.</Text>
          </Card>
          <CloseButtonDark onPress={onClose} />
        </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function CloseButtonDark({ onPress }) {
  return (
    <View style={styles.closeWrap}>
      <CloseButton onPress={onPress} hint="Volver a la bitácora" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { backgroundColor: colors.navy, padding: sizes.pad, paddingTop: 40 },
  title: { color: colors.white, fontSize: 18, fontWeight: '700' },
  mapBox: { height: 340 },
  headerLand: { paddingTop: 12, paddingVertical: 10 },
  split: { flex: 1, flexDirection: 'row' },
  flex: { flex: 1 },
  loading: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  body: { padding: sizes.pad, paddingBottom: 40 },
  big: { fontSize: 19, fontWeight: '700', color: colors.text },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 4 },
  line: { fontSize: sizes.font, color: colors.text, marginTop: 2 },
  closeWrap: { backgroundColor: colors.navy, borderRadius: 14, padding: 4, marginTop: 8 },
});
