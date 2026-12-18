// Capturas -> marcadores del mapa (color y sigla por especie) + leyenda. Las capturas son privadas: sólo se
// dibujan en los mapas del dueño.
import { formatClockDay, speciesLegend, speciesStyle } from './logic';

export function catchToMarker(c) {
  const st = speciesStyle(c.species);
  const parts = [];
  if (typeof c.sizeCm === 'number') parts.push(`${c.sizeCm} cm`);
  if (typeof c.weightKg === 'number') parts.push(`${String(c.weightKg).replace('.', ',')} kg`);
  return {
    lat: c.lat,
    lon: c.lon,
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
