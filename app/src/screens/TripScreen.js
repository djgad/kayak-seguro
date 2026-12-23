// Pantalla "en el mar": mapa en vivo, cuenta regresiva a la hora estimada de arribo, posición UTM y acciones.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Share, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { useKeepAwake } from 'expo-keep-awake';
import KayakMap from '../components/MapView';
import KayakerSheet from '../components/KayakerSheet';
import { Badge, BigButton, ButtonRow, Card } from '../components/ui';
import { ConnectionBadge } from '../components/Alerts';
import SosButton from '../components/SosButton';
import WeatherCard from '../components/WeatherCard';
import { colors, gradients, shadow, sizes } from '../theme';
import Gradient from '../components/Gradient';
import { useTutorialTarget } from '../components/Tutorial';
import { api, supabaseUrl } from '../data';
import { formatUTM } from '../lib/utm';
import { SENSITIVITY_LABELS } from '../capsizeLogic';
import { catchMapData } from '../catchMarkers';
import { buildTrackingMessage } from '../spotsLogic';
import {
  buildWhatsAppMessage,
  countdownTarget,
  countdownTone,
  emergencyReasonText,
  formatClock,
  formatClockDay,
  formatCountdown,
  formatLatLon,
  formatPhone,
  statusInfo,
  whatsappUrl,
} from '../logic';

const TONE = {
  normal: { bg: colors.navy, fg: colors.white, label: null },
  alarm: { bg: colors.orange, fg: colors.navy, label: '¡Confirma que estás bien!' },
  overdue: { bg: colors.red, fg: colors.white, label: null },
  returning: { bg: colors.green, fg: colors.white, label: null },
  arrivalCheck: { bg: colors.orange, fg: colors.navy, label: '¿Ya llegaste? Marca tu llegada' },
};

