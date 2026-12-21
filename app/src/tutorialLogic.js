// v0.5 — Tutorial interactivo ("coach marks"): pasos y geometría del recuadro resaltado y de la tarjeta.
// Lógica pura (sin React Native) para probarla con node --test.
'use strict';

// Cada paso: id, screen (pantalla preferida), targets (ids de elementos en orden de preferencia; si ninguno está
// en pantalla se muestra la tarjeta centrada), title, text.
const TUTORIAL_STEPS = [
  {
    id: 'bienvenida',
    screen: 'dashboard',
    targets: [],
    title: 'Bienvenido a Kayak Seguro',
    text: 'Te mostramos en un minuto para qué sirve cada parte de la app. Puedes saltar el tutorial cuando quieras y volver a verlo desde el menú.',
  },
  {
    id: 'menu',
    screen: 'dashboard',
    targets: ['top.menu'],
    title: 'Menú lateral',
    text: 'Toca ☰ para abrir el menú: zarpe, mapa, chat y walkie-talkie, mareas y luna, mapa de pique, mis puntos, bitácora, medallas, contactos, mapas sin conexión, configuración y salir.',
  },
  {
    id: 'barra',
    screen: 'dashboard',
    targets: ['top.bar'],
    title: 'Hora, tiempo y en línea',
    text: 'Arriba ves siempre la hora de Chile, la temperatura, el viento (nudos y km/h, con flecha hacia donde sopla), las ráfagas, el oleaje y cuántos kayakistas están en línea y en el mar.',
  },
  {
    id: 'zarpe',
    screen: 'dashboard',
    targets: ['dash.zarpe'],
    title: 'Marcar zarpe',
    text: 'Antes de salir al agua marca tu zarpe y la hora estimada de arribo. Si no confirmas que estás bien, Kayak Seguro avisa a tus contactos aunque tu teléfono se apague.',
  },
  {
    id: 'contactos',
    screen: 'dashboard',
    targets: ['dash.contacts'],
    title: 'Contactos de emergencia',
    text: 'Agrega al menos un contacto. Recibirá tu última posición (UTM y mapa) por WhatsApp si hay una emergencia.',
  },
  {
    id: 'chat',
    screen: 'dashboard',
    targets: ['dash.chat'],
    title: 'Chat y walkie-talkie',
    text: 'Habla con los kayakistas a menos de 10 km: escribe o mantén presionado el botón para hablar como con una radio.',
  },
  {
    id: 'nivel',
    screen: 'dashboard',
    targets: ['dash.level'],
    title: 'Juego y medallas',
    text: 'Cada captura suma puntos según la especie. Sube de nivel, gana tu rango y colecciona medallas de bronce, plata y oro.',
  },
  {
    id: 'pique',
    screen: 'dashboard',
    targets: ['dash.pique'],
    title: 'Mapa de pique',
    text: 'Zonas de ~500 m donde están picando los peces, con las capturas de todos los pescadores (sin nombres ni puntos exactos). Filtra por especie, por 7, 30 o 90 días y por horario; toca una zona para ver su mejor horario.',
  },
  {
    id: 'mareas',
    screen: 'dashboard',
    targets: ['dash.tides'],
    title: 'Mareas y luna',
    text: 'Próxima pleamar y bajamar con la curva de 48 h, y la fase de la luna. La marea es un pronóstico referencial: para navegar usa las tablas del SHOA.',
  },
  {
    id: 'puntos',
    screen: 'dashboard',
    targets: ['dash.spots'],
    title: 'Mis puntos de pesca',
    text: 'Guarda tus lugares favoritos (también manteniendo presionado el mapa). Son privados, se ven como ★ en tus mapas y con "Ir con la cámara" la línea verde te lleva hasta ellos.',
  },
  {
    id: 'mapa',
    screen: 'trip',
    targets: ['trip.map', 'dash.map'],
    title: 'Mapa y capas',
    text: 'Durante el zarpe ves tu posición, tu ruta y a los kayakistas cercanos. Con el botón 🗺 cambias entre Calles, Satélite, Topográfico y Cartas náuticas.',
  },
  {
    id: 'cuenta',
    screen: 'trip',
    targets: ['trip.countdown'],
    title: 'Cuenta regresiva',
    text: 'Muestra cuánto falta para tu hora estimada de arribo. 20 minutos antes suena la alarma "¿Todo bien en el mar?".',
  },
  {
    id: 'confirmar',
    screen: 'trip',
    targets: ['trip.confirm'],
    title: 'Estoy bien / Llegué a tierra',
    text: 'Confirma que vas de regreso cuando suene la alarma, pide más tiempo si lo necesitas y marca "Llegué a tierra" al llegar para cerrar el zarpe.',
  },
  {
    id: 'sos',
    screen: 'trip',
    targets: ['trip.sos', 'dash.sos'],
    title: 'Botón SOS',
    text: 'Mantén presionado 3 segundos el botón rojo: suena una alarma, se avisa a tus contactos y a los kayakistas cercanos, y se abre WhatsApp con tu posición.',
  },
  {
    id: 'casa',
    screen: 'trip',
    targets: ['trip.returnHome', 'dash.returnHome'],
    title: 'Volver a casa con la cámara',
    text: 'Apunta la cámara y verás una línea verde hacia tu punto de zarpe, con la distancia y el tiempo estimado.',
  },
  {
    id: 'captura',
    screen: 'trip',
    targets: ['trip.catch', 'dash.logbook'],
    title: 'Registrar captura',
    text: 'Anota especie y talla: queda en tu bitácora privada, aparece en tu mapa con el color de la especie y suma puntos para tu nivel.',
  },
  {
    id: 'seguimiento',
    screen: 'trip',
    targets: ['trip.shareTrack', 'dash.zarpe'],
    title: 'Compartir seguimiento',
    text: 'Durante el zarpe envía a tu familia un link con tu posición y ruta (se actualiza al recargar) y tu hora estimada de arribo. Se abre WhatsApp y tú presionas Enviar.',
  },
  {
    id: 'fin',
    screen: 'dashboard',
    targets: [],
    title: '¡Listo!',
    text: 'Buena pesca y buen regreso. Puedes repetir este tutorial desde el menú ☰ → Tutorial.',
  },
];

