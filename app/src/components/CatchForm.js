// Formulario rápido "Registrar captura" (bitácora privada).
import React, { useEffect, useState } from 'react';
import { Alert, Image, Modal, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { BigButton, ButtonRow, Chip, Field } from './ui';
import { colors, sizes } from '../theme';
import { SPECIES, parseCatchForm } from '../logic';
import { buildMeasure, methodLabel, parseWinchaReturn, winchaUrl } from '../measureLogic';
import { getLang } from '../i18n/core';
import { getArUnsupported, setArUnsupported } from '../storage';
import MeasureModal, { takeCatchPhoto } from './MeasureModal';

const WINCHA_RETURN = 'kayakseguro://wincha';

// v0.9: las ventanas también funcionan con el teléfono horizontal (en iOS el Modal es vertical por defecto)
const ORIENTATIONS = ['portrait', 'landscape'];

export default function CatchForm({ visible, onCancel, onSave, saving, positionText, shareCatches }) {
  const [species, setSpecies] = useState('');
  const [other, setOther] = useState('');
  const [size, setSize] = useState('');
  const [weight, setWeight] = useState('');
  const [released, setReleased] = useState(false);
  const [note, setNote] = useState('');
  // v1.3: medida con foto o wincha RA { sizeCm, measure, photoLocalUri }
  const [measured, setMeasured] = useState(null);
  const [measureOpen, setMeasureOpen] = useState(false);
  const [arBusy, setArBusy] = useState(false);
  const [arOff, setArOff] = useState(Platform.OS !== 'android');

  useEffect(() => {
    if (Platform.OS === 'android') getArUnsupported().then(setArOff).catch(() => {});
  }, []);

  useEffect(() => {
    if (visible) {
      setMeasured(null);
      setMeasureOpen(false);
      setSpecies('');
      setOther('');
      setSize('');
      setWeight('');
      setReleased(false);
      setNote('');
    }
  }, [visible]);

  const save = () => {
    const sizeValue = measured ? String(measured.sizeCm) : size;
    const r = parseCatchForm({ species, otherSpecies: other, sizeCm: sizeValue, weightKg: weight, released, note });
    if (!r.ok) {
      Alert.alert('Registrar captura', r.error);
      return;
    }
    const value = measured
      ? { ...r.value, sizeSource: 'foto', measure: measured.measure, photoLocalUri: measured.photoLocalUri }
      : { ...r.value, sizeSource: 'manual' };
    onSave && onSave(value);
  };

  // Wincha RA: se abre la página de medición en Chrome (WebXR con ARCore); al guardar, vuelve con la talla.
  // Después se saca una foto del pez como respaldo para el ranking.
  const openWincha = async () => {
    try {
      setArBusy(true);
      const res = await WebBrowser.openAuthSessionAsync(winchaUrl(getLang()), WINCHA_RETURN);
      if (!res || res.type !== 'success' || !res.url) return;
      const back = parseWinchaReturn(res.url);
      if (back.unsupported) {
        setArOff(true);
        setArUnsupported(true).catch(() => {});
        Alert.alert('Wincha RA', 'Este teléfono no es compatible con la realidad aumentada (ARCore). Usa "Medir con foto": funciona en todos los teléfonos.');
        return;
      }
      if (!back.cm) return;
      Alert.alert('Wincha RA', `Talla medida: ${String(back.cm).replace('.', ',')} cm. Ahora saca una foto del pez completo: queda como respaldo para el ranking.`, [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sacar la foto',
          onPress: async () => {
            try {
              const p = await takeCatchPhoto();
              if (!p) return;
              const measure = buildMeasure({ method: 'ar', cm: back.cm, width: p.width, height: p.height });
              setMeasured({ sizeCm: back.cm, measure, photoLocalUri: p.uri });
            } catch {
              Alert.alert('Cámara', 'No se pudo sacar la foto. Intenta de nuevo.');
            }
          },
        },
      ]);
    } catch {
      Alert.alert('Wincha RA', 'No se pudo abrir la wincha. Revisa que tengas Chrome instalado y señal de internet.');
    } finally {
      setArBusy(false);
    }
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
          {measured ? (
            <View style={[styles.half, styles.measuredBox]}>
              <Text style={styles.measuredLabel}>Talla (cm)</Text>
              <Text style={styles.measuredValue}>{String(measured.sizeCm).replace('.', ',')} cm</Text>
              <Text style={styles.measuredBadge}>✓ {methodLabel(measured.measure)}</Text>
            </View>
          ) : (
            <Field label="Talla (cm)" value={size} onChangeText={setSize} keyboardType="decimal-pad" placeholder="45" style={styles.half} />
          )}
          <Field label="Peso (kg, opcional)" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="1,5" style={styles.half} />
        </View>
        {measured ? (
          <View style={styles.measuredRow}>
            <Image source={{ uri: measured.photoLocalUri }} style={styles.thumb} />
            <Text style={styles.measuredHint}>Esta talla cuenta para el ranking, con la foto como respaldo.</Text>
            <BigButton title="Quitar medida" variant="outline" onPress={() => setMeasured(null)} disabled={saving} />
          </View>
        ) : (
          <>
            <Text style={styles.small}>Mide el pez con la cámara para que cuente en el ranking (la talla escrita a mano no cuenta).</Text>
            <ButtonRow>
              <BigButton title="📷 Medir con foto" variant="secondary" onPress={() => setMeasureOpen(true)} disabled={saving} />
              {!arOff ? <BigButton title="📏 Wincha RA" variant="secondary" onPress={openWincha} loading={arBusy} disabled={saving || arBusy} /> : null}
            </ButtonRow>
          </>
        )}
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
      <MeasureModal
        visible={measureOpen}
        onCancel={() => setMeasureOpen(false)}
        onDone={(m) => {
          setMeasureOpen(false);
          setMeasured(m);
        }}
      />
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
  measuredBox: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 2, borderColor: '#3DDC84', padding: 10, marginBottom: 10 },
  measuredLabel: { fontSize: 13, fontWeight: '600', color: colors.textSoft },
  measuredValue: { fontSize: 24, fontWeight: '800', color: colors.navy },
  measuredBadge: { fontSize: 13, fontWeight: '700', color: '#1E8E4E' },
  measuredRow: { marginBottom: 6 },
  thumb: { width: '100%', height: 160, borderRadius: 10, backgroundColor: '#D6E4F3', marginBottom: 6 },
  measuredHint: { fontSize: sizes.fontSmall, color: colors.textSoft, marginBottom: 4 },
});
