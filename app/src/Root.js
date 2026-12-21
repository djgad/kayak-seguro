// v0.8 — Raíz de la app: antes de cargar las pantallas aplica el modo nocturno elegido (Automático / Claro /
// Oscuro). Las pantallas crean sus estilos al cargarse (StyleSheet.create con los colores de theme.js), por eso
// App.js se carga recién después de aplicar la paleta. Cambiar el modo se aplica al volver a abrir la app.
import React, { useEffect, useState } from 'react';
import { Appearance, View } from 'react-native';
import { getThemePref } from './storage';
import { applyTheme } from './theme';

let AppComponent = null;
let loadError = null;

async function loadApp() {
  let pref = 'auto';
  try {
    pref = await getThemePref();
  } catch {}
  let system = null;
  try {
    system = Appearance.getColorScheme();
  } catch {}
  applyTheme(pref, system);
  try {
    AppComponent = require('../App').default;
  } catch (e) {
    loadError = e;
  }
}

export default function Root(props) {
  const [ready, setReady] = useState(!!AppComponent || !!loadError);
  useEffect(() => {
    if (AppComponent || loadError) return undefined;
    let alive = true;
    loadApp().finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);
  if (loadError) throw loadError;
  if (!ready || !AppComponent) return <View style={{ flex: 1, backgroundColor: '#0B2545' }} />;
  const App = AppComponent;
  return <App {...props} />;
}
