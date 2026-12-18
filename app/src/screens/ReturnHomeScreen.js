// "Volver a casa (cámara)": realidad aumentada con la cámara del teléfono. Sobre la imagen en vivo se dibuja
// una franja VERDE en perspectiva desde tus pies hasta el punto de zarpe (ruta directa). Si el punto queda
// fuera de la vista, una flecha verde indica hacia dónde girar.
// Rumbo de la cámara: en Android se calcula con DeviceMotion (vector de rotación, estable con el teléfono
// en vertical) + declinación de la brújula; si no hay, se usa la brújula de expo-location (trueHeading/magHeading).
// La matemática está en src/arLogic.js (con pruebas).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Dimensions, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { DeviceMotion } from 'expo-sensors';
import { useKeepAwake } from 'expo-keep-awake';
import { BigButton, Card } from '../components/ui';
import { colors } from '../theme';
import { getLastKnownPoint } from '../location';
import {
  AR_HFOV_DEG,
  CAMERA_ASPECT,
  cameraPoseFromRotation,
  computeArGuide,
  declinationFrom,
  departurePoint,
  elevationFromGravity,
  needsCalibration,
  norm360,
  pathSegments,
  pickHeading,
  smoothAngle,
} from '../arLogic';

const MOTION_MS = 100;

function useSensors(active) {
  const [compass, setCompass] = useState(null); // { deg, isTrue, accuracy, declination }
  const [pose, setPose] = useState(null); // { heading, elevation, source }
  const compassRef = useRef(null);
  const smooth = useRef({ heading: null, elevation: null });

  useEffect(() => {
    if (!active) return undefined;
    let headSub = null;
    let motionSub = null;
    let alive = true;
    Location.watchHeadingAsync((h) => {
      const pick = pickHeading(h);
      const c = pick ? { deg: pick.deg, isTrue: pick.isTrue, accuracy: h.accuracy, declination: declinationFrom(h) } : null;
      compassRef.current = c;
      setCompass(c);
    })
      .then((sub) => {
        if (alive) headSub = sub;
        else sub.remove();
      })
      .catch(() => {});

    DeviceMotion.isAvailableAsync()
      .then((ok) => {
        if (!ok || !alive) return;
        DeviceMotion.setUpdateInterval(MOTION_MS);
        motionSub = DeviceMotion.addListener((m) => {
          const c = compassRef.current;
          const rot = m && m.rotation;
          const p = Platform.OS === 'android' && rot ? cameraPoseFromRotation(rot.alpha, rot.beta, rot.gamma) : null;
          let heading = null;
          let source = null;
          if (p && typeof p.azimuthDeg === 'number') {
            heading = norm360(p.azimuthDeg + (c ? c.declination : 0));
            source = 'camara';
          } else if (c) {
            heading = c.deg;
            source = 'brujula';
          }
          let elevation = p ? p.elevationDeg : elevationFromGravity(m && m.accelerationIncludingGravity);
          if (typeof elevation !== 'number') elevation = 0;
          const s = smooth.current;
          s.heading = typeof heading === 'number' ? smoothAngle(s.heading, heading, 0.3) : s.heading;
          s.elevation = typeof s.elevation === 'number' ? s.elevation + 0.3 * (elevation - s.elevation) : elevation;
          setPose({ heading: s.heading, elevation: s.elevation, source });
        });
      })
      .catch(() => {});

    return () => {
      alive = false;
      if (headSub) headSub.remove();
      if (motionSub) motionSub.remove();
    };
  }, [active]);

  // Sin DeviceMotion: sólo la brújula
  const heading = pose && typeof pose.heading === 'number' ? pose.heading : compass ? compass.deg : null;
  return { compass, heading, elevation: pose ? pose.elevation : 0, source: pose ? pose.source : compass ? 'brujula' : null };
}

function GreenPath({ x0, y0, x1, y1 }) {
  const segs = useMemo(() => pathSegments(x0, y0, x1, y1, 16, 70, 10), [x0, y0, x1, y1]);
  return (
    <>
      {segs.map((s, i) => (
        <View
          key={i}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: s.cx - s.thickness / 2,
            top: s.cy - (s.length + 2) / 2,
            width: s.thickness,
            height: s.length + 2,
            backgroundColor: '#22E36B',
            opacity: s.opacity,
            borderRadius: s.thickness / 2,
            transform: [{ rotate: `${s.angleDeg}deg` }],
          }}
        />
      ))}
    </>
  );
}

