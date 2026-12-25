// "Mapas sin conexión": descargar las teselas de la zona alrededor de tu posición (o del centro del mapa)
// para ver el mapa en el mar sin datos móviles.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import KayakMap from '../components/MapView';
import { Banner, BigButton, Card, Chip, Header } from '../components/ui';
import LocateBar from '../components/LocateBar';
import { colors, sizes } from '../theme';
import { getCurrentPosition } from '../location';
import { deleteZone, downloadZone, rangesOfZones, tileConfig, zoneLayer } from '../tiles';
import { formatUTM } from '../lib/utm';
import { MAP_LAYERS, formatBytes, formatClockDay, formatLatLon, layerById, planTileDownload } from '../logic';
import { currentMapPrefs, updateMapPrefs } from '../mapPrefs';

const RADII = [3, 5, 10];

export default function OfflineMapsScreen({ myPos, zones, onZonesChanged, onBack, isAdmin = false, onLocate }) {
  const mapRef = useRef(null);
  const [gps, setGps] = useState(myPos ? { lat: myPos.lat, lon: myPos.lon } : null);
  const [gpsError, setGpsError] = useState(null);
  const [mapCenter, setMapCenter] = useState(null);
  const [useMap, setUseMap] = useState(false);
  const [radius, setRadius] = useState(5);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [layer, setLayer] = useState('calles'); // capa a descargar (por defecto Calles)
  const job = useRef(null);
  const downloading = !!job.current && !!progress;

  useEffect(() => {
    if (myPos) setGps({ lat: myPos.lat, lon: myPos.lon });
  }, [myPos]);

  useEffect(() => {
    if (gps) return;
    getCurrentPosition()
      .then((loc) => setGps({ lat: loc.coords.latitude, lon: loc.coords.longitude }))
      .catch((e) => setGpsError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () => () => {
      if (job.current) job.current.cancel();
    },
    [],
  );

  const center = useMap ? mapCenter : gps;
  const plan = useMemo(() => (center ? planTileDownload({ lat: center.lat, lon: center.lon, radiusKm: radius, minZ: 10, maxZ: 15 }) : null), [center, radius]);
  const zone = useMemo(() => (center ? { lat: center.lat, lon: center.lon, radiusKm: radius } : null), [center, radius]);
  const me = useMemo(() => (gps ? { lat: gps.lat, lon: gps.lon } : null), [gps]);
  const offlineRanges = useMemo(() => rangesOfZones(zones), [zones]);

  const start = () => {
    if (!plan) return;
    if (plan.tooBig) {
      Alert.alert('Zona muy grande', 'Elige un radio menor.');
      return;
    }
    Alert.alert(
      'Descargar mapa',
      `Capa: ${layerById(layer).label}. Se descargarán hasta ${plan.count} teselas (≈ ${formatBytes(plan.estimatedBytes * (layer === 'satelite' ? 2 : 1))}), zooms ${plan.minZ}–${plan.maxZ}. Conviene hacerlo con Wi-Fi.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Descargar',
          onPress: async () => {
            setResult(null);
            setProgress({ done: 0, total: plan.count, saved: 0, skipped: 0, failed: 0, bytes: 0 });
            const j = downloadZone(plan, { onProgress: setProgress, layer });
            job.current = j;
            try {
              const r = await j.promise;
              setResult(r);
              if (r.zone) onZonesChanged && onZonesChanged();
            } catch (e) {
              Alert.alert('Mapas sin conexión', e.message);
            } finally {
              job.current = null;
              setProgress(null);
            }
          },
        },
      ],
    );
  };

  const cancel = () => job.current && job.current.cancel();

  const remove = (zn) => {
    Alert.alert('Borrar zona', `¿Borrar el mapa descargado de ${zn.radiusKm} km (${zn.tiles} teselas)?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await deleteZone(zn.id);
          onZonesChanged && onZonesChanged();
        },
      },
    ]);
  };

  // Con "Mi posición" el mapa se ajusta para mostrar el círculo completo de la zona.
  const gpsKey = gps ? `${gps.lat.toFixed(3)},${gps.lon.toFixed(3)}` : '';
  useEffect(() => {
    if (useMap || !gps) return undefined;
    const t = setTimeout(() => mapRef.current && mapRef.current.fitZone({ lat: gps.lat, lon: gps.lon, radiusKm: radius }), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gpsKey, radius, useMap]);

  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const cfg = tileConfig();
  const win = useWindowDimensions();
  // v0.9: con el teléfono horizontal, mapa a la izquierda y opciones a la derecha
  const land = win.width > win.height && win.width >= 560;

  return (
    <View style={styles.root}>
      <Header title="Mapas sin conexión" onBack={downloading ? undefined : onBack} />
      {!downloading ? (
        <LocateBar
          compact
          position={gps ? { ...(myPos || {}), lat: gps.lat, lon: gps.lon } : null}
          onLocate={async () => {
            const p = onLocate ? await onLocate() : null;
            if (p) setGps({ lat: p.lat, lon: p.lon });
            return p;
          }}
        />
      ) : null}
      <View style={land ? styles.split : styles.flex}>
      <View style={land ? styles.mapSide : styles.mapBox}>
        <KayakMap
          ref={mapRef}
          me={me}
          track={[]}
          kayakers={[]}
          follow={false}
          zone={zone}
          offlineRanges={offlineRanges}
          onCenterChange={(c) => setMapCenter(c)}
        />
        <View style={styles.cross} pointerEvents="none">
          <Text style={styles.crossText}>+</Text>
        </View>
      </View>
      <ScrollView style={land ? { width: Math.round(win.width * 0.55), flexGrow: 0 } : styles.flex} contentContainerStyle={styles.body}>
        {isAdmin ? <Banner
          tone="warn"
          text="Sólo administrador · Prueba de concepto: los servidores públicos de OpenStreetMap, Esri y OpenTopoMap no permiten descargas masivas para una app publicada. Úsalo sólo para probar; la versión final necesita un proveedor de teselas que permita uso sin conexión."
        /> : null}
        <Card>
          <Text style={styles.label}>Centro de la zona</Text>
          <View style={styles.row}>
            <Chip fill label="Mi posición" on={!useMap} onPress={() => setUseMap(false)} disabled={downloading} />
            <Chip fill label="Centro del mapa (+)" on={useMap} onPress={() => setUseMap(true)} disabled={downloading} />
          </View>
          {center ? (
            <>
              <Text style={styles.value}>{formatUTM(center.lat, center.lon)}</Text>
              <Text style={styles.small}>Lat/Lon {formatLatLon(center.lat, center.lon)}</Text>
            </>
          ) : (
            <Text style={styles.small}>{useMap ? 'Mueve el mapa para elegir el centro.' : gpsError || 'Buscando tu posición GPS…'}</Text>
          )}
          <Text style={[styles.label, { marginTop: 10 }]}>Capa a descargar</Text>
          <View style={styles.row}>
            {MAP_LAYERS.map((l) => (
              <Chip
                key={l.id}
                fill
                style={styles.gridItem}
                label={l.label}
                on={layer === l.id}
                disabled={downloading}
                onPress={() => {
                  setLayer(l.id);
                  if (currentMapPrefs().base !== l.id) updateMapPrefs({ base: l.id }); // el mapa muestra la capa elegida
                }}
              />
            ))}
          </View>
          <Text style={styles.small}>Cada capa se guarda por separado. La capa "Cartas náuticas" sólo funciona con internet.</Text>
          <Text style={[styles.label, { marginTop: 10 }]}>Radio</Text>
          <View style={styles.row}>
            {RADII.map((r) => (
              <Chip key={r} fill label={`${r} km`} on={radius === r} onPress={() => setRadius(r)} disabled={downloading} />
            ))}
          </View>
          {plan ? (
            <Text style={styles.estimate}>
              ≈ {plan.count} teselas · ≈ {formatBytes(plan.estimatedBytes)} · zooms {plan.minZ}–{plan.maxZ}
              {plan.reducedZoom ? `\nSe limitó el zoom máximo a ${plan.maxZ} para no pasar de 1500 teselas.` : ''}
            </Text>
          ) : null}
          {progress ? (
            <View style={{ marginTop: 10 }}>
              <View style={styles.bar}>
                <View style={[styles.barFill, { width: `${pct}%` }]} />
              </View>
              <Text style={styles.small}>
                {progress.done} de {progress.total} ({pct} %) · nuevas {progress.saved} · ya estaban {progress.skipped}
                {progress.failed ? ` · fallidas ${progress.failed}` : ''} · {formatBytes(progress.bytes)}
              </Text>
              <BigButton variant="danger" title="Cancelar descarga" onPress={cancel} />
            </View>
          ) : (
            <BigButton big variant="secondary" title="Descargar esta zona" onPress={start} disabled={!plan} />
          )}
          {result ? (
            <Text style={[styles.small, { fontWeight: '600', color: result.failed ? colors.amberText : colors.green }]}>
              {result.blocked
                ? `El servidor de mapas rechazó la descarga (error ${result.blocked}). Se guardó lo que alcanzó a bajar.`
                : result.cancelled
                  ? `Descarga cancelada: se guardaron ${result.saved + result.skipped} teselas.`
                  : `Listo: ${result.saved} nuevas, ${result.skipped} ya estaban${result.failed ? `, ${result.failed} fallaron (sin señal)` : ''}.`}
            </Text>
          ) : null}
        </Card>

        <Card>
          <Text style={styles.label}>Zonas guardadas</Text>
          {!zones || !zones.length ? <Text style={styles.small}>Aún no hay zonas descargadas.</Text> : null}
          {(zones || []).map((zn) => (
            <View key={zn.id} style={styles.zone}>
              <Pressable style={{ flex: 1 }} onPress={() => mapRef.current && mapRef.current.fitZone({ lat: zn.lat, lon: zn.lon, radiusKm: zn.radiusKm })}>
                <Text style={styles.zoneTitle}>
                  {layerById(zoneLayer(zn)).label} · {zn.radiusKm} km · {zn.tiles} teselas · {formatBytes(zn.bytes)}
                  {zn.complete ? '' : ' · incompleta'}
                </Text>
                <Text style={styles.small}>{formatUTM(zn.lat, zn.lon)}</Text>
                <Text style={styles.small}>
                  Zooms {zn.minZ}–{zn.maxZ} · {formatClockDay(zn.createdAt)} · toca para verla
                </Text>
              </Pressable>
              <BigButton variant="outline" title="Borrar" onPress={() => remove(zn)} style={styles.del} disabled={downloading} />
            </View>
          ))}
        </Card>
        <Text style={styles.small}>
          Calles: {cfg.url.replace(/^https?:\/\//, '').split('/')[0]} · {cfg.attribution}. Satélite: Esri World Imagery. Topográfico: OpenTopoMap. Se descargan de a 2 a la vez, identificadas como
          "KayakSeguro/1.0 (prototipo)". Sobre zoom 15 el mapa sin señal se ve borroso o en blanco.
        </Text>
      </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  mapBox: { height: 230 },
  mapSide: { flex: 1 },
  split: { flex: 1, flexDirection: 'row' },
  flex: { flex: 1 },
  cross: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  crossText: { fontSize: 26, fontWeight: '700', color: colors.navy },
  body: { padding: sizes.pad, paddingBottom: 48 },
  label: { fontSize: sizes.font, fontWeight: '700', color: colors.text, marginBottom: 6 },
  value: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: 6 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 4, lineHeight: 19 },
  estimate: { fontSize: 16, fontWeight: '600', color: colors.text, marginTop: 10, lineHeight: 22 },
  // opciones del mismo ancho (2 o 3 por fila; las 4 capas en una grilla de 2 x 2)
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  gridItem: { flexBasis: '45%' },
  bar: { height: 18, borderRadius: 9, backgroundColor: colors.divider, overflow: 'hidden' },
  barFill: { height: 18, backgroundColor: colors.sea },
  zone: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 8 },
  zoneTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  del: { minWidth: 100, marginLeft: 8 },
});
