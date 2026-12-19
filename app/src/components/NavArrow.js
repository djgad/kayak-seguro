// Flecha de navegación (react-native-svg): apunta hacia arriba y se gira `angle` grados (positivo = horario).
// Verde cuando vas en línea; blanca con borde oscuro en otro caso, para leerse sobre la imagen de la cámara.
import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

export const NAV_GREEN = '#22E36B';

export function NavArrow({ angle = 0, size = 112, aligned = false, dim = false }) {
  const fill = aligned ? NAV_GREEN : '#FFFFFF';
  return (
    <View
      pointerEvents="none"
      style={{ width: size, height: size, opacity: dim ? 0.45 : 1, transform: [{ rotate: `${Number.isFinite(angle) ? angle : 0}deg` }] }}
    >
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Circle cx="50" cy="50" r="47" fill="rgba(0,0,0,0.45)" stroke={aligned ? NAV_GREEN : 'rgba(255,255,255,0.35)'} strokeWidth="2" />
        <Path d="M50 9 L78 70 L50 57 L22 70 Z" fill={fill} stroke="#071A33" strokeWidth="3" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

// Chevrón de borde (‹ o ›) que indica hacia qué lado girar cuando el objetivo queda fuera de la imagen.
export function EdgeChevron({ side = 'right', size = 54 }) {
  const d = side === 'left' ? 'M64 14 L30 50 L64 86' : 'M36 14 L70 50 L36 86';
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" pointerEvents="none">
      <Path d={d} fill="none" stroke="#071A33" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" opacity={0.55} />
      <Path d={d} fill="none" stroke={NAV_GREEN} strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
