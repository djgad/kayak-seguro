// v1.3 — Mi perfil (en Configuración): foto de perfil (cámara o galería, recortada cuadrada y achicada a 320 px)
// y la opción de participar en el ranking del pez más grande.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { SaveFormat, manipulateAsync } from 'expo-image-manipulator';
import { BigButton, ButtonRow, Card } from './ui';
import Avatar from './Avatar';
import { colors, sizes } from '../theme';
import { api } from '../data';

export async function pickSquarePhoto(fromCamera) {
  const opts = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.8 };
  if (fromCamera) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Cámara', 'Sin permiso de cámara no se puede tomar la foto. Puedes elegir una de la galería.');
      return null;
    }
  }
  const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (!res || res.canceled || !res.assets || !res.assets[0]) return null;
  const small = await manipulateAsync(res.assets[0].uri, [{ resize: { width: 320, height: 320 } }], { compress: 0.75, format: SaveFormat.JPEG, base64: true });
  return small;
}

export default function ProfileCard({ name, onAvatarChange }) {
  const [path, setPath] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ranking, setRanking] = useState(false);
  const [rankingReady, setRankingReady] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .myAvatar()
      .then((p) => alive && setPath(p))
      .catch(() => {});
    api
      .myRankingOptIn()
      .then((v) => {
        if (!alive) return;
        setRanking(v);
        setRankingReady(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const choose = async (fromCamera) => {
    try {
      const img = await pickSquarePhoto(fromCamera);
      if (!img) return;
      setBusy(true);
      setPreview(img.uri);
      const p = await api.uploadAvatar(img.base64, path);
      setPath(p);
      onAvatarChange && onAvatarChange(p);
    } catch (e) {
      setPreview(null);
      Alert.alert('No se pudo guardar la foto', e.message || 'Intenta de nuevo con conexión a internet.');
    } finally {
      setBusy(false);
    }
  };

  const ask = () =>
    Alert.alert('Foto de perfil', 'Se verá en el chat y en el ranking.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Elegir de la galería', onPress: () => choose(false) },
      { text: 'Tomar foto', onPress: () => choose(true) },
    ]);

  const remove = () =>
    Alert.alert('Quitar foto', '¿Quitar tu foto de perfil?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Quitar',
        style: 'destructive',
        onPress: async () => {
          try {
            setBusy(true);
            await api.removeAvatar(path);
            setPath(null);
            setPreview(null);
            onAvatarChange && onAvatarChange(null);
          } catch (e) {
            Alert.alert('No se pudo quitar la foto', e.message);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);

  const toggleRanking = async (v) => {
    setRanking(v);
    try {
      setRanking(await api.setRankingOptIn(v));
    } catch (e) {
      setRanking(!v);
      Alert.alert('Ranking', e.message);
    }
  };

  return (
    <Card>
      <Text style={styles.label}>Mi perfil</Text>
      <View style={styles.row}>
        <Avatar path={path} uri={preview} name={name} size={72} />
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text notr style={styles.name} numberOfLines={1}>
            {name || 'Kayakista'}
          </Text>
          <Text style={styles.hint}>Tu foto se ve en el chat y en el ranking.</Text>
        </View>
        {busy ? <ActivityIndicator color={colors.navy} /> : null}
      </View>
      <ButtonRow>
        <BigButton title={path ? 'Cambiar foto' : 'Agregar foto'} variant="secondary" onPress={ask} disabled={busy} />
        {path ? <BigButton title="Quitar" variant="outline" onPress={remove} disabled={busy} /> : null}
      </ButtonRow>
      <View style={styles.switchRow}>
        <Text style={styles.switchText}>Participar en el ranking</Text>
        <Switch value={ranking} onValueChange={toggleRanking} disabled={!rankingReady} />
      </View>
      <Text style={styles.hint}>
        {ranking
          ? 'Tus capturas medidas con foto o con la wincha aparecen en el ranking con tu nombre, la talla, la fecha y la foto del pez. Nunca se muestra el lugar.'
          : 'Apagado: tus capturas no aparecen en el ranking (tú sí ves tu puesto).'}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', color: colors.textSoft, textTransform: 'uppercase', marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  name: { fontSize: 18, fontWeight: '700', color: colors.navy },
  hint: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginTop: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, marginTop: 8 },
  switchText: { flex: 1, fontSize: sizes.font, fontWeight: '600', color: colors.navy, marginRight: 10 },
});