export default function ReturnHomeScreen({ trip, track, myPos, onBack }) {
  useKeepAwake();
  const [perm, requestPerm] = useCameraPermissions();
  const [camError, setCamError] = useState(null);
  const [pos, setPos] = useState(myPos || null);
  const granted = !!(perm && perm.granted);
  const sensors = useSensors(true);

  useEffect(() => {
    if (myPos) setPos(myPos);
  }, [myPos]);
  useEffect(() => {
    if (!pos) getLastKnownPoint().then((p) => p && setPos((cur) => cur || p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const target = useMemo(() => departurePoint(trip, track), [trip, track]);

  // Caja de cámara 3:4 sin recorte (así el campo de visión calza con AR_HFOV_DEG)
  const win = Dimensions.get('window');
  const maxH = Math.max(260, win.height - 300);
  let boxW = win.width;
  let boxH = Math.round(boxW * CAMERA_ASPECT);
  if (boxH > maxH) {
    boxH = Math.round(maxH);
    boxW = Math.round(boxH / CAMERA_ASPECT);
  }

  const guide = computeArGuide({
    me: pos,
    target,
    headingDeg: sensors.heading,
    elevationDeg: sensors.elevation,
    width: boxW,
    height: boxH,
    hFovDeg: AR_HFOV_DEG,
    speedMps: pos && typeof pos.speed === 'number' ? pos.speed : null,
  });
  const lowAccuracy = sensors.compass && needsCalibration(sensors.compass.accuracy);

  let overlay = null;
  if (guide && guide.hasHeading && !guide.arrived) {
    if (guide.inView) {
      const showPath = guide.y < boxH - 10;
      overlay = (
        <>
          {guide.horizonY > 0 && guide.horizonY < boxH ? <View pointerEvents="none" style={[styles.horizon, { top: guide.horizonY }]} /> : null}
          {showPath ? <GreenPath x0={boxW / 2} y0={boxH + 10} x1={guide.x} y1={Math.max(guide.y, -boxH)} /> : null}
          {guide.y > -20 && guide.y < boxH ? (
            <View pointerEvents="none" style={[styles.target, { left: guide.x - 60, top: guide.y - 64 }]}>
              <Text style={styles.targetText}>🏁 Zarpe</Text>
              <Text style={styles.targetSub}>{guide.distanceText}</Text>
              <View style={styles.targetDot} />
            </View>
          ) : null}
        </>
      );
    } else {
      const left = guide.side === 'left';
      overlay = (
        <View pointerEvents="none" style={[styles.turn, left ? { left: 6 } : { right: 6 }, { top: boxH / 2 - 90 }]}>
          <Text style={styles.turnArrow}>{left ? '◀' : '▶'}</Text>
          <Text style={styles.turnText}>{left ? 'Gira a la izquierda' : 'Gira a la derecha'}</Text>
          <Text style={styles.turnSub}>{Math.round(Math.abs(guide.relDeg))}°</Text>
        </View>
      );
    }
  }

  let aimHint = null;
  if (guide && guide.hasHeading && guide.inView && !guide.arrived) {
    if (guide.aim === 'up') aimHint = 'Baja un poco el teléfono: apunta la cámara al horizonte.';
    else if (guide.aim === 'down') aimHint = 'Levanta el teléfono: apunta la cámara al horizonte.';
  }

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Volver al zarpe">
          <Text style={styles.backText}>‹ Volver</Text>
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          Vuelta a casa
        </Text>
      </View>

      <View style={styles.info}>
        {!target ? (
          <Text style={styles.infoBig}>Sin punto de zarpe guardado</Text>
        ) : !guide ? (
          <Text style={styles.infoBig}>Esperando GPS…</Text>
        ) : guide.arrived ? (
          <Text style={[styles.infoBig, { color: '#22E36B' }]}>¡Llegaste al punto de zarpe!</Text>
        ) : (
          <>
            <Text style={styles.infoBig}>
              {guide.distanceText} · {Math.round(guide.bearingDeg)}° {guide.cardinal}
            </Text>
            <Text style={styles.infoSub}>
              Tiempo estimado {guide.etaText}
              {guide.etaAssumed ? ' (a 5 km/h)' : ''}
            </Text>
          </>
        )}
      </View>

      <View style={[styles.camBox, { width: boxW, height: boxH }]}>
        {!perm ? (
          <ActivityIndicator size="large" color={colors.white} style={{ marginTop: 40 }} />
        ) : !granted ? (
          <View style={styles.permBox}>
            <Text style={styles.permTitle}>Permiso de cámara</Text>
            <Text style={styles.permText}>
              Kayak Seguro usa la cámara para mostrarte en pantalla, en tiempo real, una línea verde con el camino de vuelta a tu punto de zarpe. Las
              imágenes no se graban ni se envían.
            </Text>
            {perm.canAskAgain ? (
              <BigButton big variant="success" title="Permitir cámara" onPress={requestPerm} />
            ) : (
              <BigButton big variant="success" title="Abrir ajustes" subtitle="Activa el permiso de cámara" onPress={() => Linking.openSettings().catch(() => {})} />
            )}
          </View>
        ) : (
          <>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              ratio="4:3"
              animateShutter={false}
              onMountError={(e) => setCamError((e && e.message) || 'No se pudo abrir la cámara.')}
            />
            {overlay}
            {camError ? <Text style={styles.camError}>{camError}</Text> : null}
          </>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.bottom}>
        {aimHint ? <Text style={styles.hint}>{aimHint}</Text> : null}
        {lowAccuracy ? <Text style={styles.calib}>🧭 Mueve el teléfono en forma de 8 para calibrar la brújula.</Text> : null}
        {!sensors.heading && sensors.heading !== 0 ? <Text style={styles.hint}>Esperando la brújula del teléfono…</Text> : null}
        <Text style={styles.warn}>⚠️ Ruta directa por el agua: revisa rocas y rompientes.</Text>
        <Card style={styles.card}>
          <Text style={styles.cardText}>
            Sostén el teléfono vertical frente a ti, apuntando al horizonte. La línea verde va en línea recta a tu punto de zarpe; la flecha te dice
            hacia dónde girar. Lejos de objetos metálicos la brújula es más precisa.
          </Text>
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  top: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.navy, paddingHorizontal: 12, minHeight: 60 },
  backBtn: { minHeight: 48, justifyContent: 'center', paddingRight: 12 },
  backText: { color: colors.orange, fontSize: 20, fontWeight: '900' },
  title: { flex: 1, color: colors.white, fontSize: 22, fontWeight: '900' },
  info: { backgroundColor: colors.navyDark, paddingHorizontal: 14, paddingVertical: 8, minHeight: 72, justifyContent: 'center' },
  infoBig: { color: colors.white, fontSize: 26, fontWeight: '900' },
  infoSub: { color: colors.white, fontSize: 17, fontWeight: '700', marginTop: 2 },
  camBox: { alignSelf: 'center', overflow: 'hidden', backgroundColor: '#111' },
  horizon: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: 'rgba(255,255,255,0.6)' },
  target: { position: 'absolute', width: 120, alignItems: 'center' },
  targetText: {
    backgroundColor: '#157A3A',
    color: colors.white,
    fontSize: 18,
    fontWeight: '900',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
  },
  targetSub: { color: colors.white, fontSize: 15, fontWeight: '900', textShadowColor: '#000', textShadowRadius: 4 },
  targetDot: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#22E36B', borderWidth: 3, borderColor: colors.white, marginTop: 2 },
  turn: { position: 'absolute', width: 150, alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 16, paddingVertical: 8 },
  turnArrow: { fontSize: 92, color: '#22E36B', fontWeight: '900', lineHeight: 100 },
  turnText: { color: colors.white, fontSize: 18, fontWeight: '900', textAlign: 'center' },
  turnSub: { color: '#22E36B', fontSize: 18, fontWeight: '900' },
  permBox: { flex: 1, padding: 18, justifyContent: 'center' },
  permTitle: { color: colors.white, fontSize: 24, fontWeight: '900', marginBottom: 8 },
  permText: { color: colors.white, fontSize: 18, fontWeight: '600', lineHeight: 25, marginBottom: 12 },
  camError: { position: 'absolute', bottom: 10, left: 10, right: 10, color: colors.white, backgroundColor: colors.red, padding: 8, fontWeight: '800' },
  bottom: { padding: 12, paddingBottom: 30 },
  hint: { color: colors.white, fontSize: 17, fontWeight: '800', marginBottom: 6 },
  calib: { color: colors.amber, fontSize: 18, fontWeight: '900', marginBottom: 6 },
  warn: { color: colors.amber, fontSize: 18, fontWeight: '900', marginBottom: 6 },
  card: { backgroundColor: colors.navySoft, borderColor: colors.navySoft },
  cardText: { color: colors.white, fontSize: 16, fontWeight: '600', lineHeight: 22 },
});
