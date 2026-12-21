// Formulario rápido "Registrar captura" (bitácora privada).
import React, { useEffect, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton, Chip, Field } from './ui';
import { colors, sizes } from '../theme';
import { SPECIES, parseCatchForm } from '../logic';

// v0.9: las ventanas también funcionan con el teléfono horizontal (en iOS el Modal es vertical por defecto)
const ORIENTATIONS = ['portrait', 'landscape'];

export default function CatchForm({ visible, onCancel, onSave, saving, positionText, shareCatches }) {
  const [species, setSpecies] = useState('');
  const [other, setOther] = useState('');
  const [size, setSize] = useState('');
  const [weight, setWeight] = useState('');
  const [released, setReleased] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (visible) {
      setSpecies('');
      setOther('');
      setSize('');
      setWeight('');
      setReleased(false);
      setNote('');
    }
  }, [visible]);

  const save = () => {
    const r = parseCatchForm({ species, otherSpecies: other, sizeCm: size, weightKg: weight, released, note });
    if (!r.ok) {
      Alert.alert('Registrar captura', r.error);
      return;
    }
    onSave && onSave(r.value);
  };

  return (
    <Modal visible={!!visible} animationType="slide" onRequestClose={onCancel} supportedOrientations={ORIENTATIONS}>
      <View style={styles.header}>
        <Text style={styles.title}>Registrar captura</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.private}>
          🔒 Tu bitácora es privada: nadie ve tus capturas ni va en el informe de emergencia.{' '}
          {shareCatches === false
            ? 'No compartes capturas en el mapa de pique.'
            : 'Sólo suma +1 anónimo a su zona de ~500 m en el mapa de pique (sin nombre ni punto exacto; se apaga en Configuración).'}
        </Text>
        <Text style={styles.label}>Especie</Text>
        <View style={styles.chips}>
          {SPECIES.map((s) => (
            <Chip key={s} label={s} on={species === s} onPress={() => setSpecies(s)} />
          ))}
          <Chip label="Otra" on={species === 'otra'} onPress={() => setSpecies('otra')} />
        </View>
        {species === 'otra' ? <Field label="¿Cuál?" value={other} onChangeText={setOther} placeholder="Ej. blanquillo" autoFocus /> : null}
        <View style={styles.row}>
          <Field label="Talla (cm)" value={size} onChangeText={setSize} keyboardType="decimal-pad" placeholder="45" style={styles.half} />
          <Field label="Peso (kg, opcional)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="1,5" style={styles.half} />
        </View>
        <Text style={styles.label}>¿Devuelto al mar?</Text>
        <View style={styles.chips}>
          <Chip fill label="No, me lo quedo" on={!released} onPress={() => setReleased(false)} />
          <Chip fill label="Sí, devuelto" on={released} onPress={() => setReleased(true)} />
        </View>
        <Field label="Nota (opcional)" value={note} onChangeText={setNote} placeholder="Carnada, profundidad, lugar…" multiline />
        <Text style={styles.small}>Posición: {positionText || 'esperando GPS…'}</Text>
        <BigButton big variant="success" title="Guardar captura" onPress={save} loading={saving} />
        <BigButton variant="outline" title="Cancelar" onPress={onCancel} disabled={saving} />
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: colors.navy, padding: sizes.pad, paddingTop: 40 },
  title: { color: colors.white, fontSize: 19, fontWeight: '700' },
  body: { padding: sizes.pad, paddingBottom: 40, backgroundColor: colors.bg, flexGrow: 1 },
  private: { fontSize: sizes.fontSmall, fontWeight: '600', color: colors.sea, marginBottom: 8 },
  label: { fontSize: sizes.font, fontWeight: '600', color: colors.text, marginTop: 8, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  // dos campos lado a lado sin margen sobrante a la derecha (alineados con los botones de abajo)
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: sizes.gap },
  half: { flex: 1, minWidth: 140 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginVertical: 6 },
});
