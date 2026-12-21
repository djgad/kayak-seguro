// Bitácora de pesca (PRIVADA): historial de zarpes (con "Ver ruta"), todas tus capturas con totales por especie
// y el "Mapa de capturas" (v4) con color por especie y filtro.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Banner, BigButton, Card, Chip, Header } from '../components/ui';
import KayakMap from '../components/MapView';
import TripRouteModal from '../components/TripRouteModal';
import { colors, sizes } from '../theme';
import { api, supabaseUrl } from '../data';
import { addCatchQueueListener, queuedToCatch, removeQueuedCatch } from '../catches';
import { catchMapData } from '../catchMarkers';
import { emergencyReasonShort, filterCatchesBySpecies, formatClockDay, formatDuration, speciesLegend, speciesStyle, speciesTotals, statusInfo } from '../logic';

function catchLine(c) {
  const parts = [`${c.sizeCm} cm`];
  if (typeof c.weightKg === 'number') parts.push(`${String(c.weightKg).replace('.', ',')} kg`);
  if (c.released) parts.push('devuelto al mar');
  return parts.join(' · ');
}

function CatchesMap({ catches, offlineRanges }) {
  const [filter, setFilter] = useState(null);
  const legend = useMemo(() => speciesLegend(catches), [catches]);
  const shown = useMemo(() => filterCatchesBySpecies(catches, filter), [catches, filter]);
  const data = useMemo(() => catchMapData(shown), [shown]);
  const [fit, setFit] = useState(1);
  useEffect(() => setFit((f) => f + 1), [filter, catches.length]);
  const win = useWindowDimensions();
  // v0.9: con el teléfono horizontal, filtros a la izquierda y mapa a la derecha
  const land = win.width > win.height && win.width >= 560;
  const chips = (
    <View style={[styles.chips, land && styles.chipsCol]}>
      <Chip label={`Todas (${legend.reduce((a, l) => a + l.count, 0)})`} on={!filter} onPress={() => setFilter(null)} />
      {legend.map((l) => {
        const on = filter === l.key;
        return <Chip key={l.key} label={`${l.label} (${l.count})`} dot={l.color} on={on} onPress={() => setFilter(on ? null : l.key)} />;
      })}
    </View>
  );
  const notes = (
    <>
      {!data.markers.length ? <Text style={styles.small}>Aún no hay capturas con posición GPS para mostrar en el mapa.</Text> : null}
      <Text style={styles.small}>Toca un punto para ver la especie, talla y hora. 🔒 Sólo tú ves este mapa.</Text>
    </>
  );
  const map = (
    <View style={[styles.mapBox, land ? { flex: 1, height: Math.max(220, win.height - 170) } : { height: Math.max(260, Math.round(win.height * 0.5)) }]}>
      <KayakMap
        track={[]}
        kayakers={[]}
        follow={false}
        baseUrl={supabaseUrl}
        catches={data.markers}
        catchLegend={data.legend}
        fitKey={data.markers.length ? `f${fit}` : null}
        offlineRanges={offlineRanges}
      />
    </View>
  );
  if (land) {
    return (
      <View style={styles.mapSplit}>
        <ScrollView style={styles.mapSide} nestedScrollEnabled>
          {chips}
          {notes}
        </ScrollView>
        {map}
      </View>
    );
  }
  return (
    <>
      {chips}
      {map}
      {notes}
    </>
  );
}

