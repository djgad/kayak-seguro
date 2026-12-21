// Capturas -> marcadores del mapa (color y sigla por especie) + leyenda. Las capturas son privadas: sólo se
// dibujan en los mapas del dueño.
import { formatClockDay, speciesLegend, speciesStyle } from './logic.js';

// Silueta de cada especie (la dibuja el mapa): normal, torpedo (jurel, sierra), delgado (pejerrey),
// plano (lenguado), anguila (congrio).
export const FISH_SHAPE = {
  corvina: 'normal',
  cabinza: 'normal',
  rollizo: 'normal',
  vieja: 'deep',
  jurel: 'torpedo',
  sierra: 'torpedo',
  pejerrey: 'slim',
  lenguado: 'flat',
  congrio: 'eel',
  otra: 'normal',
};

export function catchToMarker(c) {
  const st = speciesStyle(c.species);
  const parts = [];
  if (typeof c.sizeCm === 'number') parts.push(`${c.sizeCm} cm`);
  if (typeof c.weightKg === 'number') parts.push(`${String(c.weightKg).replace('.', ',')} kg`);
  // v0.9: forma del pez según la especie y ficha completa al tocarlo
  const details = [];
  details.push(['Fecha', formatClockDay(c.t)]);
  if (typeof c.sizeCm === 'number') details.push(['Largo', `${c.sizeCm} cm`]);
  if (typeof c.weightKg === 'number') details.push(['Peso', `${String(c.weightKg).replace('.', ',')} kg`]);
  details.push(['Devuelto al mar', c.released ? 'Sí' : 'No']);
  if (c.note) details.push(['Nota', String(c.note).slice(0, 200)]);
  if (c.pending) details.push(['Estado', 'Pendiente de enviar']);
  return {
    lat: c.lat,
    lon: c.lon,
    species: st.label,
    shape: FISH_SHAPE[st.key] || 'normal',
    details,
    label: `${st.emoji} ${c.species || st.label}${parts.length ? ` · ${parts.join(' · ')}` : ''}`,
    sub: `${formatClockDay(c.t)}${c.released ? ' · devuelto' : ''}${c.pending ? ' · pendiente' : ''}`,
    pending: !!c.pending,
    color: st.color,
    short: st.short,
  };
}

// { markers, legend } para KayakMap (sólo capturas con posición)
export function catchMapData(catches) {
  const withPos = (catches || []).filter((c) => c && typeof c.lat === 'number' && typeof c.lon === 'number');
  return { markers: withPos.map(catchToMarker), legend: speciesLegend(withPos) };
}
