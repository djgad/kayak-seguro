// Cliente de Supabase para React Native. La URL y la clave pública (anon) vienen de app.json → expo.extra.
// Debe importarse antes que nada que use URL (react-native-url-polyfill/auto va primero).
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { AppState } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import { readConfig } from './supabaseLogic';

const extra = (Constants.expoConfig && Constants.expoConfig.extra) || {};
export const config = readConfig(extra);
export const supabaseUrl = config.url;
export const supabaseAnonKey = config.anonKey;
export const isConfigured = config.configured;

const DEFAULT_TIMEOUT_MS = 20000;

// fetch con tiempo máximo: sin señal en el mar, una solicitud colgada no debe bloquear las colas
function fetchWithTimeout(input, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  if (init.signal) {
    if (init.signal.aborted) controller.abort();
    else init.signal.addEventListener('abort', () => controller.abort());
  }
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
}

export const supabase = isConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
      global: { fetch: fetchWithTimeout },
      realtime: { params: { eventsPerSecond: 5 } },
    })
  : null;

// Recomendación de Supabase para apps móviles: refrescar el token sólo con la app en primer plano.
// (En segundo plano, cada solicitud igual renueva la sesión si venció.)
if (supabase) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
