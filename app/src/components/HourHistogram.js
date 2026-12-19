// v0.6 — Histograma de 24 barras (capturas por hora de Chile) para la ficha de una zona del mapa de pique.
import React from 'react';
import { View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { histogramBars } from '../piqueLogic';
import { colors } from '../theme';

export default function HourHistogram({ hours, color = colors.sea, width = 300, height = 90, band = null, bestHour = null }) {
  const chartH = height - 18;
  const bars = histogramBars(hours, width, chartH, { band });
  return (
    <View accessibilityRole="image" accessibilityLabel="Capturas por hora del día">
      <Svg width={width} height={height}>
        <Line x1={0} y1={chartH} x2={width} y2={chartH} stroke={colors.border} strokeWidth={1} />
        {bars.map((b) => (
          <Rect
            key={b.hour}
            x={b.x}
            y={b.value ? b.y : chartH - 1}
            width={b.width}
            height={b.value ? b.height : 1}
            rx={1.5}
            fill={b.value ? (b.hour === bestHour ? colors.orange : color) : colors.border}
            opacity={b.inBand ? 1 : 0.3}
          />
        ))}
        {[0, 6, 12, 18, 23].map((h) => (
          <SvgText key={h} x={(h + 0.5) * (width / 24)} y={height - 3} fontSize={11} fontWeight="700" fill={colors.textSoft} textAnchor="middle">
            {String(h).padStart(2, '0')}
          </SvgText>
        ))}
      </Svg>
    </View>
  );
}
