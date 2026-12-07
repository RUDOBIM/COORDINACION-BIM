import React from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { radialSlice } from './radialSlice';

const SLICE = radialSlice(7);
import { ClashTest } from '../types';
import { Layers, CheckCircle2, ChevronRight, BarChart3, Database, FileText } from 'lucide-react';

interface GeneralTestPieChartProps {
  tests: ClashTest[];
  selectedTestName: string;
  onSelectTest: (testName: string) => void;
  onOpenPdfReport?: () => void;
  /** botón del encabezado (mostrar / ocultar la gráfica) */
  headerButton?: React.ReactNode;
  collapsed?: boolean;
}

// Visually distinct, pleasant color palette for different tests
const TEST_COLORS = [
  '#2563eb', // Royal Blue
  '#8b5cf6', // Violet
  '#06b6d4', // Cyan
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#6366f1', // Indigo
  '#14b8a6', // Teal
  '#f97316', // Orange
  '#64748b', // Slate
];

export const GeneralTestPieChart: React.FC<GeneralTestPieChartProps> = ({
  tests,
  selectedTestName,
  onSelectTest,
  onOpenPdfReport,
  headerButton,
  collapsed,
}) => {
  const chartData = tests.map((test, index) => {
    const clashCount = test.summary?.total || test.results?.length || 0;
    return {
      key: test.name,
      name: test.name,
      value: clashCount,
      color: TEST_COLORS[index % TEST_COLORS.length],
      summary: test.summary,
      resultsCount: test.results?.length || 0,
      newCount: test.summary?.newCount || 0,
      activeCount: test.summary?.activeCount || 0,
      resolvedCount: test.summary?.resolvedCount || 0,
    };
  }).filter((d) => d.value > 0);

  const totalProjectClashes = chartData.reduce((acc, curr) => acc + curr.value, 0);

  const handleSliceClick = (entry: any) => {
    const testName = entry?.payload?.key || entry?.key || entry?.name;
    if (testName) {
      onSelectTest(testName);
    }
  };

  // Custom interactive tooltip
  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      const pct = totalProjectClashes > 0 ? ((data.value / totalProjectClashes) * 100).toFixed(1) : '0';
      const isSelected = selectedTestName === data.key;

      return (
        <div className="bg-slate-900/95 text-white border border-slate-700 px-3.5 py-2.5 rounded-lg shadow-xl text-xs backdrop-blur-xs font-sans min-w-[210px]">
          <div className="flex items-center justify-between gap-2 border-b border-slate-700 pb-1.5 mb-1.5">
            <div className="flex items-center gap-2 font-bold truncate max-w-[150px]">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: data.color }} />
              <span className="truncate">{data.name}</span>
            </div>
            {isSelected && (
              <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-blue-600 text-white font-bold shrink-0">
                Seleccionado
              </span>
            )}
          </div>

          <div className="space-y-1 font-mono text-[11px]">
            <div className="flex items-center justify-between text-slate-300">
              <span>Total Conflictos:</span>
              <strong className="text-white text-xs">{data.value}</strong>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Impacto Proyecto:</span>
              <span className="text-amber-300 font-bold">{pct}%</span>
            </div>
            <div className="flex items-center justify-between text-slate-400 text-[10px] pt-1 border-t border-slate-800">
              <span className="text-red-400">Nuevos: {data.newCount}</span>
              <span className="text-blue-400">Activos: {data.activeCount}</span>
              <span className="text-emerald-400">Resueltos: {data.resolvedCount}</span>
            </div>
          </div>

          <p className="text-[10px] text-slate-400 mt-1.5 italic">Clic para cambiar a este test</p>
        </div>
      );
    }
    return null;
  };

  const selectedData = chartData.find((d) => d.key === selectedTestName);

  return (
    <div
      id="general-test-pie-chart-card"
      className="bg-white rounded-lg border border-slate-200 shadow-xs p-3 flex flex-col gap-3"
    >
      {/* Card Header */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-indigo-600" />
          <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
            Conflictos Globales por Test / Suite
          </h3>
        </div>

        <div className="flex items-center gap-2">
          {headerButton}
          {onOpenPdfReport && (
            <button
              onClick={onOpenPdfReport}
              className="flex items-center gap-1 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 px-2 py-0.5 rounded text-[11px] font-bold transition-all shadow-xs"
              title="Generar reporte formal PDF con tablas y gráficas de pastel"
            >
              <FileText className="w-3 h-3 text-red-600" />
              <span>Reporte PDF</span>
            </button>
          )}

          <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
            {tests.length} {tests.length === 1 ? 'Test' : 'Tests'} | <strong>{totalProjectClashes}</strong> Totales
          </span>
        </div>
      </div>

      {!collapsed && (<>
      {/* Main Grid: Donut Canvas + Interactive Test Selection List */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
        {/* Pie Chart */}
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
                    paddingAngle={chartData.length > 1 ? 3 : 0}
                    cursor="pointer"
                    onClick={handleSliceClick}
                    shape={SLICE}
                    isAnimationActive={false}
                  >
                    {chartData.map((entry) => {
                      const isSelected = selectedTestName === entry.key;
                      const isFaded = selectedTestName && selectedTestName !== entry.key;
                      return (
                        <Cell
                          key={entry.key}
                          fill={entry.color}
                          stroke={isSelected ? '#0f172a' : '#ffffff'}
                          strokeWidth={isSelected ? 2.5 : 1.5}
                          opacity={isFaded ? 0.45 : 1}
                         
                        />
                      );
                    })}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>

              {/* Center Donut Label */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  {selectedData ? 'Test Actual' : 'Total Global'}
                </span>
                <span className="text-lg font-bold font-mono text-slate-800">
                  {selectedData ? selectedData.value : totalProjectClashes}
                </span>
                <span className="text-[9px] text-slate-400 font-medium">
                  {selectedData ? 'conflictos' : 'en proyecto'}
                </span>
              </div>
            </>
          ) : (
            <div className="text-slate-400 text-xs italic text-center">
              No hay pruebas cargadas
            </div>
          )}
        </div>

        {/* Interactive List of Tests */}
        <div className="sm:col-span-6 flex flex-col gap-1.5">
          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider mb-0.5">
            Selecciona un test para visualizar:
          </span>

          <div className="max-h-[160px] overflow-y-auto space-y-1 pr-1 custom-scrollbar">
            {chartData.map((item) => {
              const isSelected = selectedTestName === item.key;
              const pct = totalProjectClashes > 0 ? ((item.value / totalProjectClashes) * 100).toFixed(0) : '0';

              return (
                <button
                  key={item.key}
                  onClick={() => onSelectTest(item.key)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                    isSelected
                      ? 'bg-slate-900 text-white shadow-xs scale-[1.01] ring-1 ring-slate-900'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200/70 hover:border-slate-300'
                  }`}
                  title={`Ver reporte del test: ${item.name}`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1 text-left">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="font-semibold truncate max-w-[140px] sm:max-w-[120px]">{item.name}</span>
                    {isSelected && (
                      <span className="text-[9px] uppercase px-1 py-0.2 rounded bg-indigo-500 text-white font-bold shrink-0">
                        Activo
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 font-mono text-[11px] shrink-0 ml-2">
                    <span className={isSelected ? 'text-slate-200' : 'text-slate-500'}>
                      {item.value}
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