function resolveStepTarget(step, registered) {
  const has = registered instanceof Set ? (id) => registered.has(id) : (id) => (registered || []).includes(id);
  for (const t of (step && step.targets) || []) if (has(t)) return t;
  return null;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Recuadro resaltado: el rectángulo del elemento + margen, recortado a la pantalla.
// rect {x, y, width, height}; screen {width, height}. Devuelve null si el elemento no se ve.
function holeRect(rect, screen, pad = 8) {
  if (!rect || !screen) return null;
  const { x, y, width, height } = rect;
  if (![x, y, width, height].every((v) => typeof v === 'number' && Number.isFinite(v)) || width <= 0 || height <= 0) return null;
  const x0 = clamp(x - pad, 0, screen.width);
  const y0 = clamp(y - pad, 0, screen.height);
  const x1 = clamp(x + width + pad, 0, screen.width);
  const y1 = clamp(y + height + pad, 0, screen.height);
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// Fracción del elemento que queda dentro de la pantalla (para decidir si hay que desplazar).
function visibleFraction(rect, screen) {
  if (!rect || !screen || !(rect.width > 0) || !(rect.height > 0)) return 0;
  const w = Math.max(0, Math.min(rect.x + rect.width, screen.width) - Math.max(rect.x, 0));
  const h = Math.max(0, Math.min(rect.y + rect.height, screen.height) - Math.max(rect.y, 0));
  return (w * h) / (rect.width * rect.height);
}

// Cuatro rectángulos oscuros alrededor del recuadro (arriba, abajo, izquierda, derecha). Sin recuadro: toda la pantalla.
function dimRects(hole, screen) {
  if (!screen) return [];
  if (!hole) return [{ x: 0, y: 0, width: screen.width, height: screen.height }];
  const bottomY = hole.y + hole.height;
  return [
    { x: 0, y: 0, width: screen.width, height: hole.y },
    { x: 0, y: bottomY, width: screen.width, height: Math.max(0, screen.height - bottomY) },
    { x: 0, y: hole.y, width: hole.x, height: hole.height },
    { x: hole.x + hole.width, y: hole.y, width: Math.max(0, screen.width - hole.x - hole.width), height: hole.height },
  ].filter((r) => r.width > 0 && r.height > 0);
}

// Posición vertical de la tarjeta: debajo del recuadro si cabe, si no arriba, si no centrada (recortada a la pantalla).
function tooltipPosition(hole, tooltipHeight, screen, margin = 14, insets = { top: 0, bottom: 0 }) {
  const h = Math.max(0, tooltipHeight || 0);
  const minTop = (insets && insets.top) || 0;
  const maxTop = Math.max(minTop, screen.height - ((insets && insets.bottom) || 0) - h);
  if (!hole) return { top: clamp(Math.round((screen.height - h) / 2), minTop, maxTop), placement: 'center' };
  const below = hole.y + hole.height + margin;
  if (below + h <= screen.height - ((insets && insets.bottom) || 0)) return { top: Math.round(below), placement: 'below' };
  const above = hole.y - margin - h;
  if (above >= minTop) return { top: Math.round(above), placement: 'above' };
  return { top: clamp(Math.round((screen.height - h) / 2), minTop, maxTop), placement: 'center' };
}

// Punta de la tarjeta (triángulo) apuntando al centro del recuadro, sin salirse de la tarjeta.
function arrowLeft(hole, cardLeft, cardWidth, arrowSize = 18) {
  if (!hole) return null;
  const cx = hole.x + hole.width / 2;
  return clamp(cx - cardLeft - arrowSize / 2, 16, Math.max(16, cardWidth - 16 - arrowSize));
}

// v0.9 — Tarjeta del tutorial con el teléfono horizontal: ancho limitado y, si cabe, al costado del recuadro
// (encima o debajo taparía casi toda la pantalla). Devuelve { left, top, width, placement }.
function cardLayout(hole, cardH, screen, insets = { top: 0, bottom: 0 }, margin = 14) {
  const landscape = screen.width > screen.height;
  const width = landscape ? Math.min(440, Math.max(260, Math.round(screen.width * 0.46))) : Math.max(200, screen.width - 28);
  const h = Math.max(0, cardH || 0);
  const minTop = (insets && insets.top) || 0;
  const maxTop = Math.max(minTop, screen.height - ((insets && insets.bottom) || 0) - h);
  if (landscape && hole) {
    const roomRight = screen.width - (hole.x + hole.width) - margin * 2;
    const roomLeft = hole.x - margin * 2;
    const top = clamp(Math.round(hole.y + hole.height / 2 - h / 2), minTop, maxTop);
    if (roomRight >= width) return { left: Math.round(hole.x + hole.width + margin), top, width, placement: 'right' };
    if (roomLeft >= width) return { left: Math.round(hole.x - margin - width), top, width, placement: 'left' };
  }
  const pos = tooltipPosition(hole, h, screen, 16, insets);
  const left = landscape ? Math.round((screen.width - width) / 2) : 14;
  return { left, top: pos.top, width, placement: pos.placement };
}

// v0.9.3: el tutorial es obligatorio la primera vez que entra CADA cuenta.
// accountSeen: lo que dice la cuenta en Supabase (true/false, o null si no se pudo leer); localSeen: marca de esta
// cuenta en este teléfono (por si se terminó sin internet).
function needsTutorial({ accountSeen = null, localSeen = false } = {}) {
  if (accountSeen === true || localSeen === true) return false;
  return true;
}

module.exports = {
  needsTutorial,
  TUTORIAL_STEPS,
  resolveStepTarget,
  holeRect,
  visibleFraction,
  dimRects,
  tooltipPosition,
  arrowLeft,
  cardLayout,
};
