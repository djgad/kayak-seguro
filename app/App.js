// Kayak Seguro — raíz de la app. Navegación simple por estado (sin librería de navegación).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Linking, StatusBar as RNStatusBar, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';

import { api, auth, connectRealtime, disconnectRealtime, isConfigured, isRealtimeConnected, onConnectionStatus } from './src/data';
import * as storage from './src/storage';
import {
  addPointListener,
  addQueueListener,
  flushQueue,
  getLastKnownPoint,
  startTracking,
  stopTracking,
} from './src/location';
import { cancelTripAlarms, notifyNow, scheduleTripAlarms } from './src/notifications';
import { pickTime } from './src/timePicker';
import { formatUTM, haversineMeters } from './src/lib/utm';
import {
  alarmMode,
  buildSosWhatsAppMessage,
  emergencyReasonShort,
  formatClock,
  formatDistance,
  nearbyEmergencyTitle,
  resolvePickedTime,
  validateEta,
  whatsappUrl,
  buildWhatsAppMessage,
  onlineBadgeText,
  parseHeartbeat,
} from './src/logic';
import { colors } from './src/theme';
import { addSosListener, cancelPendingSos, resumeSos, retrySosNow, sendSos, setSosSentHandler } from './src/sos';
import { addCatch, addCatchQueueListener, flushCatches, queuedToCatch } from './src/catches';
import { startCapsizeMonitor } from './src/capsize';
import { listZones, rangesOfZones } from './src/tiles';
import { addSosAlarmListener, startSosAlarm, stopSosAlarm } from './src/sosAlarm';

import LoginScreen from './src/screens/LoginScreen';
import SettingsScreen from './src/screens/SettingsScreen';
import SetupScreen from './src/screens/SetupScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import ContactsScreen from './src/screens/ContactsScreen';
import ZarpeScreen from './src/screens/ZarpeScreen';
import TripScreen from './src/screens/TripScreen';
import OfflineMapsScreen from './src/screens/OfflineMapsScreen';
import LogbookScreen from './src/screens/LogbookScreen';
import ReturnHomeScreen from './src/screens/ReturnHomeScreen';
import SosWhatsAppPanel from './src/components/SosWhatsAppPanel';
import { AlarmModal, EmergencyModal } from './src/components/Alerts';
import CapsizePrompt from './src/components/CapsizePrompt';
import SosPendingModal from './src/components/SosPendingModal';
import CatchForm from './src/components/CatchForm';

const OPEN_STATUSES = ['active', 'alarm', 'returning', 'emergency'];
const NEARBY_POLL_MS = 10000;
const TRIP_POLL_MS = 15000;
const HEARTBEAT_MS = 60000;
const NO_SOS_WA = { active: false, kind: null, opened: [] };

const callArmada = () => Linking.openURL('tel:137').catch(() => Alert.alert('Llamar', 'No se pudo abrir el teléfono. Marca 137 (Emergencias Marítimas).'));

function sameEmergency(a, b) {
  if (!a || !b) return false;
  if (a.tripId && b.tripId) return a.tripId === b.tripId;
  return !!a.userName && a.userName === b.userName;
}

