// v0.5 — "Mapa" desde el menú cuando no hay zarpe: tu posición, tus capturas (privadas) y las capas del mapa.
// Con zarpe activo el menú abre la pantalla del zarpe (mapa en vivo con ruta y kayakistas cercanos).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Header } from '../components/ui';
import KayakMap from '../components/MapView';
import { colors } from '../theme';
import { supabaseUrl } from '../data';
import { catchMapData } from '../catchMarkers';
import { formatUTM } from '../lib/utm';
import { quickPoint } from '../conditions';

export default function MapScreen({ myPos, catches, offlineRanges, onBack, onZarpe }) {
  const [pos, setPos] = useState(myPos || null);
  const [searching, setSearching] = useState(!myPos);
  const mapRef = useRef(null);

  useEffect(() => {
    let alive = true;
    if (!myPos) {
      quickPoint({ ask: true }).then((p) => {
        if (!alive) return;
        if (p) setPos(p);
        setSearching(false);
      });
    }
    return () => {
      alive = false;
    };
  }, [myPos]);

  const me = useMemo(() => (pos ? { lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy } : null), [pos]);
  const data = useMemo(() => catchMapData(catches || []), [catches]);
  let utm = null;
  if (pos) {
    try {
      utm = formatUTM(pos.lat, pos.lon);
    } catch {}
  }

  return (
    <View style={styles.root}>
      <Header title="Mapa" icon="🗺️" onBack={onBack} />
      <View style={styles.map}>
        <KayakMap ref={mapRef} me={me} track={[]} kayakers={[]} follow baseUrl={supabaseUrl} catches={data.markers} catchLegend={data.legend} offlineRanges={offlineRanges} />
        {me ? (
          <Pressable onPress={() => mapRef.current && mapRef.current.center(me.lat, me.lon, 15)} style={styles.centerBtn} accessibilityRole="button">
            <Text style={styles.centerText}>◎ Centrar</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={styles.footer}>
        <Text style={styles.utm}>{utm ? `📍 ${utm}` : searching ? 'Buscando tu posición GPS…' : 'Sin posición GPS (activa la ubicación).'}</Text>
        <Text style={styles.small}>Tus capturas se ven con el color de cada especie (sólo tú las ves). Los kayakistas cercanos aparecen durante el zarpe.</Text>
        <Pressable onPress={onZarpe} style={({ pressed }) => [styles.zarpe, pressed && { backgroundColor: colors.orangeDark }]} accessibilityRole="button">
          <Text style={styles.zarpeText}>⛵ Marcar zarpe</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  map: { flex: 1 },
  centerBtn: { position: 'absolute', right: 10, top: 10, minHeight: 52, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.navy, justifyContent: 'center', elevation: 4 },
  centerText: { fontSize: 17, fontWeight: '900', color: colors.navy },
  footer: { padding: 14, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: '#DDE6EF' },
  utm: { fontSize: 18, fontWeight: '900', color: colors.navy },
  small: { fontSize: 14, color: colors.textSoft, marginTop: 4, lineHeight: 20 },
  zarpe: { minHeight: 60, borderRadius: 16, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  zarpeText: { fontSize: 20, fontWeight: '900', color: colors.navy },
});
