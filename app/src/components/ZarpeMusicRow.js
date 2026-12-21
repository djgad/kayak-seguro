// Interruptor "Campanas al zarpar" (preferencia local del teléfono; encendido por defecto).
import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { colors } from '../theme';
import { isZarpeMusicMuted, setZarpeMusicMuted } from '../zarpeMusic';

export default function ZarpeMusicRow() {
  const [on, setOn] = useState(null);
  useEffect(() => {
    let alive = true;
    isZarpeMusicMuted().then((m) => alive && setOn(!m));
    return () => {
      alive = false;
    };
  }, []);
  const change = (v) => {
    setOn(v);
    setZarpeMusicMuted(!v);
  };
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.title}>Campanas al zarpar</Text>
        <Text style={styles.sub}>
          {on === false ? 'Apagadas: el zarpe se marca sin sonido.' : 'Un toque de campanas de a bordo al marcar Zarpar (respeta el modo silencio).'}
        </Text>
      </View>
      <Switch
        value={on !== false}
        disabled={on === null}
        onValueChange={change}
        trackColor={{ true: colors.green, false: colors.border }}
        thumbColor={colors.white}
        style={styles.switch}
        accessibilityLabel="Campanas al zarpar"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  title: { fontSize: 15, fontWeight: '700', color: colors.text },
  sub: { fontSize: 13, fontWeight: '600', color: colors.textSoft, marginTop: 1 },
  switch: { transform: [{ scaleX: 1.2 }, { scaleY: 1.2 }], marginLeft: 10 },
});
