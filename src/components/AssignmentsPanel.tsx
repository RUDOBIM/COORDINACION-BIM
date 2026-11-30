import React, { useState, useMemo } from 'react';
import { ClashTest, ClashResult, ClashStatus } from '../types';
import { computeGlobalProjectStats, AssigneeStat } from '../utils/pdfReportStats';
import { AssignmentsPieChart } from './AssignmentsPieChart';
import {
  Users,
  UserCheck,
  UserX,
  AlertTriangle,
  CheckCircle2,
  PieChart as PieIcon,
  Search,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Layers,
  ChevronRight,
  ExternalLink,
  Percent,
} from 'lucide-react';

interface AssignmentsPanelProps {
  tests: ClashTest[];
  currentTest: ClashTest | null;
  statusColors: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }>;
  activeAssignedFilter: string;
  onSelectAssignee: (assignee: string) => void;
  onSelectClash: (clash: ClashResult) => void;
  onOpenPdfReport?: () => void;
}

export const AssignmentsPanel: React.FC<AssignmentsPanelProps> = ({
  tests,
  currentTest,
  statusColors,
  activeAssignedFilter,
  onSelectAssignee,
  onSelectClash,
  onOpenPdfReport,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<'total' | 'name' | 'resolutionPct' | 'newCount'>('total');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  const globalStats = useMemo(() => computeGlobalProjectStats(tests), [tests]);

  // Aggregate all clashes across tests
  const allClashes = useMemo(() => {
    const list: ClashResult[] = [];
    tests.forEach((t) => {
      if (t.results) list.push(...t.results);
    });
    return list;
  }, [tests]);

  // Processed and sorted assignee stats
  const processedAssignees = useMemo(() => {
    let result = [...globalStats.assigneeStats];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter((a) => a.name.toLowerCase().includes(q));
    }

    result.sort((a, b) => {
      let aVal = a[sortField];
      let bVal = b[sortField];

      if (sortField === 'name') {
        return sortDirection === 'asc'
          ? a.name.localeCompare(b.name)
          : b.name.localeCompare(a.name);
      }

      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return result;
  }, [globalStats.assigneeStats, searchQuery, sortField, sortDirection]);

  // Assigned vs Unassigned KPI metrics
  const assignedCount = globalStats.assigneeStats
    .filter((a) => a.name !== 'Sin Asignar')
    .reduce((acc, a) => acc + a.total, 0);
  const unassignedStat = globalStats.assigneeStats.find((a) => a.name === 'Sin Asignar');
  const unassignedCount = unassignedStat ? unassignedStat.total : 0;
  const assignedPct = globalStats.totalClashes > 0
    ? ((assignedCount / globalStats.totalClashes) * 100).toFixed(1)
    : '0';

  const handleSort = (field: 'total' | 'name' | 'resolutionPct' | 'newCount') => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };

  // Clashes filtered by selected assignee
  const displayedClashes = useMemo(() => {
    if (activeAssignedFilter === 'All') return allClashes;
    return allClashes.filter((c) => {
      const a = c.assignedTo?.trim() || 'Sin Asignar';
      return a === activeAssignedFilter;
    });
  }, [allClashes, activeAssignedFilter]);

  return (
    <div id="assignments-section-container" className="flex flex-col gap-3">
      {/* Top Banner with KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400">Total Responsables</div>
            <div className="text-lg font-bold text-slate-800 font-mono">
              {globalStats.assigneeStats.filter((a) => a.name !== 'Sin Asignar').length}
            </div>
          </div>
        </div>

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400">Conflictos Asignados</div>
            <div className="text-lg font-bold text-emerald-700 font-mono">
              {assignedCount} <span className="text-xs text-slate-400 font-normal">({assignedPct}%)</span>
            </div>
          </div>
        </div>

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600 shrink-0">
            <UserX className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400">Sin Asignar (Pendientes)</div>
            <div className="text-lg font-bold text-amber-700 font-mono">
              {unassignedCount} <span className="text-xs text-slate-400 font-normal">({unassignedStat?.projectSharePct ?? 0}%)</span>
            </div>
          </div>
        </div>

        <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
            <Percent className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400">Tasa de Resolución Media</div>
            <div className="text-lg font-bold text-blue-700 font-mono">
              {globalStats.resolutionRate}%
            </div>
          </div>
        </div>
      </div>

      {/* Main Grid: Pie Chart on Left, Matrix Table on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Pie Chart Card (5 cols) */}
        <div className="lg:col-span-5">
          <AssignmentsPieChart
            assigneeStats={globalStats.assigneeStats}
            totalClashes={globalStats.totalClashes}
            activeAssignedFilter={activeAssignedFilter}
            onSelectAssignee={onSelectAssignee}
          />
        </div>

        {/* Detailed Assignee Matrix Table (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-lg border border-slate-200 shadow-xs flex flex-col overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 text-xs">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Matriz de Responsables y Carga de Trabajo
              </h3>
            </div>

            <div className="relative w-44 sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
              <input
                type="text"
                placeholder="Buscar responsable..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded pl-8 pr-2.5 py-1 text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-white sticky top-0 z-10 border-b border-slate-200 select-none text-slate-400 uppercase text-[10px] font-medium">
                <tr>
                  <th
                    onClick={() => handleSort('name')}
                    className="py-2.5 px-3 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span>Responsable (ASSIGNED TO)</span>
                      {sortField === 'name' && (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />)}
                    </div>
                  </th>
                  <th
                    onClick={() => handleSort('total')}
                    className="py-2.5 px-2.5 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition text-center w-20"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>Total</span>
                      {sortField === 'total' && (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />)}
                    </div>
                  </th>
                  <th className="py-2.5 px-2 border-r border-slate-100 text-center text-red-600 w-16">Nuevos</th>
                  <th className="py-2.5 px-2 border-r border-slate-100 text-center text-sky-600 w-16">Activos</th>
                  <th className="py-2.5 px-2 border-r border-slate-100 text-center text-emerald-600 w-18">Resueltos</th>
                  <th
                    onClick={() => handleSort('resolutionPct')}
                    className="py-2.5 px-2.5 cursor-pointer hover:bg-slate-50 transition text-center w-28"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span>Resolución</span>
                      {sortField === 'resolutionPct' && (sortDirection === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />)}
                    </div>
                  </th>
                  <th className="py-2.5 px-2.5 text-center w-20">Acción</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 font-sans">
                {processedAssignees.map((item) => {
                  const isSelected = activeAssignedFilter === item.name;
                  return (
                    <tr
                      key={item.name}
                      onClick={() => onSelectAssignee(item.name === activeAssignedFilter ? 'All' : item.name)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-indigo-50/90 font-medium text-slate-900 border-l-4 border-l-indigo-600'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <td className="py-2.5 px-3 font-semibold border-r border-slate-100 truncate max-w-[180px]">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              item.name === 'Sin Asignar' ? 'bg-amber-400' : 'bg-indigo-500'
                            }`}
                          />
                          <span className="truncate">{item.name}</span>
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-center font-mono font-bold border-r border-slate-100">
                        {item.total} <span className="text-[10px] text-slate-400 font-normal">({item.projectSharePct}%)</span>
                      </td>

                      <td className="py-2.5 px-2 text-center font-mono text-red-600 border-r border-slate-100">
                        {item.newCount}
                      </td>

                      <td className="py-2.5 px-2 text-center font-mono text-sky-600 border-r border-slate-100">
                        {item.activeCount}
                      </td>

                      <td className="py-2.5 px-2 text-center font-mono text-emerald-600 border-r border-slate-100 font-semibold">
                        {item.resolvedCount + item.approvedCount}
                      </td>

                      <td className="py-2.5 px-2.5 text-center border-r border-slate-100">
                        <div className="flex items-center gap-1.5 justify-center">
                          <div className="w-14 bg-slate-200 rounded-full h-2 overflow-hidden">
                            <div
                              className="bg-emerald-500 h-full rounded-full transition-all"
                              style={{ width: `${item.resolutionPct}%` }}
                            />
                          </div>
                          <span className="font-mono font-bold text-[11px] text-slate-700">{item.resolutionPct}%</span>
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 text-center">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectAssignee(item.name === activeAssignedFilter ? 'All' : item.name);
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold transition cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-600 text-white shadow-2xs'
                              : 'bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200'
                          }`}
                        >
                          {isSelected ? 'Activo' : 'Filtrar'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
