import React from 'react';
import { ClashStatus, ClashTestSummary, FilterState } from '../types';

interface SummaryTestTableProps {
  summary: ClashTestSummary;
  activeStatusFilter?: FilterState['clashStatus'];
  onSelectStatus?: (status: FilterState['clashStatus']) => void;
}

export const SummaryTestTable: React.FC<SummaryTestTableProps> = ({
  summary,
  activeStatusFilter = 'All',
  onSelectStatus,
}) => {
  const handleStatusClick = (status: FilterState['clashStatus']) => {
    if (!onSelectStatus) return;
    if (activeStatusFilter === status) {
      onSelectStatus('All');
    } else {
      onSelectStatus(status);
    }
  };

  return (
    <div id="selected-test-summary-card" className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
      <div className="px-3.5 py-2 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-blue-500"></span>
          <h2 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
            Resumen de Prueba & Estados
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {activeStatusFilter !== 'All' && onSelectStatus && (
            <button
              onClick={() => onSelectStatus('All')}
              className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold bg-blue-50 px-2 py-0.5 rounded border border-blue-200 transition"
            >
              Filtro: <span className="uppercase">{activeStatusFilter}</span> (✕ Quitar)
            </button>
          )}
          {summary.units && (
            <span className="text-[10px] font-mono text-slate-500 uppercase">Unidad: {summary.units}</span>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
              <th className="py-2 px-3 border-r border-slate-200">Nombre de Prueba</th>
              <th
                onClick={() => handleStatusClick('All')}
                className="py-2 px-2.5 text-center border-r border-slate-200 cursor-pointer hover:bg-slate-100 transition"
                title="Mostrar todos"
              >
                Total
              </th>
              <th
                onClick={() => handleStatusClick('new')}
                className={`py-2 px-2.5 text-center text-red-600 border-r border-slate-200 cursor-pointer hover:bg-red-100 transition ${
                  activeStatusFilter === 'new' ? 'bg-red-100 font-black ring-1 ring-red-400' : ''
                }`}
                title="Filtrar por Nuevo (New)"
              >
                New
              </th>
              <th
                onClick={() => handleStatusClick('active')}
                className={`py-2 px-2.5 text-center text-blue-600 border-r border-slate-200 cursor-pointer hover:bg-blue-100 transition ${
                  activeStatusFilter === 'active' ? 'bg-blue-100 font-black ring-1 ring-blue-400' : ''
                }`}
                title="Filtrar por Activo (Active)"
              >
                Active
              </th>
              <th
                onClick={() => handleStatusClick('reviewed')}
                className={`py-2 px-2.5 text-center text-orange-600 border-r border-slate-200 cursor-pointer hover:bg-orange-100 transition ${
                  activeStatusFilter === 'reviewed' ? 'bg-orange-100 font-black ring-1 ring-orange-400' : ''
                }`}
                title="Filtrar por Revisado (Reviewed)"
              >
                Rev
              </th>
              <th
                onClick={() => handleStatusClick('approved')}
                className={`py-2 px-2.5 text-center text-emerald-600 border-r border-slate-200 cursor-pointer hover:bg-emerald-100 transition ${
                  activeStatusFilter === 'approved' ? 'bg-emerald-100 font-black ring-1 ring-emerald-400' : ''
                }`}
                title="Filtrar por Aprobado (Approved)"
              >
                App
              </th>
              <th
                onClick={() => handleStatusClick('resolved')}
                className={`py-2 px-2.5 text-center text-amber-600 cursor-pointer hover:bg-amber-100 transition ${
                  activeStatusFilter === 'resolved' ? 'bg-amber-100 font-black ring-1 ring-amber-400' : ''
                }`}
                title="Filtrar por Resuelto (Resolved)"
              >
                Res
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono text-slate-700">
            <tr className="hover:bg-blue-50/60 transition-colors">
              <td className="py-2.5 px-3 font-sans font-bold text-slate-900 border-r border-slate-200 truncate max-w-[180px]">
                {summary.name}
              </td>
              <td
                onClick={() => handleStatusClick('All')}
                className="py-2.5 px-2.5 text-center font-bold text-slate-800 border-r border-slate-200 cursor-pointer hover:bg-slate-100"
              >
                {summary.total}
              </td>
              <td
                onClick={() => handleStatusClick('new')}
                className={`py-2.5 px-2.5 text-center font-bold text-red-600 bg-red-50/30 border-r border-slate-200 cursor-pointer hover:bg-red-100 ${
                  activeStatusFilter === 'new' ? 'bg-red-100 ring-2 ring-red-400 ring-inset' : ''
                }`}
              >
                {summary.newCount}
              </td>
              <td
                onClick={() => handleStatusClick('active')}
                className={`py-2.5 px-2.5 text-center font-bold text-blue-600 bg-blue-50/30 border-r border-slate-200 cursor-pointer hover:bg-blue-100 ${
                  activeStatusFilter === 'active' ? 'bg-blue-100 ring-2 ring-blue-400 ring-inset' : ''
                }`}
              >
                {summary.activeCount}
              </td>
              <td
                onClick={() => handleStatusClick('reviewed')}
                className={`py-2.5 px-2.5 text-center font-bold text-orange-600 bg-orange-50/30 border-r border-slate-200 cursor-pointer hover:bg-orange-100 ${
                  activeStatusFilter === 'reviewed' ? 'bg-orange-100 ring-2 ring-orange-400 ring-inset' : ''
                }`}
              >
                {summary.reviewedCount}
              </td>
              <td
                onClick={() => handleStatusClick('approved')}
                className={`py-2.5 px-2.5 text-center font-bold text-emerald-600 bg-emerald-50/30 border-r border-slate-200 cursor-pointer hover:bg-emerald-100 ${
                  activeStatusFilter === 'approved' ? 'bg-emerald-100 ring-2 ring-emerald-400 ring-inset' : ''
                }`}
              >
                {summary.approvedCount}
              </td>
              <td
                onClick={() => handleStatusClick('resolved')}
                className={`py-2.5 px-2.5 text-center font-bold text-amber-600 bg-amber-50/30 cursor-pointer hover:bg-amber-100 ${
                  activeStatusFilter === 'resolved' ? 'bg-amber-100 ring-2 ring-amber-400 ring-inset' : ''
                }`}
              >
                {summary.resolvedCount}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};
