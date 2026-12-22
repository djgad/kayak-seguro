// Notificaciones locales (expo-notifications). En Expo Go no hay push remoto, por eso
// la alarma de arribo se programa localmente en el teléfono. El vigilante de Supabase igual escala por su cuenta.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getAlarmIds, setAlarmIds } from './storage';
import { tripAlarmAt, formatClock } from './logic';
import { tr } from './i18n'; // v1.1: avisos en el idioma elegido

export const ALARM_CHANNEL = 'alarma-arribo';
export const EMERGENCY_CHANNEL = 'emergencias-cercanas';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    priority: Notifications.AndroidNotificationPriority.MAX,
  }),
});

let channelsReady = false;
async function ensureChannels() {
  if (channelsReady || Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ALARM_CHANNEL, {
    name: tr('Alarma de arribo'),
    description: tr('Aviso 20 minutos antes de tu hora estimada de arribo'),
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    enableVibrate: true,
    vibrationPattern: [0, 800, 400, 800, 400, 800],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    bypassDnd: true,
    lightColor: '#FF8A00',
  });
  await Notifications.setNotificationChannelAsync(EMERGENCY_CHANNEL, {
    name: tr('Emergencias cercanas'),
    description: tr('Kayakistas cerca tuyo que no confirmaron su regreso'),
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    enableVibrate: true,
    vibrationPattern: [0, 1000, 300, 1000, 300, 1000],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    lightColor: '#C1121F',
  });
  channelsReady = true;
}

// Android 13+ pide permiso explícito. Devuelve true si quedó concedido.
export async function requestNotificationPermission() {
  try {
    await ensureChannels();
    const cur = await Notifications.getPermissionsAsync();
    if (cur.granted) return true;
    const res = await Notifications.requestPermissionsAsync();
    return !!res.granted;
  } catch {
    return false;
  }
}

export async function cancelTripAlarms() {
  const ids = await getAlarmIds();
  for (const id of ids) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch {}
  }
  await setAlarmIds([]);
}

async function scheduleAt(date, content, ids) {
  if (!date || isNaN(date.getTime()) || date.getTime() <= Date.now() + 5000) return;
  ids.push(
    await Notifications.scheduleNotificationAsync({
      content: { sound: 'default', priority: Notifications.AndroidNotificationPriority.MAX, ...content },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId: ALARM_CHANNEL },
    }),
  );
}

// v2: confirmó que vuelve ('returning'): aviso "¿Ya llegaste a tierra?" en returnCheckAt y otro en returnDeadline.
async function scheduleReturnAlarms(trip) {
  try {
    await ensureChannels();
    const ids = [];
    const deadline = new Date(trip.returnDeadline);
    await scheduleAt(
      trip.returnCheckAt ? new Date(trip.returnCheckAt) : null,
      {
        title: tr('¿Ya llegaste a tierra?'),
        body: tr(`Tienes hasta las ${formatClock(deadline)} para marcar "Llegué a tierra". Si no, se avisará a tus contactos de emergencia.`),
        data: { kind: 'return_check', tripId: trip.id },
      },
      ids,
    );
    await scheduleAt(
      deadline,
      {
        title: tr('No marcaste tu llegada a tierra'),
        body: tr('Se está avisando a tus contactos de emergencia y a los kayakistas cercanos. Abre Kayak Seguro y marca tu llegada o pide más tiempo.'),
        data: { kind: 'return_deadline', tripId: trip.id },
      },
      ids,
    );
    await setAlarmIds(ids);
  } catch {}
}

// Programa (reprograma) la alarma a eta − 20 min y un segundo aviso a la hora de arribo.
// En 'returning' (v2) programa los avisos del plazo para marcar llegada.
export async function scheduleTripAlarms(trip) {
  await cancelTripAlarms();
  if (trip && trip.status === 'returning' && trip.returnDeadline) {
    await scheduleReturnAlarms(trip);
    return;
  }
  if (!trip || !trip.eta || !['active', 'alarm'].includes(trip.status)) return;
  try {
    await ensureChannels();
    const now = Date.now();
    const eta = new Date(trip.eta);
    const alarmAt = tripAlarmAt(trip);
    const ids = [];
    if (alarmAt.getTime() > now + 5000) {
      ids.push(
        await Notifications.scheduleNotificationAsync({
          content: {
            title: tr('¿Todo bien en el mar?'),
            body: tr(`Tu hora estimada de arribo es a las ${formatClock(eta)}. Abre Kayak Seguro y confirma que estás bien y vienes de regreso.`),
            sound: 'default',
            priority: Notifications.AndroidNotificationPriority.MAX,
            data: { kind: 'alarm', tripId: trip.id },
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: alarmAt, channelId: ALARM_CHANNEL },
        }),
      );
    }
    // v0.9.4: último aviso fuerte 5 min antes (por si se quedó dormido): después el teléfono y el servidor avisan solos
    const lastCall = new Date(eta.getTime() - 5 * 60000);
    if (lastCall.getTime() > now + 5000 && lastCall.getTime() > alarmAt.getTime() + 60000) {
      ids.push(
        await Notifications.scheduleNotificationAsync({
          content: {
            title: tr('⚠️ En 5 minutos avisaremos a tus contactos'),
            body: tr('Aún no confirmas que estás bien. Abre Kayak Seguro y confirma, o se enviará el aviso de emergencia por SMS y Telegram.'),
            sound: 'default',
            priority: Notifications.AndroidNotificationPriority.MAX,
            vibrate: [0, 800, 300, 800, 300, 800],
            data: { kind: 'alarm', tripId: trip.id },
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: lastCall, channelId: ALARM_CHANNEL },
        }),
      );
    }
    if (eta.getTime() > now + 5000) {
      ids.push(
        await Notifications.scheduleNotificationAsync({
          content: {
            title: tr('Pasó tu hora estimada de arribo'),
            body: tr('Si no confirmas, se avisará a tus contactos de emergencia y a los kayakistas cercanos. Abre la app y confirma.'),
            sound: 'default',
            priority: Notifications.AndroidNotificationPriority.MAX,
            data: { kind: 'eta', tripId: trip.id },
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: eta, channelId: ALARM_CHANNEL },
        }),
      );
    }
    await setAlarmIds(ids);
  } catch {
    // Sin permiso de notificaciones: queda la alarma en pantalla y la del servidor.
  }
}

// Aviso inmediato (por ejemplo emergencia cercana con la app en segundo plano).
export async function notifyNow(title, body, data = {}) {
  try {
    await ensureChannels();
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: 'default', priority: Notifications.AndroidNotificationPriority.MAX, data },
      trigger: Platform.OS === 'android' ? { channelId: EMERGENCY_CHANNEL } : null,
    });
  } catch {}
}
