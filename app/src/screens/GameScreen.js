// v0.5 — Juego y medallas: nivel, rango, barra de experiencia, puntos por especie y colección de medallas.
// Todo se calcula desde tus capturas (src/gameLogic.js).
import React, { useMemo, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { BigButton, Card, Chip, Header, ProgressBar, SectionTitle } from '../components/ui';
import { gridColumns } from '../uiLogic';
import Gradient from '../components/Gradient';
import Medal, { RankMedal } from '../components/Medal';
import { colors, gradients, shadow, sizes } from '../theme';
import { RELEASE_BONUS, SPECIES_NAMES, SPECIES_POINTS, sortMedalsForGrid } from '../gameLogic';
import { SPECIES_KEYS, SPECIES_STYLE } from '../logic';

const FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'won', label: 'Ganadas' },
  { id: 'todo', label: 'Por ganar' },
  { id: 'rank', label: 'Rangos' },
];

export function LevelCard({ game, onPress, compact }) {
  if (!game) return null;
  const pct = Math.round(game.progress * 100);
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.levelCard, pressed && { opacity: 0.92 }]} accessibilityRole={onPress ? 'button' : undefined}>
      <Gradient colors={gradients.hero} radius={20} />
      <View style={styles.levelRow}>
        <RankMedal level={game.level} rank={game.rank} color={game.rankColor} size={compact ? 64 : 88} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.levelSmall}>Mi nivel</Text>
          <Text style={styles.levelBig}>
            Nivel {game.level} · {game.rank}
          </Text>
          <ProgressBar value={game.progress} color={colors.orange} track="rgba(255,255,255,0.25)" height={16} style={{ marginTop: 8 }} />
          <Text style={styles.levelXp}>
            {game.maxed ? `${game.xp} XP · ¡nivel máximo!` : `${game.xp} XP · ${pct}% · faltan ${game.toNext} XP para el nivel ${game.level + 1}`}
          </Text>
          <Text style={styles.levelMedals}>
            🏅 {game.unlockedCount} de {game.totalMedals} medallas · 🐟 {game.catches} capturas
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

