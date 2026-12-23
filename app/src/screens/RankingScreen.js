// v1.3 — Ranking del pez más grande. Sólo cuentan las tallas medidas con foto o con la wincha RA (con la foto
// como respaldo), de quienes activaron "Participar en el ranking". Se muestra el mejor pez de cada persona por
// especie y período; nunca el lugar de la captura. El administrador puede quitar una captura dudosa.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { Banner, BigButton, Card, Chip, Header } from '../components/ui';
import Avatar from '../components/Avatar';
import { colors, sizes } from '../theme';
import { SPECIES } from '../logic';
import { methodLabel, rankingPeriods } from '../measureLogic';
import { chileDateKey } from '../weekForecastLogic';
import { api } from '../data';

const PODIUM = ['🥇', '🥈', '🥉'];

function fmtDate(t) {
  if (!t) return '';
  try {
    return new Date(t).toLocaleDateString('es-CL', { day: 'numeric', month: 'short', timeZone: 'America/Santiago' });
  } catch {
    return '';
  }
}

function PhotoModal({ item, onClose, isAdmin, onHidden }) {
  const win = useWindowDimensions();
  const [uri, setUri] = useState(null);
  const [err, setErr] = useState(null);
  const [size, setSize] = useState(null);
  useEffect(() => {
    setUri(null);
    setErr(null);
    setSize(null);
    if (!item || !item.photoPath) return;
    api
      .catchPhotoUrl(item.photoPath)
      .then((u) => {
        setUri(u);
        if (u) Image.getSize(u, (w, h) => setSize({ w, h }), () => {});
      })
      .catch((e) => setErr(e.message));
  }, [item]);
  if (!item) return null;
  const m = item.measure || {};
  const w = Math.min(win.width - 2 * sizes.pad, 900);
  const ratio = size ? size.h / size.w : m.w && m.h ? m.h / m.w : 0.75;
  const h = Math.round(w * ratio);
  const pt = (p) => (p && p.length === 2 ? [p[0] * w, p[1] * h] : null);
  const ref = Array.isArray(m.ref) ? m.ref.map(pt).filter(Boolean) : [];
  const fish = Array.isArray(m.fish) ? m.fish.map(pt).filter(Boolean) : [];
  const hide = () =>
    Alert.alert('Quitar del ranking', `¿Quitar el pez de ${item.userName} (${item.sizeCm} cm) del ranking? Sigue en su bitácora.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Quitar',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.adminHideRanking(item.catchId);
            onHidden && onHidden(item.catchId);
          } catch (e) {
            Alert.alert('Quitar del ranking', e.message);
          }
        },
      },
    ]);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <Header title="Foto de la medida" icon="📷" onBack={onClose} />
      <ScrollView contentContainerStyle={styles.body}>
        <Text notr style={styles.photoTitle}>
          {item.userName}
        </Text>
        <Text style={styles.photoSub}>
          {item.species} · {String(item.sizeCm).replace('.', ',')} cm · {fmtDate(item.t)}
        </Text>
        <Text style={styles.badge}>✓ {methodLabel(m) || 'Medida con foto'}</Text>
        {uri ? (
          <View style={{ width: w, height: h, alignSelf: 'center', marginTop: 10 }}>
            <Image source={{ uri }} style={{ width: w, height: h, borderRadius: 10 }} resizeMode="stretch" />
            <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
              {ref.length === 2 ? <Line x1={ref[0][0]} y1={ref[0][1]} x2={ref[1][0]} y2={ref[1][1]} stroke="#FF8A00" strokeWidth={4} strokeDasharray="10,6" /> : null}
              {fish.length === 2 ? <Line x1={fish[0][0]} y1={fish[0][1]} x2={fish[1][0]} y2={fish[1][1]} stroke="#3DDC84" strokeWidth={4} strokeDasharray="10,6" /> : null}
              {[...ref.map((p) => ['#FF8A00', p]), ...fish.map((p) => ['#3DDC84', p])].map(([c, p], i) => (
                <Circle key={i} cx={p[0]} cy={p[1]} r={8} fill={c} stroke="#FFFFFF" strokeWidth={3} />
              ))}
            </Svg>
          </View>
        ) : err ? (
          <Banner tone="warn" text={`No se pudo cargar la foto: ${err}`} />
        ) : (
          <ActivityIndicator color={colors.navy} style={{ marginTop: 30 }} />
        )}
        {m.method === 'foto' && m.refLabel ? (
          <Text style={styles.small}>
            Referencia: {m.refLabel}
            {m.refCm ? ` (${String(m.refCm).replace('.', ',')} cm)` : ''}
          </Text>
        ) : null}
        {isAdmin ? <BigButton title="Quitar del ranking" variant="danger" onPress={hide} /> : null}
      </ScrollView>
    </Modal>
  );
}

export default function RankingScreen({ onBack, isAdmin = false, onOpenSettings }) {
  const periods = useMemo(() => rankingPeriods(chileDateKey(Date.now())), []);
  const [period, setPeriod] = useState('month');
  const [species, setSpecies] = useState(SPECIES[0]);
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null);
  const [optIn, setOptIn] = useState(null);

  const load = useCallback(async () => {
    const p = periods.find((x) => x.id === period) || periods[0];
    setLoading(true);
    setError(null);
    try {
      setList(await api.catchRanking({ species, from: p.from, to: p.to, limit: 30 }));
    } catch (e) {
      setError(e.message);
      setList([]);
    } finally {
      setLoading(false);
    }
  }, [period, species, periods]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    api
      .myRankingOptIn()
      .then(setOptIn)
      .catch(() => {});
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Ranking" icon="🏆" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <Text style={styles.intro}>El pez más grande de cada pescador, medido con foto o con la wincha RA. Nunca se muestra el lugar.</Text>
        {optIn === false ? (
          <Card>
            <Text style={styles.small}>No estás participando: tus capturas sólo las ves tú. Actívalo en Configuración → Mi perfil.</Text>
            {onOpenSettings ? <BigButton title="Ir a Mi perfil" variant="secondary" onPress={onOpenSettings} /> : null}
          </Card>
        ) : null}
        <View style={styles.chips}>
          {periods.map((p) => (
            <Chip key={p.id} label={p.label} on={period === p.id} onPress={() => setPeriod(p.id)} />
          ))}
        </View>
        <View style={styles.chips}>
          {SPECIES.map((s) => (
            <Chip key={s} label={s} on={species === s} onPress={() => setSpecies(s)} />
          ))}
        </View>
        {error ? <Banner tone="warn" text={error} /> : null}
        {!loading && !error && !list.length ? (
          <Card>
            <Text style={styles.empty}>Todavía nadie midió un {species.toLowerCase()} con foto en este período. ¡Puede ser el tuyo!</Text>
          </Card>
        ) : null}
        {list.map((it) => (
          <Pressable key={it.catchId} onPress={() => setOpen(it)} style={({ pressed }) => [styles.row, it.mine && styles.rowMine, pressed && { opacity: 0.85 }]} accessibilityRole="button">
            <Text style={styles.rank}>{PODIUM[it.rank - 1] || `${it.rank}.`}</Text>
            <Avatar path={it.avatarPath} name={it.userName} size={40} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              {it.mine ? (
                <Text style={styles.name}>Tú</Text>
              ) : (
                <Text notr style={styles.name} numberOfLines={1}>
                  {it.userName}
                </Text>
              )}
              <Text style={styles.meta}>
                {fmtDate(it.t)} · {methodLabel(it.measure) || 'Medida con foto'}
              </Text>
            </View>
            <Text style={styles.size}>{String(it.sizeCm).replace('.', ',')} cm</Text>
          </Pressable>
        ))}
        {loading && !list.length ? <ActivityIndicator color={colors.navy} style={{ marginTop: 20 }} /> : null}
      </ScrollView>
      <PhotoModal
        item={open}
        onClose={() => setOpen(null)}
        isAdmin={isAdmin}
        onHidden={(id) => {
          setOpen(null);
          setList((cur) => cur.filter((x) => x.catchId !== id).map((x, i) => ({ ...x, rank: i + 1 })));
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: sizes.pad, paddingBottom: 40 },
  intro: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 14, padding: 10, marginBottom: 8 },
  rowMine: { borderWidth: 2, borderColor: '#3DDC84' },
  rank: { width: 38, fontSize: 20, fontWeight: '800', color: colors.navy, textAlign: 'center' },
  name: { fontSize: 16, fontWeight: '700', color: colors.navy },
  meta: { fontSize: 13, color: colors.textSoft },
  size: { fontSize: 20, fontWeight: '800', color: colors.navy, marginLeft: 8 },
  empty: { fontSize: sizes.font, color: colors.textSoft, textAlign: 'center' },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginTop: 6 },
  photoTitle: { fontSize: 20, fontWeight: '800', color: colors.navy },
  photoSub: { fontSize: sizes.font, color: colors.text },
  badge: { fontSize: 14, fontWeight: '700', color: '#1E8E4E', marginTop: 4 },
});
