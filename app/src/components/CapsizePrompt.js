// "¿Estás bien?" a pantalla completa tras detectar un posible vuelco: 60 s para responder.
// Sin respuesta (o "Necesito ayuda") se envía SOS con kind 'vuelco'.
import React, { useEffect, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, Vibration, View } from 'react-native';
import { BigButton } from './ui';
import { colors } from '../theme';
import { CAPSIZE_TEXT } from '../capsizeLogic';

const SECONDS = 60;
const PATTERN = [0, 1200, 300, 1200, 300];

export default function CapsizePrompt({ detection, onOk, onHelp }) {
  const [left, setLeft] = useState(SECONDS);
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
  return (
    <Modal visible animationType="fade" onRequestClose={() => {}} statusBarTranslucent>
      <View style={styles.full}>
        <ScrollView contentContainerStyle={styles.scroll}>
          <Text style={styles.big}>¿Estás bien?</Text>
          <Text style={styles.text}>{CAPSIZE_TEXT[detection.type] || 'Se detectó un posible vuelco.'}</Text>
          <Text style={styles.count}>{left} s</Text>
          <Text style={styles.text}>Si no respondes, se enviará un SOS por posible vuelco a tus contactos y a los kayakistas cercanos.</Text>
          <BigButton big variant="success" title="Estoy bien" onPress={() => onOk && onOk()} />
          <BigButton big variant="outline" title="Necesito ayuda" subtitle="Enviar SOS ahora" onPress={() => onHelp && onHelp(false)} />
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: colors.orange },
  scroll: { padding: 16, paddingTop: 56, paddingBottom: 40 },
  big: { fontSize: 36, fontWeight: '700', color: colors.navy, marginBottom: 10 },
  text: { fontSize: 17, fontWeight: '700', color: colors.navy, marginBottom: 12, lineHeight: 23 },
  count: { fontSize: 64, fontWeight: '600', color: colors.navy, textAlign: 'center', marginVertical: 6, fontVariant: ['tabular-nums'] },
});
