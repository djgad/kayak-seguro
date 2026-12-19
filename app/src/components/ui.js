// Componentes básicos: botones (>= 52 dp, toques >= 48 dp), tarjetas, campos de texto, encabezado.
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, shadowSoft, shadow, sizes, toneColors, type } from '../theme';

const VARIANTS = {
  primary: { bg: colors.orange, fg: colors.navy, pressed: colors.orangeDark },
  secondary: { bg: colors.navy, fg: colors.white, pressed: colors.navyDark },
  success: { bg: colors.green, fg: colors.white, pressed: colors.greenDark },
  danger: { bg: colors.red, fg: colors.white, pressed: colors.redDark },
  outline: { bg: colors.white, fg: colors.navy, pressed: colors.divider, border: colors.navy },
  whatsapp: { bg: colors.whatsapp, fg: colors.white, pressed: colors.whatsappDark },
};

// compact: para botones lado a lado (ButtonRow) — mismo alto, texto un poco menor para que no se corte.
export function BigButton({ title, onPress, variant = 'primary', disabled, loading, big, style, subtitle, compact }) {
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
        compact && styles.btnCompact,
        // todos los botones llevan borde de 2 (transparente si no es outline) para que midan exactamente lo mismo
        { backgroundColor: pressed ? v.pressed : v.bg, borderColor: v.border || 'transparent' },
        (disabled || loading) && styles.btnDisabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size={big ? 'large' : 'small'} />
      ) : (
        <View style={styles.btnInner}>
          <Text style={[styles.btnText, big && styles.btnTextBig, compact && styles.btnTextCompact, { color: v.fg }]}>{title}</Text>
          {subtitle ? <Text style={[styles.btnSub, { color: v.fg }]}>{subtitle}</Text> : null}
        </View>
      )}
    </Pressable>
  );
}

// v0.7: fila de botones del mismo ancho, alineados con los botones de ancho completo de arriba y abajo
// (sin márgenes laterales propios: la separación es un gap fijo).
export function ButtonRow({ children, style, compact = true }) {
  return (
    <View style={[styles.btnRow, style]}>
      {React.Children.map(children, (child) => {
        if (!React.isValidElement(child)) return child;
        const extra = { style: [child.props.style, styles.btnRowItem] };
        if (child.type === BigButton && child.props.compact === undefined) extra.compact = compact;
        return React.cloneElement(child, extra);
      })}
    </View>
  );
}

export function Card({ children, style, raised }) {
  return <View style={[styles.card, raised && styles.cardRaised, style]}>{children}</View>;
}

// v0.5: barra de progreso (nivel, descargas…)
export function ProgressBar({ value, color = colors.orange, track = colors.divider, height = 10, style }) {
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

// v0.6: chip seleccionable (filtros). dot: color opcional (especie)
// v0.7: sin márgenes propios (el contenedor usa gap); fill = opciones del mismo ancho en una fila.
export function Chip({ label, on, onPress, dot, style, disabled, fill }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [
        styles.chip,
        fill && styles.chipFill,
        on && styles.chipOn,
        pressed && !on && { backgroundColor: colors.pressedSoft },
        disabled && styles.btnDisabled,
        style,
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: !!on, disabled: !!disabled }}
    >
      {dot ? <View style={[styles.chipDot, { backgroundColor: dot }]} /> : null}
      <Text style={[styles.chipText, fill && styles.chipTextFill, on && styles.chipTextOn]} numberOfLines={fill ? 2 : 1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: sizes.chip,
    paddingHorizontal: 14,
    borderRadius: sizes.chip / 2,
    borderWidth: 2,
    borderColor: colors.navy,
    backgroundColor: colors.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipFill: { flexGrow: 1, flexBasis: 0, paddingHorizontal: 10 },
  chipOn: { backgroundColor: colors.navy },
  chipDot: { width: 14, height: 14, borderRadius: 7, marginRight: 6, borderWidth: 2, borderColor: colors.white },
  chipText: { fontSize: 15, fontWeight: '600', color: colors.navy },
  chipTextFill: { textAlign: 'center', flexShrink: 1 },
  chipTextOn: { color: colors.white },
  btn: {
    minHeight: sizes.touch,
    borderRadius: sizes.radius,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 5,
    borderWidth: 2,
  },
  btnBig: { minHeight: sizes.touchBig, paddingVertical: 10 },
  btnCompact: { paddingHorizontal: 10 },
  btnTextCompact: { fontSize: 16 },
  btnRow: { flexDirection: 'row', alignItems: 'stretch', gap: sizes.gap },
  btnRowItem: { flex: 1, marginHorizontal: 0, minWidth: 0 },
  btnDisabled: { opacity: 0.5 },
  btnInner: { alignItems: 'center' },
  btnText: { ...type.button, textAlign: 'center' },
  btnTextBig: { ...type.buttonBig },
  btnSub: { ...type.buttonSub, marginTop: 1, textAlign: 'center', opacity: 0.92 },
  card: {
    backgroundColor: colors.card,
    borderRadius: 14,
    padding: sizes.pad,
    marginVertical: 6,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    ...shadowSoft,
  },
  cardRaised: { ...shadow, borderWidth: 0 },
  sectionTitle: { ...type.overline, fontSize: 13, color: colors.textSoft, marginTop: 12, marginBottom: 6 },
  count: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.red, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.white },
  countText: { color: colors.white, fontSize: 12, fontWeight: '700' },
  field: { marginVertical: 6 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text, marginBottom: 5 },
  input: {
    minHeight: sizes.touch,
    borderWidth: 2,
    borderColor: colors.navySoft,
    borderRadius: sizes.radius,
    paddingHorizontal: 14,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.white,
  },
  hint: { ...type.small, color: colors.textSoft, marginTop: 4 },
  header: {
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    ...shadowSoft,
  },
  back: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 24, backgroundColor: colors.navy, marginRight: 10 },
  backText: { color: colors.white, fontSize: 15, fontWeight: '700' },
  headerIcon: { fontSize: 19, marginRight: 8 },
  headerTitle: { flex: 1, color: colors.navy, ...type.title },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, alignSelf: 'flex-start' },
  badgeText: { fontSize: 13, fontWeight: '600' },
  banner: { borderWidth: 1.5, borderRadius: sizes.radius, paddingHorizontal: 14, paddingVertical: 10, marginVertical: 6 },
  bannerText: { fontSize: 15, fontWeight: '600', lineHeight: 21 },
});
