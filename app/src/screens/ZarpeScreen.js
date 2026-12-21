// Flujo de zarpe: posición GPS + hora estimada de arribo obligatoria + confirmación.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Banner, BigButton, Card, Header } from '../components/ui';
import WeatherCard from '../components/WeatherCard';
import ZarpeChecklist from '../components/ZarpeChecklist';
import { colors, sizes } from '../theme';
import { api } from '../data';
import { getCurrentPosition, isExpoGo } from '../location';
import { requestNotificationPermission } from '../notifications';
import { pickTime } from '../timePicker';
import { formatUTM } from '../lib/utm';
import {
  ALARM_MINUTES_BEFORE,
  defaultEta,
  formatClockDay,
  formatDuration,
  formatLatLon,
  resolvePickedTime,
  validateEta,
} from '../logic';

export default function ZarpeScreen({ contacts, onBack, onStarted }) {
  const [pos, setPos] = useState(null);
  const [posError, setPosError] = useState(null);
  const [locating, setLocating] = useState(true);
  const [eta, setEta] = useState(() => defaultEta());
  const [etaTouched, setEtaTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [weather, setWeather] = useState(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState(null);
  // v0.9.2: checklist de equipo al apretar "Confirmar zarpe"
  const [checklistOpen, setChecklistOpen] = useState(false);

  const locate = useCallback(async () => {
    setLocating(true);
    setPosError(null);
    try {
      const loc = await getCurrentPosition();
      setPos({ lat: loc.coords.latitude, lon: loc.coords.longitude, accuracy: loc.coords.accuracy });
    } catch (e) {
      setPosError(e);
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    locate();
  }, [locate]);

  // Viento y oleaje: se consulta al tener posición y hora de arribo elegida (y cada vez que cambia la hora).
  const posKey = pos ? `${pos.lat.toFixed(2)},${pos.lon.toFixed(2)}` : '';
  const etaIso = etaTouched ? eta.toISOString() : '';
  useEffect(() => {
    if (!pos || !etaIso) return undefined;
    let alive = true;
    setWeatherLoading(true);
    setWeatherError(null);
    api
      .weather(pos.lat, pos.lon, etaIso)
      .then((w) => alive && setWeather(w && w.current ? w : null))
      .catch((e) => {
        if (!alive) return;
        setWeather(null);
        setWeatherError(e.status === 502 ? 'El servicio de pronóstico no respondió.' : e.message);
      })
      .finally(() => alive && setWeatherLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posKey, etaIso]);

  const chooseEta = async () => {
    const picked = await pickTime(eta);
    if (!picked) return;
    const resolved = resolvePickedTime(picked, new Date());
    const v = validateEta(resolved, new Date());
    if (!v.ok) {
      Alert.alert('Hora estimada de arribo', v.error);
      return;
    }
    setEta(resolved);
    setEtaTouched(true);
  };

  // v0.9.2: primero el checklist de equipo; al cerrarlo con "Todo listo" sigue el aviso de pronóstico y el zarpe
  const confirm = () => setChecklistOpen(true);

  const afterChecklist = () => {
    setChecklistOpen(false);
    if (weather && weather.risk === 'no_recomendado') {
      Alert.alert(
        'No se recomienda zarpar',
        `${(weather.reasons || []).join('\n') || 'El pronóstico de viento u oleaje está sobre los límites seguros para kayak.'}\n\n¿Quieres zarpar igual?`,
        [
          { text: 'No zarpo', style: 'cancel' },
          { text: 'Zarpo igual bajo mi responsabilidad', style: 'destructive', onPress: doStart },
        ],
      );
      return;
    }
    doStart();
  };

  const doStart = async () => {
    const v = validateEta(eta, new Date());
    if (!v.ok) {
      Alert.alert('Hora estimada de arribo', `${v.error}\nElige otra hora.`);
      return;
    }
    if (!pos) {
      Alert.alert('Sin posición GPS', 'Necesitamos tu posición para registrar el zarpe.');
      return;
    }
    setBusy(true);
    try {
      const notifOk = await requestNotificationPermission();
      if (!notifOk) {
        Alert.alert(
          'Notificaciones desactivadas',
          'Sin permiso de notificaciones la alarma sólo sonará con la app abierta. Puedes activarlo en Ajustes > Apps > Kayak Seguro > Notificaciones.',
        );
      }
      const r = await api.startTrip(eta.toISOString(), pos.lat, pos.lon, weather || undefined);
      await onStarted(r.trip);
    } catch (e) {
      if (e.status === 409) {
        try {
          const a = await api.activeTrip();
          if (a && a.trip) {
            await onStarted(a.trip);
            return;
          }
        } catch {}
        Alert.alert('Ya tienes un zarpe activo', e.message);
      } else {
        Alert.alert('No se pudo registrar el zarpe', e.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const now = new Date();
  const alarmAt = new Date(eta.getTime() - ALARM_MINUTES_BEFORE * 60000);

  return (
    <View style={styles.root}>
      <Header title="Marcar zarpe" onBack={onBack} />
      <ScrollView contentContainerStyle={[styles.body, styles.bodyMax]}>
        <Card>
          <Text style={styles.label}>1. Tu posición</Text>
          {locating ? (
            <View style={styles.rowCenter}>
              <ActivityIndicator size="large" color={colors.navy} />
              <Text style={[styles.text, { marginLeft: 10 }]}>Buscando señal GPS…</Text>
            </View>
          ) : pos ? (
            <>
              <Text style={styles.value}>{formatUTM(pos.lat, pos.lon)}</Text>
              <Text style={styles.small}>Lat/Lon {formatLatLon(pos.lat, pos.lon)}</Text>
              <Text style={styles.small}>Precisión ± {Math.round(pos.accuracy || 0)} m</Text>
              <BigButton title="Actualizar posición" variant="outline" onPress={locate} />
            </>
          ) : (
            <>
              <Text style={[styles.text, { color: colors.red }]}>{posError ? posError.message : 'Sin posición.'}</Text>
              <BigButton title="Reintentar" variant="secondary" onPress={locate} />
              {posError && posError.code === 'permission' ? (
                <BigButton title="Abrir ajustes" variant="outline" onPress={() => Linking.openSettings()} />
              ) : null}
            </>
          )}
        </Card>

        <Card style={!etaTouched ? styles.attention : null}>
          <Text style={styles.label}>2. Hora estimada de arribo (obligatoria)</Text>
          <Text style={styles.eta}>{formatClockDay(eta, now)}</Text>
          <Text style={styles.small}>En {formatDuration(eta.getTime() - now.getTime())}</Text>
          <BigButton title={etaTouched ? 'Cambiar hora' : 'Elegir hora de arribo'} variant="secondary" onPress={chooseEta} />
          <Text style={styles.small}>
            A las {formatClockDay(alarmAt, now)} sonará la alarma "¿Todo bien en el mar?". Si no confirmas antes de tu hora de arribo, se avisa a tus{' '}
            {contacts.length} {contacts.length === 1 ? 'contacto' : 'contactos'} de emergencia y a los kayakistas a menos de 5 km.
          </Text>
        </Card>

        {pos && etaTouched ? (
          <WeatherCard weather={weather} loading={weatherLoading} error={weatherError} title="3. Viento y oleaje hasta tu arribo" />
        ) : (
          <Card>
            <Text style={styles.label}>3. Viento y oleaje</Text>
            <Text style={styles.small}>Elige tu hora de arribo para ver el pronóstico hasta esa hora.</Text>
          </Card>
        )}
        <Text style={styles.reminder}>
          ⚓ Recuerda: la Capitanía de Puerto puede cerrar el puerto por mal tiempo. Revisa su estado oficial antes de salir.
        </Text>

        {isExpoGo ? <Banner tone="warn" text="En Expo Go la ruta se registra con la app abierta. Déjala abierta en el kayak." /> : null}

        <BigButton
          big
          title="Confirmar zarpe"
          subtitle={
            etaTouched
              ? `Arribo ${formatClockDay(eta, now)}${weather && weather.risk === 'no_recomendado' ? ' · pronóstico en rojo' : ''}`
              : 'Primero elige tu hora de arribo'
          }
          variant={weather && weather.risk === 'no_recomendado' ? 'danger' : 'primary'}
          onPress={confirm}
          loading={busy}
          disabled={!pos || !etaTouched}
        />
      </ScrollView>
      <ZarpeChecklist visible={checklistOpen} onReady={afterChecklist} onCancel={() => setChecklistOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { padding: sizes.pad, paddingBottom: 40 },
  // v0.9: en horizontal el formulario no se estira de lado a lado
  bodyMax: { width: '100%', maxWidth: 720, alignSelf: 'center' },
  label: { fontSize: sizes.font, fontWeight: '700', color: colors.text, marginBottom: 8 },
  value: { fontSize: 17, fontWeight: '700', color: colors.text },
  eta: { fontSize: 32, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
  text: { fontSize: sizes.font, color: colors.text },
  small: { fontSize: sizes.fontSmall, color: colors.textSoft, marginTop: 4, lineHeight: 19 },
  rowCenter: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  attention: { borderColor: colors.orange, borderWidth: 3 },
  reminder: { fontSize: sizes.fontSmall, fontWeight: '600', color: colors.text, marginVertical: 6, lineHeight: 19 },
});
