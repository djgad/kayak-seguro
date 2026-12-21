// "¿Estás bien?" a pantalla completa tras detectar un posible vuelco: 60 s para responder.
// Sin respuesta (o "Necesito ayuda") se envía SOS con kind 'vuelco'.
import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, Vibration, View, useWindowDimensions } from 'react-native';
import { BigButton } from './ui';
import { colors } from '../theme';
import { CAPSIZE_TEXT } from '../capsizeLogic';

// v0.9: las ventanas también funcionan con el teléfono horizontal (en iOS el Modal es vertical por defecto)
const ORIENTATIONS = ['portrait', 'landscape'];

const SECONDS = 60;
const PATTERN = [0, 1200, 300, 1200, 300];

export default function CapsizePrompt({ detection, onOk, onHelp }) {
  const [left, setLeft] = useState(SECONDS);
  const win = useWindowDimensions();
  const fired = useRef(false);

  useEffect(() => {
    if (!detection) return undefined;
    fired.current = false;
    setLeft(SECONDS);
    Vibration.vibrate(PATTERN, true);
    const started = Date.now();
    const iv = setInterval(() => {
      const l = Math.max(0, SECONDS - Math.floor((Date.now() - started) / 1000));
      setLeft(l);
      if (l === 0 && !fired.current) {
        fired.current = true;
        clearInterval(iv);
        onHelp && onHelp(true);
      }
    }, 250);
    return () => {
      clearInterval(iv);
      Vibration.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detection]);

  if (!detection) return null;
  const land = win.width > win.height;
  return (
    <Modal visible animationType="fade" onRequestClose={() => {}} statusBarTranslucent supportedOrientations={ORIENTATIONS}>
      <View style={styles.full}>
        {/* v0.9: con el teléfono horizontal, texto a la izquierda y botones a la derecha (siempre visibles) */}
        <ScrollView contentContainerStyle={[styles.scroll, land && styles.scrollLand]}>
          <View style={land ? styles.col : null}>
            <Text style={[styles.big, land && { fontSize: 30 }]}>¿Estás bien?</Text>
            <Text style={styles.text}>{CAPSIZE_TEXT[detection.type] || 'Se detectó un posible vuelco.'}</Text>
            <Text style={[styles.count, land && { fontSize: 48 }]}>{left} s</Text>
            <Text style={styles.text}>Si no respondes, se enviará un SOS por posible vuelco a tus contactos y a los kayakistas cercanos.</Text>
          </View>
          <View style={land ? styles.col : null}>
            <BigButton big variant="success" title="Estoy bien" onPress={() => onOk && onOk()} />
            <BigButton big variant="outline" title="Necesito ayuda" subtitle="Enviar SOS ahora" onPress={() => onHelp && onHelp(false)} />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: colors.orange },
  scroll: { padding: 16, paddingTop: 44, paddingBottom: 40, width: '100%', maxWidth: 680, alignSelf: 'center' },
  scrollLand: { flexDirection: 'row', gap: 16, maxWidth: 900, paddingTop: 24, alignItems: 'center' },
  col: { flex: 1 },
  big: { fontSize: 36, fontWeight: '700', color: colors.navy, marginBottom: 10 },
  text: { fontSize: 17, fontWeight: '700', color: colors.navy, marginBottom: 12, lineHeight: 23 },
  count: { fontSize: 64, fontWeight: '600', color: colors.navy, textAlign: 'center', marginVertical: 6, fontVariant: ['tabular-nums'] },
});
