// v0.5 — Menú lateral: panel que entra desde la izquierda con fondo oscurecido (Animated, sin paquetes extra).
import React, { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Dimensions, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Gradient from './Gradient';
import { CountBadge } from './ui';
import { colors, gradients } from '../theme';
import { drawerItems, groupBySection } from '../adminLogic';

export default function Drawer({ open, onClose, onSelect, user, trip, isAdmin, unread, current, levelText }) {
  const width = Math.min(340, Math.round(Dimensions.get('window').width * 0.86));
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
  const groups = groupBySection(drawerItems({ trip, isAdmin, unread }));
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [-width - 20, 0] });
  const name = (user && user.name) || 'Kayakista';

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: anim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cerrar menú" />
      </Animated.View>
      <Animated.View style={[styles.panel, { width, transform: [{ translateX }] }]}>
        <View style={styles.head}>
          <Gradient colors={gradients.drawer} vertical />
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{name.slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            {levelText ? <Text style={styles.level}>{levelText}</Text> : null}
            {trip ? <Text style={styles.atSea}>⛵ Zarpe activo</Text> : null}
          </View>
          <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Cerrar menú">
            <Text style={styles.closeText}>✕</Text>
          </Pressable>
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
                    <Text style={styles.icon}>{it.icon}</Text>
                    <Text style={[styles.label, on && styles.labelOn, it.danger && styles.labelDanger]} numberOfLines={1}>
                      {it.label}
                    </Text>
                    <CountBadge value={it.badge} />
                  </Pressable>
                );
              })}
            </View>
          ))}
          <Text style={styles.version}>Kayak Seguro v0.5</Text>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(3,10,22,0.6)' },
  panel: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.white, elevation: 16, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 12 },
  head: { flexDirection: 'row', alignItems: 'center', padding: 16, paddingTop: 20, overflow: 'hidden' },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { fontSize: 24, fontWeight: '900', color: colors.navy },
  name: { color: colors.white, fontSize: 20, fontWeight: '900' },
  level: { color: '#FFD08A', fontSize: 14, fontWeight: '800', marginTop: 2 },
  atSea: { color: '#9FE3B4', fontSize: 14, fontWeight: '800', marginTop: 2 },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.white, fontSize: 24, fontWeight: '900' },
  list: { paddingVertical: 8, paddingBottom: 30 },
  section: { fontSize: 13, fontWeight: '900', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: 18, marginTop: 12, marginBottom: 2 },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 16, marginHorizontal: 8, borderRadius: 14 },
  itemOn: { backgroundColor: '#E3ECF6' },
  itemPressed: { backgroundColor: '#D3E0EE' },
  icon: { fontSize: 22, width: 36 },
  label: { flex: 1, fontSize: 18, fontWeight: '800', color: colors.navy },
  labelOn: { color: colors.sea },
  labelDanger: { color: colors.red },
  version: { textAlign: 'center', color: colors.muted, fontSize: 13, marginTop: 18, fontWeight: '700' },
});
