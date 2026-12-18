// Componentes básicos: botones grandes (>= 56 dp), tarjetas, campos de texto, encabezado.
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, sizes, toneColors } from '../theme';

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

export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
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

export function Header({ title, onBack, right }) {
  return (
    <View style={styles.header}>
      {onBack ? (
        <Pressable onPress={onBack} style={styles.back} hitSlop={10} accessibilityRole="button" accessibilityLabel="Volver">
          <Text style={styles.backText}>‹ Volver</Text>
        </Pressable>
      ) : null}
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
    borderRadius: sizes.radius,
    padding: sizes.pad,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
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
    backgroundColor: colors.navy,
    paddingHorizontal: sizes.pad,
    paddingTop: 14,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
  },
  back: { minHeight: 48, justifyContent: 'center', paddingRight: 14 },
  backText: { color: colors.orange, fontSize: 20, fontWeight: '800' },
  headerTitle: { flex: 1, color: colors.white, fontSize: 22, fontWeight: '800' },
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, alignSelf: 'flex-start' },
  badgeText: { fontSize: sizes.fontSmall, fontWeight: '800' },
  banner: { borderWidth: 2, borderRadius: sizes.radius, padding: 14, marginVertical: 8 },
  bannerText: { fontSize: sizes.font, fontWeight: '700' },
});
