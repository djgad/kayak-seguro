// v1.3 — Medir el pez sobre una foto: se saca la foto con la cámara (no de la galería, para que sirva de prueba en el
// ranking), se tocan los extremos de una referencia de largo conocido y luego la boca y la cola del pez.
// La talla = largo del pez en la foto / largo de la referencia en la foto × largo real de la referencia.
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import * as ImagePicker from 'expo-image-picker';
import * as FS from 'expo-file-system/legacy';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';
import { BigButton, Chip, Field } from './ui';
import { colors, sizes } from '../theme';
import { REFERENCES, buildMeasure, measureLength } from '../measureLogic';

const ORIENTATIONS = ['portrait', 'landscape'];
const REF_COLOR = '#FF8A00';
const FISH_COLOR = '#3DDC84';

// Copia la foto a una carpeta propia (si no hay señal, la captura queda en cola y la foto debe seguir existiendo)
async function keepPhoto(uri) {
  const dir = `${FS.documentDirectory}catch-photos/`;
  try {
    await FS.makeDirectoryAsync(dir, { intermediates: true });
  } catch {}
  const dest = `${dir}${Date.now()}.jpg`;
  await FS.copyAsync({ from: uri, to: dest });
  return dest;
}

export async function takeCatchPhoto() {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    Alert.alert('Cámara', 'Kayak Seguro necesita la cámara para sacar la foto del pez. Actívala en Ajustes de Android → Apps → Kayak Seguro → Permisos.');
    return null;
  }
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: false, exif: false });
  if (!res || res.canceled || !res.assets || !res.assets[0]) return null;
  const a = res.assets[0];
  const maxSide = Math.max(a.width || 0, a.height || 0);
  const actions = maxSide > 1600 ? [{ resize: (a.width || 0) >= (a.height || 0) ? { width: 1600 } : { height: 1600 } }] : [];
  const out = await manipulateAsync(a.uri, actions, { compress: 0.75, format: SaveFormat.JPEG });
  const uri = await keepPhoto(out.uri);
  return { uri, width: out.width, height: out.height };
}

function Marks({ points, color, scale }) {
  if (!points.length) return null;
  const p = points.map(([x, y]) => [x * scale, y * scale]);
  return (
    <>
      {p.length === 2 ? <Line x1={p[0][0]} y1={p[0][1]} x2={p[1][0]} y2={p[1][1]} stroke={color} strokeWidth={4} strokeDasharray="10,6" /> : null}
      {p.map(([x, y], i) => (
        <Circle key={i} cx={x} cy={y} r={9} fill={color} stroke="#FFFFFF" strokeWidth={3} />
      ))}
    </>
  );
}

