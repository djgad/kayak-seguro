// Bitácora de pesca (PRIVADA): historial de zarpes y todas tus capturas con totales por especie.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, BigButton, Card, Header } from '../components/ui';
import { colors, sizes } from '../theme';
import { api } from '../data';
import { addCatchQueueListener, queuedToCatch, removeQueuedCatch } from '../catches';
import { emergencyReasonShort, formatClockDay, formatDuration, speciesTotals, statusInfo } from '../logic';

function catchLine(c) {
  const parts = [`${c.sizeCm} cm`];
  if (typeof c.weightKg === 'number') parts.push(`${String(c.weightKg).replace('.', ',')} kg`);
  if (c.released) parts.push('devuelto al mar');
  return parts.join(' · ');
}

export default function LogbookScreen({ onBack }) {
  const [tab, setTab] = useState('catches');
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
      <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <Banner tone="ok" text="🔒 Tu bitácora es privada: no se comparte con otros kayakistas ni se incluye en el informe de emergencia." />
        <View style={styles.tabs}>
          <Pressable style={[styles.tab, tab === 'catches' && styles.tabOn]} onPress={() => setTab('catches')} accessibilityRole="tab">
            <Text style={[styles.tabText, tab === 'catches' && styles.tabTextOn]}>Capturas ({all.length})</Text>
          </Pressable>
          <Pressable style={[styles.tab, tab === 'trips' && styles.tabOn]} onPress={() => setTab('trips')} accessibilityRole="tab">
            <Text style={[styles.tabText, tab === 'trips' && styles.tabTextOn]}>Zarpes ({trips.length})</Text>
          </Pressable>
        </View>
        {error ? <Banner tone="warn" text={`Sin conexión con el servidor: ${error}`} /> : null}
        {loading && !trips.length && !catches.length ? <ActivityIndicator size="large" color={colors.navy} style={{ marginTop: 20 }} /> : null}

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
                    <Text style={styles.title}>🐟 {c.species}</Text>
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
        ) : (
          trips.map((t) => {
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
              </Card>
            );
          })
        )}
        {tab === 'trips' && !loading && !trips.length ? <Text style={styles.small}>Aún no hay zarpes en tu historial.</Text> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 48 },
  tabs: { flexDirection: 'row', marginVertical: 8 },
  tab: {
    flex: 1,
    minHeight: 54,
    borderWidth: 2,
    borderColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    marginHorizontal: 3,
    borderRadius: 12,
  },
  tabOn: { backgroundColor: colors.navy },
  tabText: { fontSize: 18, fontWeight: '900', color: colors.navy },
  tabTextOn: { color: colors.white },
  label: { fontSize: sizes.fontSmall, fontWeight: '800', color: colors.textSoft, textTransform: 'uppercase', marginBottom: 6 },
  totRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  totName: { fontSize: sizes.font, fontWeight: '800', color: colors.navy },
  totVal: { fontSize: sizes.font, color: colors.text },
  rowTop: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 20, fontWeight: '900', color: colors.navy },
  text: { fontSize: sizes.font, color: colors.text, marginTop: 2 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 3 },
  del: { minWidth: 96, marginLeft: 8 },
});
