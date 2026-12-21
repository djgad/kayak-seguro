// v0.9.2 — Ventana "¿Llevas todo?" que aparece al apretar "Confirmar zarpe".
import React, { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton } from './ui';
import { colors, sizes } from '../theme';
import { FISHING_ITEMS, SAFETY_ITEMS, checklistProgress, missingText, toggleItem } from '../zarpeChecklistLogic';

const ORIENTATIONS = ['portrait', 'landscape'];

function Item({ item, on, onPress }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={item.label}
      onPress={onPress}
      style={({ pressed }) => [styles.item, on && styles.itemOn, pressed && { opacity: 0.8 }]}
    >
      <View style={[styles.box, on && styles.boxOn]}>{on ? <Text style={styles.tick}>✓</Text> : null}</View>
      <Text style={styles.icon}>{item.icon}</Text>
      <Text style={[styles.itemText, on && styles.itemTextOn]}>{item.label}</Text>
    </Pressable>
  );
}

// visible: boolean. onReady(): zarpar. onCancel(): volver al formulario.
export default function ZarpeChecklist({ visible, onReady, onCancel }) {
  const [checked, setChecked] = useState({});
  useEffect(() => {
    if (visible) setChecked({});
  }, [visible]);

  const p = checklistProgress(checked);
  const toggle = (id) => setChecked((c) => toggleItem(c, id));
  const markAllSafety = () => setChecked((c) => SAFETY_ITEMS.reduce((acc, i) => ({ ...acc, [i.id]: true }), { ...c }));

  const goAnyway = () => {
    Alert.alert('¿Zarpar sin todo el equipo de seguridad?', `${missingText(checked)}\n\n¿Quieres zarpar igual?`, [
      { text: 'Volver al checklist', style: 'cancel' },
      { text: 'Zarpar igual bajo mi responsabilidad', style: 'destructive', onPress: onReady },
    ]);
  };

  return (
    <Modal visible={!!visible} animationType="slide" transparent onRequestClose={onCancel} supportedOrientations={ORIENTATIONS}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>✅ ¿Llevas todo?</Text>
          <Text style={styles.small}>Revisa tu equipo antes de embarcarte. Toca cada cosa que llevas.</Text>
          <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingBottom: 8 }}>
            <View style={styles.sectionRow}>
              <Text style={styles.section}>Seguridad</Text>
              <Text style={[styles.count, p.safetyComplete && { color: colors.green }]}>
                {p.safetyDone} de {p.safetyTotal}
              </Text>
            </View>
            {SAFETY_ITEMS.map((i) => (
              <Item key={i.id} item={i} on={!!checked[i.id]} onPress={() => toggle(i.id)} />
            ))}
            {!p.safetyComplete ? (
              <Pressable onPress={markAllSafety} hitSlop={8} accessibilityRole="button">
                <Text style={styles.link}>Marcar todo lo de seguridad</Text>
              </Pressable>
            ) : null}
            <View style={styles.sectionRow}>
              <Text style={styles.section}>Pesca</Text>
              <Text style={styles.count}>
                {p.fishingDone} de {p.fishingTotal}
              </Text>
            </View>
            <Text style={styles.small}>Recordatorio, no es obligatorio.</Text>
            {FISHING_ITEMS.map((i) => (
              <Item key={i.id} item={i} on={!!checked[i.id]} onPress={() => toggle(i.id)} />
            ))}
          </ScrollView>
          <BigButton
            big
            variant={p.safetyComplete ? 'success' : 'primary'}
            title={p.safetyComplete ? 'Todo listo, zarpar' : 'Marca tu equipo de seguridad'}
            subtitle={p.safetyComplete ? '¡Buena pesca!' : `Faltan ${p.safetyTotal - p.safetyDone} de seguridad`}
            onPress={p.safetyComplete ? onReady : goAnyway}
          />
          <BigButton variant="outline" title="Volver" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(3,10,22,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: sizes.pad, paddingBottom: 24, maxHeight: '94%', width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { fontSize: 20, fontWeight: '700', color: colors.text, marginBottom: 2 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginBottom: 6, fontWeight: '500' },
  sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 12, marginBottom: 4 },
  section: { fontSize: sizes.font, fontWeight: '700', color: colors.text },
  count: { fontSize: sizes.fontSmall, fontWeight: '700', color: colors.textSoft },
  item: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.borderSoft, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 6, minHeight: 48 },
  itemOn: { borderColor: colors.green, backgroundColor: colors.greenSoft },
  box: { width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', marginRight: 10, backgroundColor: colors.card },
  boxOn: { backgroundColor: colors.green, borderColor: colors.green },
  tick: { color: '#FFFFFF', fontWeight: '800', fontSize: 16 },
  icon: { fontSize: 20, marginRight: 8 },
  itemText: { flex: 1, fontSize: sizes.font, color: colors.text, fontWeight: '500' },
  itemTextOn: { color: colors.greenDark, fontWeight: '600' },
  link: { color: colors.orangeText, fontWeight: '700', fontSize: sizes.fontSmall, paddingVertical: 6 },
});
