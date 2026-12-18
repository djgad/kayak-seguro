// Capa del mapa elegida (Calles / Satélite / Topográfico + Cartas náuticas), compartida por todos los mapas
// y guardada en AsyncStorage para la próxima vez.
import { getMapPrefs, setMapPrefs } from './storage';
import { normalizeMapPrefs } from './logic';

let current = normalizeMapPrefs(null);
let loaded = false;
let touched = false; // el usuario ya eligió antes de que terminara de leerse lo guardado
const listeners = new Set();

function emit() {
  listeners.forEach((fn) => fn(current));
}

export function currentMapPrefs() {
  return current;
}

// fn(prefs) se llama al suscribirse y en cada cambio. Devuelve la función para desuscribirse.
export function subscribeMapPrefs(fn) {
  listeners.add(fn);
  fn(current);
  if (!loaded) {
    loaded = true;
    getMapPrefs()
      .then((p) => {
        if (p && !touched) {
          current = normalizeMapPrefs(p);
          emit();
        }
      })
      .catch(() => {});
  }
  return () => listeners.delete(fn);
}

export function updateMapPrefs(patch) {
  touched = true;
  current = normalizeMapPrefs({ ...current, ...patch });
  emit();
  setMapPrefs(current).catch(() => {});
}
