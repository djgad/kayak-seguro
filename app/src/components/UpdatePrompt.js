// v1.3.7 — Ventana al abrir la app cuando hay una versión nueva (APK de GitHub), con el botón para actualizar ahí
// mismo y la barra de descarga. No aparece durante un zarpe: ahí queda sólo el aviso de la cabecera.
import React, { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BigButton, ProgressBar } from './ui';
import { colors, shadow, sizes } from '../theme';
import { currentVersion, downloadAndInstall } from '../updater';
import { formatMB } from '../updateLogic';

// Notas de la versión: sin encabezados ni enlaces de Markdown, máximo 6 líneas
function shortNotes(notes) {
  return String(notes || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim())
    .filter((l) => l && !/^https?:\/\//i.test(l))
    .slice(0, 6)
    .join('\n');
}

export default function UpdatePrompt({ release, onLater }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  if (!release) return null;
  const size = formatMB(release.size);
  const notes = shortNotes(release.notes);
  const update = async () => {
    setBusy(true);
    setProgress(0);
    try {
      await downloadAndInstall(release, setProgress);
      onLater && onLater();
    } catch (e) {
      Alert.alert('Actualización', `${e.message}\n\nTambién puedes actualizar desde Configuración → Actualizaciones.`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={busy ? () => {} : onLater} supportedOrientations={['portrait', 'landscape']}>
      <View style={styles.backdrop}>
        <View style={styles.box}>
          <Text style={styles.icon}>⬇️</Text>
          <Text style={styles.title}>Hay una versión nueva</Text>
          <Text style={styles.text}>
            Tienes la {currentVersion()} y ya está la {release.version}
            {size ? ` (${size})` : ''}. Tus datos, contactos y capturas se mantienen.
          </Text>
          {notes ? (
            <ScrollView style={styles.notes}>
              <Text style={styles.notesText}>{notes}</Text>
            </ScrollView>
          ) : null}
          {busy ? (
            <View style={{ marginTop: 12 }}>
              <ProgressBar value={progress} />
              <Text style={styles.small}>Descargando… {Math.round(progress * 100)} %</Text>
            </View>
          ) : null}
          <BigButton title="Actualizar ahora" variant="success" onPress={update} loading={busy} disabled={busy} />
          <Pressable onPress={onLater} disabled={busy} style={({ pressed }) => [styles.later, pressed && { opacity: 0.7 }]} accessibilityRole="button">
            <Text style={styles.laterText}>Más tarde</Text>
          </Pressable>
          <Text style={styles.small}>Si lo dejas para después, sigue el botón ⬇ arriba junto a la hora.</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: sizes.pad },
  box: { width: '100%', maxWidth: 460, backgroundColor: colors.card, borderRadius: 20, padding: 20, ...shadow },
  icon: { fontSize: 36, textAlign: 'center' },
  title: { fontSize: 21, fontWeight: '800', color: colors.navy, textAlign: 'center', marginTop: 4 },
  text: { fontSize: sizes.font, color: colors.text, lineHeight: 22, textAlign: 'center', marginTop: 8 },
  notes: { maxHeight: 130, marginTop: 10, backgroundColor: colors.bg, borderRadius: 12, padding: 10 },
  notesText: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19 },
  later: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  laterText: { fontSize: 16, fontWeight: '700', color: colors.navy },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, textAlign: 'center', marginTop: 4 },
});
