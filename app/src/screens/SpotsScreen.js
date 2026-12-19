// v0.6 — "Mis puntos": puntos de pesca favoritos (privados) con distancia y rumbo desde tu posición,
// "Ir con la cámara" (realidad aumentada hacia el punto), "Ver en el mapa", editar y eliminar.
import React, { useMemo, useRef, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, BigButton, ButtonRow, Card, Header } from '../components/ui';
import KayakMap from '../components/MapView';
import { supabaseUrl } from '../data';
import { colors, shadow, sizes } from '../theme';
import { sortSpots, spotDistanceInfo, spotsToStars } from '../spotsLogic';
import { formatClockDay } from '../logic';
import { NOT_LIVE_TEXT } from '../piqueLogic';

function PointPicker({ visible, me, spots, offlineRanges, onPick, onClose }) {
  const center = useRef(null);
  return (
    <Modal visible={!!visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.pickRoot}>
        <View style={styles.pickHead}>
          <Text style={styles.pickTitle}>Mueve el mapa hasta el punto</Text>
          <Text style={styles.pickSub}>El punto queda bajo la cruz. También puedes mantener presionado el mapa.</Text>
        </View>
        <View style={{ flex: 1 }}>
          <KayakMap
            me={me}
            track={[]}
            kayakers={[]}
            follow={false}
            baseUrl={supabaseUrl}
            offlineRanges={offlineRanges}
            spots={spots}
            onCenterChange={(c) => {
              center.current = c;
            }}
            onLongPress={(p) => onPick(p, 'Elegido en el mapa')}
            compactLayerButton
          />
          <View style={styles.cross} pointerEvents="none">
            <View style={styles.crossH} />
            <View style={styles.crossV} />
          </View>
        </View>
        <View style={styles.pickFoot}>
          <BigButton big variant="success" title="⭐ Guardar este punto" onPress={() => center.current && onPick({ lat: center.current.lat, lon: center.current.lon }, 'Elegido en el mapa')} />
          <BigButton variant="outline" title="Cancelar" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

export default function SpotsScreen({ spots, myPos, loading, error, notLive, offlineRanges, onRefresh, onSaveHere, onNewAt, onEdit, onDelete, onGoAr, onShowMap, onBack }) {
  const [picking, setPicking] = useState(false);
  const me = useMemo(() => (myPos ? { lat: myPos.lat, lon: myPos.lon, accuracy: myPos.accuracy } : null), [myPos]);
  const list = useMemo(() => sortSpots(spots, me), [spots, me]);
  const stars = useMemo(() => spotsToStars(spots), [spots]);

  return (
    <View style={styles.root}>
      <Header title="Mis puntos" icon="⭐" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={!!loading} onRefresh={onRefresh} />}>
        <Text style={styles.intro}>Guarda tus lugares de pesca. Son privados: sólo tú los ves, como estrellas ★ en tus mapas.</Text>
        <ButtonRow>
          <BigButton title="📍 Mi posición" subtitle="Guardar donde estoy" onPress={onSaveHere} />
          <BigButton title="🗺 En el mapa" subtitle="Elegir un punto" variant="secondary" onPress={() => setPicking(true)} />
        </ButtonRow>
        {notLive ? <Banner tone="warn" text={`🔜 ${NOT_LIVE_TEXT} Tus puntos quedan guardados en el teléfono y se suben solos cuando se active.`} /> : null}
        {error && !notLive ? <Banner tone="danger" text={error} /> : null}
        {!list.length && !loading ? (
          <Card>
            <Text style={styles.empty}>Aún no tienes puntos guardados.</Text>
            <Text style={styles.small}>Consejo: en cualquier mapa, mantén presionado un lugar para guardarlo.</Text>
          </Card>
        ) : null}
        {list.map((s) => {
          const info = spotDistanceInfo(s, me);
          return (
            <Card key={s.id} style={styles.spot}>
              <View style={styles.spotHead}>
                <Text style={styles.star}>★</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.spotName}>{s.name}</Text>
                  <Text style={styles.spotDist}>{info ? info.text : 'Sin posición GPS'}</Text>
                </View>
              </View>
              {s.note ? <Text style={styles.note}>{s.note}</Text> : null}
              <Text style={styles.small}>
                {s.createdAt ? `Guardado ${formatClockDay(s.createdAt)}` : ''}
                {s.pending ? ' · pendiente de envío (sin señal)' : ''}
              </Text>
              <ButtonRow>
                <BigButton title="🧭 Ir con la cámara" variant="success" onPress={() => onGoAr(s)} />
                <BigButton title="🗺 Ver en el mapa" variant="outline" onPress={() => onShowMap(s)} />
              </ButtonRow>
              <View style={styles.row}>
                <Pressable onPress={() => onEdit(s)} style={styles.small2} accessibilityRole="button" accessibilityLabel={`Editar ${s.name}`}>
                  <Text style={styles.small2Text}>✏️ Editar</Text>
                </Pressable>
                <Pressable onPress={() => onDelete(s)} style={[styles.small2, styles.del]} accessibilityRole="button" accessibilityLabel={`Eliminar ${s.name}`}>
                  <Text style={[styles.small2Text, { color: colors.red }]}>🗑 Eliminar</Text>
                </Pressable>
              </View>
            </Card>
          );
        })}
      </ScrollView>
      <PointPicker
        visible={picking}
        me={me}
        spots={stars}
        offlineRanges={offlineRanges}
        onClose={() => setPicking(false)}
        onPick={(p, source) => {
          setPicking(false);
          onNewAt(p, source);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40 },
  intro: { fontSize: 15, color: colors.textSoft, fontWeight: '700', lineHeight: 19 },
  row: { flexDirection: 'row', gap: sizes.gap, marginTop: 2 },
  empty: { fontSize: 17, fontWeight: '700', color: colors.navy },
  small: { fontSize: 14, color: colors.textSoft, marginTop: 4, fontWeight: '600' },
  spot: { paddingBottom: 8 },
  spotHead: { flexDirection: 'row', alignItems: 'center' },
  star: { fontSize: 26, color: colors.star, marginRight: 10 },
  spotName: { fontSize: 18, fontWeight: '700', color: colors.navy },
  spotDist: { fontSize: 16, fontWeight: '600', color: colors.sea, marginTop: 1 },
  note: { fontSize: 15, color: colors.text, marginTop: 6, lineHeight: 19 },
  small2: { flex: 1, minHeight: 48, borderRadius: sizes.radius, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pressedSoft },
  del: { backgroundColor: colors.redSoft },
  small2Text: { fontSize: 16, fontWeight: '700', color: colors.navy },
  pickRoot: { flex: 1, backgroundColor: colors.bg },
  pickHead: { backgroundColor: colors.navy, padding: 14, paddingTop: 36 },
  pickTitle: { color: colors.white, fontSize: 18, fontWeight: '700' },
  pickSub: { color: colors.white, fontSize: 15, fontWeight: '600', marginTop: 2 },
  cross: { position: 'absolute', left: '50%', top: '50%', width: 0, height: 0 },
  crossH: { position: 'absolute', left: -22, top: -2, width: 44, height: 4, backgroundColor: colors.red, borderRadius: 2, ...shadow },
  crossV: { position: 'absolute', left: -2, top: -22, width: 4, height: 44, backgroundColor: colors.red, borderRadius: 2, ...shadow },
  pickFoot: { padding: 10, backgroundColor: colors.white },
});
