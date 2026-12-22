// "Volver a casa (cámara)": navegación con realidad aumentada hacia el punto de zarpe (o un `target` opcional,
// p. ej. un punto de pesca favorito { lat, lon, name }).
// - Siempre visible: flecha grande que apunta hacia el objetivo (rumbo al objetivo − rumbo del teléfono),
//   instrucción "gira a la izquierda/derecha" / "en línea ✓" y panel de navegación (distancia, nudos, rumbos, ETA, GPS).
// - Sobre la cámara: franja verde hasta el objetivo cuando queda dentro de la imagen; si no, chevrón en el borde.
// - Sin cámara (permiso negado o error) la flecha y el panel siguen funcionando sobre fondo oscuro.
// Rumbo del teléfono (de mejor a peor): DeviceMotion (vector de rotación, Android) → magnetómetro + acelerómetro
// (Android, sirve con el teléfono vertical) → brújula de expo-location → rumbo sobre el fondo del GPS (si te mueves).
// La matemática está en src/arLogic.js y src/navLogic.js (con pruebas).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { Accelerometer, DeviceMotion, Magnetometer } from 'expo-sensors';
import { useKeepAwake } from 'expo-keep-awake';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';
import { EdgeChevron, NavArrow, NAV_GREEN } from '../components/NavArrow';
import { colors } from '../theme';
import KayakMap from '../components/MapView';
import { supabaseUrl } from '../data';
import { getLastKnownPoint } from '../location';
import { locationToPoint } from '../logic';
import {
  arTargetFrom,
  arTitle,
  arViewForLayout,
  cameraPoseFromRotation,
  compassToCamera,
  computeArGuide,
  declinationFrom,
  departurePoint,
  needsCalibration,
  norm360,
  pickHeading,
  screenRotationFromGravity,
} from '../arLogic';
import { ensureLocationDisclosure } from '../locationDisclosure';
import {
  ALIGNED_DEG,
  cameraHeadingFromAccelMag,
  cardinal8,
  chooseHeading,
  etaAtSpeed,
  fitRect,
  formatAccuracy,
  formatDist,
  formatDuration,
  formatKnots,
  magneticInterference,
  msToKmh,
  pathPolygon,
  relativeAngle,
  smoothHeading,
  turnInstruction,
  updateMotion,
} from '../navLogic';

const SENSOR_MS = 100;
const FRESH_MS = 1500; // una lectura de sensor más vieja que esto ya no se usa
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function pointTime(p) {
  if (!p) return 0;
  const t = typeof p.t === 'string' ? Date.parse(p.t) : p.t;
  return isNum(t) ? t : 0;
}

