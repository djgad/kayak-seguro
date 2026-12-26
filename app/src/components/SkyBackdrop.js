// v1.3.5 — Fondo dibujado de la tarjeta de cada día del pronóstico semanal según el cielo: sol (despejado), sol y
// nube (parcial), nubes (nublado), bancos de niebla, lluvia, nieve y tormenta. Va a la derecha y suave, para que
// los datos de la tarjeta se sigan leyendo bien. Dibujos propios con SVG.
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Polygon, Rect, Stop } from 'react-native-svg';

const TINT = {
  clear: ['#FFB300', '#FF8A00'],
  partly: ['#FFC94D', '#7FA7D9'],
  cloudy: ['#9DB0C6', '#6F8197'],
  fog: ['#B8C4D0', '#8E9BAA'],
  rain: ['#4F86C6', '#2D5A8E'],
  snow: ['#CFE3F7', '#9FC2E6'],
  storm: ['#5B4B8A', '#2C2448'],
};

function Sun({ cx, cy, r, color = '#FFC21A' }) {
  const rays = [];
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    rays.push(
      <Line key={i} x1={cx + Math.cos(a) * (r + 10)} y1={cy + Math.sin(a) * (r + 10)} x2={cx + Math.cos(a) * (r + 30)} y2={cy + Math.sin(a) * (r + 30)} stroke={color} strokeWidth={8} strokeLinecap="round" />,
    );
  }
  return (
    <G>
      <Circle cx={cx} cy={cy} r={r + 22} fill={color} opacity={0.18} />
      {rays}
      <Circle cx={cx} cy={cy} r={r} fill={color} />
    </G>
  );
}

function Cloud({ x, y, s = 1, color = '#E8EEF5' }) {
  return (
    <Path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M20 60 C0 60 0 32 22 32 C24 12 52 6 62 24 C72 10 100 14 100 38 C118 38 120 60 102 60 Z"
      fill={color}
    />
  );
}

function Scene({ kind }) {
  switch (kind) {
    case 'clear':
      return <Sun cx={330} cy={70} r={46} />;
    case 'partly':
      return (
        <G>
          <Sun cx={315} cy={60} r={36} />
          <Cloud x={250} y={60} s={1.25} />
        </G>
      );
    case 'cloudy':
      return (
        <G>
          <Cloud x={230} y={20} s={1.1} color="#C9D3DF" />
          <Cloud x={280} y={60} s={1.3} color="#E3E9F0" />
        </G>
      );
    case 'fog':
      return (
        <G>
          {[40, 70, 100, 130].map((yy, i) => (
            <Rect key={i} x={200 + (i % 2) * 30} y={yy} width={190} height={14} rx={7} fill="#DDE4EC" />
          ))}
        </G>
      );
    case 'rain':
      return (
        <G>
          <Cloud x={250} y={10} s={1.3} color="#C3CFDC" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Line key={i} x1={275 + i * 20} y1={105} x2={265 + i * 20} y2={135} stroke="#6FB1FF" strokeWidth={6} strokeLinecap="round" />
          ))}
        </G>
      );
    case 'snow':
      return (
        <G>
          <Cloud x={250} y={10} s={1.3} color="#EEF4FA" />
          {[0, 1, 2, 3, 4].map((i) => (
            <Circle key={i} cx={280 + i * 22} cy={115 + (i % 2) * 18} r={6} fill="#FFFFFF" />
          ))}
        </G>
      );
    case 'storm':
      return (
        <G>
          <Cloud x={245} y={10} s={1.35} color="#8D8AA8" />
          <Polygon points="315,95 290,140 310,140 296,180 340,125 318,125 332,95" fill="#FFD23F" />
        </G>
      );
    default:
      return null;
  }
}

export default function SkyBackdrop({ kind, dark = false }) {
  const [size, setSize] = useState(null);
  if (!kind || !TINT[kind]) return null;
  const onLayout = (e) => {
    const w = Math.ceil(e.nativeEvent.layout.width);
    const h = Math.ceil(e.nativeEvent.layout.height);
    if (!size || size.w !== w || size.h !== h) setSize({ w, h });
  };
  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout} pointerEvents="none">
      {size ? <Art kind={kind} dark={dark} w={size.w} h={size.h} /> : null}
    </View>
  );
}

// Mide como la tarjeta (sin "100%", que a veces queda con el tamaño anterior)
function Art({ kind, dark, w, h }) {
  const [a, b] = TINT[kind];
  return (
    <Svg width={w} height={h} viewBox="0 0 400 220" preserveAspectRatio="xMaxYMin slice" pointerEvents="none">
      <Defs>
        <LinearGradient id={`sky-${kind}`} x1="1" y1="0" x2="0.35" y2="0.6">
          <Stop offset="0" stopColor={a} stopOpacity={dark ? 0.32 : 0.28} />
          <Stop offset="1" stopColor={b} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="400" height="220" fill={`url(#sky-${kind})`} />
      <G opacity={dark ? 0.42 : 0.5}>
        <Scene kind={kind} />
      </G>
    </Svg>
  );
}
