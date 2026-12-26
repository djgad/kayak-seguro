// Kayak Seguro — raíz de la app. Navegación simple por estado (sin librería de navegación).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Linking, StatusBar as RNStatusBar, StyleSheet, Text, View, Pressable } from 'react-native';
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
import { sendEmergencySms } from './src/smsAlert';
import { checkForUpdate, downloadAndInstall, selfUpdateEnabled, updateQuestion } from './src/updater';
import { showUpdateBadge } from './src/updateLogic';
import { LOCKED_MENU, isMenuLocked, isScreenLocked, subscriptionsEnabled } from './src/accessLogic';
import Constants from 'expo-constants';
import SubscriptionScreen from './src/screens/SubscriptionScreen';
import { playZarpeMusic, useZarpeMusicPlaying } from './src/zarpeMusic';
// v0.5
import { cachedConditions, fetchConditions, freshPoint, quickPoint } from './src/conditions';
import { conditionsTexts, needsRefresh } from './src/conditionsLogic';
import { CHAT_FULL_REFRESH_MS, CHAT_POLL_IDLE_MS, CHAT_POLL_OPEN_MS, DEFAULT_CHAT_TTL_HOURS, countUnread, maxId, mergeMessages, parseChatRows, pruneExpired, relativeTimeEs, validateChatBody } from './src/chatLogic';
import { catchPoints, gameState, newUnlocks, parseSizeStats } from './src/gameLogic';
// v0.6
import { NOT_LIVE_TEXT, isNotLiveError } from './src/piqueLogic';
import { moonInfo, tideCacheKey, tideSummary } from './src/tideMoonLogic';
import { mergeSpots, spotsToStars } from './src/spotsLogic';
import { loadTides } from './src/tides';
import { addSpot, addSpotQueueListener, flushSpots, removeQueuedSpot, updateQueuedSpot } from './src/spots';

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
import TopBar from './src/components/TopBar';
import Drawer from './src/components/Drawer';
import TutorialProvider from './src/components/Tutorial';
import { needsTutorial } from './src/tutorialLogic';
import ChangePasswordModal from './src/components/ChangePasswordModal';
import Celebration from './src/components/Celebration';
import ChatScreen from './src/screens/ChatScreen';
import GameScreen from './src/screens/GameScreen';
import AdminScreen from './src/screens/AdminScreen';
import MapScreen from './src/screens/MapScreen';
import PiqueScreen from './src/screens/PiqueScreen';
import TidesScreen from './src/screens/TidesScreen';
import ForecastScreen from './src/screens/ForecastScreen';
import RankingScreen from './src/screens/RankingScreen';
import UpdatePrompt from './src/components/UpdatePrompt';
import SpotsScreen from './src/screens/SpotsScreen';
import SpotForm from './src/components/SpotForm';

