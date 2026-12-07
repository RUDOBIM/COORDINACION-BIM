import React from 'react';
import { Sector } from 'recharts';

const RAD = Math.PI / 180;

/**
 * Sector de dona que, al pasar el ratón, se separa hacia afuera en dirección radial (desde el centro),
 * con una transición suave. Reemplaza el `hover:scale` de CSS, que escalaba desde la esquina del SVG
 * y hacía parpadear la gráfica (el sector se movía fuera del cursor y volvía).
 */
export function radialSlice(offset = 7) {
  return (props: any) => {
    const { isActive, midAngle = 0, cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill, stroke, strokeWidth, opacity } = props;
    const dx = isActive ? Math.cos(-midAngle * RAD) * offset : 0;
    const dy = isActive ? Math.sin(-midAngle * RAD) * offset : 0;
    return (
      <g style={{ transform: `translate(${dx}px, ${dy}px)`, transition: 'transform 180ms ease-out' }}>
        <Sector
          cx={cx}
          cy={cy}
          innerRadius={innerRadius}
          outerRadius={isActive ? outerRadius + 2 : outerRadius}
          startAngle={startAngle}
          endAngle={endAngle}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          opacity={opacity}
          style={{ filter: isActive ? 'drop-shadow(0 2px 3px rgba(15,23,42,.25))' : undefined }}
        />
      </g>
    );
  };
}
