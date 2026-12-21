// v0.9: campanas de a bordo (~1 s, sintetizadas) que suenan una vez al zarpar (expo-audio).
// (Antes era una musiquita de ~24 s.)
// Respeta el modo silencio del teléfono (no fuerza playsInSilentMode), se puede silenciar desde
// Configuración ("Campanas al zarpar") y se corta sola si se activa la alarma SOS. Nunca lanza errores.
// El archivo se regenera con tools/make_bell.py.
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { addSosAlarmListener, isSosAlarmPlaying } from './sosAlarm';

const SOUND = require('../assets/sounds/zarpe_bell.wav');
const MUTE_KEY = 'ks.zarpeMusicMuted'; // '1' = silenciada (por defecto suena)
const MAX_MS = 3000; // respaldo por si no llega el aviso de fin de reproducción

let player = null;
let sub = null;
let playing = false;
let endTimer = null;
let mutedCache = null;
const listeners = new Set();

function setPlaying(v) {
  if (playing === v) return;
  playing = v;
  listeners.forEach((fn) => {
    try {
      fn(playing);
    } catch {}
  });
}

// Si se dispara el SOS, la música se calla de inmediato.
try {
  addSosAlarmListener((sos) => {
    if (sos) stopZarpeMusic();
  });
} catch {}

export async function isZarpeMusicMuted() {
  try {
    const v = await AsyncStorage.getItem(MUTE_KEY);
    mutedCache = v === '1';
  } catch {
    if (mutedCache === null) mutedCache = false;
  }
  return mutedCache;
}

export async function setZarpeMusicMuted(muted) {
  mutedCache = !!muted;
  if (mutedCache) stopZarpeMusic();
  try {
    await AsyncStorage.setItem(MUTE_KEY, mutedCache ? '1' : '0');
  } catch {}
}

export function isZarpeMusicPlaying() {
  return playing;
}

// fn(playing: boolean). Devuelve la función para quitar el oyente.
export function addZarpeMusicListener(fn) {
  listeners.add(fn);
  try {
    fn(playing);
  } catch {}
  return () => listeners.delete(fn);
}

export async function playZarpeMusic() {
  try {
    if (playing || isSosAlarmPlaying()) return;
    if (await isZarpeMusicMuted()) return;
    try {
      // Modo normal: en silencio/vibración no suena; se mezcla con otras apps y no sigue en segundo plano.
      await setAudioModeAsync({
        playsInSilentMode: false,
        shouldPlayInBackground: false,
        interruptionMode: 'mixWithOthers',
        shouldRouteThroughEarpiece: false,
      });
    } catch {}
    if (isSosAlarmPlaying()) return;
    if (!player) {
      player = createAudioPlayer(SOUND);
      try {
        sub = player.addListener('playbackStatusUpdate', (s) => {
          if (s && s.didJustFinish) finish();
        });
      } catch {}
    }
    player.loop = false;
    player.volume = 0.6;
    await player.seekTo(0).catch(() => {});
    if (isSosAlarmPlaying() || mutedCache) return;
    player.play();
    setPlaying(true);
    clearTimeout(endTimer);
    endTimer = setTimeout(finish, MAX_MS);
  } catch {
    setPlaying(false);
  }
}

function finish() {
  clearTimeout(endTimer);
  endTimer = null;
  setPlaying(false);
}

export function stopZarpeMusic() {
  try {
    if (player && playing) player.pause();
  } catch {}
  finish();
}

// Para mostrar un botón "🔇 Silenciar música" mientras suena:
//   const { playing, stop } = useZarpeMusicPlaying();
export function useZarpeMusicPlaying() {
  const [isPlaying, setIsPlaying] = useState(playing);
  useEffect(() => addZarpeMusicListener(setIsPlaying), []);
  return { playing: isPlaying, stop: stopZarpeMusic };
}

// Sólo para pruebas / limpieza.
export function _releaseZarpeMusic() {
  stopZarpeMusic();
  try {
    if (sub) sub.remove();
    if (player) player.remove();
  } catch {}
  sub = null;
  player = null;
}