const OPEN_STATUSES = ['active', 'alarm', 'returning', 'emergency'];
const SUBSCRIPTIONS = subscriptionsEnabled((Constants.expoConfig && Constants.expoConfig.extra) || {});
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
  // v0.5
  const [drawerOpen, setDrawerOpen] = useState(false);
  const zarpeMusic = useZarpeMusicPlaying();
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminSession, setAdminSession] = useState(false); // v0.6: sólo si ingresó como administrador
  const [conditions, setConditionsState] = useState(null); // tiempo actual de la barra superior
  const [conditionsLoading, setConditionsLoading] = useState(false);
  const [fallbackPos, setFallbackPos] = useState(null); // posición sin zarpe (tiempo y chat)
  const [chatMessages, setChatMessages] = useState([]);
  const [chatLoaded, setChatLoaded] = useState(false);
  const [chatError, setChatError] = useState(null);
  const [chatLastRead, setChatLastRead] = useState(0);
  const [chatSinceId, setChatSinceId] = useState(null);
  const [walkieAuto, setWalkieAuto] = useState(true);
  const [allCatches, setAllCatches] = useState([]);
  const [catchesReady, setCatchesReady] = useState(false);
  const [catchesLoading, setCatchesLoading] = useState(false);
  const [catchesError, setCatchesError] = useState(null);
  const [celebration, setCelebration] = useState(null);
  const [xpToast, setXpToast] = useState(null);
  // v0.6
  const [share, setShare] = useState({ value: null }); // profiles.share_catches
  const [spots, setSpots] = useState([]); // puntos guardados en Supabase
  const [spotQueue, setSpotQueue] = useState([]); // puntos sin enviar (sin señal o tabla aún no instalada)
  const [spotsLoading, setSpotsLoading] = useState(false);
  const [spotsError, setSpotsError] = useState(null);
  const [spotsNotLive, setSpotsNotLive] = useState(false);
  const [spotDraft, setSpotDraft] = useState(null); // { mode: 'new'|'edit', lat, lon, name, note, id, pending, source }
  const [spotSaving, setSpotSaving] = useState(false);
  const [arTarget, setArTarget] = useState(null); // { lat, lon, name } (punto favorito) o null = punto de zarpe
  const [arReturn, setArReturn] = useState('trip');
  const [mapBack, setMapBack] = useState(null); // 'spots' si el mapa se abrió desde Mis puntos
  const [freeMapFocus, setFreeMapFocus] = useState(null);
  const [tides, setTides] = useState(null); // { series, at, stale, lat, lon, noData, error }
  const [tidesLoading, setTidesLoading] = useState(false);

  // Refs para los manejadores de tiempo real / GPS (evitan cierres con estado viejo)
  const tripRef = useRef(null);
  const userRef = useRef(null);
  const myPosRef = useRef(null);
  const scheduledKey = useRef('');
  const lastNearbyRef = useRef(null);
  const emergencyRef = useRef(null);
  emergencyRef.current = emergency;
  const tutorialRef = useRef(null);
  const fallbackRef = useRef({ pos: null, at: 0 });
  const conditionsRef = useRef(null);
  conditionsRef.current = conditions;
  const celebratedRef = useRef(null); // Set de ids ya celebrados (null = aún no se lee)
  const lastPointsRef = useRef(null);
  const screenRef = useRef(screen);
  screenRef.current = screen;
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
      // v0.6: SMS automático a los contactos cuando el zarpe pasa a emergencia (no se repite por zarpe y motivo)
      if (t.status === 'emergency') sendEmergencySms({ user: userRef.current, trip: t });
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
    const all = (done || []).map((d) => d.saved).filter(Boolean);
    if (all.length) setAllCatches((prev) => [...all, ...prev.filter((p) => !all.some((x) => x.id === p.id))]);
  }, []);

  // v0.6: puntos de pesca pendientes -> Supabase
  const syncSpots = useCallback(async () => {
    const done = await flushSpots().catch(() => []);
    const saved = (done || []).map((d) => d.saved).filter(Boolean);
    if (saved.length) {
      setSpots((prev) => [...saved, ...prev.filter((p) => !saved.some((x) => x.id === p.id))]);
      setSpotsNotLive(false);
    }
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
      setIsAdmin(false);
      setAdminSession(false);
      setChatMessages([]);
      setChatLoaded(false);
      setAllCatches([]);
      setCatchesReady(false);
      celebratedRef.current = null;
      setSpots([]);
      setShare({ value: null });
      setArTarget(null);
      setSpotDraft(null);
      setDrawerOpen(false);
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
    const offSpotQ = addSpotQueueListener(setSpotQueue);
    storage.peekQueue().then((q) => setQueued(q.length));
    const appSub = AppState.addEventListener('change', (st) => setAppActive(st === 'active'));
    return () => {
      offPoint();
      offQueue();
      offConn();
      offSos();
      offCatchQ();
      offAlarm();
      offSpotQ();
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
      syncSpots();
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

  // ---------- v0.5 ----------
  // Posición "rápida" para el tiempo y el chat cuando no hay zarpe (sin pedir permiso; el chat sí lo pide)
  const anyPos = myPos || fallbackPos;
  const anyPosRef = useRef(anyPos);
  anyPosRef.current = anyPos;
  const refreshFallback = useCallback(async ({ ask = false, force = false } = {}) => {
    const f = fallbackRef.current;
    if (!force && f.pos && Date.now() - f.at < 10 * 60000) return f.pos;
    const p = await quickPoint({ ask });
    if (p) {
      fallbackRef.current = { pos: p, at: Date.now() };
      setFallbackPos(p);
    }
    return p || f.pos;
  }, []);

  // Último tiempo guardado (para mostrar algo sin internet)
  useEffect(() => {
    cachedConditions()
      .then((c) => c && setConditionsState((cur) => cur || c))
      .catch(() => {});
    storage.getWalkieAutoplay().then(setWalkieAuto).catch(() => {});
  }, []);

  // Tiempo actual en la barra superior: se revisa cada minuto y se consulta cada 10 min (o si te moviste ~5 km)
  const refreshConditions = useCallback(async (force = false) => {
    let p = myPosRef.current;
    if (!p) p = await refreshFallback();
    if (!p) return;
    if (!force && !needsRefresh(conditionsRef.current, Date.now(), p)) return;
    setConditionsLoading(true);
    try {
      setConditionsState(await fetchConditions(p.lat, p.lon));
    } catch {
      // sin internet: queda el último valor guardado
    } finally {
      setConditionsLoading(false);
    }
  }, [refreshFallback]);
  useEffect(() => {
    if (!token || !appActive) return undefined;
    refreshConditions();
    const iv = setInterval(() => refreshConditions(), 60000);
    return () => clearInterval(iv);
  }, [token, appActive, refreshConditions]);

  // v1.0: prueba gratis de 15 días y suscripción. Sin datos no se bloquea nada.
  // v1.1.2: en la versión de Google Play queda apagado hasta conectar Google Play Billing (ver accessLogic).
  const [access, setAccess] = useState(null);
  const accessRef = useRef(null);
  accessRef.current = access;
  useEffect(() => {
    if (!token || !appActive || !SUBSCRIPTIONS) return undefined;
    let alive = true;
    api
      .access()
      .then((a) => alive && setAccess(a))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [token, appActive, userId]);

  // v0.9.4: aviso pequeño en la cabecera cuando hay una versión nueva (en vez de una ventana que interrumpe).
  // Se revisa al abrir y cada 6 h con la app en primer plano; la "×" lo oculta hasta la siguiente versión.
  const [updateInfo, setUpdateInfo] = useState(null);
  // v1.3.7: además, una ventana al abrir la app (una vez por apertura y fuera de un zarpe)
  const [updatePrompt, setUpdatePrompt] = useState(null);
  const updatePromptShown = useRef(false);
  const lastUpdateCheck = useRef(0);
  useEffect(() => {
    if (!token || !selfUpdateEnabled || !appActive) return undefined;
    if (Date.now() - lastUpdateCheck.current < 6 * 3600 * 1000) return undefined;
    const tm = setTimeout(async () => {
      lastUpdateCheck.current = Date.now();
      try {
        const r = await checkForUpdate();
        const dismissed = await storage.getUpdateDismissed().catch(() => null);
        setUpdateInfo(showUpdateBadge(r, dismissed) ? r.release : null);
        if (r && r.available && r.release && !tripRef.current && !updatePromptShown.current) {
          updatePromptShown.current = true;
          setUpdatePrompt(r.release);
        }
      } catch {}
    }, 4000);
    return () => clearTimeout(tm);
  }, [token, appActive]);

  const onUpdatePress = () => {
    const rel = updateInfo;
    if (!rel) return;
    const atSea = !!tripRef.current;
    Alert.alert(
      'Actualización disponible',
      `${updateQuestion(rel)}${atSea ? '\n\nEstás en el mar: puedes actualizar al volver. El zarpe sigue vigilado mientras tanto.' : ''}`,
      [
        { text: 'Más tarde', style: 'cancel' },
        {
          text: 'Actualizar',
          onPress: () =>
            downloadAndInstall(rel).catch((e) => Alert.alert('Actualización', `${e.message}\n\nTambién puedes actualizar desde Ajustes → Actualizaciones.`)),
        },
      ],
    );
  };
  const onUpdateDismiss = () => {
    if (updateInfo) storage.setUpdateDismissed(updateInfo.tag).catch(() => {});
    setUpdateInfo(null);
  };

  // ¿Es administrador? (kayak_is_admin). Si falla, el menú no muestra el modo administrador.
  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    storage
      .getAdminSession()
      .then((on) => {
        if (alive) setAdminSession(on);
        return on ? api.isAdmin() : false;
      })
      .then((v) => alive && setIsAdmin(!!v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [userId]);

  // Chat: cada 5 s con la pantalla del chat abierta y cada 30 s en el resto (para el contador de no leídos)
  const chatMaxRef = useRef(0);
  chatMaxRef.current = maxId(chatMessages);
  // v1.3: los mensajes duran chatTtl horas; los vencidos salen de la pantalla y cada 5 min se pide la lista
  // completa (así también desaparecen los borrados en el servidor).
  const [chatTtl, setChatTtl] = useState(DEFAULT_CHAT_TTL_HOURS);
  const chatTtlRef = useRef(DEFAULT_CHAT_TTL_HOURS);
  chatTtlRef.current = chatTtl;
  const chatFullAt = useRef(0);
  useEffect(() => {
    if (!token) return;
    api
      .chatTtl()
      .then(setChatTtl)
      .catch(() => {});
  }, [token]);
  const pollChat = useCallback(async () => {
    const p = anyPosRef.current;
    if (!p) return;
    try {
      const full = Date.now() - chatFullAt.current > CHAT_FULL_REFRESH_MS;
      const rows = await api.chatNearby(p.lat, p.lon, full ? 0 : chatMaxRef.current);
      const msgs = parseChatRows(rows);
      const ttl = chatTtlRef.current;
      if (full) {
        chatFullAt.current = Date.now();
        setChatMessages(() => pruneExpired(mergeMessages([], msgs), ttl));
      } else setChatMessages((prev) => pruneExpired(msgs.length ? mergeMessages(prev, msgs) : prev, ttl));
      setChatError(null);
      setChatLoaded(true);
    } catch (e) {
      setChatError(e.status === 0 ? 'Sin conexión: se reintenta solo.' : e.message);
    }
  }, []);
  const onChatScreen = screen === 'chat';
  const hasAnyPos = !!anyPos;
  useEffect(() => {
    if (!token || !appActive || !hasAnyPos) return undefined;
    pollChat();
    const iv = setInterval(pollChat, onChatScreen ? CHAT_POLL_OPEN_MS : CHAT_POLL_IDLE_MS);
    return () => clearInterval(iv);
  }, [token, appActive, onChatScreen, hasAnyPos, pollChat]);
  useEffect(() => {
    if (!userId) return;
    storage.getChatLastRead(userId).then(setChatLastRead).catch(() => {});
  }, [userId]);
  // Con el chat abierto todo queda leído
  useEffect(() => {
    if (!onChatScreen || !userId) return;
    const m = maxId(chatMessages);
    if (m > chatLastRead) {
      setChatLastRead(m);
      storage.setChatLastRead(userId, m).catch(() => {});
    }
  }, [onChatScreen, chatMessages, chatLastRead, userId]);
  const chatUnread = onChatScreen ? 0 : countUnread(chatMessages, chatLastRead);

  // Juego: todas mis capturas (para XP, nivel y medallas)
  const catchesReadyRef = useRef(false);
  catchesReadyRef.current = catchesReady;
  const loadAllCatches = useCallback(async () => {
    setCatchesLoading(true);
    try {
      const r = await api.catches(1000);
      setAllCatches((r && r.catches) || []);
      setCatchesReady(true);
      setCatchesError(null);
    } catch (e) {
      setCatchesError(e.status === 0 ? 'Sin conexión: se muestran las capturas guardadas en este teléfono.' : e.message);
    } finally {
      setCatchesLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!userId) return undefined;
    loadAllCatches();
    // si no se pudo (sin señal), se reintenta cada 2 min hasta lograrlo
    const iv = setInterval(() => {
      if (!catchesReadyRef.current) loadAllCatches();
    }, 120000);
    return () => clearInterval(iv);
  }, [userId, loadAllCatches]);
  const allCatchList = useMemo(() => {
    const queuedList = catchQueue.map(queuedToCatch);
    const ids = new Set(allCatches.map((c) => c.id));
    return [...queuedList.filter((q) => !ids.has(q.id)), ...allCatches];
  }, [allCatches, catchQueue]);
  // v1.2: promedio de talla por especie (medallas de talla). Se usa el último guardado mientras llega el nuevo.
  const [sizeStats, setSizeStats] = useState(null);
  const [sizeStatsReady, setSizeStatsReady] = useState(false);
  useEffect(() => {
    let alive = true;
    storage
      .getSizeStats()
      .then((v) => alive && v && setSizeStats(v))
      .catch(() => {});
    if (!token) {
      setSizeStatsReady(true);
      return () => {
        alive = false;
      };
    }
    api
      .sizeStats()
      .then((r) => {
        if (!alive) return;
        const v = parseSizeStats(r);
        setSizeStats(v);
        storage.setSizeStats(v).catch(() => {});
      })
      .catch(() => {})
      .finally(() => alive && setSizeStatsReady(true));
    return () => {
      alive = false;
    };
  }, [token]);
  const game = useMemo(() => gameState(allCatchList, sizeStats || {}), [allCatchList, sizeStats]);

  // ---------- v0.6: compartir capturas (mapa de pique), puntos de pesca y mareas ----------
  const shareRef = useRef(share);
  shareRef.current = share;
  const loadShare = useCallback(async () => {
    setShare((s0) => ({ ...s0, loading: true, error: null }));
    try {
      const v = await api.getShareCatches();
      setShare({ value: v });
    } catch (e) {
      if (isNotLiveError(e)) setShare({ value: null, notLive: true });
      else setShare({ value: null, error: e.status === 0 ? 'Sin conexión: no se pudo leer esta preferencia.' : e.message });
    }
  }, []);
  const onShareChange = async (v) => {
    const prev = shareRef.current.value;
    setShare({ value: v, saving: true });
    try {
      const saved = await api.setShareCatches(v);
      setShare({ value: saved });
    } catch (e) {
      if (isNotLiveError(e)) {
        setShare({ value: null, notLive: true });
        Alert.alert('Mapa de pique', NOT_LIVE_TEXT);
      } else {
        setShare({ value: prev });
        Alert.alert('No se pudo guardar', e.status === 0 ? 'Sin conexión. Intenta de nuevo cuando tengas señal.' : e.message);
      }
    }
  };
  useEffect(() => {
    if (userId) loadShare();
  }, [userId, loadShare]);
  // Si no se pudo leer (sin señal), se reintenta al abrir el mapa de pique o la configuración
  useEffect(() => {
    const s0 = shareRef.current;
    if (userId && (screen === 'pique' || screen === 'settings') && s0.value === null && !s0.loading) loadShare();
  }, [screen, userId, loadShare]);

  const loadSpots = useCallback(async () => {
    setSpotsLoading(true);
    try {
      setSpots(await api.listSpots());
      setSpotsError(null);
      setSpotsNotLive(false);
    } catch (e) {
      if (isNotLiveError(e)) setSpotsNotLive(true);
      else setSpotsError(e.status === 0 ? 'Sin conexión: se muestran los puntos guardados en este teléfono.' : e.message);
    } finally {
      setSpotsLoading(false);
    }
  }, []);
  useEffect(() => {
    if (!userId) return;
    loadSpots().then(() => syncSpots());
  }, [userId, loadSpots, syncSpots]);
  const allSpots = useMemo(() => mergeSpots(spots, spotQueue), [spots, spotQueue]);
  const spotStars = useMemo(() => spotsToStars(allSpots), [allSpots]);

  // Mareas (Open-Meteo, caché de 6 h por zona): en el panel y en "Mareas y luna"
  const refreshTides = useCallback(
    async ({ force = false, ask = false } = {}) => {
      let p = anyPosRef.current;
      if (!p || ask) p = (await refreshFallback({ ask, force: ask && !myPosRef.current })) || p;
      if (!p) {
        if (ask) Alert.alert('Ubicación', 'No se pudo obtener tu posición. Activa el GPS y el permiso de ubicación de Kayak Seguro.');
        return;
      }
      setTidesLoading(true);
      try {
        const r = await loadTides(p.lat, p.lon, { force });
        setTides({ ...r, noData: !r.series, error: null });
      } catch (e) {
        const msg = 'Sin conexión: no se pudo cargar el pronóstico de marea.';
        setTides((prev) => (prev && prev.series ? { ...prev, error: msg } : { series: null, lat: p.lat, lon: p.lon, error: msg }));
      } finally {
        setTidesLoading(false);
      }
    },
    [refreshFallback],
  );
  // v1.3.4: botón "Obtener mi posición" (mareas, pronóstico, mapas, chat…): GPS nuevo y datos de esa zona
  const locateMe = useCallback(async () => {
    const p = await freshPoint();
    if (!p) {
      Alert.alert('Ubicación', 'No se pudo obtener tu posición. Activa el GPS y el permiso de ubicación de Kayak Seguro, y prueba con cielo despejado.');
      return null;
    }
    fallbackRef.current = { pos: p, at: Date.now() };
    setFallbackPos(p);
    if (!myPosRef.current) anyPosRef.current = p;
    refreshTides({ force: true }).catch(() => {});
    refreshConditions(true).catch(() => {});
    if (tripRef.current) loadNearby();
    return p;
  }, [refreshTides, refreshConditions, loadNearby]);
  const tidesZone = anyPos ? tideCacheKey(anyPos.lat, anyPos.lon) : '';
  const tidesScreenOn = screen === 'dashboard' || screen === 'tides';
  useEffect(() => {
    if (!token || !appActive || !tidesScreenOn) return undefined;
    refreshTides();
    const iv = setInterval(() => refreshTides(), 30 * 60000);
    return () => clearInterval(iv);
  }, [token, appActive, tidesScreenOn, tidesZone, refreshTides]);

  // Celebraciones: una sola vez por medalla/nivel (guardado en el teléfono). La primera vez en este teléfono
  // se marcan en silencio las que ya tenías.
  useEffect(() => {
    if (!catchesReady || !userId || !sizeStatsReady) return;
    let alive = true;
    (async () => {
      if (!celebratedRef.current) {
        const stored = await storage.getCelebrated(userId).catch(() => null);
        if (!alive) return;
        if (!stored) {
          celebratedRef.current = new Set(game.unlockedIds);
          storage.setCelebrated(userId, game.unlockedIds).catch(() => {});
          return;
        }
        celebratedRef.current = new Set(stored);
      }
      const n = newUnlocks(game, celebratedRef.current);
      if (!n.any) return;
      n.medals.forEach((m) => celebratedRef.current.add(m.id));
      storage.setCelebrated(userId, [...celebratedRef.current]).catch(() => {});
      setCelebration({ ...n, points: lastPointsRef.current });
      lastPointsRef.current = null;
    })();
    return () => {
      alive = false;
    };
  }, [game, catchesReady, userId, sizeStatsReady]);

  // v1.1: si el administrador le puso una clave temporal, primero debe elegir una contraseña nueva
  const [mustChangePw, setMustChangePw] = useState(false);
  useEffect(() => {
    if (!token) {
      setMustChangePw(false);
      return undefined;
    }
    let alive = true;
    auth
      .mustChangePassword()
      .then((v) => alive && setMustChangePw(!!v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [token]);

  // Tutorial: obligatorio la primera vez que entra cada cuenta (v0.9.3: se recuerda por cuenta, no por teléfono)
  const tutorialUid = token && user ? user.id : null;
  useEffect(() => {
    if (booting || !token || !tutorialUid || screen !== 'dashboard' || mustChangePw) return undefined;
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const [accountSeen, localSeen] = await Promise.all([
          auth.tutorialSeen().catch(() => null),
          storage.getTutorialDoneFor(tutorialUid).catch(() => false),
        ]);
        if (localSeen && accountSeen === false) auth.markTutorialSeen().catch(() => {}); // lo terminó sin internet
        if (!needsTutorial({ accountSeen, localSeen })) return;
        if (alive && screenRef.current === 'dashboard' && tutorialRef.current && !tutorialRef.current.isActive()) {
          tutorialRef.current.start({ required: true });
        }
      } catch {}
    }, 1500);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [booting, token, tutorialUid, screen, mustChangePw]);

  // Al terminarlo queda marcado para esta cuenta (en Supabase y en el teléfono). El obligatorio no tiene "Saltar":
  // sólo termina llegando al último paso; si se cierra la app a medias, se vuelve a mostrar.
  const onTutorialFinish = () => {
    if (!tutorialUid) return;
    storage.setTutorialDoneFor(tutorialUid).catch(() => {});
    auth.markTutorialSeen().catch(() => {});
  };

  // Aviso "+N XP" tras guardar una captura sin medalla nueva
  useEffect(() => {
    if (!xpToast) return undefined;
    const t = setTimeout(() => setXpToast(null), xpToast.length > 40 ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [xpToast]);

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
      storage.getSpotQueue().then((q) => {
        if (q.length) syncSpots();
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
  }, [token, refreshActiveTrip, syncCatches, syncSpots]);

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
        closeAr();
        return true;
      }
      if (screen === 'map' && mapBack) {
        closeMap();
        return true;
      }
      if (['offline', 'logbook', 'chat', 'game', 'map', 'pique', 'spots', 'tides', 'ranking'].includes(screen)) {
        if (screen === 'map') setFreeMapFocus(null);
        if (screen === 'logbook') loadAllCatches();
        setScreen(subReturn === 'trip' && tripRef.current ? 'trip' : 'dashboard');
        return true;
      }
      if (screen === 'contacts' || screen === 'zarpe' || screen === 'trip' || screen === 'admin') {
        setScreen('dashboard');
        return true;
      }
      return false;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, settingsReturn, subReturn, loadAllCatches, mapBack, arReturn]);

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
  const onLoggedIn = async (tk, u, opts = {}) => {
    if (u) await storage.setUser(u);
    await storage.setAdminSession(!!opts.asAdmin).catch(() => {});
    setAdminSession(!!opts.asAdmin);
    setTokenState(tk);
    setUserState(u || null);
    if (opts.asAdmin) {
      // v0.6: ingreso de administrador → comprobar el permiso y abrir directo el modo administrador
      let ok = false;
      try {
        ok = !!(await api.isAdmin());
      } catch (e) {}
      if (ok) {
        setIsAdmin(true);
        setScreen('admin');
        return;
      }
      await storage.setAdminSession(false).catch(() => {});
      setAdminSession(false);
      Alert.alert('Modo administrador', 'Esta cuenta no es de administrador. Entraste como pescador.');
    }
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
    // v0.9: campanas de a bordo (1 s) y mensaje de buena suerte
    playZarpeMusic();
    setXpToast('⛵ ¡Buena suerte en tu pesca! Recuerda confirmar tu llegada a tierra.');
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

  // v0.6: botones rápidos de la alarma: "llego en 30 min / 1 h / 2 h" (desde ahora)
  const extendEta = (minutes) => doConfirm(new Date(Date.now() + minutes * 60000));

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
    sendEmergencySms({ user, trip: t, position: p, reason: kind === 'vuelco' ? 'vuelco' : 'sos', contacts });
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
      if (r.saved) {
        setTripCatches((prev) => [r.saved, ...prev]);
        setAllCatches((prev) => [r.saved, ...prev.filter((x) => x.id !== r.saved.id)]);
      }
      setCatchFormOpen(false);
      // v0.5: puntos de la captura (la celebración, si hay medalla o nivel nuevo, la muestra el efecto del juego)
      const pts = catchPoints(data).total;
      lastPointsRef.current = pts;
      setXpToast(`+${pts} XP 🎣 ${data.species || ''}`.trim());
      if (r.queued) Alert.alert('Captura guardada', 'Sin señal: quedó guardada en el teléfono y se enviará cuando haya conexión.');
    } catch (e) {
      Alert.alert('No se pudo guardar la captura', e.message);
    } finally {
      setCatchSaving(false);
    }
  };

  const openSub = (name, from) => {
    setSubReturn(from);
    // v1.0: al terminar la prueba, los extras llevan a la pantalla de suscripción (la seguridad nunca se bloquea)
    setScreen(isScreenLocked(name, accessRef.current) ? 'subscription' : name);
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

  // ---------- v0.5: menú, chat, salir ----------
  const goZarpe = () => {
    if (tripRef.current) {
      setScreen('trip');
      return;
    }
    if (!contacts.length) {
      Alert.alert('Contactos de emergencia', 'Agrega al menos un contacto de emergencia antes de zarpar.');
      setScreen('contacts');
      return;
    }
    setScreen('zarpe');
  };

  const openChat = (from) => {
    setChatSinceId(chatLoaded ? maxId(chatMessages) : null);
    openSub('chat', from || (screen === 'trip' ? 'trip' : 'dashboard'));
  };

  const exitApp = () => {
    Alert.alert(
      'Salir de la aplicación',
      tripRef.current
        ? 'Tienes un zarpe activo. Para seguir registrando tu ruta, Kayak Seguro debe quedar abierta (puede estar en segundo plano o con la pantalla apagada).\n\nSi sales igual, la alarma sigue funcionando en el servidor: si no confirmas a tiempo se avisará a tus contactos de emergencia.'
        : '¿Cerrar Kayak Seguro?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: tripRef.current ? 'Salir igual' : 'Salir', style: 'destructive', onPress: () => BackHandler.exitApp() },
      ],
    );
  };

  const showSosInfo = () =>
    Alert.alert(
      '🆘 Botón SOS',
      'Durante el zarpe, mantén presionado 3 segundos el botón rojo SOS:\n\n• Suena una alarma fuerte y vibra el teléfono.\n• Se avisa al instante a tus contactos de emergencia y a los kayakistas cercanos.\n• Se abre WhatsApp con tu posición lista para enviar.\n• Sin señal, el SOS queda en cola y se reintenta cada 10 s.\n\nSi fue una falsa alarma, toca "Estoy a salvo". Emergencias marítimas: 137.',
      [
        { text: 'Llamar 137', onPress: callArmada },
        { text: 'Entendido', style: 'cancel' },
      ],
    );

  // Realidad aumentada: sin target = punto de zarpe; con target = punto de pesca favorito (v0.6)
  const openAr = (target, from) => {
    setArTarget(target || null);
    setArReturn(from || (tripRef.current ? 'trip' : 'dashboard'));
    setScreen('ar');
  };
  const closeAr = () => {
    const back = arReturn;
    setArTarget(null);
    setScreen(back === 'trip' && !tripRef.current ? 'dashboard' : back || 'dashboard');
  };

  // v0.6: la guía con cámara hacia el punto de zarpe se activa sólo cuando marcaste que vas de vuelta
  // (o si hay una emergencia activa).
  const onReturnHomeTile = () => {
    const t = tripRef.current;
    if (!t) {
      Alert.alert('Volver a casa', 'Disponible durante un zarpe, cuando marques que vas de vuelta. Para ir a uno de tus puntos de pesca usa ⭐ Mis puntos → "Ir con la cámara".');
      return;
    }
    if (t.status === 'returning' || t.status === 'emergency') {
      openAr(null, 'trip');
      return;
    }
    Alert.alert('Volver a casa', 'La guía con la cámara se activa cuando marcas que vas de vuelta a tierra. ¿Marcar ahora que vas de regreso?', [
      { text: 'Todavía no', style: 'cancel' },
      {
        text: 'Sí, voy de regreso',
        onPress: async () => {
          await doConfirm();
          const n = tripRef.current;
          if (n && (n.status === 'returning' || n.status === 'emergency')) openAr(null, 'trip');
        },
      },
    ]);
  };

  // ---------- v0.6: puntos de pesca favoritos ----------
  const newSpotAt = (p, source) => {
    if (!p || typeof p.lat !== 'number') return;
    setSpotDraft({ mode: 'new', lat: p.lat, lon: p.lon, source: source || 'Elegido en el mapa' });
  };
  const saveSpotHere = async () => {
    let p = myPosRef.current;
    if (!p) p = await refreshFallback({ ask: true, force: true });
    if (!p) {
      Alert.alert('Sin posición GPS', 'No se pudo obtener tu posición. Activa el GPS o elige el punto en el mapa.');
      return;
    }
    newSpotAt(p, `Mi posición${typeof p.accuracy === 'number' ? ` (± ${Math.round(p.accuracy)} m)` : ''}`);
  };
  const editSpot = (spot) => setSpotDraft({ mode: 'edit', id: spot.id, pending: !!spot.pending, lat: spot.lat, lon: spot.lon, name: spot.name, note: spot.note });
  const onSpotFormSave = async (value) => {
    const d = spotDraft;
    if (!d) return;
    setSpotSaving(true);
    try {
      if (d.mode === 'edit') {
        if (d.pending) await updateQueuedSpot(d.id, value);
        else {
          const saved = await api.updateSpot(d.id, value);
          setSpots((prev) => prev.map((x) => (x.id === saved.id ? saved : x)));
        }
      } else {
        const r = await addSpot({ ...value, lat: d.lat, lon: d.lon });
        if (r.saved) setSpots((prev) => [r.saved, ...prev]);
        else if (r.notLive) {
          setSpotsNotLive(true);
          Alert.alert('Punto guardado en el teléfono', `${NOT_LIVE_TEXT} Se subirá solo cuando esté activo.`);
        } else Alert.alert('Punto guardado', 'Sin señal: quedó guardado en el teléfono y se enviará cuando haya conexión.');
      }
      setSpotDraft(null);
    } catch (e) {
      Alert.alert('No se pudo guardar el punto', e.message);
    } finally {
      setSpotSaving(false);
    }
  };
  const deleteSpot = (spot) => {
    Alert.alert('Eliminar punto', `¿Eliminar "${spot.name}"? No se puede deshacer.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          try {
            if (spot.pending) await removeQueuedSpot(spot.id);
            else {
              await api.deleteSpot(spot.id);
              setSpots((prev) => prev.filter((x) => x.id !== spot.id));
            }
          } catch (e) {
            Alert.alert('No se pudo eliminar', e.status === 0 ? 'Sin conexión. Intenta de nuevo cuando tengas señal.' : e.message);
          }
        },
      },
    ]);
  };
  const spotTarget = (spot) => ({ lat: spot.lat, lon: spot.lon, name: spot.name });
  const showSpotOnMap = (spot, from) => {
    const f = { lat: spot.lat, lon: spot.lon, label: `★ ${spot.name}`, key: Date.now() };
    if (tripRef.current) {
      setMapFocus(f);
      setScreen('trip');
      return;
    }
    setFreeMapFocus(f);
    if (from === 'spots') {
      setMapBack('spots');
      setScreen('map');
    } else openSub('map', 'dashboard');
  };
  // Al tocar una estrella en un mapa
  const onSpotTap = (id) => {
    const spot = allSpots.find((x) => String(x.id) === String(id));
    if (!spot) return;
    Alert.alert(`★ ${spot.name}`, spot.note || 'Punto de pesca guardado (privado).', [
      { text: 'Cerrar', style: 'cancel' },
      { text: 'Editar', onPress: () => editSpot(spot) },
      { text: 'Ir con la cámara', onPress: () => openAr(spotTarget(spot), screen === 'ar' ? arReturn : screen) },
    ]);
  };
  const onMapLongPress = (p) => newSpotAt(p, 'Elegido en el mapa');
  const closeMap = () => {
    setFreeMapFocus(null);
    if (mapBack) {
      setScreen(mapBack);
      setMapBack(null);
    } else closeSub();
  };

  const showConditions = () => {
    const c = conditions;
    const t = conditionsTexts(c);
    Alert.alert(
      c ? `${c.icon} ${c.text}` : 'Tiempo actual',
      c
        ? `Temperatura: ${t.temp}\nViento: ${t.wind || '—'} (de donde viene)\nRáfagas: ${c.gustKn === null ? '—' : `${Math.round(c.gustKn)} kn · ${Math.round(c.gustKmh)} km/h`}\nOleaje: ${c.waveM === null ? 'sin datos' : t.wave.replace('olas ', '')}\n\nActualizado ${relativeTimeEs(c.at, Date.now())} · Datos: Open-Meteo.com`
        : 'Sin datos del tiempo: se necesita tu posición GPS e internet.',
      [
        { text: 'Cerrar', style: 'cancel' },
        { text: 'Actualizar', onPress: () => refreshFallback({ ask: true, force: !myPosRef.current }).then(() => refreshConditions(true)) },
      ],
    );
  };

  const chatPoint = async () => anyPosRef.current || (await refreshFallback({ ask: true, force: true }));
  const sendChatText = async (text) => {
    const v = validateChatBody(text);
    if (!v.ok) throw new Error(v.error);
    const p = await chatPoint();
    if (!p) throw new Error('Sin posición GPS: activa la ubicación para usar el chat.');
    await api.chatSend(p.lat, p.lon, { body: v.value });
    await pollChat();
  };
  const sendChatVoice = async ({ uri, durationMs }) => {
    const p = await chatPoint();
    if (!p) throw new Error('Sin posición GPS: activa la ubicación para usar el walkie-talkie.');
    const path = await api.uploadWalkie(uri);
    await api.chatSend(p.lat, p.lon, { audioPath: path, durationMs });
    await pollChat();
  };

  const onMenuSelect = (id) => {
    setDrawerOpen(false);
    const from = screen === 'trip' ? 'trip' : 'dashboard';
    switch (id) {
      case 'inicio':
        setScreen('dashboard');
        break;
      case 'zarpe':
        goZarpe();
        break;
      case 'mapa':
        setMapBack(null);
        setFreeMapFocus(null);
        if (tripRef.current) setScreen('trip');
        else openSub('map', 'dashboard');
        break;
      case 'chat':
        openChat(from);
        break;
      case 'bitacora':
        openSub('logbook', from);
        break;
      case 'pique':
        openSub('pique', from);
        break;
      case 'puntos':
        openSub('spots', from);
        break;
      case 'mareas':
        openSub('tides', from);
        break;
      case 'pronostico':
        openSub('forecast', from);
        break;
      case 'juego':
        loadAllCatches();
        openSub('game', from);
        break;
      case 'ranking':
        openSub('ranking', from);
        break;
      case 'contactos':
        setScreen('contacts');
        break;
      case 'offline':
        openSub('offline', from);
        break;
      case 'tutorial':
        setTimeout(() => tutorialRef.current && tutorialRef.current.start(), 300);
        break;
      case 'config':
        openSettings(screen === 'settings' ? settingsReturn : screen === 'trip' ? 'trip' : 'dashboard');
        break;
      case 'admin':
        setScreen('admin');
        break;
      case 'logout':
        onLogout();
        break;
      case 'salir':
        exitApp();
        break;
      default:
        break;
    }
  };

  const onTutorialStep = (step) => {
    setDrawerOpen(false);
    if (step.screen === 'trip' && tripRef.current) setScreen('trip');
    else setScreen('dashboard');
  };

  const menuCurrent =
    {
      dashboard: 'inicio',
      trip: 'zarpe',
      zarpe: 'zarpe',
      map: 'mapa',
      chat: 'chat',
      logbook: 'bitacora',
      game: 'juego',
      contacts: 'contactos',
      offline: 'offline',
      settings: 'config',
      admin: 'admin',
      pique: 'pique',
      spots: 'puntos',
      tides: 'mareas',
      forecast: 'pronostico',
    }[screen] || null;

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
    content = <SettingsScreen onBack={() => setScreen(token ? settingsReturn : 'login')} loggedIn={!!token} share={share} onShareChange={onShareChange} onAccountDeleted={() => logoutLocal({ remote: false })} isAdmin={!!token && isAdmin} />;
  } else if (!token) {
    content = <LoginScreen onLoggedIn={onLoggedIn} onOpenSettings={() => openSettings('login')} />;
  } else if (screen === 'contacts') {
    content = <ContactsScreen contacts={contacts} onBack={() => setScreen('dashboard')} onSaved={setContacts} />;
  } else if (screen === 'offline') {
    content = <OfflineMapsScreen myPos={anyPos} onLocate={locateMe} zones={zones} onZonesChanged={reloadZones} onBack={closeSub} isAdmin={isAdmin} />;
  } else if (screen === 'logbook') {
    content = (
      <LogbookScreen
        onBack={() => {
          loadAllCatches();
          closeSub();
        }}
        offlineRanges={offlineRanges}
        shareCatches={share.value}
      />
    );
  } else if (screen === 'chat') {
    content = (
      <ChatScreen
        messages={chatMessages}
        position={anyPos}
        onRequestPosition={locateMe}
        onSendText={sendChatText}
        onSendVoice={sendChatVoice}
        onBack={closeSub}
        loading={!chatLoaded && !!anyPos}
        loaded={chatLoaded}
        error={chatError}
        autoplay={walkieAuto}
        onToggleAutoplay={(v) => {
          setWalkieAuto(v);
          storage.setWalkieAutoplay(v).catch(() => {});
        }}
        sinceId={chatSinceId}
        ttlHours={chatTtl}
      />
    );
  } else if (screen === 'game') {
    content = <GameScreen game={game} loading={catchesLoading} error={catchesError} onRefresh={loadAllCatches} onBack={closeSub} />;
  } else if (screen === 'map') {
    content = (
      <MapScreen
        onLocate={locateMe}
        myPos={anyPos}
        catches={allCatchList}
        offlineRanges={offlineRanges}
        onBack={closeMap}
        onZarpe={goZarpe}
        onMenu={() => setDrawerOpen(true)}
        spots={spotStars}
        focus={freeMapFocus}
        onLongPress={onMapLongPress}
        onSpotTap={onSpotTap}
      />
    );
  } else if (screen === 'pique') {
    content = (
      <PiqueScreen
        onLocate={locateMe}
        myPos={anyPos}
        spots={spotStars}
        offlineRanges={offlineRanges}
        share={share}
        onShareChange={onShareChange}
        onBack={closeSub}
        onLongPress={onMapLongPress}
        onSpotTap={onSpotTap}
      />
    );
  } else if (screen === 'subscription') {
    content = <SubscriptionScreen access={access} onBack={closeSub} />;
  } else if (screen === 'tides') {
    content = (
      <TidesScreen
        tides={tides}
        loading={tidesLoading}
        position={anyPos}
        onRefresh={() => refreshTides({ force: true })}
        onRequestPosition={() => refreshTides({ ask: true, force: true })}
        onLocate={locateMe}
        onOpenForecast={() => openSub('forecast', 'tides')}
        onBack={closeSub}
      />
    );
  } else if (screen === 'ranking') {
    content = <RankingScreen onBack={closeSub} isAdmin={isAdmin} onOpenSettings={() => openSettings('ranking')} />;
  } else if (screen === 'forecast') {
    content = <ForecastScreen position={anyPos} onLocate={locateMe} onBack={closeSub} />;
  } else if (screen === 'spots') {
    content = (
      <SpotsScreen
        onLocate={locateMe}
        spots={allSpots}
        myPos={anyPos}
        loading={spotsLoading}
        error={spotsError}
        notLive={spotsNotLive}
        offlineRanges={offlineRanges}
        onRefresh={() => loadSpots().then(() => syncSpots())}
        onSaveHere={saveSpotHere}
        onNewAt={newSpotAt}
        onEdit={editSpot}
        onDelete={deleteSpot}
        onGoAr={(sp) => openAr(spotTarget(sp), 'spots')}
        onShowMap={(sp) => showSpotOnMap(sp, 'spots')}
        onBack={closeSub}
      />
    );
  } else if (screen === 'admin' && isAdmin) {
    content = (
      <AdminScreen
        offlineRanges={offlineRanges}
        onBack={() => setScreen('dashboard')}
        onForbidden={() => {
          setIsAdmin(false);
          setScreen('dashboard');
          Alert.alert('Modo administrador', 'Tu cuenta no tiene permiso de administrador.');
        }}
      />
    );
  } else if (screen === 'ar' && (trip || arTarget)) {
    content = <ReturnHomeScreen trip={trip} track={track} myPos={myPos || anyPos} target={arTarget} onBack={closeAr} watchGps={!trip} />;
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
        onReturnHome={onReturnHomeTile}
        onExtend={extendEta}
        onMenu={() => setDrawerOpen(true)}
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
        spots={spotStars}
        onLongPress={onMapLongPress}
        onSpotTap={onSpotTap}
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
        onZarpe={goZarpe}
        onOpenTrip={() => setScreen('trip')}
        onContacts={() => setScreen('contacts')}
        onSettings={() => openSettings('dashboard')}
        onExit={exitApp}
        onLogbook={() => openSub('logbook', 'dashboard')}
        onOfflineMaps={() => openSub('offline', 'dashboard')}
        offlineZones={zones.length}
        game={game}
        onGame={() => {
          loadAllCatches();
          openSub('game', 'dashboard');
        }}
        onChat={() => openChat('dashboard')}
        chatUnread={chatUnread}
        onMap={() => (tripRef.current ? setScreen('trip') : openSub('map', 'dashboard'))}
        onReturnHome={onReturnHomeTile}
        onSosInfo={showSosInfo}
        onPique={() => openSub('pique', 'dashboard')}
        onSpots={() => openSub('spots', 'dashboard')}
        spotsCount={allSpots.length}
        onTides={() => openSub('tides', 'dashboard')}
        position={anyPos}
        onLocate={locateMe}
        onForecast={() => openSub('forecast', 'dashboard')}
        moon={moonInfo(new Date())}
        tides={tides ? { ...tides, summary: tides.series ? tideSummary(tides.series, Date.now()) : null } : null}
        tidesLoading={tidesLoading}
      />
    );
  }

  // v0.6: en el zarpe y en el mapa no va la barra de arriba, para que el mapa y los botones de emergencia tengan más espacio
  const showTopBar = !booting && isConfigured && !!token && !['ar', 'login', 'trip', 'map', 'admin'].includes(screen);
  const showDrawer = !booting && isConfigured && !!token && screen !== 'ar' && screen !== 'login';

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <TutorialProvider ref={tutorialRef} onStepScreen={onTutorialStep} onFinish={onTutorialFinish} insets={{ top: 0, bottom: 16 }}>
        {showTopBar ? (
          <TopBar
            onMenu={() => setDrawerOpen(true)}
            menuBadge={chatUnread ? (chatUnread > 99 ? '99+' : String(chatUnread)) : null}
            conditions={conditions}
            conditionsLoading={conditionsLoading}
            onlineText={onlineBadgeText(online)}
            online={online}
            onConditionsPress={showConditions}
            update={updateInfo}
            onUpdatePress={onUpdatePress}
            onUpdateDismiss={onUpdateDismiss}
          />
        ) : null}
        <View style={styles.content}>{content}</View>
        {xpToast ? (
          <View style={styles.toast} pointerEvents="none">
            <Text style={styles.toastText}>{xpToast}</Text>
          </View>
        ) : null}
        <UpdatePrompt release={updatePrompt && !trip && token ? updatePrompt : null} onLater={() => setUpdatePrompt(null)} />
        {showDrawer ? (
          <Drawer
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            onSelect={onMenuSelect}
            user={user}
            trip={trip}
            isAdmin={isAdmin}
            unread={chatUnread}
            current={menuCurrent}
            levelText={`🏅 Nivel ${game.level} · ${game.rank}`}
            lockedIds={LOCKED_MENU.filter((id) => isMenuLocked(id, access))}
          />
        ) : null}
      </TutorialProvider>
      <ChangePasswordModal visible={mustChangePw} required onDone={() => setMustChangePw(false)} />
      <AlarmModal
        visible={alarmVisible}
        mode={mode}
        trip={trip}
        now={now}
        busy={busy}
        onConfirm={() => doConfirm()}
        onConfirmNewEta={confirmWithNewEta}
        onExtend={extendEta}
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
        shareCatches={share.value}
      />
      <SpotForm draft={spotDraft} saving={spotSaving} onSave={onSpotFormSave} onCancel={() => setSpotDraft(null)} />
      <Celebration
        data={celebration && !alarmVisible && !emergency && !capsizeDetection && !sosModalVisible && !catchFormOpen ? celebration : null}
        onClose={() => setCelebration(null)}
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
  musicBtn: { position: 'absolute', right: 12, bottom: 96, backgroundColor: 'rgba(16,37,66,0.92)', borderRadius: 22, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', elevation: 6 },
  musicText: { color: colors.white, fontSize: 14, fontWeight: '600' },
  root: { flex: 1, backgroundColor: colors.navy, paddingTop: RNStatusBar.currentHeight || 24 },
  content: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.navy },
  bootText: { color: colors.white, fontSize: 20, fontWeight: '700', marginTop: 14 },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 110,
    backgroundColor: colors.navy,
    borderRadius: 22,
    maxWidth: '90%',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 2,
    borderColor: colors.orange,
    elevation: 10,
  },
  toastText: { color: colors.white, fontSize: 16, fontWeight: '700', textAlign: 'center' },
});