export default function TripScreen({
  trip,
  user,
  contacts,
  myPos,
  track,
  kayakers,
  connected,
  queued,
  trackingNote,
  now,
  mapFocus,
  busy,
  onConfirm,
  onConfirmNewEta,
  onArrive,
  onBack,
  // v2
  catches,
  offlineRanges,
  sosPending,
  onSos,
  onShowSosPending,
  onSafe,
  onCall137,
  onShowEmergency,
  capsize,
  onCapsizeChange,
  onAddCatch,
  onOfflineMaps,
  // v4
  onlineText,
  onReturnHome,
  onExtend,
  onMenu,
  emergencyHidden,
  nearbyHidden,
  onShowNearby,
  onDropNearby,
  alarmPlaying,
  onStopAlarm,
  waPanel,
  // v0.6
  spots,
  onLongPress,
  onSpotTap,
}) {
  useKeepAwake();
  const win = useWindowDimensions();
  const landscape = win.width > win.height;
  const mapRef = useRef(null);
  const [follow, setFollow] = useState(true);
  const [showWa, setShowWa] = useState(false);
  const [weather, setWeather] = useState(trip.weatherAtDeparture || null);
  const [weatherFresh, setWeatherFresh] = useState(false);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState(null);
  const [showWeather, setShowWeather] = useState(false);
  // v0.5: elementos marcados para el tutorial (los del ScrollView se desplazan a la vista antes de resaltarlos)
  const scrollRef = useRef(null);
  const ys = useRef({});
  const scrollTo = (k) => () => scrollRef.current && scrollRef.current.scrollTo({ y: Math.max(0, (ys.current[k] || 0) - 60), animated: false });
  const layoutY = (k) => (e) => {
    ys.current[k] = e.nativeEvent.layout.y;
  };
  const tMap = useTutorialTarget('trip.map');
  const tSos = useTutorialTarget('trip.sos');
  const tCount = useTutorialTarget('trip.countdown', { onShow: scrollTo('countdown') });
  const tConfirm = useTutorialTarget('trip.confirm', { onShow: scrollTo('confirm') });
  const tHome = useTutorialTarget('trip.returnHome', { onShow: scrollTo('home') });
  const tCatch = useTutorialTarget('trip.catch', { onShow: scrollTo('catch') });
  const tShare = useTutorialTarget('trip.shareTrack', { onShow: scrollTo('share') });
  const [showTrack, setShowTrack] = useState(false);

  useEffect(() => {
    if (mapFocus && mapRef.current) {
      setFollow(false);
      // pequeño retardo por si el WebView recién se está montando
      const t = setTimeout(() => mapRef.current && mapRef.current.focus(mapFocus.lat, mapFocus.lon, mapFocus.label), 800);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [mapFocus]);

  const me = useMemo(() => (myPos ? { lat: myPos.lat, lon: myPos.lon, accuracy: myPos.accuracy, heading: myPos.heading, speed: myPos.speed } : null), [myPos]);
  const lastPos = myPos || (trip.lastPosition && typeof trip.lastPosition.lat === 'number' ? trip.lastPosition : null);
  const utm = lastPos ? formatUTM(lastPos.lat, lastPos.lon) : null;

  const toneKey = countdownTone(trip, now);
  const tone = TONE[toneKey] || TONE.normal;
  const target = countdownTarget(trip);
  const cd = formatCountdown(target.at.getTime() - now.getTime());
  const st = statusInfo(trip.status);
  const emergency = trip.status === 'emergency';
  const returning = trip.status === 'returning';
  let toneLabel = tone.label || target.label;
  if (toneKey === 'overdue') toneLabel = emergency ? 'Emergencia activada' : target.kind === 'return' ? 'Pasó tu plazo para marcar llegada' : 'Pasó tu hora estimada de arribo';
  const catchMap = useMemo(() => catchMapData(catches), [catches]);

  const refreshWeather = async () => {
    setShowWeather(true);
    if (!lastPos) {
      setWeatherError('Esperando posición GPS.');
      return;
    }
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const until = returning && trip.returnDeadline ? trip.returnDeadline : trip.eta;
      const w = await api.weather(lastPos.lat, lastPos.lon, until);
      setWeather(w && w.current ? w : null);
      setWeatherFresh(true);
    } catch (e) {
      setWeatherError(e.status === 502 ? 'El servicio de pronóstico no respondió.' : e.message);
    } finally {
      setWeatherLoading(false);
    }
  };

  const messageText = () =>
    buildWhatsAppMessage({
      name: (user && user.name) || trip.userName,
      utm,
      lat: lastPos ? lastPos.lat : undefined,
      lon: lastPos ? lastPos.lon : undefined,
      positionTime: lastPos ? lastPos.t : undefined,
      departedAt: trip.departedAt,
      eta: trip.eta,
      reportUrl: trip.reportUrl,
    });

  const openWhatsApp = async (contact) => {
    setShowWa(false);
    const url = whatsappUrl(contact.phone, messageText());
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('WhatsApp', 'No se pudo abrir WhatsApp. ¿Está instalado en este teléfono?');
    }
  };

  const onWhatsApp = () => {
    if (!contacts || !contacts.length) {
      Alert.alert('Sin contactos', 'Agrega contactos de emergencia desde el panel principal.');
      return;
    }
    if (contacts.length === 1) openWhatsApp(contacts[0]);
    else setShowWa((v) => !v);
  };

  const sharePosition = () => {
    Share.share({ message: messageText() }).catch(() => {});
  };

  // v0.6: link de seguimiento para la familia (la app nunca envía sola: se abre WhatsApp/Compartir y tú presionas Enviar)
  const trackingText = buildTrackingMessage(trip);
  const noTrackingLink = () =>
    Alert.alert('Compartir seguimiento', 'Este zarpe todavía no tiene link de seguimiento. Revisa tu señal y vuelve a intentarlo en un momento.');
  const shareTracking = () => {
    if (!trackingText) return noTrackingLink();
    Share.share({ message: trackingText, title: 'Seguimiento Kayak Seguro' }).catch(() => {});
    return undefined;
  };
  const trackingWhatsApp = (c) => {
    if (!trackingText) return noTrackingLink();
    Linking.openURL(whatsappUrl(c.phone, trackingText)).catch(() => Alert.alert('WhatsApp', 'No se pudo abrir WhatsApp. ¿Está instalado en este teléfono?'));
    return undefined;
  };

  // v1.3.1: ficha del bote de otro kayakista (se busca por id en cada render para que se actualice sola)
  const [kayakerId, setKayakerId] = useState(null);
  const selectedKayaker = kayakerId ? (kayakers || []).find((k) => String(k.userId) === kayakerId) || { userId: kayakerId } : null;

  const center = () => {
    setFollow(true);
    if (me && mapRef.current) mapRef.current.center(me.lat, me.lon, 15);
  };

  // v0.6: con una emergencia en pantalla el mapa se achica para que los botones de emergencia se vean sin hacer scroll
  // v0.8: en horizontal el mapa va a la izquierda (~60 % del ancho) y los controles a la derecha
  const mapHeight = Math.round(win.height * (emergency ? 0.24 : 0.36));
  const mapStyle = landscape ? { width: Math.round(win.width * 0.6) } : { height: mapHeight };

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Ir al panel">
          <Text style={styles.backText}>‹ Panel</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        <ConnectionBadge connected={connected} queued={queued} />
        {onMenu ? (
          <Pressable onPress={onMenu} hitSlop={10} style={styles.menuBtn} accessibilityRole="button" accessibilityLabel="Abrir menú">
            <Text style={styles.menuText}>☰</Text>
          </Pressable>
        ) : null}
      </View>
      {emergency && emergencyHidden ? (
        <Pressable onPress={onShowEmergency} style={styles.redBar} accessibilityRole="button" accessibilityLabel="Emergencia activa. Abrir el aviso">
          <Text style={styles.redBarText}>🆘 Emergencia activa — toca para abrir el aviso{alarmPlaying ? ' (alarma sonando)' : ''}</Text>
        </Pressable>
      ) : null}
      {sosPending ? (
        <Pressable onPress={onShowSosPending} style={styles.redBar} accessibilityRole="button">
          <Text style={styles.redBarText}>🆘 SOS sin enviar (sin señal): reintentando cada 10 s — toca para abrir</Text>
        </Pressable>
      ) : null}
      {nearbyHidden ? (
        <View style={[styles.redBar, styles.redBarRow]}>
          <Pressable onPress={onShowNearby} style={{ flex: 1 }} accessibilityRole="button">
            <Text style={styles.redBarText}>🚨 {nearbyHidden.userName || 'Un kayakista'} cerca en emergencia — toca para ver</Text>
          </Pressable>
          <Pressable onPress={onDropNearby} hitSlop={10} style={styles.redBarX} accessibilityRole="button" accessibilityLabel="Quitar este aviso">
            <Text style={styles.redBarText}>✕</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={landscape ? styles.mainRow : styles.main}>
        <View style={mapStyle} {...tMap}>
          <KayakMap
            ref={mapRef}
            me={me}
            track={track}
            kayakers={kayakers}
            follow={follow}
            baseUrl={supabaseUrl}
            catches={catchMap.markers}
            catchLegend={catchMap.legend}
            offlineRanges={offlineRanges}
            onUserMoved={() => setFollow(false)}
            spots={spots}
            onSpotTap={onSpotTap}
            onKayakerTap={(id) => setKayakerId(String(id))}
            onLongPress={onLongPress}
          />
          <View style={styles.mapButtons} pointerEvents="box-none">
            <Pressable onPress={center} style={styles.mapBtn} accessibilityRole="button" accessibilityLabel="Centrar en mi posición">
              <Text style={styles.mapBtnText}>◎ Centrar</Text>
            </Pressable>
            <Pressable
              onPress={() => setFollow((f) => !f)}
              style={[styles.mapBtn, follow && styles.mapBtnOn]}
              accessibilityRole="switch"
              accessibilityState={{ checked: follow }}
            >
              <Text style={[styles.mapBtnText, follow && styles.mapBtnTextOn]}>Seguir: {follow ? 'sí' : 'no'}</Text>
            </Pressable>
          </View>
        </View>

        <View style={[styles.side, landscape && styles.sideLandscape]}>
          <ScrollView ref={scrollRef} style={styles.scroll} contentContainerStyle={styles.body}>
            {emergency ? (
              <Card style={styles.emergencyCard}>
                <Text style={styles.emergencyTitle}>{trip.emergencyReason === 'sos' || trip.emergencyReason === 'vuelco' ? 'SOS enviado' : 'Emergencia activada'}</Text>
                <Text style={styles.emergencyText}>{emergencyReasonText(trip.emergencyReason)} Tus contactos y los kayakistas cercanos fueron avisados.</Text>
                {alarmPlaying ? <BigButton big variant="danger" title="🔇 Detener alarma" onPress={onStopAlarm} /> : null}
                <BigButton big variant="success" title="Estoy a salvo (falsa alarma)" subtitle="Elegir nueva hora de arribo" onPress={onSafe} loading={busy} />
                <BigButton variant="outline" title="Llamar a la Armada (137)" onPress={onCall137} />
                {waPanel || null}
                <BigButton variant="outline" title="Ver aviso a pantalla completa" onPress={onShowEmergency} />
              </Card>
            ) : null}

            <View {...tHome} onLayout={layoutY('home')}>
              <BigButton
                big
                variant="success"
                title="🧭 Volver a casa (cámara)"
                subtitle={returning || emergency ? 'Flecha y línea verde hacia tu punto de zarpe' : 'Se activa cuando marcas que vas de regreso'}
                onPress={onReturnHome}
              />
            </View>

            <View {...tCount} onLayout={layoutY('countdown')} style={[styles.countdown, { backgroundColor: tone.bg }]}>
              {toneKey === 'normal' ? <Gradient colors={gradients.hero} radius={sizes.radius} /> : null}
              <Text style={[styles.cdLabel, { color: tone.fg }]}>{toneLabel}</Text>
              <Text style={[styles.cdValue, { color: tone.fg }]}>{cd.text}</Text>
              {target.kind === 'return' ? (
                <Text style={[styles.cdSub, { color: tone.fg }]}>Marca "Llegué a tierra" antes de las {formatClockDay(target.at, now)}</Text>
              ) : (
                <Text style={[styles.cdSub, { color: tone.fg }]}>Hora estimada de arribo: {formatClockDay(trip.eta, now)}</Text>
              )}
            </View>

            <Card>
              <Text style={styles.label}>Mi posición (UTM)</Text>
              <Text style={styles.utm}>{utm || 'Esperando GPS…'}</Text>
              {lastPos ? <Text style={styles.small}>Lat/Lon {formatLatLon(lastPos.lat, lastPos.lon)}</Text> : null}
              <Text style={styles.small}>
                Precisión GPS: {myPos && typeof myPos.accuracy === 'number' ? `± ${Math.round(myPos.accuracy)} m` : '—'} · Puntos de la ruta: {track.length}
              </Text>
              {trackingNote ? <Text style={styles.note}>{trackingNote}</Text> : null}
            </Card>

            <View {...tConfirm} onLayout={layoutY('confirm')}>
            {!emergency && !returning ? (
              <BigButton big variant="success" title="Estoy bien, voy de regreso" onPress={onConfirm} loading={busy} />
            ) : null}
            {!emergency && onExtend ? (
              <>
                <Text style={styles.quickLabel}>Necesito más tiempo: llego en…</Text>
                <ButtonRow>
                  <BigButton variant="secondary" title="30 min" onPress={() => onExtend(30)} disabled={busy} />
                  <BigButton variant="secondary" title="1 hora" onPress={() => onExtend(60)} disabled={busy} />
                  <BigButton variant="secondary" title="2 horas" onPress={() => onExtend(120)} disabled={busy} />
                </ButtonRow>
              </>
            ) : null}
            {!emergency ? (
              <BigButton
                variant="outline"
                title="Otra hora…"
                subtitle={returning ? 'Elegir nueva hora de llegada' : 'Confirmar y elegir nueva hora de arribo'}
                onPress={onConfirmNewEta}
                disabled={busy}
              />
            ) : null}
            <BigButton big variant="primary" title="Llegué a tierra" onPress={onArrive} disabled={busy} />
            </View>

            <View {...tCatch} onLayout={layoutY('catch')}>
              <BigButton big variant="secondary" title="🐟 Registrar captura" subtitle="Bitácora privada · suma puntos y medallas" onPress={onAddCatch} />
            </View>
            {catches && catches.length ? (
              <Card>
                <Text style={styles.label}>Capturas de este zarpe ({catches.length}) · privado</Text>
                {catches.map((c) => (
                  <Text key={c.id} style={styles.catchLine}>
                    • {formatClock(c.t)} {c.species} {c.sizeCm} cm
                    {typeof c.weightKg === 'number' ? ` · ${String(c.weightKg).replace('.', ',')} kg` : ''}
                    {c.released ? ' · devuelto' : ''}
                    {c.pending ? ' · pendiente de envío' : ''}
                  </Text>
                ))}
                <Text style={styles.small}>Sólo tú las ves en tu mapa. No van en el informe de emergencia.</Text>
              </Card>
            ) : null}

            <BigButton variant="whatsapp" title="Avisar por WhatsApp" subtitle="Respaldo manual con tu posición" onPress={onWhatsApp} />
            {showWa ? (
              <Card>
                <Text style={styles.label}>¿A quién avisar?</Text>
                {contacts.map((c, i) => (
                  <BigButton key={`${c.phone}-${i}`} variant="outline" title={c.name} subtitle={formatPhone(c.phone)} onPress={() => openWhatsApp(c)} />
                ))}
              </Card>
            ) : null}
            <BigButton variant="outline" title="Compartir posición" onPress={sharePosition} />

            <View {...tShare} onLayout={layoutY('share')}>
              <BigButton
                variant="secondary"
                title="📡 Compartir seguimiento"
                subtitle="Link para que tu familia vea tu posición y ruta"
                onPress={() => setShowTrack((v) => !v)}
              />
            </View>
            {showTrack ? (
              <Card>
                <Text style={styles.label}>Link de seguimiento</Text>
                <Text style={styles.trackMsg}>{trackingText || 'Aún no hay link para este zarpe (se crea al marcar el zarpe con señal).'}</Text>
                <Text style={styles.small}>
                  Es una página de texto con tu última posición, la hora estimada de arribo y un link a OpenStreetMap; se actualiza al recargarla. Tú eliges a quién
                  enviarlo y presionas Enviar.
                </Text>
                <BigButton title="Compartir…" subtitle="WhatsApp u otra app" variant="outline" onPress={shareTracking} />
                {(contacts || []).map((c, i) => (
                  <BigButton key={`${c.phone}-${i}`} variant="whatsapp" title={`WhatsApp a ${c.name}`} subtitle={formatPhone(c.phone)} onPress={() => trackingWhatsApp(c)} />
                ))}
              </Card>
            ) : null}

            <View style={styles.row}>
              <BigButton variant="outline" title="Ver pronóstico" onPress={refreshWeather} loading={weatherLoading} style={styles.half} />
              <BigButton variant="outline" title="Mapas sin conexión" onPress={onOfflineMaps} style={styles.half} />
            </View>
            {showWeather || weatherLoading ? (
              <WeatherCard
                weather={weather}
                loading={weatherLoading}
                error={weatherError}
                title={weatherFresh ? 'Pronóstico actualizado' : 'Pronóstico al zarpar'}
              />
            ) : null}

            <Card>
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Detección de vuelco</Text>
                  <Text style={styles.small}>Golpe fuerte o teléfono dado vuelta → "¿Estás bien?" por 60 s; sin respuesta se envía SOS.</Text>
                </View>
                <Switch
                  value={!!(capsize && capsize.enabled)}
                  onValueChange={(v) => onCapsizeChange && onCapsizeChange({ enabled: v })}
                  trackColor={{ true: colors.green, false: colors.border }}
                  thumbColor={colors.white}
                  style={styles.switch}
                />
              </View>
              {capsize && capsize.enabled ? (
                <View style={styles.sensRow}>
                  <Text style={styles.small}>Sensibilidad: </Text>
                  {['baja', 'media', 'alta'].map((k) => (
                    <Pressable
                      key={k}
                      onPress={() => onCapsizeChange && onCapsizeChange({ sensitivity: k })}
                      style={[styles.sens, capsize.sensitivity === k && styles.sensOn]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: capsize.sensitivity === k }}
                    >
                      <Text style={[styles.sensText, capsize.sensitivity === k && styles.sensTextOn]}>{SENSITIVITY_LABELS[k]}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <Text style={styles.note}>
                {capsize && capsize.unavailable
                  ? 'Este teléfono no tiene acelerómetro disponible.'
                  : 'Sólo funciona con la app abierta en pantalla (en Expo Go no funciona en segundo plano).'}
              </Text>
            </Card>

            {kayakers.length ? (
              <Text style={styles.small}>Kayakistas cerca: {kayakers.length}</Text>
            ) : (
              <Text style={styles.small}>No hay otros kayakistas con zarpe activo cerca.</Text>
            )}
          </ScrollView>

          <View style={styles.sosBar} {...tSos}>
            <SosButton onActivate={onSos} pendingText={sosPending ? 'SOS en cola: reintentando…' : emergency ? 'Emergencia activa' : null} />
          </View>
        </View>
      </View>
      {selectedKayaker ? (
        <KayakerSheet
          kayaker={selectedKayaker}
          me={me}
          now={now}
          onClose={() => setKayakerId(null)}
          onCenter={(info) => {
            setKayakerId(null);
            setFollow(false);
            if (mapRef.current) mapRef.current.focus(info.lat, info.lon, info.name);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  main: { flex: 1 },
  mainRow: { flex: 1, flexDirection: 'row' },
  side: { flex: 1 },
  sideLandscape: { borderLeftWidth: 1, borderLeftColor: colors.borderSoft },
  scroll: { flex: 1 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.navy,
    paddingHorizontal: 12,
    minHeight: 52,
    gap: 8,
  },
  menuBtn: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' },
  menuText: { color: colors.white, fontSize: 19, fontWeight: '700' },
  quickLabel: { fontSize: 15, fontWeight: '600', color: colors.text, marginTop: 4, marginBottom: 6 },
  backBtn: { minHeight: 48, justifyContent: 'center', paddingRight: 6 },
  backText: { color: colors.orange, fontSize: 17, fontWeight: '700' },
  mapButtons: { position: 'absolute', right: 10, top: 10, alignItems: 'flex-end' },
  mapBtn: {
    minHeight: 52,
    minWidth: 120,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 2,
    borderColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    elevation: 3,
  },
  mapBtnOn: { backgroundColor: colors.navy },
  mapBtnText: { fontSize: 16, fontWeight: '700', color: colors.navy },
  mapBtnTextOn: { color: colors.white },
  body: { padding: sizes.pad, paddingBottom: 48 },
  countdown: { borderRadius: sizes.radius, padding: 14, alignItems: 'center', marginBottom: 6, overflow: 'hidden', ...shadow },
  cdLabel: { fontSize: sizes.font, fontWeight: '600' },
  cdValue: { fontSize: 52, fontWeight: '600', fontVariant: ['tabular-nums'], letterSpacing: 1 },
  cdSub: { fontSize: sizes.font, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '600', color: colors.textSoft, textTransform: 'uppercase', marginBottom: 4 },
  utm: { fontSize: 17, fontWeight: '700', color: colors.text },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 4 },
  note: { fontSize: sizes.fontSmall, color: colors.amberText, fontWeight: '600', marginTop: 8 },
  emergencyCard: { backgroundColor: colors.redSoft, borderColor: colors.red, borderWidth: 3 },
  emergencyTitle: { fontSize: 20, fontWeight: '700', color: colors.red },
  emergencyText: { fontSize: sizes.font, fontWeight: '700', color: colors.redDark, marginVertical: 6, lineHeight: 21 },
  trackMsg: { fontSize: 15, color: colors.text, fontWeight: '600', lineHeight: 20, backgroundColor: colors.bg, borderRadius: 10, padding: 10, marginVertical: 4 },
  catchLine: { fontSize: sizes.font, color: colors.text, fontWeight: '600', marginVertical: 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  half: { flex: 1, marginHorizontal: 3 },
  switchRow: { flexDirection: 'row', alignItems: 'center' },
  switchTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  switch: { transform: [{ scaleX: 1.15 }, { scaleY: 1.15 }], marginLeft: 12 },
  sensRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 8 },
  sens: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.navy,
    justifyContent: 'center',
    marginRight: 6,
    marginTop: 4,
    backgroundColor: colors.white,
  },
  sensOn: { backgroundColor: colors.navy },
  sensText: { fontSize: 16, fontWeight: '600', color: colors.navy },
  sensTextOn: { color: colors.white },
  sosBar: { padding: 10, backgroundColor: colors.navy },
  onlineRow: { backgroundColor: colors.navyDark, paddingHorizontal: 14, paddingVertical: 4 },
  onlineText: { color: colors.white, fontSize: 15, fontWeight: '600' },
  redBar: { backgroundColor: colors.red, paddingHorizontal: 14, paddingVertical: 10, minHeight: 48, justifyContent: 'center' },
  redBarRow: { flexDirection: 'row', alignItems: 'center' },
  redBarX: { minWidth: 44, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  redBarText: { color: colors.white, fontSize: 15, fontWeight: '700' },
});
