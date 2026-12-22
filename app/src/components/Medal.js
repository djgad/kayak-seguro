// v0.5 — Medallas coleccionables dibujadas con react-native-svg (diseño propio):
//  - SpeciesMedal: medalla redonda con cinta, anillo según el nivel (bronce / plata / oro), olas y un pez
//    estilizado (silueta propia) con el color de la especie, y el nombre en una banda.
//  - RankMedal: escudo con estrella y el número de nivel, color según el rango, y el nombre del rango.
// Bloqueadas: en gris con un candado.
import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Polygon, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { useSvgId } from './Gradient';

const GREY = { ring: '#A9B4BF', ringLight: '#D5DCE3', inner: '#7D8B99', inner2: '#95A2AF', fish: '#C3CCD5', ribbonA: '#9AA6B2', ribbonB: '#B9C3CD', banner: '#8E9AA6' };

// Siluetas de pez propias (cabeza a la izquierda, cola a la derecha)
const FISH = {
  normal: {
    body: 'M29 72 C37 59, 56 57, 66 69 L77 61 L74.5 72 L77 83 L66 75 C56 87, 37 85, 29 72 Z',
    fin: 'M45 61.5 L51 54 L57 63 Z',
    eyes: [[36.5, 69.5]],
  },
  long: {
    body: 'M23 72 C33 64.5, 59 64, 70 70 L81 63.5 L78.5 72 L81 80.5 L70 74 C59 80, 33 79.5, 23 72 Z',
    fin: 'M42 66 L50 60 L58 66.5 Z',
    eyes: [[29.5, 70.5]],
  },
  flat: {
    body: 'M27 73 C32 57, 61 56, 68 70 L78 64.5 L76 73 L78 81.5 L68 76 C61 89, 32 89, 27 73 Z',
    fin: 'M36 62 C46 57, 58 57, 65 64',
    eyes: [[35.5, 67], [40, 64.8]],
  },
};
const FISH_OF = { lenguado: 'flat', congrio: 'long', sierra: 'long', pejerrey: 'long' };