export default function MeasureModal({ visible, onCancel, onDone }) {
  const win = useWindowDimensions();
  const [photo, setPhoto] = useState(null); // { uri, width, height }
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('ref'); // 'ref' | 'fish' | 'done'
  const [ref, setRef] = useState([]);
  const [fish, setFish] = useState([]);
  const [refId, setRefId] = useState('regla30');
  const [customCm, setCustomCm] = useState('');
  const [result, setResult] = useState(null);

  const reset = () => {
    setStep('ref');
    setRef([]);
    setFish([]);
    setResult(null);
  };

  const shoot = async () => {
    try {
      setBusy(true);
      const p = await takeCatchPhoto();
      if (p) {
        setPhoto(p);
        reset();
      }
    } catch (e) {
      Alert.alert('Cámara', 'No se pudo sacar la foto. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setPhoto(null);
    reset();
    onCancel && onCancel();
  };

  const refDef = REFERENCES.find((r) => r.id === refId) || REFERENCES[0];
  const refCm = refDef.cm === null ? Number(String(customCm).replace(',', '.')) : refDef.cm;

  const dispW = Math.min(win.width - 2 * sizes.pad, 900);
  const scale = photo ? dispW / photo.width : 1;
  const dispH = photo ? Math.round(photo.height * scale) : 0;

  const tap = (e) => {
    if (!photo || step === 'done') return;
    const { locationX, locationY } = e.nativeEvent;
    const pt = [Math.round(locationX / scale), Math.round(locationY / scale)];
    if (step === 'ref') {
      const next = ref.length >= 2 ? [pt] : [...ref, pt];
      setRef(next);
      if (next.length === 2) setStep('fish');
    } else if (step === 'fish') {
      const next = fish.length >= 2 ? [pt] : [...fish, pt];
      setFish(next);
      if (next.length === 2) {
        const r = measureLength({ ref, fish: next, refCm });
        if (r.error) {
          Alert.alert('Medir el pez', r.error);
          setResult(null);
        } else {
          setResult(r.cm);
          setStep('done');
        }
      }
    }
  };

  const recompute = (id, custom) => {
    if (step !== 'done') return;
    const d = REFERENCES.find((r) => r.id === id) || REFERENCES[0];
    const cm = d.cm === null ? Number(String(custom).replace(',', '.')) : d.cm;
    const r = measureLength({ ref, fish, refCm: cm });
    setResult(r.error ? null : r.cm);
  };

  const use = () => {
    if (!result || !photo) return;
    const measure = buildMeasure({ method: 'foto', cm: result, refCm, refLabel: refDef.label, ref, fish, width: photo.width, height: photo.height });
    onDone && onDone({ sizeCm: result, measure, photoLocalUri: photo.uri });
    setPhoto(null);
    reset();
  };

  const help =
    step === 'ref'
      ? `1. Toca los dos extremos de la referencia (${ref.length}/2).`
      : step === 'fish'
        ? `2. Toca la boca y la punta de la cola del pez (${fish.length}/2).`
        : '¡Listo! Revisa que los puntos estén bien puestos.';

  return (
    <Modal visible={!!visible} animationType="slide" onRequestClose={close} supportedOrientations={ORIENTATIONS}>
      <ScrollView style={styles.root} contentContainerStyle={styles.body}>
        <Text style={styles.title}>📷 Medir con foto</Text>
        {!photo ? (
          <>
            <Text style={styles.p}>
              Pon el pez estirado sobre una superficie plana y, a su lado, algo de largo conocido: una regla, una huincha o una tarjeta. Saca la foto desde arriba, con el pez y la referencia completos.
            </Text>
            <Text style={styles.small}>La foto queda guardada como prueba de la medida para el ranking.</Text>
            <BigButton title="Sacar la foto" onPress={shoot} loading={busy} disabled={busy} />
            <BigButton title="Cancelar" variant="outline" onPress={close} />
          </>
        ) : (
          <>
            <Text style={styles.help}>{help}</Text>
            <Pressable onPress={tap} style={{ width: dispW, height: dispH, alignSelf: 'center' }} accessibilityLabel="Foto para marcar los puntos">
              <Image source={{ uri: photo.uri }} style={{ width: dispW, height: dispH, borderRadius: 10 }} resizeMode="stretch" />
              <Svg width={dispW} height={dispH} style={StyleSheet.absoluteFill} pointerEvents="none">
                <Marks points={ref} color={REF_COLOR} scale={scale} />
                <Marks points={fish} color={FISH_COLOR} scale={scale} />
              </Svg>
            </Pressable>
            <Text style={styles.legend}>
              <Text style={{ color: REF_COLOR }}>● Referencia</Text>   <Text style={{ color: FISH_COLOR }}>● Pez</Text>
            </Text>
            <Text style={styles.label}>¿Qué usaste como referencia?</Text>
            <View style={styles.chips}>
              {REFERENCES.map((r) => (
                <Chip
                  key={r.id}
                  label={r.label}
                  on={refId === r.id}
                  onPress={() => {
                    setRefId(r.id);
                    recompute(r.id, customCm);
                  }}
                />
              ))}
            </View>
            {refDef.cm === null ? (
              <Field
                label="Largo de la referencia (cm)"
                value={customCm}
                onChangeText={(v) => {
                  setCustomCm(v);
                  recompute('otro', v);
                }}
                keyboardType="decimal-pad"
                placeholder="Ej. 20"
              />
            ) : null}
            {result ? (
              <View style={styles.resultBox}>
                <Text style={styles.resultLabel}>Talla medida</Text>
                <Text style={styles.result}>{String(result).replace('.', ',')} cm</Text>
              </View>
            ) : null}
            {result ? <BigButton title="Usar esta medida" onPress={use} /> : null}
            <BigButton title="Volver a marcar" variant="secondary" onPress={reset} />
            <BigButton title="Otra foto" variant="outline" onPress={shoot} loading={busy} disabled={busy} />
            <BigButton title="Cancelar" variant="outline" onPress={close} />
          </>
        )}
        {busy && !photo ? <ActivityIndicator color={colors.navy} style={{ marginTop: 10 }} /> : null}
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingTop: 36, paddingBottom: 40 },
  title: { fontSize: 22, fontWeight: '700', color: colors.navy, marginBottom: 8 },
  p: { fontSize: sizes.font, color: colors.text, lineHeight: 22, marginBottom: 6 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginBottom: 10 },
  help: { fontSize: 16, fontWeight: '700', color: colors.navy, marginBottom: 8 },
  legend: { fontSize: 14, fontWeight: '700', marginTop: 6, textAlign: 'center' },
  label: { fontSize: 13, fontWeight: '600', color: colors.textSoft, textTransform: 'uppercase', marginTop: 12, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  resultBox: { alignItems: 'center', backgroundColor: colors.card, borderRadius: 16, padding: 12, marginVertical: 10, borderWidth: 2, borderColor: FISH_COLOR },
  resultLabel: { fontSize: 13, fontWeight: '700', color: colors.textSoft, textTransform: 'uppercase' },
  result: { fontSize: 34, fontWeight: '800', color: colors.navy },
});