// Rumbo y elevación de la cámara con todas las fuentes disponibles; refresca la pantalla cada 100 ms.
// v0.9 — landscape: el rumbo de la cámara (eje −Z) de los sensores no cambia al girar el teléfono; sólo la brújula
// del sistema (rumbo del borde superior) se corrige ±90° según hacia qué lado se giró (lo dice la gravedad).
function useHeading(active, landscape) {
  const refs = useRef({ compass: null, motion: null, magacc: null, accel: null });
  const landRef = useRef(!!landscape);
  landRef.current = !!landscape;
  const smooth = useRef({ heading: null, elevation: null });
  const [state, setState] = useState({ heading: null, elevation: 0, source: null, accuracy: null, fieldUT: null });

  useEffect(() => {
    if (!active) return undefined;
    const r = refs.current;
    const subs = [];
    let alive = true;
    const keep = (s) => {
      if (!s) return;
      if (alive) subs.push(s);
      else s.remove();
    };

    // 1) Brújula de expo-location: sin permiso de ubicación en primer plano no emite nada (y no avisa), así que se
    //    espera a que usePosition consiga el permiso (reintenta cada 2 s durante 1 min).
    (async () => {
      try {
        let granted = false;
        for (let i = 0; i < 30 && alive && !granted; i++) {
          granted = (await Location.getForegroundPermissionsAsync()).granted;
          if (!granted) await new Promise((res) => setTimeout(res, 2000));
        }
        if (!granted || !alive) return;
        const sub = await Location.watchHeadingAsync((h) => {
          const pick = pickHeading(h);
          r.compass = pick ? { deg: pick.deg, accuracy: h.accuracy, declination: declinationFrom(h), t: Date.now() } : r.compass;
        });
        keep(sub);
      } catch {}
    })();

    if (Platform.OS === 'android') {
      // 2) DeviceMotion: vector de rotación (exige giroscopio; muchos teléfonos económicos no lo tienen).
      DeviceMotion.isAvailableAsync()
        .then((ok) => {
          if (!ok || !alive) return;
          DeviceMotion.setUpdateInterval(SENSOR_MS);
          keep(
            DeviceMotion.addListener((m) => {
              const rot = m && m.rotation;
              const p = rot ? cameraPoseFromRotation(rot.alpha, rot.beta, rot.gamma) : null;
              if (p && isNum(p.azimuthDeg)) r.motion = { deg: p.azimuthDeg, elevation: p.elevationDeg, t: Date.now() };
            }),
          );
        })
        .catch(() => {});

      // 3) Magnetómetro + acelerómetro (sin giroscopio): rumbo de la cámara con el teléfono en cualquier postura.
      Promise.all([Magnetometer.isAvailableAsync(), Accelerometer.isAvailableAsync()])
        .then(([okM, okA]) => {
          if (!okM || !okA || !alive) return;
          Accelerometer.setUpdateInterval(SENSOR_MS);
          Magnetometer.setUpdateInterval(SENSOR_MS);
          keep(
            Accelerometer.addListener((a) => {
              const prev = r.accel;
              // paso bajo para quitar el balanceo del kayak
              r.accel = prev ? { x: prev.x + 0.3 * (a.x - prev.x), y: prev.y + 0.3 * (a.y - prev.y), z: prev.z + 0.3 * (a.z - prev.z) } : a;
              r.accelT = { t: Date.now() };
            }),
          );
          keep(
            Magnetometer.addListener((mag) => {
              const o = cameraHeadingFromAccelMag(r.accel, mag);
              if (o) r.magacc = { deg: o.headingDeg, elevation: o.elevationDeg, field: o.fieldUT, t: Date.now() };
            }),
          );
        })
        .catch(() => {});
    }

    const tick = setInterval(() => {
      const now = Date.now();
      const fresh = (x) => x && now - x.t < FRESH_MS;
      const c = fresh(r.compass) ? r.compass : null;
      const decl = r.compass ? r.compass.declination || 0 : 0;
      let deg = null;
      let elevation = null;
      let source = null;
      if (fresh(r.motion)) {
        deg = norm360(r.motion.deg + decl);
        elevation = r.motion.elevation;
        source = 'sensores';
      } else if (fresh(r.magacc) && isNum(r.magacc.deg)) {
        deg = norm360(r.magacc.deg + decl);
        elevation = r.magacc.elevation;
        source = 'magnetómetro';
      } else if (c) {
        // En horizontal sólo sirve si se sabe hacia qué lado está girado (acelerómetro); si no, se usa el GPS.
        deg = landRef.current ? compassToCamera(c.deg, fresh(r.accelT) ? screenRotationFromGravity(r.accel) : null) : c.deg;
        source = isNum(deg) ? 'brújula' : null;
      }
      if (!isNum(elevation) && fresh(r.magacc)) elevation = r.magacc.elevation;
      const s = smooth.current;
      s.heading = isNum(deg) ? smoothHeading(s.heading, deg, 0.3) : null;
      s.elevation = isNum(elevation) ? (isNum(s.elevation) ? s.elevation + 0.3 * (elevation - s.elevation) : elevation) : 0;
      const next = {
        heading: s.heading,
        elevation: s.elevation,
        source,
        accuracy: c ? c.accuracy : null,
        fieldUT: fresh(r.magacc) ? r.magacc.field : null,
      };
      setState((prev) =>
        prev.source === next.source &&
        prev.accuracy === next.accuracy &&
        Math.abs((prev.elevation || 0) - next.elevation) < 0.5 &&
        (prev.heading === next.heading || (isNum(prev.heading) && isNum(next.heading) && Math.abs(((next.heading - prev.heading + 540) % 360) - 180) < 0.4)) &&
        Math.abs((prev.fieldUT || 0) - (next.fieldUT || 0)) < 2
          ? prev
          : next,
      );
    }, SENSOR_MS);

    return () => {
      alive = false;
      clearInterval(tick);
      subs.forEach((s) => {
        try {
          s.remove();
        } catch {}
      });
    };
  }, [active]);

  return state;
}

