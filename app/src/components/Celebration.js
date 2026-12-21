// v0.5 — Celebración al subir de nivel o ganar una medalla (justo después de guardar una captura):
// confeti hecho con Animated.View, la(s) medalla(s) nueva(s) y el nivel/rango.
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Modal, ScrollView, StyleSheet, Text, Vibration, View, useWindowDimensions } from 'react-native';
import Medal from './Medal';
import { BigButton } from './ui';
import { colors, shadow } from '../theme';

// v0.9: las ventanas también funcionan con el teléfono horizontal (en iOS el Modal es vertical por defecto)
const ORIENTATIONS = ['portrait', 'landscape'];

const CONFETTI_COLORS = ['#FF8A00', '#FFD54A', '#17A589', '#1D4E89', '#C1121F', '#FFFFFF', '#6C3483'];
const N = 36;

function Confetti() {
  const { width, height } = useWindowDimensions();
  const pieces = useMemo(
    () =>
      Array.from({ length: N }).map((_, i) => ({
        x: Math.random() * width,
        drift: (Math.random() - 0.5) * 120,
        size: 8 + Math.random() * 8,
        delay: Math.random() * 700,
        duration: 2200 + Math.random() * 1600,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        round: i % 3 === 0,
        spin: (Math.random() > 0.5 ? 1 : -1) * (360 + Math.random() * 540),
      })),
    [width],
  );
  const vals = useRef(pieces.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    const anims = vals.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(pieces[i].delay),
          Animated.timing(v, { toValue: 1, duration: pieces[i].duration, easing: Easing.linear, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
        { iterations: 2 },
      ),
    );
    Animated.parallel(anims).start();
    return () => anims.forEach((a) => a.stop());
  }, [vals, pieces]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pieces.map((p, i) => {
        const v = vals[i];
        const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [-40, height + 40] });
        const translateX = v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, p.drift, p.drift * 0.4] });
        const rotate = v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.spin}deg`] });
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: p.x,
              top: 0,
              width: p.size,
              height: p.round ? p.size : p.size * 0.45,
              borderRadius: p.round ? p.size / 2 : 2,
              backgroundColor: p.color,
              transform: [{ translateY }, { translateX }, { rotate }],
            }}
          />
        );
      })}
    </View>
  );
}

// data: { levelUp: {level, rank} | null, medals: [...], points }
export default function Celebration({ data, onClose }) {
  const pop = useRef(new Animated.Value(0)).current;
  // Todos los hooks van antes del "return null" (si no, React se cae con "Rendered more hooks…")
  const win = useWindowDimensions();
  const visible = !!data;
  useEffect(() => {
    if (!visible) return;
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, friction: 5, tension: 80, useNativeDriver: true }).start();
    Vibration.vibrate([0, 80, 60, 80]);
  }, [visible, pop]);
  if (!data) return null;
  const medals = data.medals || [];
  const speciesMedals = medals.filter((m) => m.kind === 'species');
  const title = data.levelUp ? `¡Subiste al nivel ${data.levelUp.level}!` : medals.length > 1 ? '¡Nuevas medallas!' : '¡Nueva medalla!';
  const shown = [...medals.filter((m) => m.kind === 'rank' && data.levelUp && m.level === data.levelUp.level), ...speciesMedals].slice(0, 4);
  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  const land = win.width > win.height;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent supportedOrientations={ORIENTATIONS}>
      <View style={styles.backdrop}>
        <Confetti />
        <Animated.View style={[styles.card, land && styles.cardLand, { maxHeight: win.height - 28, opacity: pop, transform: [{ scale }] }]}>
          <ScrollView style={styles.cardScroll} contentContainerStyle={styles.cardBody} bounces={false}>
          {!land ? <Text style={styles.party}>🎉</Text> : null}
          <Text style={styles.title}>{title}</Text>
          {data.levelUp ? <Text style={styles.rank}>Nuevo rango: {data.levelUp.rank}</Text> : null}
          {typeof data.points === 'number' ? <Text style={styles.points}>+{data.points} XP por esta captura</Text> : null}
          <ScrollView horizontal contentContainerStyle={styles.medals} showsHorizontalScrollIndicator={false}>
            {shown.map((m) => (
              <View key={m.id} style={styles.medalBox}>
                <Medal medal={m} size={shown.length > 2 || land ? 84 : 110} />
                <Text style={styles.medalTitle} numberOfLines={2}>
                  {m.title}
                </Text>
              </View>
            ))}
          </ScrollView>
          {medals.length > shown.length ? <Text style={styles.more}>y {medals.length - shown.length} más en tu colección</Text> : null}
          <BigButton title="¡Genial!" onPress={onClose} style={styles.btn} />
          <Text style={styles.small}>Mira todas tus medallas en el menú ☰ → Juego y medallas.</Text>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(3,10,22,0.78)', alignItems: 'center', justifyContent: 'center', padding: 14 },
  card: { width: '100%', maxWidth: 420, backgroundColor: colors.card, borderRadius: 24, padding: 16, alignItems: 'center', ...shadow, elevation: 14 },
  cardLand: { maxWidth: 560 },
  cardScroll: { alignSelf: 'stretch' },
  cardBody: { alignItems: 'center' },
  party: { fontSize: 36 },
  title: { fontSize: 22, fontWeight: '700', color: colors.text, textAlign: 'center' },
  rank: { fontSize: 17, fontWeight: '700', color: colors.orangeDark, marginTop: 4, textAlign: 'center' },
  points: { fontSize: 16, fontWeight: '600', color: colors.green, marginTop: 6 },
  medals: { paddingVertical: 10, gap: 12, alignItems: 'flex-start' },
  medalBox: { alignItems: 'center', width: 120 },
  medalTitle: { fontSize: 14, fontWeight: '600', color: colors.text, textAlign: 'center', marginTop: 4 },
  more: { fontSize: 15, fontWeight: '700', color: colors.textSoft },
  btn: { alignSelf: 'stretch', marginTop: 10 },
  small: { fontSize: 14, color: colors.textSoft, marginTop: 6, textAlign: 'center' },
});
