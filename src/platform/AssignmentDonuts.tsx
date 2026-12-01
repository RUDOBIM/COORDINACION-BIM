import { useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { X } from 'lucide-react';

export interface DonutSlice { key: string; label: string; value: number; color: string }
export interface DonutDef { id: string; title: string; slices: DonutSlice[] }

/** Gráfico de dona animado; clic en un segmento = filtra la tabla (clic de nuevo = quita el filtro). */
function Donut({ def, active, onPick }: { def: DonutDef; active?: string; onPick: (key: string | undefined) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const data = def.slices.filter((s) => s.value > 0);
  const total = data.reduce((a, s) => a + s.value, 0);
  const act = data.find((s) => s.key === active);
  return (
    <div className="bg-white border rounded-xl p-3 flex flex-col min-w-0">
      <div className="flex items-center justify-between mb-1">
        <div className="text-xs font-bold text-slate-700 uppercase tracking-wide">{def.title}</div>
        {active !== undefined && (
          <button className="text-[10px] text-blue-600 hover:underline flex items-center gap-0.5" onClick={() => onPick(undefined)}>
            <X className="w-3 h-3" /> Quitar
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <div className="relative w-[120px] h-[120px] shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data.length ? data : [{ key: '_', label: 'Sin datos', value: 1, color: '#e2e8f0' }]}
                dataKey="value"
                nameKey="label"
                innerRadius={36}
                outerRadius={56}
                paddingAngle={data.length > 1 ? 2 : 0}
                stroke="none"
                isAnimationActive
                animationDuration={700}
                onMouseEnter={(_, i) => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onClick={(_, i) => data[i] && onPick(data[i].key === active ? undefined : data[i].key)}
                style={{ cursor: data.length ? 'pointer' : 'default' }}
              >
                {(data.length ? data : [{ key: '_', color: '#e2e8f0' } as DonutSlice]).map((s, i) => (
                  <Cell
                    key={s.key}
                    fill={s.color}
                    opacity={active === undefined || s.key === active ? (hover === null || hover === i ? 1 : 0.75) : 0.25}
                  />
                ))}
              </Pie>
              {data.length > 0 && <Tooltip formatter={(v: any, n: any) => [`${v} (${Math.round((Number(v) / total) * 100)}%)`, n]} />}
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <div className="text-lg font-extrabold text-slate-800 leading-none">{act ? act.value : total}</div>
            <div className="text-[9px] text-slate-500 max-w-[64px] truncate text-center">{act ? act.label : 'total'}</div>
          </div>
        </div>
        <div className="flex-1 min-w-0 space-y-0.5">
          {def.slices.map((s) => (
            <button
              key={s.key}
              disabled={!s.value}
              onClick={() => onPick(s.key === active ? undefined : s.key)}
              className={`w-full flex items-center gap-1.5 text-[11px] rounded px-1 py-0.5 text-left ${s.key === active ? 'bg-blue-50 font-bold' : 'hover:bg-slate-50'} ${!s.value ? 'opacity-40' : ''} ${active !== undefined && s.key !== active ? 'opacity-60' : ''}`}
            >
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: s.color }} />
              <span className="truncate flex-1 text-slate-700" title={s.label}>{s.label}</span>
              <span className="text-slate-500 tabular-nums">{s.value}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AssignmentDonuts({ defs, active, onPick }: { defs: DonutDef[]; active: Record<string, string | undefined>; onPick: (id: string, key: string | undefined) => void }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
      {defs.map((d) => <Donut key={d.id} def={d} active={active[d.id]} onPick={(k) => onPick(d.id, k)} />)}
    </div>
  );
}
