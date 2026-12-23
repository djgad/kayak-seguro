// v0.5 — Chat y walkie-talkie con los kayakistas a menos de 10 km. v1.3: los mensajes duran las horas que fije el
// administrador (6 h por defecto) y se borran solos; cada mensaje muestra la foto de perfil de su autor.
// - Texto: escribir y "Enviar".
// - Walkie-talkie: mantener presionado el botón redondo para grabar (máx. 60 s) y soltar para enviar.
// - "Reproducir audios automáticamente": los audios nuevos que llegan con la pantalla abierta suenan en orden.
// Nada se envía sin que el usuario toque "Enviar" o mantenga presionado el botón de hablar.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from 'react-native';
import {
  RecordingPresets,
  createAudioPlayer,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { Header } from '../components/ui';
import Gradient from '../components/Gradient';
import { colors, gradients, shadow } from '../theme';
import { api } from '../data';
import { splitLayout } from '../uiLogic';
import {
  CHAT_MAX_CHARS,
  CHAT_RADIUS_KM,
  WALKIE_MAX_MS,
  WALKIE_MIN_MS,
  chatErrorText,
  clampDuration,
  formatDurationMs,
  formatKmAway,
  maxId,
  meterLevel,
  pendingAutoplay,
  relativeTimeEs,
  ttlText,
} from '../chatLogic';
import Avatar from '../components/Avatar';

const RECORDING_OPTIONS = { ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true };
const BARS = 18;
const MIC_TEXT = 'Kayak Seguro usa el micrófono para el walkie-talkie con kayakistas cercanos. Sólo graba mientras mantienes presionado el botón.';

function Bubble({ m, now, playing, loading, onPlay }) {
  return (
    <View style={[styles.bubbleRow, m.mine ? styles.rowMine : styles.rowOther]}>
      {!m.mine ? <Avatar path={m.avatarPath} name={m.userName} size={32} style={styles.avatar} /> : null}
      <View style={[styles.bubble, m.mine ? styles.bubbleMine : styles.bubbleOther]}>
        <Text style={styles.meta} numberOfLines={1}>
          {m.mine ? (
            <Text style={styles.name}>Tú</Text>
          ) : (
            <Text notr style={styles.name}>
              {m.userName}
            </Text>
          )}
          {!m.mine && m.distanceKm !== null ? ` · ${formatKmAway(m.distanceKm)}` : ''} · {relativeTimeEs(m.createdAt, now)}
        </Text>
        {m.audioPath ? (
          <Pressable
            onPress={() => onPlay(m)}
            style={({ pressed }) => [styles.voice, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Detener audio' : `Reproducir audio de ${m.mine ? 'ti' : m.userName}`}
          >
            <View style={[styles.playBtn, playing && styles.playBtnOn]}>
              {loading ? <ActivityIndicator color={colors.white} /> : <Text style={styles.playIcon}>{playing ? '■' : '▶'}</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.voiceText}>{playing ? '🔊 Reproduciendo…' : '🎙️ Mensaje de voz'}</Text>
              <Text style={styles.voiceDur}>{formatDurationMs(m.durationMs || 0)}</Text>
            </View>
          </Pressable>
        ) : null}
        {m.body ? (
          <Text notr style={styles.body}>
            {m.body}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export default function ChatScreen({
  messages,
  position,
  onRequestPosition,
  onSendText,
  onSendVoice,
  onBack,
  loading,
  error,
  autoplay,
  onToggleAutoplay,
  sinceId,
  loaded,
  ttlHours,
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [playingId, setPlayingId] = useState(null);
  const [loadingId, setLoadingId] = useState(null);
  const [rec, setRec] = useState(null); // { startedAt }
  const [uploading, setUploading] = useState(false);
  const [hint, setHint] = useState(null);
  const [levels, setLevels] = useState(() => Array(BARS).fill(0));

  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const recState = useAudioRecorderState(recorder, 120);

  const playerRef = useRef(null);
  const subRef = useRef(null);
  const played = useRef(new Set());
  // Sólo se reproducen solos los audios que llegan DESPUÉS de abrir la pantalla (null = aún no se cargó nada)
  const since = useRef(typeof sinceId === 'number' ? sinceId : null);
  const pressing = useRef(false);
  const startRef = useRef(null);
  const maxTimer = useRef(null);
  const recordingRef = useRef(false);
  const msgsRef = useRef(messages);
  msgsRef.current = messages;
  const autoRef = useRef(autoplay);
  autoRef.current = autoplay;
  const playingRef = useRef(null);
  playingRef.current = playingId;
  const sendVoiceRef = useRef(onSendVoice);
  sendVoiceRef.current = onSendVoice;

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(iv);
  }, []);

  // ---------- Reproducción ----------
  const playNextAuto = useCallback(() => {
    if (!autoRef.current || recordingRef.current || playingRef.current || since.current === null) return;
    const next = pendingAutoplay(msgsRef.current, since.current, played.current)[0];
    if (next) play(next); // eslint-disable-line no-use-before-define
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const ensurePlayer = () => {
    if (!playerRef.current) {
      playerRef.current = createAudioPlayer(null);
      subRef.current = playerRef.current.addListener('playbackStatusUpdate', (st) => {
        if (st && st.didJustFinish) {
          setPlayingId(null);
          playingRef.current = null;
          setTimeout(playNextAuto, 250);
        }
      });
    }
    return playerRef.current;
  };

  const stopPlayback = () => {
    try {
      if (playerRef.current) playerRef.current.pause();
    } catch {}
    setPlayingId(null);
    playingRef.current = null;
  };

  const play = async (m) => {
    played.current.add(m.id);
    setLoadingId(m.id);
    try {
      const url = await api.walkieUrl(m.audioPath);
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, shouldPlayInBackground: false }).catch(() => {});
      const p = ensurePlayer();
      p.replace({ uri: url });
      p.volume = 1.0;
      p.play();
      setPlayingId(m.id);
      playingRef.current = m.id;
    } catch (e) {
      setHint(`No se pudo reproducir el audio: ${chatErrorText(e)}`);
      setPlayingId(null);
      playingRef.current = null;
      setTimeout(playNextAuto, 500);
    } finally {
      setLoadingId(null);
    }
  };

  const onPlay = (m) => {
    if (playingId === m.id) stopPlayback();
    else {
      stopPlayback();
      play(m);
    }
  };

  useEffect(() => {
    if (since.current === null) {
      if (!loaded) return;
      since.current = maxId(messages);
    }
    if (autoplay) playNextAuto();
  }, [messages, autoplay, loaded, playNextAuto]);

  useEffect(
    () => () => {
      clearTimeout(maxTimer.current);
      try {
        if (subRef.current) subRef.current.remove();
        if (playerRef.current) playerRef.current.remove();
      } catch {}
      playerRef.current = null;
      if (recordingRef.current) {
        recordingRef.current = false;
        recorder.stop().catch(() => {});
      }
      setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // ---------- Medidor del micrófono ----------
  useEffect(() => {
    if (!rec) return;
    setLevels((prev) => [...prev.slice(1), meterLevel(recState.metering)]);
  }, [recState.durationMillis, recState.metering, rec]);

  // ---------- Grabación (mantener para hablar) ----------
  const finish = async () => {
    clearTimeout(maxTimer.current);
    const started = startRef.current;
    startRef.current = null;
    if (!started) return;
    const dur = Date.now() - started;
    try {
      await recorder.stop();
    } catch {}
    recordingRef.current = false;
    setRec(null);
    setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    if (dur < WALKIE_MIN_MS) {
      setHint('Mantén presionado el botón mientras hablas y suelta para enviar.');
      setTimeout(playNextAuto, 300);
      return;
    }
    const uri = recorder.uri || (recorder.getStatus && recorder.getStatus().url);
    if (!uri) {
      setHint('No se pudo guardar la grabación. Intenta de nuevo.');
      return;
    }
    setUploading(true);
    try {
      await sendVoiceRef.current({ uri, durationMs: clampDuration(dur) });
      setHint(null);
    } catch (e) {
      Alert.alert('Walkie-talkie', chatErrorText(e));
    } finally {
      setUploading(false);
      setTimeout(playNextAuto, 300);
    }
  };

  const askMic = async () => {
    const perm = await getRecordingPermissionsAsync().catch(() => null);
    if (perm && perm.granted) return true;
    if (perm && perm.canAskAgain === false) {
      Alert.alert('Micrófono', `${MIC_TEXT}\n\nEl permiso está bloqueado: actívalo en Ajustes > Aplicaciones > Kayak Seguro > Permisos.`, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Abrir ajustes', onPress: () => Linking.openSettings().catch(() => {}) },
      ]);
      return false;
    }
    Alert.alert('Permiso de micrófono', MIC_TEXT, [
      { text: 'Ahora no', style: 'cancel' },
      {
        text: 'Permitir',
        onPress: async () => {
          const r = await requestRecordingPermissionsAsync().catch(() => null);
          if (r && r.granted) setHint('¡Listo! Ahora mantén presionado el botón para hablar.');
        },
      },
    ]);
    return false;
  };

  const onPressIn = async () => {
    if (uploading || startRef.current) return;
    pressing.current = true;
    if (!position) {
      pressing.current = false;
      Alert.alert('Sin posición GPS', 'El walkie-talkie necesita tu posición para llegar a los kayakistas cercanos.', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Activar ubicación', onPress: onRequestPosition },
      ]);
      return;
    }
    const ok = await askMic();
    if (!ok) {
      pressing.current = false;
      return;
    }
    stopPlayback();
    recordingRef.current = true;
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!pressing.current) {
        recordingRef.current = false;
        setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
        setHint('Mantén presionado el botón mientras hablas y suelta para enviar.');
        return;
      }
      recorder.record();
      startRef.current = Date.now();
      setLevels(Array(BARS).fill(0));
      setRec({ startedAt: startRef.current });
      setHint(null);
      maxTimer.current = setTimeout(finish, WALKIE_MAX_MS);
    } catch (e) {
      recordingRef.current = false;
      startRef.current = null;
      setRec(null);
      setHint('No se pudo usar el micrófono. ¿Otra app lo está usando?');
    }
  };

  const onPressOut = () => {
    pressing.current = false;
    if (startRef.current) finish();
  };

  // ---------- Texto ----------
  const send = async () => {
    const value = text.trim();
    if (!value || sending) return;
    if (!position) {
      onRequestPosition();
      return;
    }
    setSending(true);
    try {
      await onSendText(value);
      setText('');
    } catch (e) {
      Alert.alert('Chat', chatErrorText(e));
    } finally {
      setSending(false);
    }
  };

  const data = useMemo(() => [...(messages || [])].reverse(), [messages]);
  const win = useWindowDimensions();
  const layout = splitLayout(win.width, win.height, { minSide: 250, maxSide: 330, ratio: 0.36 });
  const elapsed = rec ? Math.max(recState.durationMillis || 0, Date.now() - rec.startedAt) : 0;

  const info = (
    <View style={styles.info}>
      <Text style={styles.infoText}>📍 Kayakistas a menos de {CHAT_RADIUS_KM} km · los mensajes se borran solos después de {ttlText(ttlHours)}</Text>
      <View style={styles.autoRow}>
        <Text style={styles.autoText}>Reproducir audios automáticamente</Text>
        <Switch
          value={!!autoplay}
          onValueChange={onToggleAutoplay}
          trackColor={{ true: colors.green, false: colors.border }}
          thumbColor={colors.white}
          accessibilityLabel="Reproducir audios automáticamente"
        />
      </View>
    </View>
  );

  const messagesArea = (
    <>
      {!position ? (
        <Pressable onPress={onRequestPosition} style={styles.noGps} accessibilityRole="button">
          <Text style={styles.noGpsText}>📡 Necesitamos tu posición GPS para el chat. Toca para activarla.</Text>
        </Pressable>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <FlatList
        style={styles.list}
        contentContainerStyle={styles.listBody}
        data={data}
        inverted
        keyExtractor={(m) => String(m.id)}
        renderItem={({ item }) => <Bubble m={item} now={now} playing={playingId === item.id} loading={loadingId === item.id} onPlay={onPlay} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            {loading ? <ActivityIndicator color={colors.navy} size="large" /> : null}
            <Text style={styles.emptyText}>
              {loading ? 'Buscando mensajes cercanos…' : 'Aún no hay mensajes cerca. ¡Saluda a los kayakistas de tu zona!'}
            </Text>
          </View>
        }
      />

      <View style={styles.composer}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Escribe un mensaje…"
          placeholderTextColor={colors.muted}
          style={styles.input}
          maxLength={CHAT_MAX_CHARS}
          multiline
        />
        <Pressable
          onPress={send}
          disabled={!text.trim() || sending}
          style={({ pressed }) => [styles.sendBtn, (!text.trim() || sending) && { opacity: 0.45 }, pressed && { backgroundColor: colors.orangeDark }]}
          accessibilityRole="button"
          accessibilityLabel="Enviar mensaje"
        >
          {sending ? <ActivityIndicator color={colors.navy} /> : <Text style={styles.sendText}>Enviar</Text>}
        </Pressable>
      </View>
    </>
  );

  const walkie = (
    <View style={[styles.walkie, layout.landscape && styles.walkieCol]}>
      <Gradient colors={gradients.header} />
      <View style={[styles.walkieSide, layout.landscape && styles.walkieSideCol]}>
        {rec ? (
          <>
            <Text style={styles.recLabel}>● Grabando</Text>
            <Text style={styles.recTime}>
              {formatDurationMs(elapsed)} / {formatDurationMs(WALKIE_MAX_MS)}
            </Text>
            <View style={styles.meter}>
              {levels.map((l, i) => (
                <View key={i} style={[styles.bar, { height: 6 + Math.round(l * 34) }]} />
              ))}
            </View>
          </>
        ) : uploading ? (
          <>
            <ActivityIndicator color={colors.white} />
            <Text style={styles.walkieHint}>Enviando audio…</Text>
          </>
        ) : (
          <Text style={[styles.walkieHint, layout.landscape && { textAlign: 'center' }]}>
            {hint || 'Mantén presionado para hablar y suelta para enviar (máx. 60 s).'}
          </Text>
        )}
      </View>
      <Pressable
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        disabled={uploading}
        style={[styles.ptt, layout.landscape && styles.pttSmall, rec && styles.pttOn, uploading && { opacity: 0.5 }]}
        accessibilityRole="button"
        accessibilityLabel="Mantén para hablar"
        accessibilityHint="Graba mientras lo mantienes presionado y envía al soltar"
      >
        <Text style={styles.pttIcon}>🎙️</Text>
        <Text style={[styles.pttText, rec && { color: colors.white }]}>{rec ? 'Suelta para enviar' : 'Mantén para hablar'}</Text>
      </Pressable>
    </View>
  );

  // v0.9: con el teléfono horizontal, mensajes a la izquierda y walkie-talkie a la derecha.
  if (layout.landscape) {
    return (
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Header title="Chat y walkie-talkie" icon="📻" onBack={onBack} />
        <View style={styles.split}>
          <View style={styles.mainCol}>{messagesArea}</View>
          <View style={[styles.sideCol, { width: layout.side }]}>
            {info}
            {walkie}
          </View>
        </View>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Header title="Chat y walkie-talkie" icon="📻" onBack={onBack} />
      {info}
      {messagesArea}
      {walkie}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  info: { backgroundColor: colors.card, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 2, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  infoText: { fontSize: 14, fontWeight: '600', color: colors.sea },
  autoRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  autoText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  noGps: { backgroundColor: colors.amberSoft, padding: 12, minHeight: 48, justifyContent: 'center' },
  noGpsText: { color: colors.amberText, fontWeight: '700', fontSize: 15 },
  error: { color: colors.red, fontWeight: '600', fontSize: 15, paddingHorizontal: 14, paddingTop: 6 },
  list: { flex: 1 },
  listBody: { padding: 12 },
  empty: { alignItems: 'center', padding: 22, transform: [{ scaleY: -1 }] },
  emptyText: { fontSize: 16, color: colors.textSoft, fontWeight: '700', textAlign: 'center', marginTop: 10 },
  bubbleRow: { flexDirection: 'row', marginVertical: 4 },
  rowMine: { justifyContent: 'flex-end' },
  rowOther: { justifyContent: 'flex-start', alignItems: 'flex-end' },
  avatar: { marginRight: 6, marginBottom: 2 },
  bubble: { maxWidth: '84%', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 9, ...shadow, elevation: 2 },
  bubbleMine: { backgroundColor: colors.orangeSoft, borderBottomRightRadius: 4 },
  bubbleOther: { backgroundColor: colors.card, borderBottomLeftRadius: 4 },
  meta: { fontSize: 13, color: colors.textSoft, fontWeight: '700', marginBottom: 3 },
  name: { color: colors.text, fontWeight: '700' },
  body: { fontSize: 16, color: colors.text, lineHeight: 21 },
  voice: { flexDirection: 'row', alignItems: 'center', minHeight: 52, minWidth: 200 },
  playBtn: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  playBtnOn: { backgroundColor: colors.green },
  playIcon: { color: colors.white, fontSize: 18, fontWeight: '700' },
  voiceText: { fontSize: 15, fontWeight: '600', color: colors.text },
  voiceDur: { fontSize: 14, fontWeight: '700', color: colors.textSoft },
  composer: { flexDirection: 'row', alignItems: 'flex-end', padding: 8, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.borderSoft },
  input: { flex: 1, minHeight: 52, maxHeight: 120, borderWidth: 2, borderColor: colors.navySoft, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text, backgroundColor: colors.card },
  sendBtn: { minHeight: 52, minWidth: 92, marginLeft: 8, borderRadius: 16, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  sendText: { fontSize: 16, fontWeight: '700', color: colors.navy },
  walkie: { flexDirection: 'row', alignItems: 'center', padding: 12, overflow: 'hidden' },
  walkieCol: { flex: 1, flexDirection: 'column', justifyContent: 'center', paddingVertical: 8 },
  walkieSideCol: { flex: 0, minHeight: 0, paddingRight: 0, alignItems: 'center', marginBottom: 8 },
  split: { flex: 1, flexDirection: 'row' },
  mainCol: { flex: 1 },
  sideCol: { borderLeftWidth: 1, borderLeftColor: colors.borderSoft, backgroundColor: colors.card },
  pttSmall: { width: 108, height: 108, borderRadius: 54, borderWidth: 4 },
  walkieSide: { flex: 1, paddingRight: 10, minHeight: 72, justifyContent: 'center' },
  walkieHint: { color: colors.white, fontSize: 15, fontWeight: '600', lineHeight: 19 },
  recLabel: { color: '#FF6B6B', fontSize: 15, fontWeight: '700' },
  recTime: { color: colors.white, fontSize: 19, fontWeight: '700', fontVariant: ['tabular-nums'] },
  meter: { flexDirection: 'row', alignItems: 'flex-end', height: 42, gap: 3, marginTop: 4 },
  bar: { width: 5, borderRadius: 3, backgroundColor: colors.orange },
  ptt: { width: 128, height: 128, borderRadius: 64, backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', borderWidth: 5, borderColor: colors.white, ...shadow, elevation: 8 },
  pttOn: { backgroundColor: colors.red, transform: [{ scale: 1.08 }] },
  pttIcon: { fontSize: 26 },
  pttText: { fontSize: 14, fontWeight: '700', color: colors.navy, textAlign: 'center', paddingHorizontal: 8 },
});
