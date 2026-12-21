// v0.5 — Menú lateral: panel que entra desde la izquierda con fondo oscurecido (Animated, sin paquetes extra).
// v0.8 — encabezado oscuro completo (avatar, nombre, nivel y estado del zarpe siempre sobre fondo oscuro),
// filas alineadas (columna fija para el ícono) y colores del modo nocturno.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Constants from 'expo-constants';
import Gradient from './Gradient';
import { CountBadge } from './ui';
import { colors, gradients } from '../theme';
import { drawerItems, groupBySection } from '../adminLogic';

// Estado del zarpe en el encabezado: texto claro sobre una píldora de color (legible sobre el fondo oscuro).
const TRIP_PILL = {
  active: { text: '⛵ Zarpe activo · en el mar', bg: 'rgba(61,220,132,0.22)', fg: '#B8F0CB' },
  returning: { text: '🧭 De regreso a casa', bg: 'rgba(61,220,132,0.22)', fg: '#B8F0CB' },
  alarm: { text: '⏰ Confirma que estás bien', bg: 'rgba(244,161,0,0.28)', fg: '#FFE2A8' },
  emergency: { text: '🆘 Emergencia activa', bg: 'rgba(255,90,95,0.30)', fg: '#FFD0D2' },
};

export default function Drawer({ open, onClose, onSelect, user, trip, isAdmin, unread, current, levelText, lockedIds }) {
  const win = useWindowDimensions();
  const width = Math.min(340, Math.round(win.width * 0.86));
  const anim = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) setMounted(true);
    Animated.timing(anim, {
      toValue: open ? 1 : 0,
      duration: open ? 240 : 190,
      easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !open) setMounted(false);
    });
  }, [open, anim]);

  useEffect(() => {
    if (!open) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  if (!mounted) return null;
  const groups = groupBySection(drawerItems({ trip, isAdmin, unread, lockedIds }));
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [-width - 20, 0] });
  const name = (user && user.name) || 'Kayakista';
  const pill = trip ? TRIP_PILL[trip.status] || TRIP_PILL.active : null;
  const version = (Constants.expoConfig && Constants.expoConfig.version) || '';

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: anim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cerrar menú" />
      </Animated.View>
      <Animated.View style={[styles.panel, { width, transform: [{ translateX }] }]}>
        <View style={styles.head}>
          <Gradient colors={gradients.drawer} vertical />
          <View style={styles.headRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={styles.headText}>
              <Text style={styles.name} numberOfLines={1}>
                {name}
              </Text>
              {levelText ? (
                <Text style={styles.level} numberOfLines={1}>
                  {levelText}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Cerrar menú">
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>
          {pill ? (
            <View style={[styles.pill, { backgroundColor: pill.bg }]}>
              <Text style={[styles.pillText, { color: pill.fg }]} numberOfLines={1}>
                {pill.text}
              </Text>
            </View>
          ) : null}
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          {groups.map((g) => (
            <View key={g.section}>
              <Text style={styles.section}>{g.section}</Text>
              {g.items.map((it) => {
                const on = current === it.id;
                return (
                  <Pressable
                    key={it.id}
                    onPress={() => onSelect(it.id)}
                    style={({ pressed }) => [styles.item, on && styles.itemOn, pressed && styles.itemPressed]}
                    accessibilityRole="button"
                    accessibilityLabel={it.badge ? `${it.label}, ${it.badge} sin leer` : it.label}
                  >
                    <View style={styles.iconBox}>
                      <Text style={styles.icon}>{it.icon}</Text>
                    </View>
                    <Text style={[styles.label, on && styles.labelOn, it.danger && styles.labelDanger]} numberOfLines={1}>
                      {it.label}
                    </Text>
                    {it.locked ? <Text style={styles.lock}>🔒</Text> : null}
                    <CountBadge value={it.badge} />
                  </Pressable>
                );
              })}
            </View>
          ))}
          <Text style={styles.version}>Kayak Seguro{version ? ` v${version}` : ''}</Text>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  lock: { fontSize: 15, marginLeft: 6 },
  backdrop: { backgroundColor: 'rgba(3,10,22,0.6)' },
  panel: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.card, elevation: 16, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 12 },
  // Fondo oscuro sólido bajo el degradado: el encabezado completo queda siempre oscuro.
  head: { backgroundColor: '#071A33', paddingHorizontal: 14, paddingTop: 18, paddingBottom: 14, overflow: 'hidden' },
  headRow: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { fontSize: 21, fontWeight: '700', color: colors.navy },
  headText: { flex: 1, justifyContent: 'center' },
  name: { color: '#FFFFFF', fontSize: 17, lineHeight: 22, fontWeight: '700' },
  level: { color: '#FFD08A', fontSize: 14, lineHeight: 19, fontWeight: '600', marginTop: 1 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -6 },
  closeText: { color: '#FFFFFF', fontSize: 19, fontWeight: '700' },
  pill: { alignSelf: 'flex-start', marginTop: 12, marginLeft: 64, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  pillText: { fontSize: 14, lineHeight: 18, fontWeight: '700' },
  list: { paddingVertical: 8, paddingBottom: 30 },
  section: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.8, paddingLeft: 22, marginTop: 12, marginBottom: 2 },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 14, marginHorizontal: 8, borderRadius: 14 },
  itemOn: { backgroundColor: colors.pressedSoft },
  itemPressed: { backgroundColor: colors.divider },
  iconBox: { width: 32, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  icon: { fontSize: 19, lineHeight: 24, textAlign: 'center' },
  label: { flex: 1, fontSize: 16, lineHeight: 21, fontWeight: '600', color: colors.text },
  labelOn: { color: colors.accentText },
  labelDanger: { color: colors.dangerText },
  version: { textAlign: 'center', color: colors.muted, fontSize: 13, marginTop: 18, fontWeight: '700' },
});
