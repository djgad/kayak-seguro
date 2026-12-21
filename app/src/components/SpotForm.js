// v0.6 — Formulario "Guardar punto de pesca" / "Editar punto" (nombre y nota opcional).
import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton, Field } from './ui';
import { colors, sizes } from '../theme';
import { SPOT_NAME_MAX, SPOT_NOTE_MAX, defaultSpotName, validateSpot } from '../spotsLogic';
import { formatUTM } from '../lib/utm';

// v0.9: las ventanas también funcionan con el teléfono horizontal (en iOS el Modal es vertical por defecto)
const ORIENTATIONS = ['portrait', 'landscape'];

// draft: { mode: 'new'|'edit', lat, lon, name, note, source }
export default function SpotForm({ draft, saving, onSave, onCancel }) {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const visible = !!draft;

  useEffect(() => {
    if (draft) {
      setName(draft.name || (draft.mode === 'edit' ? '' : defaultSpotName()));
      setNote(draft.note || '');
    }
  }, [draft]);

  let utm = null;
  if (draft && typeof draft.lat === 'number') {
    try {
      utm = formatUTM(draft.lat, draft.lon);
    } catch {}
  }

  const save = () => {
    const r = validateSpot({ name, note });
    if (!r.ok) {
      Alert.alert('Punto de pesca', r.error);
      return;
    }
    onSave && onSave(r.value);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onCancel} supportedOrientations={ORIENTATIONS}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>{draft && draft.mode === 'edit' ? '✏️ Editar punto' : '⭐ Guardar punto de pesca'}</Text>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.private}>🔒 Privado: sólo tú ves tus puntos.</Text>
            <Field label="Nombre" value={name} onChangeText={setName} maxLength={SPOT_NAME_MAX} placeholder="Ej. Roca de las corvinas" autoFocus={draft && draft.mode !== 'edit'} selectTextOnFocus />
            <Field label="Nota (opcional)" value={note} onChangeText={setNote} maxLength={SPOT_NOTE_MAX} placeholder="Profundidad, carnada, mejor marea…" multiline />
            <Text style={styles.small}>
              {draft && draft.source ? `${draft.source} · ` : ''}
              {utm || '—'}
            </Text>
            <BigButton big variant="success" title={draft && draft.mode === 'edit' ? 'Guardar cambios' : 'Guardar punto'} onPress={save} loading={saving} />
            <BigButton variant="outline" title="Cancelar" onPress={onCancel} disabled={saving} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(3,10,22,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: sizes.pad, paddingBottom: 30, maxHeight: '92%', width: '100%', maxWidth: 640, alignSelf: 'center' },
  title: { fontSize: 19, fontWeight: '700', color: colors.text, marginBottom: 4 },
  private: { fontSize: sizes.fontSmall, fontWeight: '600', color: colors.sea, marginBottom: 2 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginVertical: 6, fontWeight: '500' },
});
