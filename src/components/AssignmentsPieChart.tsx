import React from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { radialSlice } from './radialSlice';

const SLICE = radialSlice(7);
import { AssigneeStat } from '../utils/pdfReportStats';
import { Users, Filter, RotateCcw, CheckCircle2, AlertCircle } from 'lucide-react';

interface AssignmentsPieChartProps {
  assigneeStats: AssigneeStat[];
  totalClashes: number;
  activeAssignedFilter: string;
  onSelectAssignee: (assignee: string) => void;
}

const ASSIGNEE_COLORS = [
  '#2563eb', // Royal Blue
  '#0d9488', // Teal
  '#7c3aed', // Violet
  '#ea580c', // Orange
  '#059669', // Emerald
  '#d97706', // Amber
  '#db2777', // Pink
  '#4f46e5', // Indigo
  '#0284c7', // Sky
  '#64748b', // Slate (Sin Asignar)
];

export const AssignmentsPieChart: React.FC<AssignmentsPieChartProps> = ({
  assigneeStats,
  totalClashes,
  activeAssignedFilter,
  onSelectAssignee,
}) => {
  const chartData = assigneeStats.map((a, idx) => ({
    name: a.name,
    value: a.total,
    color: a.name === 'Sin Asignar' ? '#94a3b8' : ASSIGNEE_COLORS[idx % ASSIGNEE_COLORS.length],
    pct: a.projectSharePct,
    resolvedPct: a.resolutionPct,
    newCount: a.newCount,
    activeCount: a.activeCount,
    reviewedCount: a.reviewedCount,
    approvedCount: a.approvedCount,
    resolvedCount: a.resolvedCount,
  })).filter((d) => d.value > 0);

  const handleSliceClick = (entry: any) => {
    const name = entry?.payload?.name || entry?.name;
    if (!name) return;
    if (activeAssignedFilter === name) {
      onSelectAssignee('All');
    } else {
      onSelectAssignee(name);
    }
  };

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-slate-900/95 text-white border border-slate-700 px-3.5 py-2.5 rounded-lg shadow-xl text-xs backdrop-blur-xs font-sans">
          <div className="flex items-center gap-2 font-bold mb-1.5 border-b border-slate-700 pb-1">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: data.color }} />
            <span>{data.name}</span>
          </div>
          <div className="space-y-1 text-[11px] font-mono">
            <div className="flex justify-between gap-4 text-slate-300">
              <span>Total Asignados:</span>
              <strong className="text-white font-bold">{data.value} ({data.pct}%)</strong>
            </div>
            <div className="flex justify-between gap-4 text-slate-300">
              <span>Tasa de Resolución:</span>
              <span className="text-emerald-400 font-bold">{data.resolvedPct}%</span>
            </div>
            <div className="flex justify-between gap-4 text-slate-400 text-[10px] pt-1 border-t border-slate-800">
              <span className="text-red-400">Nuevos: {data.newCount}</span>
              <span className="text-sky-400">Activos: {data.activeCount}</span>
              <span className="text-emerald-400">Resueltos: {data.resolvedCount + data.approvedCount}</span>
            </div>
          </div>
          <p className="text-[10px] text-slate-400 mt-2 italic">Clic en el sector para filtrar la tabla</p>
        </div>
      );
    }
    return null;
  };

  return (
    <div
      id="assignments-pie-chart-card"
      className="bg-white rounded-lg border border-slate-200 shadow-xs p-3.5 flex flex-col gap-3"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-indigo-600" />
          <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
            Distribución por Asignación (ASSIGNED TO)
          </h3>
          <span className="text-[10px] font-semibold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-200">
            {assigneeStats.length} Responsable(s)
          </span>
        </div>

        {activeAssignedFilter !== 'All' && (
          <button
            onClick={() => onSelectAssignee('All')}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold transition border border-indigo-200 cursor-pointer"
            title="Quitar filtro de asignación"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Ver Todos ({totalClashes})</span>
          </button>
        )}
      </div>

      {/* Chart and Legend */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
        <div className="sm:col-span-6 h-52 relative flex items-center justify-center">
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={75}
                  paddingAngle={3}
                  dataKey="value"
                  onClick={handleSliceClick}
                  shape={SLICE}
                  isAnimationActive={false}
                  cursor="pointer"
                >
                  {chartData.map((entry, index) => {
                    const isSelected = activeAssignedFilter === entry.name;
                    return (
                      <Cell
                        key={`cell-${index}`}
                        fill={entry.color}
                        stroke={isSelected ? '#0f172a' : '#ffffff'}
                        strokeWidth={isSelected ? 3 : 1.5}
                        opacity={activeAssignedFilter === 'All' || isSelected ? 1 : 0.45}
                      />
                    );
                  })}
                </Pie>
                <Tooltip content={<CustomTooltip />} isAnimationActive={false} offset={22} allowEscapeViewBox={{ x: true, y: true }} wrapperStyle={{ pointerEvents: 'none', zIndex: 30 }} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className="text-xs text-slate-400 italic text-center">No hay datos de asignación disponibles</div>
          )}

          {/* Donut Center Count */}
          {chartData.length > 0 && (
            <div className="absolute flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                {activeAssignedFilter !== 'All' ? 'Filtrado' : 'Total'}
              </span>
              <span className="text-lg font-extrabold text-slate-800 font-mono">
                {activeAssignedFilter !== 'All'
                  ? assigneeStats.find((a) => a.name === activeAssignedFilter)?.total ?? 0
                  : totalClashes}
              </span>
            </div>
          )}
        </div>

        {/* Legend List with Quick Click Filter */}
        <div className="sm:col-span-6 flex flex-col gap-1 max-h-52 overflow-y-auto pr-1">
          {assigneeStats.map((item, idx) => {
            const isSelected = activeAssignedFilter === item.name;
            const color = item.name === 'Sin Asignar' ? '#94a3b8' : ASSIGNEE_COLORS[idx % ASSIGNEE_COLORS.length];
            return (
              <button
                key={item.name}
                onClick={() => onSelectAssignee(item.name === activeAssignedFilter ? 'All' : item.name)}
                className={`flex items-center justify-between p-1.5 rounded text-left transition text-xs cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-50 border border-indigo-300 font-bold text-indigo-900 shadow-2xs'
                    : 'hover:bg-slate-50 border border-transparent text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2 truncate min-w-0 pr-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span className="truncate text-[11px]">{item.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                  <span className="font-semibold text-slate-800">{item.total}</span>
                  <span className="text-slate-400 text-[10px]">({item.projectSharePct}%)</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
