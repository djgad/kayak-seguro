// v0.6 — "Mapa de pique": dónde están picando los peces. Zonas de ~500 m con las capturas de todos los
// pescadores que comparten (anónimo: sin nombres ni puntos exactos), por especie, período y franja horaria.
// Consulta catch_zones con el área visible del mapa (al dejar de moverlo 600 ms, máx. 2° por lado).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Dimensions, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Chip, Header } from '../components/ui';
import ShareCatchesRow from '../components/ShareCatchesRow';
import KayakMap from '../components/MapView';
import HourHistogram from '../components/HourHistogram';
import { api, supabaseUrl } from '../data';
import { colors, shadow } from '../theme';
import {
  BOUNDS_DEBOUNCE_MS,
  DEFAULT_DAYS,
  HOUR_BANDS,
  NOT_LIVE_TEXT,
  PIQUE_DAYS,
  bandCatches,
  bestHourText,
  boundsKey,
  clampBounds,
  isNotLiveError,
  legendSteps,
  parseZoneRows,
  speciesChips,
  visibleZones,
  zoneDateText,
  zonesToRects,
} from '../piqueLogic';

const CACHE_MS = 5 * 60000;

export default function PiqueScreen({ myPos, spots, offlineRanges, share, onShareChange, onBack, onLongPress, onSpotTap }) {
  const [query, setQuery] = useState(null); // { minLat, …, clamped }
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [species, setSpecies] = useState(null);
  const [band, setBand] = useState(null);
  const [zones, setZones] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notLive, setNotLive] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const timer = useRef(null);
  const reqId = useRef(0);
  const cache = useRef(new Map());
  const centered = useRef(false);
  const mapRef = useRef(null);

  const me = useMemo(() => (myPos ? { lat: myPos.lat, lon: myPos.lon, accuracy: myPos.accuracy } : null), [myPos]);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (me && !centered.current && mapRef.current) {
      centered.current = true;
      mapRef.current.center(me.lat, me.lon, 13);
    }
  }, [me]);

  const onCenterChange = useCallback(({ bounds }) => {
    if (!bounds) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setQuery(clampBounds(bounds)), BOUNDS_DEBOUNCE_MS);
  }, []);

  const key = boundsKey(query, days);
  const load = useCallback(
    async (force = false) => {
      if (!query) return;
      const k = boundsKey(query, days);
      const hit = cache.current.get(k);
      if (!force && hit && Date.now() - hit.at < CACHE_MS) {
        setZones(hit.zones);
        setError(null);
        return;
      }
      const id = ++reqId.current;
      setLoading(true);
      try {
        const rows = await api.catchZones(query, { days });
        if (id !== reqId.current) return;
        const parsed = parseZoneRows(rows);
        cache.current.set(k, { at: Date.now(), zones: parsed });
        if (cache.current.size > 30) cache.current.delete(cache.current.keys().next().value);
        setZones(parsed);
        setError(null);
        setNotLive(false);
      } catch (e) {
        if (id !== reqId.current) return;
        if (isNotLiveError(e)) setNotLive(true);
        else setError(e.status === 0 ? 'Sin conexión: el mapa de pique necesita internet.' : e.message);
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  useEffect(() => {
    load();
  }, [load]);

  const chips = useMemo(() => speciesChips(zones), [zones]);
  const shown = useMemo(() => visibleZones(zones, { species, band }), [zones, species, band]);
  const selected = shown.find((z) => z.id === selectedId) || null;
  useEffect(() => {
    if (selectedId && !selected) setSelectedId(null);
  }, [selectedId, selected]);
  const rects = useMemo(() => zonesToRects(shown, selectedId), [shown, selectedId]);
  const maxCatches = shown.reduce((a, z) => Math.max(a, z.shownCatches), 0);
  const legendColor = species ? (chips.find((c) => c.key === species) || {}).color || colors.sea : colors.sea;
  const histW = Math.min(360, Dimensions.get('window').width - 56);

  let status = null;
  if (notLive) status = `🔜 ${NOT_LIVE_TEXT} (falta activar el mapa de pique en el servidor). El resto de la app funciona normal.`;
  else if (error) status = `⚠️ ${error}`;
  else if (!loading && query && !shown.length)
    status = zones.length ? 'No hay zonas con ese filtro en esta área.' : `Aún no hay zonas con capturas en esta área (últimos ${days} días). Prueba con 90 días o aleja el mapa.`;

  return (
    <View style={styles.root}>
      <Header title="Mapa de pique" icon="🔥" onBack={onBack} />
      <View style={styles.controls}>
        <Text style={styles.intro}>Zonas de ~500 m con capturas de todos los pescadores, sin nombres ni puntos exactos.</Text>
        <ShareCatchesRow share={share} onChange={onShareChange} compact />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Chip label="Todas" on={!species} onPress={() => setSpecies(null)} />
          {chips.map((c) => (
            <Chip key={c.key} label={`${c.label} (${c.count})`} dot={c.color} on={species === c.key} onPress={() => setSpecies(species === c.key ? null : c.key)} />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {PIQUE_DAYS.map((d) => (
            <Chip key={d} label={`${d} días`} on={days === d} onPress={() => setDays(d)} />
          ))}
          <View style={styles.sep} />
          <Chip label="Todo el día" on={band === null} onPress={() => setBand(null)} />
          {HOUR_BANDS.map((b) => (
            <Chip key={b.id} label={b.label} on={band === b.id} onPress={() => setBand(band === b.id ? null : b.id)} />
          ))}
        </ScrollView>
      </View>

      <View style={styles.map}>
        <KayakMap
          ref={mapRef}
          me={me}
          track={[]}
          kayakers={[]}
          follow={false}
          baseUrl={supabaseUrl}
          offlineRanges={offlineRanges}
          zones={rects}
          onZoneTap={setSelectedId}
          onMapTap={() => setSelectedId(null)}
          spots={spots}
          onSpotTap={onSpotTap}
          onLongPress={onLongPress}
          onCenterChange={onCenterChange}
          compactLayerButton
        />
        <View style={styles.legend} pointerEvents="none">
          <Text style={styles.legendTitle}>{species ? 'Capturas' : 'Color = especie dominante'}</Text>
          <View style={styles.legendRow}>
            <Text style={styles.legendText}>pocas</Text>
            {legendSteps(maxCatches || 1).map((s) => (
              <View key={s.t} style={[styles.legendBox, { backgroundColor: legendColor, opacity: s.opacity + 0.15 }]} />
            ))}
            <Text style={styles.legendText}>muchas</Text>
          </View>
        </View>
        {loading ? (
          <View style={styles.loading} pointerEvents="none">
            <ActivityIndicator color={colors.navy} />
            <Text style={styles.loadingText}>Buscando zonas…</Text>
          </View>
        ) : null}
        {query && query.clamped && !selected ? (
          <View style={styles.clamped} pointerEvents="none">
            <Text style={styles.clampedText}>Área muy grande: se muestran zonas del centro (acerca el mapa).</Text>
          </View>
        ) : null}
        {status && !selected ? (
          <Pressable onPress={() => (error || notLive ? load(true) : null)} style={styles.status} accessibilityRole="button">
            <Text style={styles.statusText}>{status}</Text>
            {error || notLive ? <Text style={styles.retry}>Tocar para reintentar</Text> : null}
          </Pressable>
        ) : null}
        {selected ? (
          <View style={styles.detail}>
            <View style={styles.detailHead}>
              <View style={[styles.detailDot, { backgroundColor: selected.color }]} />
              <Text style={styles.detailTitle} numberOfLines={2}>
                {selected.label}
              </Text>
              <Pressable onPress={() => setSelectedId(null)} hitSlop={10} style={styles.detailX} accessibilityRole="button" accessibilityLabel="Cerrar ficha de la zona">
                <Text style={styles.detailXText}>✕</Text>
              </Pressable>
            </View>
            {selected.breakdown && selected.breakdown.length > 1 ? (
              <Text style={styles.detailLine}>{selected.breakdown.map((b) => `${b.label} ${b.catches}`).join(' · ')}</Text>
            ) : null}
            <View style={styles.statsRow}>
              <View style={styles.stat}>
                <Text style={styles.statValue}>{selected.catches}</Text>
                <Text style={styles.statLabel}>capturas</Text>
              </View>
              <View style={styles.stat}>
                <Text style={styles.statValue}>
                  {selected.combined && selected.breakdown.length > 1 ? '≥ ' : ''}
                  {selected.fishers}
                </Text>
                <Text style={styles.statLabel}>pescadores</Text>
              </View>
              <View style={[styles.stat, { flex: 1.6 }]}>
                <Text style={styles.statValue}>{bestHourText(selected.bestHour)}</Text>
                <Text style={styles.statLabel}>mejor horario</Text>
              </View>
            </View>
            {band !== null ? (
              <Text style={styles.detailLine}>
                Entre las {HOUR_BANDS[band].label} h: {bandCatches(selected, band)} captura(s)
              </Text>
            ) : null}
            <HourHistogram hours={selected.hours} color={selected.color} width={histW} height={84} band={band} bestHour={selected.bestHour} />
            <Text style={styles.detailSmall}>
              Última captura: {zoneDateText(selected.lastAt)} · últimos {days} días
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  controls: { backgroundColor: colors.white, paddingHorizontal: 10, paddingTop: 6, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  intro: { fontSize: 14, fontWeight: '600', color: colors.textSoft, lineHeight: 19, marginBottom: 2 },
  chipRow: { alignItems: 'center', gap: 8, paddingRight: 10, paddingVertical: 3 },
  sep: { width: 2, height: 30, backgroundColor: colors.border, marginHorizontal: 2 },
  map: { flex: 1 },
  legend: { position: 'absolute', top: 10, right: 10, backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, ...shadow },
  legendTitle: { fontSize: 12, fontWeight: '700', color: colors.navy, marginBottom: 2 },
  legendRow: { flexDirection: 'row', alignItems: 'center' },
  legendText: { fontSize: 12, fontWeight: '600', color: colors.textSoft, marginHorizontal: 3 },
  legendBox: { width: 16, height: 16, borderRadius: 3, marginHorizontal: 1, borderWidth: 1, borderColor: 'rgba(11,37,69,0.3)' },
  loading: { position: 'absolute', top: 10, left: 56, flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.94)', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, ...shadow },
  loadingText: { fontSize: 14, fontWeight: '600', color: colors.navy, marginLeft: 6 },
  clamped: { position: 'absolute', top: 72, left: 56, right: 10, backgroundColor: colors.amberSoft, borderRadius: 10, padding: 8 },
  clampedText: { fontSize: 14, fontWeight: '600', color: colors.amberText, textAlign: 'center' },
  status: { position: 'absolute', left: 10, right: 10, bottom: 84, backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 14, padding: 12, ...shadow },
  statusText: { fontSize: 15, fontWeight: '600', color: colors.navy, lineHeight: 19 },
  retry: { fontSize: 14, fontWeight: '700', color: colors.sea, marginTop: 4 },
  detail: { position: 'absolute', left: 8, right: 8, bottom: 8, backgroundColor: colors.white, borderRadius: 14, padding: 14, ...shadow, elevation: 8 },
  detailHead: { flexDirection: 'row', alignItems: 'center' },
  detailDot: { width: 22, height: 22, borderRadius: 6, marginRight: 8, borderWidth: 2, borderColor: colors.white },
  detailTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: colors.navy },
  detailX: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  detailXText: { fontSize: 19, fontWeight: '700', color: colors.navy },
  detailLine: { fontSize: 15, fontWeight: '700', color: colors.textSoft, marginTop: 4 },
  statsRow: { flexDirection: 'row', gap: 8, marginVertical: 6 },
  stat: { flex: 1, backgroundColor: colors.bg, borderRadius: 12, paddingVertical: 6, alignItems: 'center' },
  statValue: { fontSize: 17, fontWeight: '700', color: colors.navy },
  statLabel: { fontSize: 12, fontWeight: '600', color: colors.textSoft },
  detailSmall: { fontSize: 13, fontWeight: '700', color: colors.textSoft, marginTop: 4 },
});
