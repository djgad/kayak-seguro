// v1.2 — Pronóstico de la semana (lunes a domingo) para el lugar que elijas en Chile: tiempo, viento, oleaje,
// mareas (pleamar / bajamar) y luna. Sirve para planificar un viaje: eliges una caleta de la lista, buscas por nombre
// o usas tu posición. Datos de Open-Meteo (gratis); la marea es un modelo referencial (para navegar, tablas del SHOA).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Banner, BigButton, Card, Header } from '../components/ui';
import { colors, isDark, sizes } from '../theme';
import SkyBackdrop from '../components/SkyBackdrop';
import { zoneSummary } from '../zoneLogic';
import { cardinal } from '../conditionsLogic';
import {
  CHILE_PLACES,
  chileDateKey,
  dayRisk,
  geocodeUrl,
  parseGeocode,
  parseWeek,
  weekDays,
  weekForecastUrl,
  weekMarineUrl,
} from '../weekForecastLogic';

const PLACE_KEY = 'ks.forecastPlace';
const RISK = {
  good: { color: '#157A3A', text: 'Buenas condiciones' },
  warn: { color: '#C77700', text: 'Con precaución' },
  bad: { color: '#C1121F', text: 'No recomendado' },
};
const dec1 = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');

async function getJson(url, ms = 15000) {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), ms);
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: c.signal });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error((body && body.reason) || `Open-Meteo respondió ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return body;
  } finally {
    clearTimeout(timer);
  }
}

function clock(ms) {
  const d = new Date(ms);
  try {
    return new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  } catch {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function PlacePicker({ visible, position, onPick, onPickMe, onClose }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const search = async () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    setErr(null);
    try {
      setResults(parseGeocode(await getJson(geocodeUrl(q))));
    } catch {
      setErr('No se pudo buscar. Revisa tu conexión.');
    } finally {
      setBusy(false);
    }
  };
  const list = results || CHILE_PLACES;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} supportedOrientations={['portrait', 'landscape']}>
      <View style={styles.root}>
        <Header title="Elegir lugar" icon="📍" onBack={onClose} />
        <View style={styles.searchRow}>
          <TextInput
            value={q}
            onChangeText={(v) => {
              setQ(v);
              if (!v.trim()) setResults(null);
            }}
            onSubmitEditing={search}
            placeholder="Buscar caleta o ciudad de Chile"
            placeholderTextColor={colors.muted}
            style={styles.search}
            returnKeyType="search"
          />
          <Pressable onPress={search} style={styles.searchBtn} accessibilityRole="button" accessibilityLabel="Buscar">
            {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.searchBtnText}>Buscar</Text>}
          </Pressable>
        </View>
        {err ? <Text style={[styles.small, { color: colors.red, marginHorizontal: sizes.pad }]}>{err}</Text> : null}
        <FlatList
          data={list}
          keyExtractor={(p) => p.id}
          contentContainerStyle={{ padding: sizes.pad, paddingTop: 6 }}
          ListHeaderComponent={
            position || onPickMe ? (
              <Pressable
                onPress={() => (onPickMe ? onPickMe() : onPick({ id: 'me', name: 'Mi posición', region: '', lat: position.lat, lon: position.lon }))}
                style={styles.placeRow}
                accessibilityRole="button"
              >
                <Text style={styles.placeName}>◎ Obtener mi posición</Text>
                <Text style={styles.placeRegion}>Pronóstico de la zona donde estás ahora (GPS)</Text>
              </Pressable>
            ) : null
          }
          ListEmptyComponent={<Text style={styles.small}>Sin resultados en Chile para esa búsqueda.</Text>}
          renderItem={({ item }) => (
            <Pressable onPress={() => onPick(item)} style={({ pressed }) => [styles.placeRow, pressed && { opacity: 0.7 }]} accessibilityRole="button">
              <Text style={styles.placeName}>{item.name}</Text>
              {item.region ? <Text style={styles.placeRegion}>{item.region}</Text> : null}
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

function DayCard({ day }) {
  const risk = dayRisk(day);
  const r = risk ? RISK[risk] : null;
  return (
    <Card style={[styles.dayCard, day.past && styles.past, day.today && styles.today]}>
      {day.hasWeather ? <SkyBackdrop kind={day.skyKind} dark={isDark()} /> : null}
      <View style={styles.dayHead}>
        <Text style={styles.dayName}>
          {day.weekday} {day.date}
          {day.today ? ' · hoy' : ''}
        </Text>
        {r && !day.past ? (
          <View style={[styles.riskPill, { backgroundColor: r.color }]}>
            <Text style={styles.riskText}>{r.text}</Text>
          </View>
        ) : null}
      </View>
      {day.hasWeather ? (
        <>
          <View style={styles.row}>
            <Text style={styles.icon}>{day.icon}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.sky}>{day.sky}</Text>
              <Text style={styles.line}>
                🌡️ {day.tMin !== null ? Math.round(day.tMin) : '—'}° / {day.tMax !== null ? Math.round(day.tMax) : '—'}°
                {day.rainMm !== null && day.rainMm > 0 ? `  ·  🌧️ ${dec1(day.rainMm)} mm` : ''}
                {day.rainProb !== null && day.rainProb > 0 ? ` (${Math.round(day.rainProb)} %)` : ''}
              </Text>
            </View>
          </View>
          <Text style={styles.line}>
            💨 Viento {day.windKn !== null ? Math.round(day.windKn) : '—'} kn{day.windFrom !== null ? ` del ${cardinal(day.windFrom)}` : ''}
            {day.gustKn !== null ? ` · ráfagas ${Math.round(day.gustKn)} kn` : ''}
          </Text>
          <Text style={styles.line}>
            🌊 {day.waveM !== null ? `Olas hasta ${dec1(day.waveM)} m${day.wavePeriod !== null ? ` · período ${Math.round(day.wavePeriod)} s` : ''}` : 'Sin datos de oleaje'}
          </Text>
        </>
      ) : (
        <Text style={styles.line}>Sin pronóstico para este día.</Text>
      )}
      {/* v1.3.6: cada dato es un bloque que no se corta (la "m" queda con su número y la hora con su ícono) */}
      {day.tides && day.tides.length ? (
        <View style={styles.chunks}>
          {day.tides.map((t, i) => (
            <Text key={i} style={styles.line} numberOfLines={1}>
              {`${t.type === 'high' ? '▲' : '▼'} ${clock(t.t)} ${dec1(t.h)}\u00A0m`}
            </Text>
          ))}
        </View>
      ) : null}
      <View style={styles.chunks}>
        <Text style={styles.lineSoft} numberOfLines={1}>
          {`${day.moon.emoji} ${day.moon.name} (${day.moon.illuminationPct}\u00A0%)`}
        </Text>
        {day.sunrise ? (
          <Text style={styles.lineSoft} numberOfLines={1}>
            {`🌅\u00A0${day.sunrise}`}
          </Text>
        ) : null}
        {day.sunset ? (
          <Text style={styles.lineSoft} numberOfLines={1}>
            {`🌇\u00A0${day.sunset}`}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

export default function ForecastScreen({ position, onLocate, onBack }) {
  const [place, setPlace] = useState(null);
  const [picker, setPicker] = useState(false);
  const [week, setWeek] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Lugar guardado; si no hay, tu posición o Valparaíso
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(PLACE_KEY)
      .then((v) => {
        if (!alive) return;
        let p = null;
        try {
          p = v ? JSON.parse(v) : null;
        } catch {}
        if (!p) p = position ? { id: 'me', name: 'Mi posición', region: '', lat: position.lat, lon: position.lon } : CHILE_PLACES.find((x) => x.id === 'valparaiso');
        setPlace(p);
      })
      .catch(() => alive && setPlace(CHILE_PLACES.find((x) => x.id === 'valparaiso')));
    return () => {
      alive = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const days = useMemo(() => weekDays(Date.now(), week), [week]);

  const load = useCallback(async () => {
    if (!place) return;
    setLoading(true);
    setError(null);
    try {
      const [f, m] = await Promise.all([
        getJson(weekForecastUrl(place.lat, place.lon, days)),
        getJson(weekMarineUrl(place.lat, place.lon, days)).catch(() => null),
      ]);
      setData({ days: parseWeek(f, m, days, chileDateKey(Date.now())), noMarine: !m });
    } catch {
      setError('No se pudo cargar el pronóstico. Revisa tu conexión e intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  }, [place, days]);

  useEffect(() => {
    load();
  }, [load]);

  const pick = (p) => {
    setPicker(false);
    setData(null);
    setPlace(p);
    AsyncStorage.setItem(PLACE_KEY, JSON.stringify(p)).catch(() => {});
  };

  // v1.3.4: GPS nuevo y pronóstico de esa zona
  const [locating, setLocating] = useState(false);
  const pickMe = async () => {
    setPicker(false);
    setLocating(true);
    try {
      const p = onLocate ? await onLocate() : position;
      if (!p) return;
      const z = zoneSummary(p);
      pick({ id: 'me', name: z ? `Mi posición · ${z.title}` : 'Mi posición', region: z ? z.detail : '', lat: p.lat, lon: p.lon });
    } finally {
      setLocating(false);
    }
  };

  return (
    <View style={styles.root}>
      <Header title="Pronóstico semanal" icon="🗓️" onBack={onBack} />
      <ScrollView contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
        <Pressable onPress={() => setPicker(true)} style={({ pressed }) => [styles.placeBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel="Cambiar lugar">
          <View style={{ flex: 1 }}>
            <Text style={styles.placeLabel}>Lugar</Text>
            <Text style={styles.placeTitle} numberOfLines={1}>
              📍 {place ? place.name : '…'}
            </Text>
            {place && place.region ? <Text style={styles.placeRegion}>{place.region}</Text> : null}
          </View>
          <Text style={styles.change}>Cambiar ›</Text>
        </Pressable>
        <BigButton title={locating ? 'Buscando tu posición…' : '◎ Obtener mi posición'} variant="secondary" onPress={pickMe} loading={locating} disabled={locating} />

        <View style={styles.weekTabs}>
          {[
            { id: 0, label: 'Esta semana' },
            { id: 1, label: 'Próxima semana' },
          ].map((t) => (
            <Pressable key={t.id} onPress={() => setWeek(t.id)} style={[styles.weekTab, week === t.id && styles.weekTabOn]} accessibilityRole="tab" accessibilityState={{ selected: week === t.id }}>
              <Text style={[styles.weekTabText, week === t.id && styles.weekTabTextOn]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>

        {error ? <Banner tone="danger" text={error} /> : null}
        {loading && !data ? <ActivityIndicator size="large" color={colors.navy} style={{ margin: 24 }} /> : null}
        {data && data.noMarine ? <Text style={styles.small}>Sin datos de oleaje ni marea para este punto (puede pasar tierra adentro).</Text> : null}
        {data ? data.days.map((d) => <DayCard key={d.key} day={d} />) : null}
        {error ? <BigButton title="Reintentar" variant="secondary" onPress={load} /> : null}

        <Text style={styles.small}>
          Datos: Open-Meteo.com (CC BY 4.0). Viento en nudos; la marea es un pronóstico referencial: para navegar usa las tablas del SHOA. Revisa también el estado del puerto en la Capitanía.
        </Text>
      </ScrollView>
      <PlacePicker visible={picker} position={position} onPick={pick} onPickMe={pickMe} onClose={() => setPicker(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  dayCard: { overflow: 'hidden' },
  chunks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 0 },
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40 },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, lineHeight: 19, marginVertical: 8 },
  placeBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: colors.borderSoft },
  placeLabel: { fontSize: 12, fontWeight: '700', color: colors.textSoft, textTransform: 'uppercase' },
  placeTitle: { fontSize: 18, fontWeight: '700', color: colors.navy, marginTop: 2 },
  change: { fontSize: 15, fontWeight: '700', color: colors.sea, marginLeft: 8 },
  weekTabs: { flexDirection: 'row', backgroundColor: colors.surfaceMuted, borderRadius: 14, padding: 4, marginVertical: 10 },
  weekTab: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  weekTabOn: { backgroundColor: colors.navy },
  weekTabText: { fontSize: 15, fontWeight: '700', color: colors.text },
  weekTabTextOn: { color: colors.white },
  past: { opacity: 0.55 },
  today: { borderColor: colors.orange, borderWidth: 2 },
  dayHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 8 },
  dayName: { fontSize: 17, fontWeight: '700', color: colors.text, flexShrink: 1 },
  riskPill: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  riskText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { fontSize: 30 },
  sky: { fontSize: 15, fontWeight: '700', color: colors.text },
  line: { fontSize: 15, color: colors.text, marginTop: 4, lineHeight: 21 },
  lineSoft: { fontSize: 14, color: colors.textSoft, marginTop: 6 },
  searchRow: { flexDirection: 'row', gap: 8, padding: sizes.pad, paddingBottom: 6 },
  search: { flex: 1, minHeight: 48, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 12, fontSize: 16, color: colors.text },
  searchBtn: { minHeight: 48, borderRadius: 12, backgroundColor: colors.navy, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  searchBtnText: { color: colors.white, fontWeight: '700', fontSize: 15 },
  placeRow: { backgroundColor: colors.card, borderRadius: 12, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: colors.borderSoft },
  placeName: { fontSize: 16, fontWeight: '700', color: colors.text },
  placeRegion: { fontSize: 13, color: colors.textSoft, marginTop: 2 },
});
