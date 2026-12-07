import React from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { radialSlice } from './radialSlice';

const SLICE = radialSlice(7);
import { ClashStatus, ClashTestSummary, FilterState } from '../types';
import { PieChart as PieIcon, Filter, CheckCircle2, RotateCcw } from 'lucide-react';

interface ClashStatusPieChartProps {
  summary: ClashTestSummary;
  activeStatusFilter: FilterState['clashStatus'];
  onSelectStatus: (status: FilterState['clashStatus']) => void;
  statusColors?: Record<string, string>;
  /** botón del encabezado (mostrar / ocultar la gráfica) */
  headerButton?: React.ReactNode;
  collapsed?: boolean;
}

const DEFAULT_STATUS_COLORS: Record<string, string> = {
  new: '#ef4444',      // Red
  active: '#3b82f6',   // Blue
  reviewed: '#f97316', // Orange
  approved: '#10b981', // Emerald / Green
  resolved: '#eab308', // Amber / Yellow
};

const STATUS_LABELS: Record<string, string> = {
  new: 'Nuevo (New)',
  active: 'Activo (Active)',
  reviewed: 'Revisado (Reviewed)',
  approved: 'Aprobado (Approved)',
  resolved: 'Resuelto (Resolved)',
};

export const ClashStatusPieChart: React.FC<ClashStatusPieChartProps> = ({
  summary,
  activeStatusFilter,
  onSelectStatus,
  statusColors = DEFAULT_STATUS_COLORS,
  headerButton,
  collapsed,
}) => {
  const chartData = [
    { key: 'new', name: 'Nuevo', fullName: 'Nuevo (New)', value: summary.newCount, color: statusColors.new || '#ef4444' },
    { key: 'active', name: 'Activo', fullName: 'Activo (Active)', value: summary.activeCount, color: statusColors.active || '#3b82f6' },
    { key: 'reviewed', name: 'Revisado', fullName: 'Revisado (Reviewed)', value: summary.reviewedCount, color: statusColors.reviewed || '#f97316' },
    { key: 'approved', name: 'Aprobado', fullName: 'Aprobado (Approved)', value: summary.approvedCount, color: statusColors.approved || '#10b981' },
    { key: 'resolved', name: 'Resuelto', fullName: 'Resuelto (Resolved)', value: summary.resolvedCount, color: statusColors.resolved || '#eab308' },
  ].filter((d) => d.value > 0);

  const total = summary.total || 0;

  const handleSliceClick = (entry: any) => {
    const key = entry?.payload?.key || entry?.key;
    if (!key) return;
    if (activeStatusFilter === key) {
      onSelectStatus('All'); // Toggle off
    } else {
      onSelectStatus(key as ClashStatus);
    }
  };

  // Custom tooltip
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      const pct = total > 0 ? ((data.value / total) * 100).toFixed(1) : '0';
      return (
        <div className="bg-slate-900/95 text-white border border-slate-700 px-3 py-2 rounded-lg shadow-xl text-xs backdrop-blur-xs font-sans">
          <div className="flex items-center gap-2 font-bold mb-1">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: data.color }} />
            <span>{data.fullName}</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-slate-300 font-mono text-[11px]">
            <span>Cantidad: <strong className="text-white font-bold">{data.value}</strong></span>
            <span className="text-amber-300 font-bold">{pct}%</span>
          </div>
          <p className="text-[10px] text-slate-400 mt-1 italic">Clic para filtrar este estatus</p>
        </div>
      );
    }
    return null;
  };

  return (
    <div
      id="clash-status-pie-chart-card"
      className="bg-white rounded-lg border border-slate-200 shadow-xs p-3 flex flex-col gap-3"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
        <div className="flex items-center gap-2">
          <PieIcon className="w-4 h-4 text-blue-600" />
          <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
            Distribución por Estatus & Filtro Rápido
          </h3>
        </div>

        <div className="flex items-center gap-2">
        {activeStatusFilter !== 'All' && (
          <button
            onClick={() => onSelectStatus('All')}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold transition border border-blue-200"
            title="Quitar filtro de estatus"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Ver Todos ({summary.total})</span>
          </button>
        )}
        {headerButton}
        </div>
      </div>

      {!collapsed && (<>
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
        {/* Pie Chart Canvas with center KPI */}
        <div className="sm:col-span-6 h-[170px] relative flex items-center justify-center">
          {chartData.length > 0 ? (
            <>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip content={<CustomTooltip />} isAnimationActive={false} offset={22} allowEscapeViewBox={{ x: true, y: true }} wrapperStyle={{ pointerEvents: 'none', zIndex: 30 }} />
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={44}
                    outerRadius={68}
                    paddingAngle={3}
                    cursor="pointer"
                    onClick={handleSliceClick}
                    shape={SLICE}
                    isAnimationActive={false}
                  >
                    {chartData.map((entry) => {
                      const isSelected = activeStatusFilter === entry.key;
                      const isFaded = activeStatusFilter !== 'All' && !isSelected;
                      return (
                        <Cell
                          key={entry.key}
                          fill={entry.color}
                          stroke={isSelected ? '#0f172a' : '#ffffff'}
                          strokeWidth={isSelected ? 2.5 : 1.5}
                          opacity={isFaded ? 0.35 : 1}
                         
                        />
                      );
                    })}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>

              {/* Center Donut Label */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  {activeStatusFilter !== 'All' ? 'Filtro' : 'Total'}
                </span>
                <span className="text-lg font-bold font-mono text-slate-800">
                  {activeStatusFilter !== 'All'
                    ? chartData.find((d) => d.key === activeStatusFilter)?.value || 0
                    : total}
                </span>
              </div>
            </>
          ) : (
            <div className="text-slate-400 text-xs italic text-center">
              No hay datos para mostrar
            </div>
          )}
        </div>

        {/* Interactive Legend / Filter Buttons */}
        <div className="sm:col-span-6 flex flex-col gap-1.5">
          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider mb-0.5">
            Selecciona un estatus para filtrar:
          </span>

          <div className="grid grid-cols-1 gap-1">
            {[
              { key: 'new', label: 'Nuevo', count: summary.newCount, color: statusColors.new || '#ef4444' },
              { key: 'active', label: 'Activo', count: summary.activeCount, color: statusColors.active || '#3b82f6' },
              { key: 'reviewed', label: 'Revisado', count: summary.reviewedCount, color: statusColors.reviewed || '#f97316' },
              { key: 'approved', label: 'Aprobado', count: summary.approvedCount, color: statusColors.approved || '#10b981' },
              { key: 'resolved', label: 'Resuelto', count: summary.resolvedCount, color: statusColors.resolved || '#eab308' },
            ].map((st) => {
              const isSelected = activeStatusFilter === st.key;
              const pct = total > 0 ? ((st.count / total) * 100).toFixed(0) : '0';
              const isDisabled = st.count === 0;

              return (
                <button
                  key={st.key}
                  disabled={isDisabled}
                  onClick={() => handleSliceClick({ key: st.key })}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                    isDisabled
                      ? 'opacity-40 bg-slate-50 text-slate-400 cursor-not-allowed'
                      : isSelected
                      ? 'bg-slate-900 text-white shadow-xs scale-[1.02] ring-1 ring-slate-900'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/70 hover:border-slate-300'
                  }`}
                  title={isDisabled ? 'Sin conflictos en este estatus' : `Filtrar por ${st.label}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: st.color }}
                    />
                    <span className="font-semibold truncate">{st.label}</span>
                    {isSelected && (
                      <span className="text-[9px] uppercase px-1 py-0.2 rounded bg-blue-500 text-white font-bold">
                        Activo
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 font-mono text-[11px] shrink-0">
                    <span className={isSelected ? 'text-slate-200' : 'text-slate-500'}>
                      {st.count}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        isSelected ? 'bg-slate-800 text-amber-300' : 'bg-slate-200/70 text-slate-600'
                      }`}
                    >
                      {pct}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      </>)}
    </div>
  );
};