// Posición: la que entrega App (myPos) y, además, un seguimiento propio cada 1 s para tener velocidad y rumbo al día.
function usePosition(myPos, watchGps) {
  const [pos, setPos] = useState(myPos || null);
  const [motion, setMotion] = useState({ speedMps: null, courseDeg: null });
  const motionRef = useRef(null);
  const [gpsDenied, setGpsDenied] = useState(false);

  const accept = useCallback((p) => {
    if (!p || !isNum(p.lat) || !isNum(p.lon)) return;
    setPos((cur) => (cur && pointTime(cur) > pointTime(p) ? cur : p));
    motionRef.current = updateMotion(motionRef.current, p);
    const m = motionRef.current;
    setMotion((prev) => (prev.speedMps === m.speedMps && prev.courseDeg === m.courseDeg ? prev : { speedMps: m.speedMps, courseDeg: m.courseDeg }));
  }, []);

  useEffect(() => {
    if (myPos) accept(myPos);
  }, [myPos, accept]);

  useEffect(() => {
    getLastKnownPoint().then((p) => p && setPos((cur) => cur || p));
  }, []);

  useEffect(() => {
    let sub = null;
    let alive = true;
    (async () => {
      try {
        let perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted && perm.canAskAgain !== false && (await ensureLocationDisclosure())) perm = await Location.requestForegroundPermissionsAsync();
        if (!alive) return;
        if (!perm.granted) {
          setGpsDenied(true);
          return;
        }
        const s0 = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 }, (loc) =>
          accept(locationToPoint(loc)),
        );
        if (alive) sub = s0;
        else s0.remove();
      } catch {}
    })();
    return () => {
      alive = false;
      if (sub) sub.remove();
    };
  }, [watchGps, accept]);

  return { pos, motion, gpsDenied };
}

