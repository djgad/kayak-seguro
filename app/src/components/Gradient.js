// Fondo con degradado lineal (react-native-svg). Se pone como primer hijo (posición absoluta) de una vista.
import React, { useId, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

export function useSvgId(prefix = 'g') {
  const raw = useId();
  return `${prefix}${String(raw).replace(/[^A-Za-z0-9]/g, '')}`;
}

// colors: 2 o 3 colores; vertical (arriba -> abajo) o diagonal (por defecto)
// v1.3.6: se mide el contenedor y el dibujo usa ese tamaño exacto. Con "100%" el SVG a veces quedaba con el
// tamaño de antes cuando la vista crecía (la cabecera no llegaba al borde derecho ni al de abajo).
export default function Gradient({ colors, vertical = false, radius = 0, style }) {
  const id = useSvgId('grad');
  const [size, setSize] = useState(null);
  const list = colors && colors.length ? colors : ['#0B2545', '#1D4E89'];
  const onLayout = (e) => {
    const { width, height } = e.nativeEvent.layout;
    const w = Math.ceil(width);
    const h = Math.ceil(height);
    if (!size || size.w !== w || size.h !== h) setSize({ w, h });
  };
  return (
    <View style={[StyleSheet.absoluteFill, style]} onLayout={onLayout} pointerEvents="none">
      {size ? <GradientSvg id={id} list={list} vertical={vertical} radius={radius} w={size.w} h={size.h} /> : null}
    </View>
  );
}

function GradientSvg({ id, list, vertical, radius, w, h }) {
  return (
    <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" pointerEvents="none">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2={vertical ? '0' : '1'} y2="1">
          {list.map((c, i) => (
            <Stop key={`${c}-${i}`} offset={list.length === 1 ? 0 : i / (list.length - 1)} stopColor={c} stopOpacity={1} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={w} height={h} rx={radius} ry={radius} fill={`url(#${id})`} />
    </Svg>
  );
}