export default function LogbookScreen({ onBack, offlineRanges, shareCatches }) {
  const [tab, setTab] = useState('catches');
  const [routeTrip, setRouteTrip] = useState(null);
  const [trips, setTrips] = useState([]);
  const [catches, setCatches] = useState([]);
  const [queued, setQueued] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [t, c] = await Promise.all([api.trips(20), api.catches(200)]);
      setTrips((t && t.trips) || []);
      setCatches((c && c.catches) || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => addCatchQueueListener(setQueued), []);

  const all = useMemo(() => [...queued.map(queuedToCatch), ...catches], [queued, catches]);
  const win = useWindowDimensions();
  const land = win.width > win.height && win.width >= 560;
  const totals = useMemo(() => speciesTotals(all), [all]);

  const remove = (c) => {
    Alert.alert('Borrar captura', `¿Borrar ${c.species} de ${c.sizeCm} cm?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          try {
            if (c.pending) await removeQueuedCatch(c.id);
            else {
              await api.deleteCatch(c.id);
              setCatches((cur) => cur.filter((x) => x.id !== c.id));
            }
          } catch (e) {
            Alert.alert('No se pudo borrar', e.message);
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.root}>
      <Header title="Bitácora de pesca" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body} scrollEnabled={tab !== 'map'} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} enabled={tab !== 'map'} />}>
        {land && tab === 'map' ? null : (
        <Banner
          tone="ok"
          text={
            shareCatches === false
              ? '🔒 Tu bitácora es privada: no se comparte con otros kayakistas ni se incluye en el informe de emergencia. No compartes capturas en el mapa de pique.'
              : '🔒 Tu bitácora es privada: nadie ve tus capturas ni van en el informe de emergencia. Sólo se suman conteos anónimos por zona de ~500 m al mapa de pique (puedes apagarlo en Configuración).'
          }
        />
        )}
        <View style={styles.tabs}>
          <Pressable style={[styles.tab, tab === 'catches' && styles.tabOn]} onPress={() => setTab('catches')} accessibilityRole="tab">
            <Text style={[styles.tabText, tab === 'catches' && styles.tabTextOn]}>Capturas ({all.length})</Text>
          </Pressable>
          <Pressable style={[styles.tab, tab === 'map' && styles.tabOn]} onPress={() => setTab('map')} accessibilityRole="tab">
            <Text style={[styles.tabText, tab === 'map' && styles.tabTextOn]}>Mapa de capturas</Text>
          </Pressable>
          <Pressable style={[styles.tab, tab === 'trips' && styles.tabOn]} onPress={() => setTab('trips')} accessibilityRole="tab">
            <Text style={[styles.tabText, tab === 'trips' && styles.tabTextOn]}>Zarpes ({trips.length})</Text>
          </Pressable>
        </View>
        {error ? <Banner tone="warn" text={`Sin conexión con el servidor: ${error}`} /> : null}
        {loading && !trips.length && !catches.length ? <ActivityIndicator size="large" color={colors.navy} style={{ marginTop: 20 }} /> : null}

        {tab === 'map' ? <CatchesMap catches={all} offlineRanges={offlineRanges} /> : null}
        {tab === 'catches' ? (
          <>
            <Card>
              <Text style={styles.label}>Totales por especie</Text>
              {!totals.length ? <Text style={styles.small}>Aún no registras capturas.</Text> : null}
              {totals.map((t) => (
                <View key={t.species} style={styles.totRow}>
                  <Text style={styles.totName}>{t.species}</Text>
                  <Text style={styles.totVal}>
                    {t.count}
                    {t.released ? ` (${t.released} devueltas)` : ''} · máx. {t.maxSizeCm} cm
                  </Text>
                </View>
              ))}
            </Card>
            {all.map((c) => (
              <Card key={c.id}>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title}>
                      <Text style={{ color: speciesStyle(c.species).color }}>●</Text> {c.species}
                    </Text>
                    <Text style={styles.text}>{catchLine(c)}</Text>
                    <Text style={styles.small}>
                      {formatClockDay(c.t)}
                      {c.utmText ? ` · ${c.utmText}` : ''}
                      {c.pending ? ' · pendiente de envío' : ''}
                    </Text>
                    {c.note ? <Text style={styles.small}>“{c.note}”</Text> : null}
                  </View>
                  <BigButton variant="outline" title="Borrar" onPress={() => remove(c)} style={styles.del} />
                </View>
              </Card>
            ))}
          </>
        ) : null}
        {tab === 'trips'
          ? trips.map((t) => {
            const st = statusInfo(t.status);
            return (
              <Card key={t.id}>
                <Text style={styles.title}>{formatClockDay(t.departedAt)}</Text>
                <Text style={styles.text}>
                  {st.label}
                  {typeof t.durationMin === 'number' ? ` · ${formatDuration(t.durationMin * 60000)}` : ''}
                  {typeof t.distanceKm === 'number' ? ` · ${t.distanceKm.toFixed(1)} km` : ''}
                </Text>
                <Text style={styles.small}>
                  Capturas: {t.catchCount || 0}
                  {t.emergencyReason ? ` · alerta: ${emergencyReasonShort(t.emergencyReason)}` : ''}
                </Text>
                <BigButton variant="secondary" title="🗺 Ver ruta" subtitle="Ruta completa, distancia y capturas" onPress={() => setRouteTrip(t)} />
              </Card>
            );
          })
          : null}
        {tab === 'trips' && !loading && !trips.length ? <Text style={styles.small}>Aún no hay zarpes en tu historial.</Text> : null}
      </ScrollView>
      {routeTrip ? <TripRouteModal trip={routeTrip} offlineRanges={offlineRanges} onClose={() => setRouteTrip(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 48 },
  tabs: { flexDirection: 'row', gap: 8, marginVertical: 6 },
  tab: {
    flex: 1,
    minHeight: 52,
    borderWidth: 2,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
    paddingHorizontal: 4,
    borderRadius: sizes.radius,
  },
  tabOn: { backgroundColor: colors.sea, borderColor: colors.sea },
  tabText: { fontSize: 15, fontWeight: '700', color: colors.text, textAlign: 'center' },
  tabTextOn: { color: colors.white },
  label: { fontSize: 13, fontWeight: '700', color: colors.textSoft, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 },
  totRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 4, gap: 10 },
  totName: { fontSize: sizes.font, fontWeight: '600', color: colors.text, flexShrink: 1 },
  totVal: { fontSize: 15, color: colors.text, textAlign: 'right', flexShrink: 1 },
  rowTop: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '700', color: colors.text },
  text: { fontSize: sizes.font, color: colors.text, marginTop: 2 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 3 },
  del: { minWidth: 96, marginLeft: 8 },
  mapBox: { borderRadius: sizes.radius, overflow: 'hidden', marginVertical: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  chipsCol: { flexDirection: 'column', alignItems: 'stretch', flexWrap: 'nowrap', marginTop: 0 },
  mapSplit: { flexDirection: 'row', gap: 10, marginTop: 4 },
  mapSide: { width: 210, flexGrow: 0 },
});
