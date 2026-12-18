// Componentes básicos: botones grandes (>= 56 dp), tarjetas, campos de texto, encabezado.
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, shadowSoft, shadow, sizes, toneColors } from '../theme';

const VARIANTS = {
  primary: { bg: colors.orange, fg: colors.navy, pressed: colors.orangeDark },
  secondary: { bg: colors.navy, fg: colors.white, pressed: colors.navyDark },
  success: { bg: colors.green, fg: colors.white, pressed: '#0F5C2B' },
  danger: { bg: colors.red, fg: colors.white, pressed: colors.redDark },
  outline: { bg: colors.white, fg: colors.navy, pressed: '#DCE5EF', border: colors.navy },
  whatsapp: { bg: '#128C4A', fg: colors.white, pressed: '#0C6A37' },
};

export function BigButton({ title, onPress, variant = 'primary', disabled, loading, big, style, subtitle }) {
  const v = VARIANTS[variant] || VARIANTS.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={disabled || loading}
      hitSlop={8}
      style={({ pressed }) => [
        styles.btn,
        big && styles.btnBig,
        { backgroundColor: pressed ? v.pressed : v.bg, borderColor: v.border || 'transparent', borderWidth: v.border ? 2 : 0 },
        (disabled || loading) && styles.btnDisabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size="large" />
      ) : (
        <View style={styles.btnInner}>
          <Text style={[styles.btnText, big && styles.btnTextBig, { color: v.fg }]}>{title}</Text>
          {subtitle ? <Text style={[styles.btnSub, { color: v.fg }]}>{subtitle}</Text> : null}
        </View>
      )}
    </Pressable>
  );
}

export function Card({ children, style, raised }) {
  return <View style={[styles.card, raised && styles.cardRaised, style]}>{children}</View>;
}

// v0.5: barra de progreso (nivel, descargas…)
export function ProgressBar({ value, color = colors.orange, track = '#DCE5EF', height = 14, style }) {
  const v = Math.max(0, Math.min(1, typeof value === 'number' && Number.isFinite(value) ? value : 0));
  return (
    <View style={[{ height, borderRadius: height / 2, backgroundColor: track, overflow: 'hidden' }, style]} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }}>
      <View style={{ width: `${v * 100}%`, height: '100%', borderRadius: height / 2, backgroundColor: color }} />
    </View>
  );
}

export function SectionTitle({ children, style }) {
  return <Text style={[styles.sectionTitle, style]}>{children}</Text>;
}

// Contador rojo (no leídos)
export function CountBadge({ value, style }) {
  if (!value) return null;
  return (
    <View style={[styles.count, style]}>
      <Text style={styles.countText}>{value}</Text>
    </View>
  );
}

export function Field({ label, hint, style, ...props }) {
  return (
    <View style={[styles.field, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput placeholderTextColor={colors.muted} style={styles.input} {...props} />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

// v0.5: encabezado claro bajo la barra superior (que ya es azul marino), con botón "‹ Volver" grande.
export function Header({ title, onBack, right, icon }) {
  return (
    <View style={styles.header}>
      {onBack ? (
        <Pressable
          onPress={onBack}
          style={({ pressed }) => [styles.back, pressed && { backgroundColor: colors.navyDark }]}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Volver"
        >
          <Text style={styles.backText}>‹ Volver</Text>
        </Pressable>
      ) : null}
      {icon ? <Text style={styles.headerIcon}>{icon}</Text> : null}
      <Text style={styles.headerTitle} numberOfLines={1}>
        {title}
      </Text>
      {right || null}
    </View>
  );
}

export function Badge({ text, tone = 'muted', style }) {
  const t = toneColors[tone] || toneColors.muted;
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }, style]}>
      <Text style={[styles.badgeText, { color: t.fg }]}>{text}</Text>
    </View>
  );
}

export function Banner({ text, tone = 'warn' }) {
  const t = toneColors[tone] || toneColors.warn;
  return (
    <View style={[styles.banner, { backgroundColor: t.bg, borderColor: t.fg }]}>
      <Text style={[styles.bannerText, { color: t.fg }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: sizes.touch,
    borderRadius: sizes.radius,
    paddingHorizontal: 18,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 6,
  },
  btnBig: { minHeight: 84 },
  btnDisabled: { opacity: 0.5 },
  btnInner: { alignItems: 'center' },
  btnText: { fontSize: sizes.fontBig, fontWeight: '800', textAlign: 'center' },
  btnTextBig: { fontSize: 26 },
  btnSub: { fontSize: sizes.fontSmall, marginTop: 2, textAlign: 'center', fontWeight: '600' },
  card: {
    backgroundColor: colors.card,
    borderRadius: 18,
    padding: sizes.pad,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: '#DDE6EF',
    ...shadowSoft,
  },
  cardRaised: { ...shadow, borderWidth: 0 },
  sectionTitle: { fontSize: 15, fontWeight: '900', color: colors.textSoft, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 14, marginBottom: 4 },
  count: { minWidth: 26, height: 26, borderRadius: 13, backgroundColor: colors.red, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.white },
  countText: { color: colors.white, fontSize: 14, fontWeight: '900' },
  field: { marginVertical: 8 },
  label: { fontSize: sizes.font, fontWeight: '700', color: colors.text, marginBottom: 6 },
  input: {
    minHeight: sizes.touch,
    borderWidth: 2,
    borderColor: colors.navySoft,
    borderRadius: sizes.radius,
    paddingHorizontal: 14,
    fontSize: 20,
    color: colors.text,
    backgroundColor: colors.white,
  },
  hint: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 4 },
  header: {
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    borderBottomWidth: 1,
    borderBottomColor: '#DDE6EF',
    ...shadowSoft,
  },
  back: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 24, backgroundColor: colors.navy, marginRight: 10 },
  backText: { color: colors.white, fontSize: 18, fontWeight: '900' },
  headerIcon: { fontSize: 24, marginRight: 8 },
  headerTitle: { flex: 1, color: colors.navy, fontSize: 22, fontWeight: '900' },
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, alignSelf: 'flex-start' },
  badgeText: { fontSize: sizes.fontSmall, fontWeight: '800' },
  banner: { borderWidth: 2, borderRadius: sizes.radius, padding: 14, marginVertical: 8 },
  bannerText: { fontSize: sizes.font, fontWeight: '700' },
});
