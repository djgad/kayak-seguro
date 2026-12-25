// v0.5 — "Mapa" desde el menú cuando no hay zarpe: tu posición, tus capturas (privadas) y las capas del mapa.
// Con zarpe activo el menú abre la pantalla del zarpe (mapa en vivo con ruta y kayakistas cercanos).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Header } from '../components/ui';
import KayakMap from '../components/MapView';
import LocateBar from '../components/LocateBar';
import { colors } from '../theme';
import { supabaseUrl } from '../data';
import { catchMapData } from '../catchMarkers';
import { formatUTM } from '../lib/utm';
import { quickPoint } from '../conditions';

// v0.6: spots (estrellas de Mis puntos), focus { lat, lon, label, key } (Ver en el mapa), onLongPress (guardar punto)
export default function MapScreen({ myPos, catches, offlineRanges, onBack, onMenu, onZarpe, spots, focus, onLongPress, onSpotTap, onLocate }) {
  const [pos, setPos] = useState(myPos || null);
  // v0.8: en horizontal el mapa va a la izquierda (~60 %) y la información y el botón de zarpe a la derecha
  const win = useWindowDimensions();
  const landscape = win.width > win.height;
  const [searching, setSearching] = useState(!myPos);
  const mapRef = useRef(null);

  // v1.3.4: si llega una posición nueva (botón "Mi posición" u otra pantalla), el mapa la usa
  useEffect(() => {
    if (myPos) setPos(myPos);
  }, [myPos]);
  const locate = async () => {
    const p = onLocate ? await onLocate() : await quickPoint({ ask: true });
    if (p) {
      setPos(p);
      setFollow(true);
      if (mapRef.current) mapRef.current.center(p.lat, p.lon, 15);
    }
    return p;
  };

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

  const [follow, setFollow] = useState(!focus);
  useEffect(() => {
    if (!focus) return undefined;
    setFollow(false);
    const t = setTimeout(() => mapRef.current && mapRef.current.focus(focus.lat, focus.lon, focus.label), 900);
    return () => clearTimeout(t);
  }, [focus]);

  const me = useMemo(() => (pos ? { lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy, heading: pos.heading, speed: pos.speed } : null), [pos]);
  const data = useMemo(() => catchMapData(catches || []), [catches]);
  let utm = null;
  if (pos) {
    try {
      utm = formatUTM(pos.lat, pos.lon);
    } catch {}
  }

  const info = (
    <>
      <Text style={styles.utm}>{utm ? `📍 ${utm}` : searching ? 'Buscando tu posición GPS…' : 'Sin posición GPS (activa la ubicación).'}</Text>
      <Text style={styles.small}>Tus capturas (color por especie) y tus puntos ★ son privados. Mantén presionado el mapa para guardar un punto de pesca.</Text>
      <Pressable onPress={onZarpe} style={({ pressed }) => [styles.zarpe, pressed && { backgroundColor: colors.orangeDark }]} accessibilityRole="button">
        <Text style={styles.zarpeText}>⛵ Marcar zarpe</Text>
      </Pressable>
    </>
  );

  return (
    <View style={styles.root}>
      <Header
        title="Mapa"
        icon="🗺️"
        onBack={onBack}
        right={
          onMenu ? (
            <Pressable onPress={onMenu} hitSlop={10} style={styles.menuBtn} accessibilityRole="button" accessibilityLabel="Abrir menú">
              <Text style={styles.menuText}>☰</Text>
            </Pressable>
          ) : null
        }
      />
      <LocateBar compact position={pos} onLocate={locate} />
      <View style={landscape ? styles.bodyRow : styles.bodyCol}>
        <View style={[styles.map, landscape && { flex: 0, width: Math.round(win.width * 0.6) }]}>
          <KayakMap
            ref={mapRef}
            me={me}
            track={[]}
            kayakers={[]}
            follow={follow}
            onUserMoved={() => setFollow(false)}
            baseUrl={supabaseUrl}
            catches={data.markers}
            catchLegend={data.legend}
            offlineRanges={offlineRanges}
            spots={spots}
            onSpotTap={onSpotTap}
            onLongPress={onLongPress}
          />
          {me ? (
            <Pressable
              onPress={() => {
                setFollow(true);
                if (mapRef.current) mapRef.current.center(me.lat, me.lon, 15);
              }}
              style={styles.centerBtn}
              accessibilityRole="button"
            >
              <Text style={styles.centerText}>◎ Centrar</Text>
            </Pressable>
          ) : null}
        </View>
        {landscape ? (
          <ScrollView style={styles.side} contentContainerStyle={styles.sideBody}>
            {info}
          </ScrollView>
        ) : (
          <View style={styles.footer}>
            {info}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  bodyCol: { flex: 1 },
  bodyRow: { flex: 1, flexDirection: 'row' },
  map: { flex: 1 },
  menuBtn: { marginLeft: 'auto', minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' },
  menuText: { color: colors.white, fontSize: 19, fontWeight: '700' },
  centerBtn: { position: 'absolute', right: 10, top: 10, minHeight: 52, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.card, borderWidth: 2, borderColor: colors.navy, justifyContent: 'center', elevation: 4 },
  centerText: { fontSize: 16, fontWeight: '700', color: colors.text },
  footer: { padding: 14, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.borderSoft },
  side: { flex: 1, backgroundColor: colors.card, borderLeftWidth: 1, borderLeftColor: colors.borderSoft },
  sideBody: { padding: 14, paddingBottom: 24 },
  utm: { fontSize: 16, fontWeight: '700', color: colors.text },
  small: { fontSize: 14, color: colors.textSoft, marginTop: 4, lineHeight: 19 },
  zarpe: { minHeight: 52, borderRadius: 16, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  zarpeText: { fontSize: 17, fontWeight: '700', color: colors.navy },
});
