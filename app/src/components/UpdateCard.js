// v0.8 — Tarjeta "Actualizaciones" de Ajustes: busca la última versión publicada y la instala.
import React, { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { BigButton, Card } from './ui';
import { colors } from '../theme';
import { checkForUpdate, currentVersion, downloadAndInstall, selfUpdateEnabled, updateQuestion } from '../updater';

export default function UpdateCard() {
  const [state, setState] = useState({ busy: false, text: null, release: null, progress: null });
  if (!selfUpdateEnabled) {
    return (
      <Card>
        <Text style={styles.label}>Actualizaciones</Text>
        <Text style={styles.p}>Versión {currentVersion()}. Play Store actualiza la app automáticamente.</Text>
      </Card>
    );
  }
  const check = async () => {
    setState({ busy: true, text: 'Buscando…', release: null, progress: null });
    try {
      const r = await checkForUpdate();
      setState({ busy: false, release: r.available ? r.release : null, progress: null, text: r.available ? updateQuestion(r.release) : `Tienes la última versión (${r.current}).` });
    } catch (e) {
      setState({ busy: false, release: null, progress: null, text: e.message });
    }
  };
  const install = async () => {
    const rel = state.release;
    if (!rel) return;
    setState((s) => ({ ...s, busy: true, progress: 0, text: 'Descargando…' }));
    try {
      const how = await downloadAndInstall(rel, (p) => setState((s) => ({ ...s, progress: p })));
      setState((s) => ({ ...s, busy: false, progress: null, text: how === 'installer' ? 'Confirma la instalación en la ventana de Android.' : 'Se abrió la descarga en el navegador: al terminar, toca el archivo para instalar.' }));
    } catch (e) {
      setState((s) => ({ ...s, busy: false, progress: null, text: e.message }));
      Alert.alert('Actualización', e.message);
    }
  };
  return (
    <Card>
      <Text style={styles.label}>Actualizaciones</Text>
      <Text style={styles.p}>Versión instalada: {currentVersion()}</Text>
      {state.text ? <Text style={styles.p}>{state.text}</Text> : null}
      {typeof state.progress === 'number' ? (
        <View style={styles.bar}>
          <View style={[styles.fill, { width: `${Math.round(state.progress * 100)}%` }]} />
        </View>
      ) : null}
      {state.release ? (
        <BigButton variant="success" title={`Actualizar a ${state.release.version}`} onPress={install} loading={state.busy} />
      ) : (
        <BigButton variant="outline" title="Buscar actualización" onPress={check} loading={state.busy} />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 4 },
  p: { fontSize: 14, color: colors.textSoft, marginBottom: 8, lineHeight: 20 },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden', marginBottom: 10 },
  fill: { height: 8, backgroundColor: colors.green },
});