function shade(hex, f) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function star(cx, cy, R, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rad = i % 2 === 0 ? R : r;
    pts.push(`${(cx + rad * Math.cos(a)).toFixed(2)},${(cy + rad * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

function Padlock({ x = 50, y = 70 }) {
  return (
    <G>
      <Path d={`M${x - 7} ${y - 2} L${x - 7} ${y - 8} C${x - 7} ${y - 17}, ${x + 7} ${y - 17}, ${x + 7} ${y - 8} L${x + 7} ${y - 2}`} stroke="#FFFFFF" strokeWidth={3.5} fill="none" />
      <Rect x={x - 11} y={y - 3} width={22} height={17} rx={3} fill="#FFFFFF" />
      <Circle cx={x} cy={y + 4} r={2.6} fill="#7D8B99" />
    </G>
  );
}

function Banner({ y = 99, text, fill, locked }) {
  const len = String(text || '').length || 1;
  const fs = Math.max(6.5, Math.min(11, 150 / len));
  return (
    <G>
      <Path d={`M6 ${y} L94 ${y} L88 ${y + 8} L94 ${y + 16} L6 ${y + 16} L12 ${y + 8} Z`} fill={fill} stroke="#FFFFFF" strokeWidth={1.5} />
      <SvgText x="50" y={y + 11.6} fontSize={fs} fontWeight="bold" fill={locked ? '#F2F4F6' : '#FFFFFF'} textAnchor="middle">
        {text}
      </SvgText>
    </G>
  );
}

export function SpeciesMedal({ species = 'otra', tier = 'bronce', tierColor = '#B5793A', tierLight = '#E3B07A', color = '#7F8C8D', label, size = 96, locked, xl }) {
  const id = useSvgId('m');
  const ring = locked ? GREY.ring : tierColor;
  const ringLight = locked ? GREY.ringLight : tierLight;
  const inner = locked ? GREY.inner : '#0B2545';
  const inner2 = locked ? GREY.inner2 : '#1D4E89';
  const fish = locked ? GREY.fish : color;
  const f = FISH[FISH_OF[species] || 'normal'];
  // v1.2: 1 a 5 estrellas (bronce, plata, oro, platino, diamante)
  const stars = { bronce: 1, plata: 2, oro: 3, platino: 4, diamante: 5 }[tier] || 1;
  const sR = stars > 3 ? 3.9 : 4.6;
  const sGap = stars > 3 ? 9 : 11;
  return (
    <Svg width={size} height={size * 1.2} viewBox="0 0 100 120">
      <Defs>
        <LinearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={ringLight} />
          <Stop offset="0.5" stopColor={ring} />
          <Stop offset="1" stopColor={shade(ring, -0.35)} />
        </LinearGradient>
        <LinearGradient id={`${id}i`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={inner2} />
          <Stop offset="1" stopColor={inner} />
        </LinearGradient>
      </Defs>
      {/* Cinta */}
      <Polygon points="20,0 44,0 53,38 34,44" fill={locked ? GREY.ribbonA : '#13315C'} />
      <Polygon points="27,0 35,0 44.5,40 38,42" fill={locked ? GREY.ribbonB : '#FF8A00'} />
      <Polygon points="56,0 80,0 66,44 47,38" fill={locked ? GREY.ribbonA : '#13315C'} />
      <Polygon points="65,0 73,0 62,42 55.5,40" fill={locked ? GREY.ribbonB : '#FF8A00'} />
      {/* Disco */}
      <Circle cx="50" cy="72" r="40" fill={`url(#${id}r)`} stroke={shade(ring, -0.45)} strokeWidth={1.5} />
      <Circle cx="50" cy="72" r="31" fill={`url(#${id}i)`} stroke={shade(ringLight, 0.2)} strokeWidth={1.5} />
      {/* Olas */}
      <Path d="M21 84 C27 79, 33 79, 39 84 C45 89, 51 89, 57 84 C63 79, 69 79, 79 84 L77 92 C68 100, 32 100, 23 92 Z" fill={locked ? '#8995A2' : '#1F7A8C'} opacity={0.85} />
      <Path d="M24 90 C30 86, 36 86, 42 90 C48 94, 54 94, 60 90 C66 86, 72 86, 76 90" stroke={locked ? '#B5BFC9' : '#7FD1E0'} strokeWidth={1.6} fill="none" />
      {locked ? (
        <Padlock x={50} y={70} />
      ) : (
        <G>
          <Path d={f.body} fill={fish} stroke="#FFFFFF" strokeWidth={1.8} strokeLinejoin="round" />
          {f.fin.includes('Z') ? (
            <Path d={f.fin} fill={shade(fish, -0.25)} stroke="#FFFFFF" strokeWidth={1.2} strokeLinejoin="round" />
          ) : (
            <Path d={f.fin} stroke="#FFFFFF" strokeWidth={1.4} fill="none" strokeDasharray="2,2" />
          )}
          {f.eyes.map(([x, y], i) => (
            <G key={i}>
              <Circle cx={x} cy={y} r={2.6} fill="#FFFFFF" />
              <Circle cx={x - 0.4} cy={y} r={1.2} fill="#0B2545" />
            </G>
          ))}
        </G>
      )}
      {/* Estrellas del nivel (1 bronce, 2 plata, 3 oro) */}
      {Array.from({ length: stars }).map((_, i) => {
        const cx = 50 + (i - (stars - 1) / 2) * sGap;
        return <Polygon key={i} points={star(cx, 46, sR, sR * 0.43)} fill={locked ? '#E0E5EA' : tier === 'diamante' ? '#C9F2FF' : '#FFE08A'} stroke={shade(ring, -0.45)} strokeWidth={0.8} />;
      })}
      {/* v1.2: medallas de talla llevan la marca XL */}
      {xl ? (
        <G>
          <Circle cx="80" cy="44" r="10" fill={locked ? GREY.banner : '#FF8A00'} stroke="#FFFFFF" strokeWidth={1.5} />
          <SvgText x="80" y="47.6" fontSize="9.5" fontWeight="bold" fill="#FFFFFF" textAnchor="middle">
            XL
          </SvgText>
        </G>
      ) : null}
      <Banner text={label} fill={locked ? GREY.banner : shade(ring, -0.2)} locked={locked} />
    </Svg>
  );
}

export function RankMedal({ level = 2, rank = '', color = '#1D4E89', size = 96, locked }) {
  const id = useSvgId('k');
  const c = locked ? GREY.ring : color;
  const shield = 'M50 6 L88 18 L88 56 C88 82 70 99 50 110 C30 99 12 82 12 56 L12 18 Z';
  const inner = 'M50 15 L80 24.5 L80 56 C80 77 66 91 50 100 C34 91 20 77 20 56 L20 24.5 Z';
  const num = String(level);
  return (
    <Svg width={size} height={size * 1.2} viewBox="0 0 100 120">
      <Defs>
        <LinearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={shade(c, 0.45)} />
          <Stop offset="0.55" stopColor={c} />
          <Stop offset="1" stopColor={shade(c, -0.4)} />
        </LinearGradient>
        <LinearGradient id={`${id}i`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={locked ? GREY.inner2 : '#13315C'} />
          <Stop offset="1" stopColor={locked ? GREY.inner : '#071A33'} />
        </LinearGradient>
      </Defs>
      <Path d={shield} fill={`url(#${id}s)`} stroke={shade(c, -0.5)} strokeWidth={1.5} />
      <Path d={inner} fill={`url(#${id}i)`} stroke={shade(c, 0.3)} strokeWidth={1.5} />
      {/* Remos cruzados (diseño propio) */}
      <G opacity={locked ? 0.5 : 0.9}>
        <Path d="M30 88 L70 40" stroke={locked ? '#B5BFC9' : '#FFB347'} strokeWidth={3} strokeLinecap="round" />
        <Path d="M70 88 L30 40" stroke={locked ? '#B5BFC9' : '#FFB347'} strokeWidth={3} strokeLinecap="round" />
        <Path d="M66 44 C70 36, 76 36, 76 40 C76 44, 72 48, 66 44 Z" fill={locked ? '#B5BFC9' : '#FF8A00'} />
        <Path d="M34 44 C30 36, 24 36, 24 40 C24 44, 28 48, 34 44 Z" fill={locked ? '#B5BFC9' : '#FF8A00'} />
      </G>
      <Polygon points={star(50, 28, 8.5, 3.6)} fill={locked ? '#E0E5EA' : '#FFD54A'} stroke={shade(c, -0.5)} strokeWidth={0.8} />
      {locked ? (
        <Padlock x={50} y={66} />
      ) : (
        <SvgText x="50" y="76" fontSize={num.length > 1 ? 30 : 34} fontWeight="bold" fill="#FFFFFF" stroke="#071A33" strokeWidth={0.8} textAnchor="middle">
          {num}
        </SvgText>
      )}
      <Banner text={rank} fill={locked ? GREY.banner : shade(c, -0.15)} locked={locked} />
    </Svg>
  );
}

// v1.2 — Logro: hexágono del color del nivel con un ícono
export function AchievementMedal({ emoji = '🏅', tierColor = '#B5793A', tierLight = '#E3B07A', label, size = 96, locked }) {
  const id = useSvgId('a');
  const c = locked ? GREY.ring : tierColor;
  const l = locked ? GREY.ringLight : tierLight;
  const hex = 'M50 8 L86 29 L86 71 L50 92 L14 71 L14 29 Z';
  const hexIn = 'M50 17 L78 33.5 L78 66.5 L50 83 L22 66.5 L22 33.5 Z';
  return (
    <View style={{ width: size, height: size * 1.2 }}>
      <Svg width={size} height={size * 1.2} viewBox="0 0 100 120">
        <Defs>
          <LinearGradient id={`${id}h`} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={l} />
            <Stop offset="0.5" stopColor={c} />
            <Stop offset="1" stopColor={shade(c, -0.35)} />
          </LinearGradient>
        </Defs>
        <Path d={hex} fill={`url(#${id}h)`} stroke={shade(c, -0.45)} strokeWidth={1.5} />
        <Path d={hexIn} fill={locked ? GREY.inner : '#0B2545'} stroke={shade(l, 0.2)} strokeWidth={1.5} />
        {locked ? <Padlock x={50} y={52} /> : null}
        <Banner text={label} fill={locked ? GREY.banner : shade(c, -0.2)} locked={locked} />
      </Svg>
      {!locked ? (
        <Text
          style={{ position: 'absolute', top: size * 0.3, left: 0, right: 0, textAlign: 'center', fontSize: size * 0.3, lineHeight: size * 0.38 }}
          accessible={false}
        >
          {emoji}
        </Text>
      ) : null}
    </View>
  );
}

// Elige el dibujo según el objeto medalla de gameLogic
export default function Medal({ medal, size = 96, locked }) {
  if (!medal) return null;
  const isLocked = locked !== undefined ? locked : !medal.unlocked;
  if (medal.kind === 'rank') return <RankMedal level={medal.level} rank={medal.rank} color={medal.color} size={size} locked={isLocked} />;
  if (medal.kind === 'achievement')
    return <AchievementMedal emoji={medal.emoji} tierColor={medal.tierColor} tierLight={medal.tierLight} label={medal.label} size={size} locked={isLocked} />;
  return (
    <SpeciesMedal
      species={medal.species}
      tier={medal.tier}
      tierColor={medal.tierColor}
      tierLight={medal.tierLight}
      color={medal.color}
      label={medal.label}
      size={size}
      locked={isLocked}
      xl={medal.kind === 'size'}
    />
  );
}
