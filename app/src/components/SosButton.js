// Botón SOS: hay que MANTENERLO PRESIONADO 3 segundos (evita toques accidentales con las manos mojadas).
// Una barra se llena mientras se mantiene; si se suelta antes, se cancela.
import React, { useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { colors } from '../theme';

const HOLD_MS = 3000;

export default function SosButton({ onActivate, disabled, pendingText }) {
  const progress = useRef(new Animated.Value(0)).current;
  const anim = useRef(null);
  const [holding, setHolding] = useState(false);

  const start = () => {
    if (disabled) return;
    setHolding(true);
    Vibration.vibrate(40);
    progress.setValue(0);
    anim.current = Animated.timing(progress, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: false });
    anim.current.start(({ finished }) => {
      setHolding(false);
      if (finished) {
        progress.setValue(0);
        Vibration.vibrate([0, 300, 120, 300]);
        onActivate && onActivate();
      }
    });
  };

  const stop = () => {
    if (anim.current) anim.current.stop();
    setHolding(false);
    Animated.timing(progress, { toValue: 0, duration: 150, useNativeDriver: false }).start();
  };

  const width = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  return (
    <Pressable
      onPressIn={start}
      onPressOut={stop}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel="SOS. Mantén presionado 3 segundos para pedir ayuda"
      style={[styles.btn, disabled && styles.disabled]}
    >
      <Animated.View style={[styles.fill, { width }]} />
      <View style={styles.inner}>
        <Text style={styles.title}>SOS</Text>
        <Text style={styles.sub}>{holding ? 'Mantén… no sueltes' : pendingText || 'Mantén presionado 3 s para pedir ayuda'}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {
    minHeight: 76,
    borderRadius: 16,
    backgroundColor: colors.red,
    borderWidth: 4,
    borderColor: colors.white,
    overflow: 'hidden',
    justifyContent: 'center',
    elevation: 6,
  },
  disabled: { opacity: 0.6 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.redDark },
  inner: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18 },
  title: { color: colors.white, fontSize: 34, fontWeight: '900', letterSpacing: 2, marginRight: 14 },
  sub: { flex: 1, color: colors.white, fontSize: 17, fontWeight: '800' },
});