export default function GameScreen({ game, loading, error, onRefresh, onBack }) {
  const [filter, setFilter] = useState('all');
  const [detail, setDetail] = useState(null);
  const win = useWindowDimensions();
  const land = win.width > win.height;
  // v0.9: columnas según el ancho (3 en vertical, 5–6 con el teléfono horizontal)
  const inner = win.width - sizes.pad * 2;
  const cols = gridColumns(inner, { minCell: 100, gap: 10, min: 3, max: 6 });
  const cell = Math.floor((inner - (cols - 1) * 10) / cols);

  const medals = useMemo(() => {
    const all = sortMedalsForGrid(game ? game.medals : []);
    if (filter === 'won') return all.filter((m) => m.unlocked);
    if (filter === 'todo') return all.filter((m) => !m.unlocked);
    if (filter === 'rank') return (game ? game.medals : []).filter((m) => m.kind === 'rank');
    return all;
  }, [game, filter]);

  return (
    <View style={styles.root}>
      <Header title="Juego y medallas" icon="🏅" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={!!loading} onRefresh={onRefresh} />}>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <LevelCard game={game} />

        <SectionTitle>Puntos por captura</SectionTitle>
        <Card>
          <View style={styles.pointsGrid}>
            {SPECIES_KEYS.map((k) => (
              <View key={k} style={styles.pointsItem}>
                <View style={[styles.dot, { backgroundColor: SPECIES_STYLE[k].color }]} />
                <Text style={styles.pointsName} numberOfLines={1}>
                  {k === 'otra' ? 'Otra' : SPECIES_NAMES[k][0]}
                </Text>
                <Text style={styles.pointsVal}>{SPECIES_POINTS[k]}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.small}>
            +{RELEASE_BONUS} si la devuelves al mar · +1 por cada 10 cm de talla. Medallas por especie: bronce (1), plata (5) y oro (15 capturas).
          </Text>
        </Card>

        <SectionTitle>Mi colección</SectionTitle>
        <View style={styles.filters}>
          {FILTERS.map((f) => (
            <Chip key={f.id} label={f.label} on={filter === f.id} onPress={() => setFilter(f.id)} />
          ))}
        </View>
        <View style={styles.grid}>
          {medals.map((m) => (
            <Pressable
              key={m.id}
              onPress={() => setDetail(m)}
              style={({ pressed }) => [styles.cell, { width: cell }, !m.unlocked && styles.cellLocked, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              accessibilityLabel={`${m.title}. ${m.unlocked ? 'Ganada' : 'Bloqueada'}`}
            >
              <Medal medal={m} size={Math.min(96, cell - 12)} />
              <Text style={[styles.cellTitle, !m.unlocked && styles.cellTitleLocked]} numberOfLines={2}>
                {m.kind === 'rank' ? `Nivel ${m.level}` : m.title}
              </Text>
              {!m.unlocked ? <Text style={styles.how}>¿Cómo se gana?</Text> : null}
            </Pressable>
          ))}
        </View>
        {!medals.length ? <Text style={styles.small}>{filter === 'won' ? 'Aún no ganas medallas: registra tu primera captura en el zarpe.' : 'No hay medallas en este filtro.'}</Text> : null}
      </ScrollView>

      <Modal visible={!!detail} transparent animationType="fade" onRequestClose={() => setDetail(null)} supportedOrientations={['portrait', 'landscape']}>
        <ScrollView contentContainerStyle={styles.modalBg}>
          {detail ? (
            <View style={[styles.modalCard, land && styles.modalCardLand]}>
              <Medal medal={detail} size={land ? 96 : 140} />
              <Text style={styles.modalTitle}>{detail.title}</Text>
              <Text style={[styles.modalState, { color: detail.unlocked ? colors.green : colors.textSoft }]}>{detail.unlocked ? '✅ Ganada' : '🔒 Bloqueada'}</Text>
              <Text style={styles.modalHowLabel}>¿Cómo se gana?</Text>
              <Text style={styles.modalHow}>{detail.howTo}</Text>
              <BigButton title="Cerrar" variant="secondary" onPress={() => setDetail(null)} style={{ alignSelf: 'stretch' }} />
            </View>
          ) : null}
        </ScrollView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40 },
  error: { color: colors.red, fontWeight: '600', fontSize: 15, marginBottom: 6 },
  // v0.8: fondo azul sólido bajo el degradado (antes, si la tarjeta crecía, la parte de abajo quedaba blanca)
  levelCard: { borderRadius: 20, padding: 14, overflow: 'hidden', marginVertical: 6, backgroundColor: '#14335C', ...shadow },
  levelRow: { flexDirection: 'row', alignItems: 'center' },
  levelSmall: { color: '#BFD3EA', fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  levelBig: { color: colors.white, fontSize: 18, fontWeight: '700' },
  levelXp: { color: colors.white, fontSize: 14, fontWeight: '600', marginTop: 6 },
  levelMedals: { color: '#FFE2B0', fontSize: 14, fontWeight: '700', marginTop: 4 },
  pointsGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  pointsItem: { width: '50%', flexDirection: 'row', alignItems: 'center', paddingVertical: 5, paddingRight: 10 },
  dot: { width: 14, height: 14, borderRadius: 7, marginRight: 8, borderWidth: 2, borderColor: colors.white },
  pointsName: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  pointsVal: { fontSize: 15, fontWeight: '700', color: colors.text, minWidth: 24, textAlign: 'right' },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 8, lineHeight: 19 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  chip: { minHeight: sizes.chip, paddingHorizontal: 14, borderRadius: sizes.chip / 2, borderWidth: 2, borderColor: colors.navy, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  chipOn: { backgroundColor: colors.navy },
  chipText: { fontSize: 16, fontWeight: '600', color: colors.text },
  chipTextOn: { color: colors.white },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  cell: { backgroundColor: colors.card, borderRadius: 16, alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderWidth: 1, borderColor: colors.borderSoft, minHeight: 52 },
  cellLocked: { backgroundColor: colors.surfaceMuted },
  cellTitle: { fontSize: 13, fontWeight: '700', color: colors.text, textAlign: 'center', marginTop: 4 },
  cellTitleLocked: { color: colors.muted },
  how: { fontSize: 12, fontWeight: '600', color: colors.sea, marginTop: 2 },
  modalBg: { flexGrow: 1, backgroundColor: 'rgba(3,10,22,0.7)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  modalCardLand: { maxWidth: 520 },
  modalCard: { width: '100%', maxWidth: 400, backgroundColor: colors.card, borderRadius: 22, padding: 16, alignItems: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '700', color: colors.text, marginTop: 8, textAlign: 'center' },
  modalState: { fontSize: 16, fontWeight: '700', marginTop: 4 },
  modalHowLabel: { fontSize: 13, fontWeight: '700', color: colors.textSoft, textTransform: 'uppercase', marginTop: 12 },
  modalHow: { fontSize: 16, fontWeight: '500', color: colors.text, textAlign: 'center', marginTop: 4, marginBottom: 8, lineHeight: 22 },
});