// watchGps: lo pasa App (true sin zarpe en marcha); la pantalla siempre sigue la posición mientras está abierta.
export default function ReturnHomeScreen({ trip, track, myPos, onBack, target: customTarget, watchGps = false }) {
  useKeepAwake();
  const [perm, requestPerm] = useCameraPermissions();
  const [camError, setCamError] = useState(null);
  const [area, setArea] = useState(null); // { w, h } del área bajo la barra superior
  const [miniBig, setMiniBig] = useState(false); // v0.8: mapa en miniatura agrandado
  const camOk = !!(perm && perm.granted) && !camError;
  const win = useWindowDimensions();
  const view = arViewForLayout(area ? area.w : win.width, area ? area.h : win.height);
  const land = view.landscape;
  const sensors = useHeading(true, land);
  const { pos, motion, gpsDenied } = usePosition(myPos, watchGps);
  // Pide el permiso de cámara una vez al entrar (si se niega, la navegación sigue con flecha y panel).
  const askedCam = useRef(false);
  useEffect(() => {
    if (perm && !perm.granted && perm.canAskAgain && !askedCam.current) {
      askedCam.current = true;
      requestPerm().catch(() => {});
    }
  }, [perm, requestPerm]);

  // Punto de pesca (desde "Mis puntos" o una ★ del mapa): no depende de "voy de regreso"; sin punto = zarpe.
  const spot = arTargetFrom(customTarget);
  const isSpot = !!spot;
  const spotLat = isSpot ? spot.lat : null;
  const spotLon = isSpot ? spot.lon : null;
  const target = useMemo(
    () => (spotLat !== null ? { lat: spotLat, lon: spotLon } : departurePoint(trip, track)),
    [spotLat, spotLon, trip, track],
  );
  const targetName = isSpot ? spot.name : 'Zarpe';

  const head = chooseHeading({ sensorDeg: sensors.heading, sensorSource: sensors.source, courseDeg: motion.courseDeg, speedMps: motion.speedMps });
  const img = area ? fitRect(area.w, area.h, view.imageAspect) : null;
  const guide = computeArGuide({
    me: pos,
    target,
    headingDeg: head.deg,
    elevationDeg: head.source === 'gps' ? 0 : sensors.elevation,
    width: img ? img.w : 300,
    height: img ? img.h : 400,
    hFovDeg: view.hFovDeg,
    speedMps: motion.speedMps,
  });
  const rel = guide && guide.hasHeading ? relativeAngle(guide.bearingDeg, head.deg) : null;
  const turn = turnInstruction(rel, ALIGNED_DEG);
  const arrived = !!(guide && guide.arrived);
  const etaS = guide ? etaAtSpeed(guide.distanceM, motion.speedMps) : null;
  const needCalib =
    head.deg === null ||
    (head.source === 'brújula' && needsCalibration(sensors.accuracy)) ||
    (head.source === 'magnetómetro' && magneticInterference(sensors.fieldUT));

  const onMountError = useCallback((e) => setCamError((e && e.message) || 'No se pudo abrir la cámara.'), []);
  const camera = useMemo(
    () =>
      camOk ? <CameraView style={StyleSheet.absoluteFill} facing="back" ratio="4:3" animateShutter={false} onMountError={onMountError} /> : null,
    [camOk, onMountError],
  );

  // ----- Capa AR sobre la imagen de la cámara -----
  let ar = null;
  if (camOk && img && guide && guide.hasHeading && !arrived && head.source !== 'gps') {
    const { w, h } = img;
    if (guide.inView) {
      const ty = Math.min(Math.max(guide.y, h * 0.08), h - 30);
      const onImage = guide.y > -h * 0.3 && guide.y < h * 1.1;
      ar = onImage ? (
        <Svg width={w} height={h} style={StyleSheet.absoluteFill} pointerEvents="none">
          {guide.horizonY > 0 && guide.horizonY < h ? (
            <Line x1="0" y1={guide.horizonY} x2={w} y2={guide.horizonY} stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" strokeDasharray="6,6" />
          ) : null}
          <Polygon points={pathPolygon(w / 2, h + 4, guide.x, ty, Math.min(110, w * 0.3), 8)} fill="rgba(34,227,107,0.38)" stroke={NAV_GREEN} strokeWidth="2.5" />
          <Circle cx={guide.x} cy={ty} r="11" fill={NAV_GREEN} stroke="#FFFFFF" strokeWidth="3" />
        </Svg>
      ) : null;
      if (onImage) {
        ar = (
          <>
            {ar}
            <View pointerEvents="none" style={[styles.tag, { left: Math.min(Math.max(guide.x - 70, 4), w - 144), top: Math.max(ty - 46, 2) }]}>
              <Text style={styles.tagText} numberOfLines={1}>
                {isSpot ? `⭐ ${targetName}` : '🏁 Zarpe'} · {formatDist(guide.distanceM)}
              </Text>
            </View>
          </>
        );
      }
    } else {
      const left = guide.side === 'left';
      ar = (
        <View pointerEvents="none" style={[styles.edge, left ? { left: 4 } : { right: 4 }, { top: h * 0.42 }]}>
          <EdgeChevron side={left ? 'left' : 'right'} />
          <Text style={styles.edgeText}>{Math.round(Math.abs(rel))}°</Text>
        </View>
      );
    }
  }

  let aimHint = null;
  if (camOk && guide && guide.hasHeading && guide.inView && !arrived && head.source !== 'gps') {
    if (guide.aim === 'up') aimHint = 'Baja un poco el teléfono: apunta al horizonte';
    else if (guide.aim === 'down') aimHint = 'Levanta el teléfono: apunta al horizonte';
  }

  const turnColor = turn.state === 'aligned' ? NAV_GREEN : colors.white;
  const kmh = msToKmh(motion.speedMps);

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Volver">
          <Text style={styles.backText}>‹ Volver</Text>
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {arTitle(spot)}
        </Text>
      </View>

      <View style={styles.main} onLayout={(e) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {camera}
        {!perm ? <ActivityIndicator color={colors.white} style={styles.spinner} /> : null}

        {img && ar ? (
          <View pointerEvents="none" style={[styles.layer, { left: img.x, top: img.y, width: img.w, height: img.h }]}>
            {ar}
          </View>
        ) : null}

        {/* Instrucción arriba */}
        <View style={[styles.topStrip, land && { right: SIDE_W + 16 }]} pointerEvents="box-none">
          {!target ? (
            <Text style={styles.turnText}>{isSpot ? 'Punto sin coordenadas' : 'Sin punto de zarpe guardado'}</Text>
          ) : !guide ? (
            <Text style={styles.turnText}>{gpsDenied ? 'Activa el permiso de ubicación' : 'Esperando GPS…'}</Text>
          ) : arrived ? (
            <Text style={[styles.turnText, { color: NAV_GREEN }]}>{isSpot ? `¡Llegaste a ${targetName}!` : '¡Llegaste al punto de zarpe!'}</Text>
          ) : (
            <Text style={[styles.turnText, { color: turnColor }]}>{turn.text}</Text>
          )}
          {needCalib && target && guide && !arrived ? <Text style={styles.calib}>🧭 Calibra la brújula moviendo el teléfono en forma de 8</Text> : null}
          {head.source === 'gps' && !arrived ? <Text style={styles.hint}>Sin brújula: la flecha usa tu rumbo GPS</Text> : null}
          {aimHint ? <Text style={styles.hint}>{aimHint}</Text> : null}
          {perm && !perm.granted ? (
            <Pressable
              style={styles.camBtn}
              onPress={() => (perm.canAskAgain ? requestPerm() : Linking.openSettings().catch(() => {}))}
              accessibilityRole="button"
            >
              <Text style={styles.camBtnText}>{perm.canAskAgain ? '📷 Activar cámara (línea verde)' : '📷 Activar cámara en Ajustes'}</Text>
            </Pressable>
          ) : null}
          {camError ? <Text style={styles.hint}>Cámara no disponible: navegación sólo con flecha</Text> : null}
        </View>

        {/* v0.8: mapa en miniatura flotante (se agranda / achica) con tu posición como barco */}
        {pos && area ? (
          <View
            style={[
              styles.mini,
              miniBig
                ? land
                  ? { left: 10, top: 10, width: Math.max(220, area.w - SIDE_W - 36), height: area.h - 20 }
                  : { left: 10, right: 10, top: 96, height: Math.round(area.h * 0.45) }
                : land
                  ? { left: 10, top: 74, width: 150, height: 150 }
                  : { right: 10, top: 110, width: 140, height: 140 },
            ]}
          >
            <KayakMap
              me={{ lat: pos.lat, lon: pos.lon, accuracy: pos.accuracy, heading: isNum(head.deg) ? head.deg : null, speed: null }}
              track={track || []}
              follow
              baseUrl={supabaseUrl}
              spots={target ? [{ id: 'ar-target', lat: target.lat, lon: target.lon, name: targetName }] : []}
              showLayerButton={miniBig}
              compactLayerButton
            />
            <Pressable
              onPress={() => setMiniBig((v) => !v)}
              style={styles.miniBtn}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={miniBig ? 'Achicar el mapa' : 'Agrandar el mapa'}
            >
              <Text style={styles.miniBtnText}>{miniBig ? '⤡' : '⤢'}</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Flecha + panel abajo */}
        <View style={[styles.bottomArea, land ? styles.sideArea : styles.bottomFull]} pointerEvents="none">
          {guide && guide.hasHeading && isNum(rel) ? (
            <View style={styles.arrowWrap}>
              <NavArrow angle={rel} aligned={turn.state === 'aligned'} dim={arrived} size={land ? Math.min(88, Math.max(64, (area ? area.h : 300) - 220)) : area && area.h < 520 ? 88 : 110} />
            </View>
          ) : null}

          <View style={styles.hud}>
            <View style={styles.hudRow}>
              <View style={styles.cell}>
                <Text style={styles.label}>DISTANCIA</Text>
                <Text style={styles.value}>{guide ? formatDist(guide.distanceM) : '—'}</Text>
              </View>
              <View style={styles.cell}>
                <Text style={styles.label}>VELOCIDAD</Text>
                <Text style={styles.value}>
                  {formatKnots(motion.speedMps)}
                  <Text style={styles.unit}> kn</Text>
                </Text>
                <Text style={styles.small}>{isNum(kmh) ? `${kmh.toFixed(1).replace('.', ',')} km/h` : ' '}</Text>
              </View>
              <View style={styles.cell}>
                <Text style={styles.label}>LLEGADA</Text>
                <Text style={styles.value}>{etaS !== null && !arrived ? formatDuration(etaS) : '—'}</Text>
                {etaS === null && !arrived ? <Text style={styles.small}>detenido</Text> : null}
              </View>
            </View>
            <View style={styles.sep} />
            <View style={styles.hudRow}>
              <View style={styles.cell}>
                <Text style={styles.label}>RUMBO AL {isSpot ? 'PUNTO' : 'ZARPE'}</Text>
                <Text style={styles.value2}>{guide ? `${Math.round(guide.bearingDeg)}° ${cardinal8(guide.bearingDeg)}` : '—'}</Text>
              </View>
              <View style={styles.cell}>
                <Text style={styles.label}>RUMBO FONDO</Text>
                <Text style={styles.value2}>{isNum(motion.courseDeg) ? `${Math.round(motion.courseDeg)}° ${cardinal8(motion.courseDeg)}` : '—'}</Text>
              </View>
              <View style={styles.cell}>
                <Text style={styles.label}>GPS</Text>
                <Text style={[styles.value2, pos && isNum(pos.accuracy) && pos.accuracy > 30 ? { color: colors.amber } : null]}>
                  {pos ? formatAccuracy(pos.accuracy) : '—'}
                </Text>
              </View>
            </View>
            <Text style={styles.foot} numberOfLines={2}>
              {head.source ? `Rumbo: ${head.source === 'gps' ? 'GPS' : head.source}` : 'Rumbo: sin datos'} · Ruta directa: ojo con rocas y rompientes
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const PANEL = 'rgba(7,26,51,0.78)';
const SIDE_W = 300; // ancho del panel de navegación con el teléfono horizontal
const styles = StyleSheet.create({
  mini: { position: 'absolute', borderRadius: 14, overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(255,255,255,0.85)', backgroundColor: '#cfe0ef', elevation: 8, zIndex: 20 },
  miniBtn: { position: 'absolute', right: 6, top: 6, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(7,26,51,0.85)', alignItems: 'center', justifyContent: 'center' },
  miniBtnText: { color: '#fff', fontSize: 20, fontWeight: '800' },
  root: { flex: 1, backgroundColor: '#000' },
  top: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.navy, paddingHorizontal: 12, minHeight: 48 },
  backBtn: { minHeight: 44, justifyContent: 'center', paddingRight: 12 },
  backText: { color: colors.orange, fontSize: 15, fontWeight: '600' },
  title: { flex: 1, color: colors.white, fontSize: 16, fontWeight: '600' },
  main: { flex: 1, backgroundColor: colors.navyDark, overflow: 'hidden' },
  spinner: { position: 'absolute', top: '40%', alignSelf: 'center' },
  layer: { position: 'absolute', zIndex: 5, elevation: 5 },
  tag: { position: 'absolute', width: 140, alignItems: 'center' },
  tagText: {
    backgroundColor: 'rgba(7,26,51,0.82)',
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: NAV_GREEN,
  },
  edge: { position: 'absolute', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 12, paddingVertical: 4, paddingHorizontal: 2 },
  edgeText: { color: colors.white, fontSize: 13, fontWeight: '600' },
  topStrip: {
    position: 'absolute',
    top: 8,
    left: 10,
    right: 10,
    zIndex: 10,
    elevation: 10,
    alignItems: 'center',
    backgroundColor: PANEL,
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  turnText: { color: colors.white, fontSize: 17, fontWeight: '600', textAlign: 'center' },
  calib: { color: colors.amber, fontSize: 13, fontWeight: '700', marginTop: 4, textAlign: 'center' },
  hint: { color: '#D6E2F0', fontSize: 13, fontWeight: '600', marginTop: 4, textAlign: 'center' },
  camBtn: { marginTop: 8, backgroundColor: colors.green, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' },
  camBtnText: { color: colors.white, fontSize: 14, fontWeight: '600' },
  bottomArea: { position: 'absolute', right: 0, bottom: 0, zIndex: 10, elevation: 10, alignItems: 'center', paddingHorizontal: 10, paddingBottom: 10 },
  bottomFull: { left: 0 },
  sideArea: { top: 0, width: SIDE_W + 10, justifyContent: 'flex-end', paddingTop: 8, paddingBottom: 8 },
  arrowWrap: { marginBottom: 10 },
  hud: { alignSelf: 'stretch', backgroundColor: PANEL, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  hudRow: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', paddingHorizontal: 2 },
  label: { color: '#B7C8DC', fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  value: { color: colors.white, fontSize: 18, fontWeight: '600', marginTop: 1 },
  unit: { color: NAV_GREEN, fontSize: 13, fontWeight: '600' },
  value2: { color: colors.white, fontSize: 15, fontWeight: '700', marginTop: 1 },
  small: { color: '#B7C8DC', fontSize: 12, fontWeight: '600' },
  sep: { height: 1, backgroundColor: 'rgba(255,255,255,0.12)', marginVertical: 6, marginHorizontal: 6 },
  foot: { color: '#B7C8DC', fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 6 },
});
