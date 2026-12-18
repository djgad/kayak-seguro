// Fondo con degradado lineal (react-native-svg). Se pone como primer hijo (posición absoluta) de una vista.
import React, { useId } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

export function useSvgId(prefix = 'g') {
  const raw = useId();
  return `${prefix}${String(raw).replace(/[^A-Za-z0-9]/g, '')}`;
}

// colors: 2 o 3 colores; vertical (arriba -> abajo) o diagonal (por defecto)
export default function Gradient({ colors, vertical = false, radius = 0, style }) {
  const id = useSvgId('grad');
  const list = colors && colors.length ? colors : ['#0B2545', '#1D4E89'];
  return (
    <Svg style={[StyleSheet.absoluteFill, style]} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2={vertical ? '0' : '1'} y2="1">
          {list.map((c, i) => (
            <Stop key={`${c}-${i}`} offset={list.length === 1 ? 0 : i / (list.length - 1)} stopColor={c} stopOpacity={1} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" rx={radius} ry={radius} fill={`url(#${id})`} />
    </Svg>
  );
}
