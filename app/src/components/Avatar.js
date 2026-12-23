// v1.3 — Foto de perfil redonda. path: ruta en el bucket privado 'avatars' (se pide un link firmado de 1 h).
// Sin foto, o si no carga, muestra la inicial del nombre en un círculo de color.
import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { api } from '../data';

const COLORS = ['#1D4E89', '#1F7A8C', '#2E7D32', '#6C3483', '#C77700', '#C1121F', '#455A64'];

function colorFor(name) {
  let h = 0;
  for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

export default function Avatar({ path, name, size = 36, uri: localUri, style }) {
  const [uri, setUri] = useState(localUri || null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (localUri) {
      setUri(localUri);
      return undefined;
    }
    if (!path) {
      setUri(null);
      return undefined;
    }
    api
      .avatarUrl(path)
      .then((u) => alive && setUri(u))
      .catch(() => alive && setUri(null));
    return () => {
      alive = false;
    };
  }, [path, localUri]);
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (uri && !failed) {
    return <Image source={{ uri }} style={[box, styles.img, style]} onError={() => setFailed(true)} accessibilityIgnoresInvertColors />;
  }
  const initial = String(name || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <View style={[box, styles.fallback, { backgroundColor: colorFor(name) }, style]}>
      <Text notr style={[styles.initial, { fontSize: size * 0.45 }]}>
        {initial}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  img: { backgroundColor: '#D6E4F3' },
  fallback: { alignItems: 'center', justifyContent: 'center' },
  initial: { color: '#FFFFFF', fontWeight: '700' },
});