function utmTextOf(pos) {
  if (!pos) return null;
  if (typeof pos.lat === 'number' && typeof pos.lon === 'number') {
    try {
      return formatUTM(pos.lat, pos.lon);
    } catch {}
  }
  return typeof pos.utm === 'string' ? pos.utm : null;
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [screen, setScreen] = useState('login');
  const [settingsReturn, setSettingsReturn] = useState('login');
  const [token, setTokenState] = useState(null);
  const [user, setUserState] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [trip, setTrip] = useState(null);
  const [track, setTrack] = useState([]);
  const [myPos, setMyPos] = useState(null);
  const [kayakers, setKayakers] = useState([]);
  const [connected, setConnected] = useState(false);
  const [queued, setQueued] = useState(0);
  const [trackingNote, setTrackingNote] = useState(null);
  const [now, setNow] = useState(() => new Date());
  const [busy, setBusy] = useState(false);
  const [snoozeUntil, setSnoozeUntil] = useState(0);
  const [emergency, setEmergency] = useState(null);
  const [mapFocus, setMapFocus] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  // v2
  const [tripCatches, setTripCatches] = useState([]);
  const [catchQueue, setCatchQueue] = useState([]);
  const [catchFormOpen, setCatchFormOpen] = useState(false);
  const [catchSaving, setCatchSaving] = useState(false);
  const [zones, setZones] = useState([]);
  const [sosPending, setSosPendingState] = useState(null);
  const [showSosPending, setShowSosPending] = useState(false);
  const [capsize, setCapsize] = useState({ enabled: true, sensitivity: 'media' });
  const [capsizeDetection, setCapsizeDetection] = useState(null);
  const [emergencyHidden, setEmergencyHidden] = useState(null);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [subReturn, setSubReturn] = useState('dashboard');
  // v4
  const [online, setOnline] = useState(null); // { online, atSea, at } de kayak_heartbeat()
  const [alarmPlaying, setAlarmPlaying] = useState(false);
  const [sosWa, setSosWa] = useState(NO_SOS_WA); // WhatsApp abierto en este SOS (para "Enviar también a …")
  const [waNote, setWaNote] = useState(false); // nota de WhatsApp Business (se muestra una sola vez)
  const [nearbyHidden, setNearbyHidden] = useState(null); // aviso de kayakista cercano cerrado con ✕

  // Refs para los manejadores de tiempo real / GPS (evitan cierres con estado viejo)
  const tripRef = useRef(null);
  const userRef = useRef(null);
  const myPosRef = useRef(null);
  const scheduledKey = useRef('');
  const lastNearbyRef = useRef(null);
  const emergencyRef = useRef(null);
  emergencyRef.current = emergency;
  tripRef.current = trip;
  userRef.current = user;
  myPosRef.current = myPos;

  // ---------- Zarpe: aplicar estado del servidor ----------
  const endTripLocal = useCallback(async () => {
    await stopTracking();
    await cancelTripAlarms();
    await storage.setStoredTrip(null);
    scheduledKey.current = '';
    setTrip(null);
    setTrack([]);
    setTrackingNote(null);
    setSnoozeUntil(0);
    setTripCatches([]);
    setCapsizeDetection(null);
    setEmergencyHidden(null);
    stopSosAlarm();
    setSosWa(NO_SOS_WA);
  }, []);

  const applyTrip = useCallback(
    async (t) => {
      if (!t || !OPEN_STATUSES.includes(t.status)) {
        if (tripRef.current && (!t || t.id === tripRef.current.id)) await endTripLocal();
        return;
      }
      setTrip((prev) => ({ ...(prev && prev.id === t.id ? prev : {}), ...t, track: undefined }));
      await storage.setStoredTrip(t);
      const group = t.status === 'active' || t.status === 'alarm' ? 'on' : t.status === 'returning' ? 'ret' : 'off';
      const key = `${t.id}|${t.eta}|${group}|${t.returnDeadline || ''}`;
      if (key !== scheduledKey.current) {
        scheduledKey.current = key;
        if (group === 'off') await cancelTripAlarms();
        else await scheduleTripAlarms(t);
      }
    },
    [endTripLocal],
  );

  const beginTracking = useCallback(async (t) => {
    try {
      const r = await startTracking(t.id);
      setTrackingNote(r.note);
    } catch (e) {
      setTrackingNote(e.message);
      Alert.alert('GPS', e.message);
    }
  }, []);

  const loadTrack = useCallback(async (tripId) => {
    try {
      const r = await api.getTrip(tripId);
      if (r && r.trip && Array.isArray(r.trip.track)) {
        setTrack((prev) => (r.trip.track.length >= prev.length ? r.trip.track.map((p) => ({ lat: p.lat, lon: p.lon })) : prev));
      }
    } catch {}
  }, []);

  const loadCatches = useCallback(async (tripId) => {
    try {
      const r = await api.tripCatches(tripId);
      if (r && Array.isArray(r.catches)) setTripCatches(r.catches);
    } catch {}
  }, []);

  const syncCatches = useCallback(async () => {
    const done = await flushCatches().catch(() => []);
    const t = tripRef.current;
    const saved = (done || []).map((d) => d.saved).filter((c) => c && t && c.tripId === t.id);
    if (saved.length) setTripCatches((prev) => [...saved, ...prev.filter((p) => !saved.some((x) => x.id === p.id))]);
  }, []);

  const reloadZones = useCallback(async () => {
    setZones(await listZones());
  }, []);

  const loadNearby = useCallback(async () => {
    const p = myPosRef.current;
    if (!p) return;
    try {
      const r = await api.nearby(p.lat, p.lon, 5);
      const me = userRef.current && (userRef.current.id || userRef.current._id);
      setKayakers(((r && r.kayakers) || []).filter((k) => k.userId !== me));
    } catch {}
  }, []);

  // ---------- Sesión ----------
  const loadMe = useCallback(async () => {
    const r = await api.me();
    if (r.user) {
      setUserState(r.user);
      await storage.setUser(r.user);
    }
    setContacts(r.contacts || []);
    if (r.activeTrip && OPEN_STATUSES.includes(r.activeTrip.status)) {
      const wasTracking = tripRef.current && tripRef.current.id === r.activeTrip.id;
      await applyTrip(r.activeTrip);
      if (!wasTracking) {
        await beginTracking(r.activeTrip);
        loadTrack(r.activeTrip.id);
        loadCatches(r.activeTrip.id);
      }
      return r.activeTrip;
    }
    if (tripRef.current) await endTripLocal();
    return null;
  }, [applyTrip, beginTracking, loadTrack, loadCatches, endTripLocal]);

  const loggingOut = useRef(false);
  const logoutLocal = useCallback(async ({ remote = true } = {}) => {
    if (loggingOut.current) return;
    loggingOut.current = true;
    try {
      await endTripLocal();
      disconnectRealtime();
      if (remote) await auth.signOut();
      await cancelPendingSos();
      stopSosAlarm();
      await storage.clearSession();
      setTokenState(null);
      setUserState(null);
      setContacts([]);
      setKayakers([]);
      setScreen('login');
    } finally {
      loggingOut.current = false;
    }
  }, [endTripLocal]);

  // Arranque: rehidratación
  useEffect(() => {
    (async () => {
      reloadZones().catch(() => {});
      storage.getCapsizeSettings().then((c) => setCapsize((prev) => ({ ...prev, ...c }))).catch(() => {});
      if (!isConfigured) {
        setBooting(false);
        return;
      }
      const session = await auth.getSession();
      if (!session) {
        setBooting(false);
        return;
      }
      setTokenState(session.access_token);
      const cachedUser = await storage.getUser();
      setUserState(cachedUser && cachedUser.id === session.user.id ? cachedUser : { id: session.user.id, email: session.user.email, name: '' });
      try {
        const active = await loadMe();
        setScreen(active ? 'trip' : 'dashboard');
      } catch (e) {
        if (e.status === 401) {
          await logoutLocal();
        } else {
          // Sin conexión: si había un zarpe guardado, seguimos registrando la ruta igual.
          const stored = await storage.getStoredTrip();
          if (stored && OPEN_STATUSES.includes(stored.status)) {
            setTrip(stored);
            scheduledKey.current = '';
            await beginTracking(stored);
            setScreen('trip');
          } else {
            setScreen('dashboard');
          }
          Alert.alert('Sin conexión', e.message);
        }
      } finally {
        setBooting(false);
        resumeSos().catch(() => {});
        syncCatches();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // GPS -> estado (posición propia y ruta)
  useEffect(() => {
    const offPoint = addPointListener((p) => {
      setMyPos(p);
      if (tripRef.current) setTrack((prev) => [...prev, { lat: p.lat, lon: p.lon }]);
    });
    const offQueue = addQueueListener(setQueued);
    const offConn = onConnectionStatus(setConnected);
    const offSos = addSosListener(setSosPendingState);
    const offCatchQ = addCatchQueueListener(setCatchQueue);
    const offAlarm = addSosAlarmListener(setAlarmPlaying);
    storage.peekQueue().then((q) => setQueued(q.length));
    const appSub = AppState.addEventListener('change', (st) => setAppActive(st === 'active'));
    return () => {
      offPoint();
      offQueue();
      offConn();
      offSos();
      offCatchQ();
      offAlarm();
      appSub.remove();
    };
  }, []);

  // Cuando un SOS que estaba en cola por fin llega al servidor
  const applyTripRef = useRef(applyTrip);
  applyTripRef.current = applyTrip;
  useEffect(() => {
    setSosSentHandler((t) => {
      setShowSosPending(false);
      setEmergencyHidden(null);
      applyTripRef.current(t);
    });
    return () => setSosSentHandler(null);
  }, []);

  // Sesión de Supabase: si se cierra (o vence sin poder renovarse) se limpia el teléfono
  useEffect(() => {
    const off = auth.onChange((event, session) => {
      if (event === 'SIGNED_OUT' && userRef.current) logoutLocal({ remote: false });
      else if (session && (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')) setTokenState(session.access_token);
    });
    return off;
  }, [logoutLocal]);

  // Tiempo real (Supabase Realtime + avisos en la tabla alerts, con sondeo de respaldo)
  const refreshActiveTrip = useCallback(() => {
    if (!tripRef.current) return;
    api.activeTrip().then((r) => applyTrip(r && r.trip ? r.trip : null)).catch(() => {});
  }, [applyTrip]);

  const handlersRef = useRef({});
  handlersRef.current = {
    onConnect: () => {
      flushQueue();
      syncCatches();
      retrySosNow().catch(() => {});
      if (tripRef.current) {
        refreshActiveTrip();
        loadNearby();
      }
    },
    onPoll: () => {
      // Sin Realtime: se consulta el zarpe cada 15 s (los avisos los consulta data.js)
      if (tripRef.current && !isRealtimeConnected()) refreshActiveTrip();
    },
    onTripChange: (t) => {
      // Sólo nos interesa el zarpe que este teléfono está registrando
      if (!t || !tripRef.current || t.id !== tripRef.current.id) return;
      if (t.status === 'arrived') endTripLocal();
      else applyTrip({ ...tripRef.current, ...t });
    },
    onTripAlarm: (t, minutesLeft, kind) => {
      if (!t || !tripRef.current || t.id !== tripRef.current.id) return;
      // El aviso puede llegar atrasado (sondeo): se usa el estado actual del zarpe, no el del aviso
      refreshActiveTrip();
      if (kind === 'arrival_check') {
        setSnoozeUntil(0);
        if (AppState.currentState !== 'active') notifyNow('¿Ya llegaste a tierra?', 'Abre Kayak Seguro y marca "Llegué a tierra" o pide más tiempo.', { kind: 'return_check' });
      }
    },
    onEmergencyResolved: (p) => {
      if (!p || (tripRef.current && p.tripId === tripRef.current.id)) return; // el propio zarpe llega por trip:update
      const who = p.userName || 'El kayakista';
      const text = p.reason === 'safe' ? `${who} está a salvo (falsa alarma)` : `${who} llegó bien a tierra`;
      const cur = emergencyRef.current;
      setNearbyHidden((h) => (h && sameEmergency(h, p) ? null : h));
      if (cur && sameEmergency(cur, p)) setEmergency({ ...cur, resolved: p });
      else if (sameEmergency(lastNearbyRef.current, p)) Alert.alert('Emergencia resuelta', `✅ ${text}.`);
      if (AppState.currentState !== 'active') notifyNow(`✅ ${text}`, 'La emergencia cercana se resolvió.', { kind: 'resolved' });
    },
    onEmergencyNearby: async (payload) => {
      const pos = payload.lastPosition || {};
      let mine = myPosRef.current;
      if (!mine) mine = await getLastKnownPoint();
      const distanceM =
        mine && typeof pos.lat === 'number' ? haversineMeters(mine.lat, mine.lon, pos.lat, pos.lon) : undefined;
      const alert = { ...payload, lastPosition: { ...pos, utmText: utmTextOf(pos) }, distanceM, receivedAt: Date.now() };
      lastNearbyRef.current = alert;
      setNearbyHidden((h) => (h && sameEmergency(h, alert) ? null : h));
      setEmergency(alert);
      if (AppState.currentState !== 'active') {
        notifyNow(
          `🚨 ${nearbyEmergencyTitle(payload.userName, payload.reason)} (${emergencyReasonShort(payload.reason)})`,
          `Última posición: ${alert.lastPosition.utmText || '—'}${typeof distanceM === 'number' ? ` (a ${formatDistance(distanceM)} de ti)` : ''}`,
          { kind: 'emergency' },
        );
      }
    },
  };

  const userId = token && user ? user.id : null;
  useEffect(() => {
    if (!userId) return undefined;
    const proxy = {};
    ['onConnect', 'onPoll', 'onTripChange', 'onTripAlarm', 'onEmergencyNearby', 'onEmergencyResolved'].forEach((k) => {
      proxy[k] = (...args) => handlersRef.current[k] && handlersRef.current[k](...args);
    });
    connectRealtime(userId, proxy);
    return () => disconnectRealtime();
  }, [userId]);

  // Kayakistas cercanos: cada 10 s mientras se ve la pantalla del zarpe
  const onTripScreen = screen === 'trip' && !!trip;
  useEffect(() => {
    if (!onTripScreen || !appActive) return undefined;
    loadNearby();
    const iv = setInterval(loadNearby, NEARBY_POLL_MS);
    return () => clearInterval(iv);
  }, [onTripScreen, appActive, loadNearby]);

  // v4: usuarios en línea — kayak_heartbeat() al abrir y cada 60 s con la app en primer plano (errores: se mantiene el último valor)
  useEffect(() => {
    if (!token || !appActive) return undefined;
    let alive = true;
    const beat = () =>
      api
        .heartbeat()
        .then((r) => alive && setOnline((prev) => parseHeartbeat(r, prev)))
        .catch(() => {});
    beat();
    const iv = setInterval(beat, HEARTBEAT_MS);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [token, appActive]);

  // Reintento periódico de la cola y sincronización al volver a primer plano
  useEffect(() => {
    if (!token) return undefined;
    const iv = setInterval(() => {
      storage.peekQueue().then((q) => {
        if (q.length) flushQueue();
      });
      storage.getCatchQueue().then((q) => {
        if (q.length) syncCatches();
      });
    }, 30000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        flushQueue();
        refreshActiveTrip();
      }
    });
    return () => {
      clearInterval(iv);
      sub.remove();
    };
  }, [token, refreshActiveTrip, syncCatches]);

  // Al tocar una notificación de alarma, ir a la pantalla del zarpe
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      const data = resp && resp.notification && resp.notification.request.content.data;
      if (data && ['alarm', 'eta', 'emergency', 'return_check', 'return_deadline', 'capsize'].includes(data.kind) && tripRef.current) setScreen('trip');
    });
    return () => sub.remove();
  }, []);

  // Reloj (cuenta regresiva / alarma local) sólo con zarpe activo
  useEffect(() => {
    if (!trip) return undefined;
    const iv = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(iv);
  }, [trip]);

  // Primera carga de kayakistas cercanos al tener posición en el zarpe
  const nearbyLoaded = useRef(false);
  useEffect(() => {
    if (trip && myPos && !nearbyLoaded.current) {
      nearbyLoaded.current = true;
      loadNearby();
    }
    if (!trip) nearbyLoaded.current = false;
  }, [trip, myPos, loadNearby]);

  // Botón atrás de Android
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'settings') {
        setScreen(settingsReturn);
        return true;
      }
      if (screen === 'ar') {
        setScreen(tripRef.current ? 'trip' : 'dashboard');
        return true;
      }
      if (screen === 'offline' || screen === 'logbook') {
        setScreen(subReturn === 'trip' && tripRef.current ? 'trip' : 'dashboard');
        return true;
      }
      if (screen === 'contacts' || screen === 'zarpe' || screen === 'trip') {
        setScreen('dashboard');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [screen, settingsReturn, subReturn]);

  // ---------- Detección de vuelco (sólo con zarpe abierto y la app en primer plano) ----------
  const tripId = trip ? trip.id : null;
  const tripStatus = trip ? trip.status : null;
  useEffect(() => {
    if (!tripId || tripStatus === 'emergency' || !capsize.enabled || !appActive || capsizeDetection) return undefined;
    let stop = null;
    let alive = true;
    startCapsizeMonitor({
      sensitivity: capsize.sensitivity,
      onDetect: (d) => {
        setCapsizeDetection({ ...d, at: Date.now() });
        notifyNow('¿Estás bien?', 'Se detectó un posible vuelco. Responde en Kayak Seguro o se enviará un SOS en 60 segundos.', { kind: 'capsize' });
      },
    })
      .then((fn) => {
        if (!alive) {
          if (fn) fn();
          return;
        }
        stop = fn;
        setCapsize((c) => (c.unavailable === !fn ? c : { ...c, unavailable: !fn }));
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (stop) stop();
    };
  }, [tripId, tripStatus, capsize.enabled, capsize.sensitivity, appActive, capsizeDetection]);

  // Memorizados: el reloj re-renderiza cada segundo y el mapa no debe redibujar capturas/teselas cada vez.
  const tripCatchList = useMemo(
    () => (tripId ? [...catchQueue.filter((q) => q.tripId === tripId).map(queuedToCatch), ...tripCatches] : []),
    [tripId, catchQueue, tripCatches],
  );
  const offlineRanges = useMemo(() => rangesOfZones(zones), [zones]);

  const onCapsizeChange = (patch) => {
    setCapsize((c) => ({ ...c, ...patch }));
    storage.setCapsizeSettings(patch).catch(() => {});
  };

  // ---------- Acciones ----------
  const onLoggedIn = async (tk, u) => {
    if (u) await storage.setUser(u);
    setTokenState(tk);
    setUserState(u || null);
    try {
      const active = await loadMe();
      setScreen(active ? 'trip' : 'dashboard');
    } catch (e) {
      setScreen('dashboard');
    }
  };

  const onTripStarted = async (t) => {
    setTripCatches([]);
    setTrack(t.lastPosition && typeof t.lastPosition.lat === 'number' ? [{ lat: t.lastPosition.lat, lon: t.lastPosition.lon }] : []);
    await applyTrip(t);
    await beginTracking(t);
    setScreen('trip');
  };

  const whatsappFallback = () => {
    const t = tripRef.current;
    const c = contacts[0];
    if (!t || !c) return;
    const p = myPosRef.current || t.lastPosition;
    const text = buildWhatsAppMessage({
      name: user && user.name,
      utm: utmTextOf(p),
      lat: p && p.lat,
      lon: p && p.lon,
      departedAt: t.departedAt,
      eta: t.eta,
      reportUrl: t.reportUrl,
    });
    Linking.openURL(whatsappUrl(c.phone, text)).catch(() => {});
  };

  const doConfirm = async (newEta) => {
    const t = tripRef.current;
    if (!t) return;
    setBusy(true);
    try {
      const r = await api.confirm(t.id, newEta ? newEta.toISOString() : undefined);
      await applyTrip(r.trip);
      setSnoozeUntil(0);
      Alert.alert(
        '¡Confirmado!',
        r.trip && r.trip.status === 'returning' && r.trip.returnDeadline
          ? `${newEta ? `Nueva hora de llegada: ${formatClock(newEta)}. ` : 'Buen regreso a tierra. '}Marca "Llegué a tierra" antes de las ${formatClock(r.trip.returnDeadline)}; si no, se avisará a tus contactos.`
          : newEta
            ? `Nueva hora estimada de arribo: ${formatClock(newEta)}.`
            : 'Buen regreso a tierra. Marca "Llegué a tierra" al llegar.',
      );
    } catch (e) {
      // Que la alarma no bloquee la pantalla mientras el usuario busca señal o usa WhatsApp
      setSnoozeUntil(Date.now() + 60000);
      Alert.alert(
        'No se pudo confirmar',
        `${e.message}\n\nEl servidor todavía no sabe que estás bien. Reintenta o avisa directamente por WhatsApp.`,
        [
          { text: 'Avisar por WhatsApp', onPress: whatsappFallback },
          { text: 'Reintentar', onPress: () => doConfirm(newEta) },
        ],
      );
    } finally {
      setBusy(false);
    }
  };

  const confirmWithNewEta = async () => {
    const t = tripRef.current;
    if (!t) return;
    const base = new Date(Math.max(Date.now(), new Date(t.eta).getTime()) + 60 * 60000);
    const picked = await pickTime(base);
    if (!picked) return;
    const eta = resolvePickedTime(picked, new Date());
    const v = validateEta(eta, new Date());
    if (!v.ok) {
      Alert.alert('Nueva hora de arribo', v.error);
      return;
    }
    await doConfirm(eta);
  };

  const doArrive = () => {
    const t = tripRef.current;
    if (!t) return;
    Alert.alert('¿Llegaste a tierra?', 'Se cerrará tu zarpe y dejará de registrarse la ruta.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Sí, llegué',
        onPress: async () => {
          setBusy(true);
          try {
            await Promise.race([flushQueue(), new Promise((r) => setTimeout(r, 8000))]);
            await api.arrive(t.id);
            await endTripLocal();
            setScreen('dashboard');
            Alert.alert('¡Bienvenido a tierra!', 'Tu zarpe quedó cerrado.');
          } catch (e) {
            Alert.alert('No se pudo cerrar el zarpe', `${e.message}\nIntenta de nuevo cuando tengas señal.`);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  // ---------- v2: SOS, falsa alarma, capturas ----------
  const currentPoint = async () => myPosRef.current || (await getLastKnownPoint()) || (tripRef.current && tripRef.current.lastPosition) || null;

  // Abre WhatsApp con el mensaje SOS listo para `contact` (el usuario sólo presiona Enviar).
  // La app nunca envía el mensaje sola; el envío automático necesita WhatsApp Business (pendiente).
  const whatsappSos = async (contact, kindArg, pointArg) => {
    const t = tripRef.current;
    const c = contact || contacts[0];
    if (!c) {
      Alert.alert('Sin contactos', 'No tienes contactos de emergencia guardados. Llama al 137.');
      return;
    }
    const p = pointArg || (await currentPoint());
    const kind = kindArg || sosWa.kind || (sosPending && sosPending.kind) || (t && t.emergencyReason === 'vuelco' ? 'vuelco' : 'manual');
    const text = buildSosWhatsAppMessage({
      name: user && user.name,
      utm: utmTextOf(p),
      lat: p && p.lat,
      lon: p && p.lon,
      kind,
      reportUrl: t && t.reportUrl,
    });
    setSosWa((prev) => ({ active: true, kind, opened: prev.opened.includes(c.phone) ? prev.opened : [...prev.opened, c.phone] }));
    Linking.openURL(whatsappUrl(c.phone, text)).catch(() => Alert.alert('WhatsApp', 'No se pudo abrir WhatsApp. ¿Está instalado en este teléfono? Llama al 137.'));
  };

  const doSos = async (kind = 'manual') => {
    const t = tripRef.current;
    if (!t) return;
    // v4: alarma sonora en bucle + vibración desde el primer instante
    startSosAlarm();
    setSosWa({ active: true, kind, opened: [] });
    storage
      .getWaNoteShown()
      .then((shown) => {
        if (!shown) {
          setWaNote(true);
          storage.setWaNoteShown().catch(() => {});
        }
      })
      .catch(() => {});
    const p = await currentPoint();
    const sending = sendSos({ tripId: t.id, lat: p && p.lat, lon: p && p.lon, kind });
    // v4: abrir WhatsApp con el SOS listo para el primer contacto (el usuario presiona Enviar)
    if (contacts[0]) whatsappSos(contacts[0], kind, p);
    const r = await sending;
    if (r.ok && r.trip) {
      setEmergencyHidden(null);
      await applyTrip(r.trip);
    } else if (r.queued || (r.error && !r.dropped)) {
      setShowSosPending(true);
    } else if (r.error) {
      Alert.alert('No se pudo enviar el SOS', `${r.error.message}\nLlama al 137 o avisa por WhatsApp.`, [
        { text: 'Llamar 137', onPress: callArmada },
        { text: 'WhatsApp', onPress: () => whatsappSos() },
        { text: 'Cerrar', style: 'cancel', onPress: stopSosAlarm },
      ]);
    }
  };

  const doSafe = async () => {
    const t = tripRef.current;
    if (!t) return;
    const picked = await pickTime(new Date(Date.now() + 60 * 60000));
    if (!picked) return;
    const eta = resolvePickedTime(picked, new Date());
    const v = validateEta(eta, new Date());
    if (!v.ok) {
      Alert.alert('Nueva hora de arribo', v.error);
      return;
    }
    setBusy(true);
    try {
      const r = await api.safe(t.id, eta.toISOString());
      setEmergencyHidden(null);
      stopSosAlarm();
      setSosWa(NO_SOS_WA);
      await applyTrip(r.trip);
      Alert.alert('Avisado', `Se avisó a tus contactos y a los kayakistas cercanos que estás a salvo. Nueva hora estimada de arribo: ${formatClock(eta)}.`);
    } catch (e) {
      Alert.alert('No se pudo avisar', `${e.message}\n\nTus contactos todavía creen que hay una emergencia. Reintenta o avísales por WhatsApp.`, [
        { text: 'Cerrar', style: 'cancel' },
        { text: 'Reintentar', onPress: doSafe },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const saveCatch = async (value) => {
    const t = tripRef.current;
    if (!t) return;
    const p = await currentPoint();
    if (!p || typeof p.lat !== 'number') {
      Alert.alert('Sin posición GPS', 'Espera a tener señal GPS para registrar la captura.');
      return;
    }
    setCatchSaving(true);
    try {
      const data = { ...value, lat: p.lat, lon: p.lon, t: new Date().toISOString() };
      const r = await addCatch(t.id, data);
      if (r.saved) setTripCatches((prev) => [r.saved, ...prev]);
      setCatchFormOpen(false);
      if (r.queued) Alert.alert('Captura guardada', 'Sin señal: quedó guardada en el teléfono y se enviará cuando haya conexión.');
    } catch (e) {
      Alert.alert('No se pudo guardar la captura', e.message);
    } finally {
      setCatchSaving(false);
    }
  };

  const openSub = (name, from) => {
    setSubReturn(from);
    setScreen(name);
  };
  const closeSub = () => setScreen(subReturn === 'trip' && tripRef.current ? 'trip' : 'dashboard');

  const onLogout = () => {
    Alert.alert(
      'Cerrar sesión',
      trip ? 'Tienes un zarpe activo. Si cierras sesión se deja de registrar tu ruta (Kayak Seguro igual avisará a tus contactos si no llegas).' : '¿Cerrar sesión?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Cerrar sesión', style: 'destructive', onPress: () => logoutLocal() },
      ],
    );
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      const active = await loadMe();
      if (active) setScreen('trip');
    } catch (e) {
      if (e.status === 401) await logoutLocal();
      else Alert.alert('Sin conexión', e.message);
    } finally {
      setRefreshing(false);
    }
  };

  const openSettings = (from) => {
    setSettingsReturn(from);
    setScreen('settings');
  };

  const onEmergencyMap = () => {
    const a = emergency;
    setEmergency(null);
    const p = a && a.lastPosition;
    if (!p || typeof p.lat !== 'number') return;
    if (tripRef.current) {
      setMapFocus({ lat: p.lat, lon: p.lon, label: `${a.userName || 'Kayakista'}: última posición`, key: Date.now() });
      setScreen('trip');
    } else {
      Linking.openURL(`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=15/${p.lat}/${p.lon}`).catch(() => {});
    }
  };

  // ---------- Render ----------
  const mode = alarmMode(trip, now);
  const emergencyKey = trip ? `${trip.id}|${trip.emergencyAt || ''}|${trip.emergencyReason || ''}` : '';
  const alarmVisible =
    !!mode &&
    !emergency &&
    !capsizeDetection &&
    (mode === 'emergency' ? emergencyHidden !== emergencyKey : now.getTime() >= snoozeUntil);
  const sosModalVisible = !!sosPending && showSosPending && !!trip && trip.status !== 'emergency' && !capsizeDetection;

  const waPanel = (dark = true) => (
    <SosWhatsAppPanel contacts={contacts} wa={sosWa} onSend={(c) => whatsappSos(c)} showBusinessNote={waNote} dark={dark} />
  );

  let content;
  if (booting) {
    content = (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.orange} />
        <Text style={styles.bootText}>Kayak Seguro</Text>
      </View>
    );
  } else if (!isConfigured) {
    content = <SetupScreen />;
  } else if (screen === 'settings') {
    content = <SettingsScreen onBack={() => setScreen(token ? settingsReturn : 'login')} loggedIn={!!token} />;
  } else if (!token) {
    content = <LoginScreen onLoggedIn={onLoggedIn} onOpenSettings={() => openSettings('login')} />;
  } else if (screen === 'contacts') {
    content = <ContactsScreen contacts={contacts} onBack={() => setScreen('dashboard')} onSaved={setContacts} />;
  } else if (screen === 'offline') {
    content = <OfflineMapsScreen myPos={myPos} zones={zones} onZonesChanged={reloadZones} onBack={closeSub} />;
  } else if (screen === 'logbook') {
    content = <LogbookScreen onBack={closeSub} offlineRanges={offlineRanges} />;
  } else if (screen === 'ar' && trip) {
    content = <ReturnHomeScreen trip={trip} track={track} myPos={myPos} onBack={() => setScreen('trip')} />;
  } else if (screen === 'zarpe') {
    content = <ZarpeScreen contacts={contacts} onBack={() => setScreen('dashboard')} onStarted={onTripStarted} />;
  } else if (screen === 'trip' && trip) {
    content = (
      <TripScreen
        trip={trip}
        user={user}
        contacts={contacts}
        myPos={myPos}
        track={track}
        kayakers={kayakers}
        connected={connected}
        queued={queued}
        trackingNote={trackingNote}
        now={now}
        mapFocus={mapFocus}
        busy={busy}
        onConfirm={() => doConfirm()}
        onConfirmNewEta={confirmWithNewEta}
        onArrive={doArrive}
        onBack={() => setScreen('dashboard')}
        catches={tripCatchList}
        offlineRanges={offlineRanges}
        sosPending={sosPending}
        onSos={() => doSos('manual')}
        onShowSosPending={() => setShowSosPending(true)}
        onSafe={doSafe}
        onCall137={callArmada}
        onShowEmergency={() => setEmergencyHidden(null)}
        capsize={capsize}
        onCapsizeChange={onCapsizeChange}
        onAddCatch={() => setCatchFormOpen(true)}
        onOfflineMaps={() => openSub('offline', 'trip')}
        onlineText={onlineBadgeText(online)}
        onReturnHome={() => setScreen('ar')}
        emergencyHidden={emergencyHidden === emergencyKey}
        nearbyHidden={nearbyHidden}
        onShowNearby={() => {
          setEmergency(nearbyHidden);
          setNearbyHidden(null);
        }}
        onDropNearby={() => setNearbyHidden(null)}
        alarmPlaying={alarmPlaying}
        onStopAlarm={stopSosAlarm}
        waPanel={sosWa.active ? waPanel(false) : null}
      />
    );
  } else {
    content = (
      <DashboardScreen
        user={user}
        contacts={contacts}
        trip={trip}
        connected={connected}
        queued={queued}
        refreshing={refreshing}
        onRefresh={onRefresh}
        onZarpe={() => {
          if (!contacts.length) {
            Alert.alert('Contactos de emergencia', 'Agrega al menos un contacto de emergencia antes de zarpar.');
            setScreen('contacts');
            return;
          }
          setScreen('zarpe');
        }}
        onOpenTrip={() => setScreen('trip')}
        onContacts={() => setScreen('contacts')}
        onSettings={() => openSettings('dashboard')}
        onLogout={onLogout}
        onLogbook={() => openSub('logbook', 'dashboard')}
        onOfflineMaps={() => openSub('offline', 'dashboard')}
        offlineZones={zones.length}
        onlineText={onlineBadgeText(online)}
      />
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.content}>{content}</View>
      <AlarmModal
        visible={alarmVisible}
        mode={mode}
        trip={trip}
        now={now}
        busy={busy}
        onConfirm={() => doConfirm()}
        onConfirmNewEta={confirmWithNewEta}
        onArrive={doArrive}
        onSafe={doSafe}
        onCall137={callArmada}
        onHide={() => {
          // ✕ Cerrar: sólo oculta la ventana (la emergencia sigue activa) y apaga la alarma
          stopSosAlarm();
          setEmergencyHidden(emergencyKey);
          if (screen !== 'ar') setScreen('trip');
        }}
        onSnooze={() => setSnoozeUntil(Date.now() + 5 * 60000)}
        alarmPlaying={alarmPlaying}
        onStopAlarm={stopSosAlarm}
        waPanel={sosWa.active ? waPanel(true) : null}
        sosSession={sosWa.active}
      />
      <SosPendingModal
        visible={sosModalVisible}
        pending={sosPending}
        alarmPlaying={alarmPlaying}
        onStopAlarm={stopSosAlarm}
        waPanel={waPanel(true)}
        onCall137={callArmada}
        onRetry={() => retrySosNow().catch(() => {})}
        onCancelSos={() =>
          Alert.alert('Cancelar SOS', 'El SOS todavía no llegó al servidor. ¿Cancelarlo? (si ya avisaste por WhatsApp, avísales que estás bien)', [
            { text: 'No', style: 'cancel' },
            {
              text: 'Sí, cancelar',
              style: 'destructive',
              onPress: () => {
                cancelPendingSos();
                stopSosAlarm();
                setSosWa(NO_SOS_WA);
                setShowSosPending(false);
              },
            },
          ])
        }
        onHide={() => {
          stopSosAlarm();
          setShowSosPending(false);
        }}
      />
      <CapsizePrompt
        detection={capsizeDetection}
        onOk={() => setCapsizeDetection(null)}
        onHelp={() => {
          setCapsizeDetection(null);
          doSos('vuelco');
        }}
      />
      <CatchForm
        visible={catchFormOpen}
        saving={catchSaving}
        positionText={myPos ? utmTextOf(myPos) : null}
        onCancel={() => setCatchFormOpen(false)}
        onSave={saveCatch}
      />
      <EmergencyModal
        alert={emergency}
        onShowMap={onEmergencyMap}
        onShowReport={() => {
          const url = emergency && emergency.reportUrl;
          if (url) Linking.openURL(url).catch(() => Alert.alert('Informe', 'No se pudo abrir el informe.'));
        }}
        onDismiss={() => setEmergency(null)}
        onHide={() => {
          const a = emergency;
          setEmergency(null);
          if (a && !a.resolved) setNearbyHidden(a);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.navy, paddingTop: RNStatusBar.currentHeight || 24 },
  content: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.navy },
  bootText: { color: colors.white, fontSize: 26, fontWeight: '900', marginTop: 14 },
});
