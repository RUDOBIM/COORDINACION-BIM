import React, { useState, useMemo, useEffect, useRef } from 'react';
import { ClashResult, ClashStatus } from '../types';
import { generateClashSnapshotSvg } from '../utils/imageMatcher';
import { ClashListPdfModal } from './ClashListPdfModal';
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronRight,
  ChevronDown,
  Layers,
  Sparkles,
  Search,
  Download,
  Eye,
  MessageSquare,
  Image as ImageIcon,
  Camera,
  FileText,
  MessageCircle,
} from 'lucide-react';

interface MainClashTableProps {
  clashes: ClashResult[];
  selectedClash: ClashResult | null;
  onSelectClash: (clash: ClashResult) => void;
  activeViewTab: 'items' | 'comments' | 'image';
  setActiveViewTab: (tab: 'items' | 'comments' | 'image') => void;
  onOpenImageModal: () => void;
  statusColors: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }>;
  testName?: string;
  /** plataforma: ocultar el botón LISTA PDF (la lista está en Reportes) */
  hideListPdf?: boolean;
  /** oculta Show Items / Show Comments / Ver Imagen (modo plataforma) */
  hideViewTabs?: boolean;
  /** plataforma: integrantes del equipo para Approved By / Assigned To */
  members?: string[];
  /** plataforma: permite editar Approved By, Approved Date y Assigned To */
  canEditFields?: boolean;
  onEditClash?: (clash: ClashResult, patch: Partial<Pick<ClashResult, 'approvedBy' | 'approvedDate' | 'assignedTo' | 'status' | 'resolvedBy' | 'resolvedDate' | 'priority' | 'description'>>) => void;
  /** plataforma: comentarios editables desde la celda */
  canEditComments?: boolean;
  onAddCommentText?: (clash: ClashResult, body: string) => void;
  onEditComment?: (clash: ClashResult, commentId: string, body: string) => void;
  projectName?: string;
  /** grupos de Navisworks: al elegir un grupo se muestran sus clashes en el modelo */
  onSelectGroup?: (group: string) => void;
  activeGroup?: string;
}

type SortField = 'eid1' | 'eid2' | 'name' | 'status' | 'foundDate' | 'approvedBy' | 'approvedDate' | 'assignedTo' | 'distance' | 'comments';
type SortDirection = 'asc' | 'desc';

export const MainClashTable: React.FC<MainClashTableProps> = ({
  clashes,
  selectedClash,
  onSelectClash,
  activeViewTab,
  setActiveViewTab,
  onOpenImageModal,
  statusColors,
  testName = 'Clash Detective Test',
  projectName = 'PROYECTO DE COORDINACIÓN BIM',
  hideListPdf,
  hideViewTabs,
  members,
  canEditFields,
  onEditClash,
  canEditComments,
  onAddCommentText,
  onEditComment,
  onSelectGroup,
  activeGroup,
}) => {
  const editable = !!onEditClash;
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  // Sincronía bidireccional: si la interferencia se elige desde el modelo o las fichas,
  // la tabla desplaza su scroll interno hasta la fila (sin mover la página).
  const tableWrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selectedClash) return;
    const wrap = tableWrapRef.current;
    const row = wrap?.querySelector<HTMLElement>(`[data-clash-row="${CSS.escape(selectedClash.id)}"]`);
    if (!wrap || !row) return;
    let sc: HTMLElement | null = row.parentElement;
    while (sc && sc !== wrap.parentElement && !(sc.scrollHeight > sc.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    if (!sc || sc === wrap.parentElement) return;
    const r = row.getBoundingClientRect(), c = sc.getBoundingClientRect();
    if (r.top < c.top + 30 || r.bottom > c.bottom) sc.scrollTop += r.top - c.top - c.height / 3;
  }, [selectedClash?.id]);

  const [sortField, setSortField] = useState<SortField>('name');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [tableSearch, setTableSearch] = useState<string>('');
  const [isPdfListModalOpen, setIsPdfListModalOpen] = useState<boolean>(false);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // Filtered & Sorted Clashes
  const processedClashes = useMemo(() => {
    let result = [...clashes];

    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase();
      result = result.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.status.toLowerCase().includes(q) ||
          (c.assignedTo && c.assignedTo.toLowerCase().includes(q)) ||
          (c.approvedBy && c.approvedBy.toLowerCase().includes(q)) ||
          (c.item1.itemName && c.item1.itemName.toLowerCase().includes(q)) ||
          (c.item1.elementId && c.item1.elementId.toLowerCase().includes(q)) ||
          (c.item2.elementId && c.item2.elementId.toLowerCase().includes(q)) ||
          (c.item2.itemName && c.item2.itemName.toLowerCase().includes(q)) ||
          (c.comments && c.comments.some((cm) => cm.body.toLowerCase().includes(q) || cm.author.toLowerCase().includes(q)))
      );
    }

    result.sort((a, b) => {
      let aVal: any = a[sortField];
      let bVal: any = b[sortField];

      if (sortField === 'eid1' || sortField === 'eid2') {
        const x = (sortField === 'eid1' ? a.item1 : a.item2)?.elementId ?? '';
        const y = (sortField === 'eid1' ? b.item1 : b.item2)?.elementId ?? '';
        return sortDirection === 'asc' ? x.localeCompare(y, undefined, { numeric: true }) : y.localeCompare(x, undefined, { numeric: true });
      }
      if (sortField === 'distance') {
        aVal = a.distance;
        bVal = b.distance;
      } else if (sortField === 'comments') {
        aVal = a.comments?.length ?? 0;
        bVal = b.comments?.length ?? 0;
      } else if (sortField === 'name') {
        // Natural alphanumeric sort for Clash1, Clash2, Clash10, Conflicto1, Conflicto2...
        return sortDirection === 'asc'
          ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
          : b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: 'base' });
      }

      if (aVal === undefined || aVal === null) aVal = '';
      if (bVal === undefined || bVal === null) bVal = '';

      if (aVal < bVal) return sortDirection === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return result;
  }, [clashes, tableSearch, sortField, sortDirection]);
  // con miles de interferencias se dibujan por bloques (si no, la página deja de responder)
  const [limit, setLimit] = useState(300);
  const selIdx = selectedClash ? processedClashes.findIndex((c) => c.id === selectedClash.id) : -1;
  const shown = Math.max(limit, selIdx + 50);

  // ---- grupos de Navisworks: los clashes de cada grupo juntos, bajo su encabezado (plegable) ----
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const hasGroups = useMemo(() => processedClashes.some((c) => c.clashGroup?.trim()), [processedClashes]);
  const rows = useMemo(() => {
    const shownList = processedClashes.slice(0, shown);
    if (!hasGroups) return shownList.map((c) => ({ clash: c }));
    const order: string[] = [];
    const by = new Map<string, ClashResult[]>();
    shownList.forEach((c) => {
      const g = c.clashGroup?.trim() || '';
      if (!by.has(g)) {
        by.set(g, []);
        order.push(g);
      }
      by.get(g)!.push(c);
    });
    const counts = new Map<string, number>();
    processedClashes.forEach((c) => {
      const g = c.clashGroup?.trim() || '';
      counts.set(g, (counts.get(g) ?? 0) + 1);
    });
    const out: ({ clash: ClashResult } | { group: string; count: number })[] = [];
    order.forEach((g) => {
      if (g) out.push({ group: g, count: counts.get(g) ?? 0 });
      if (!g || !collapsed.has(g)) by.get(g)!.forEach((c) => out.push({ clash: c }));
    });
    return out;
  }, [processedClashes, shown, hasGroups, collapsed]);

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-60" />;
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-600" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-600" />
    );
  };

  return (
    <div ref={tableWrapRef} id="main-clash-table-container" className="bg-white rounded-lg border border-slate-200 shadow-xs flex flex-col overflow-hidden">
      {/* Table Toolbar matching Bento Grid */}
      <div className="p-2.5 sm:p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-xs flex-wrap">
          <h3 className="text-xs font-bold text-slate-700 uppercase tracking-widest">Clash Results List</h3>
          <span className="bg-slate-200 text-slate-700 px-2 py-0.5 rounded-full font-mono font-semibold text-[10px]">
            {processedClashes.length} item(s)
          </span>

          {/* LISTA PDF Button */}
          {!hideListPdf && (
          <button
            id="btn-export-lista-pdf"
            onClick={() => setIsPdfListModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white rounded text-[11px] font-bold transition shadow-2xs cursor-pointer ml-1"
            title="Descargar o imprimir la lista de conflictos en PDF con fotos y filtro por Responsable"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>LISTA PDF</span>
          </button>
          )}
        </div>

        <div className="relative w-48 sm:w-60">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2 pointer-events-none" />
          <input
            type="text"
            placeholder="Buscar en lista..."
            value={tableSearch}
            onChange={(e) => setTableSearch(e.target.value)}
            className="w-full text-xs bg-white border border-slate-200 rounded pl-8 pr-2.5 py-1 text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Main Table */}
      <div className="max-h-[300px] overflow-y-auto overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-white sticky top-0 z-10 border-b border-slate-200 select-none text-slate-400 uppercase text-[10px] font-medium">
            <tr>
              <th
                onClick={() => handleSort('name')}
                className="py-2.5 px-3 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Clash Name</span>
                  {renderSortIcon('name')}
                </div>
              </th>

              {(['eid1', 'eid2'] as const).map((k, i) => (
                <th
                  key={k}
                  onClick={() => handleSort(k)}
                  className="py-2.5 px-2.5 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition whitespace-nowrap"
                  title={`Element ID del elemento ${i + 1} en el clash`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full" style={{ background: i ? '#22c55e' : '#ef4444' }} />
                      Element ID {i + 1}
                    </span>
                    {renderSortIcon(k)}
                  </div>
                </th>
              ))}

              <th
                onClick={() => handleSort('status')}
                className="py-2.5 px-2.5 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition text-center w-24"
              >
                <div className="flex items-center justify-center gap-1">
                  <span>Status</span>
                  {renderSortIcon('status')}
                </div>
              </th>

              <th
                onClick={() => handleSort('foundDate')}
                className="py-2.5 px-2.5 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Found</span>
                  {renderSortIcon('foundDate')}
                </div>
              </th>

              <th
                onClick={() => handleSort('approvedBy')}
                className="py-2.5 px-2.5 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Approved By</span>
                  {renderSortIcon('approvedBy')}
                </div>
              </th>

              <th
                onClick={() => handleSort('approvedDate')}
                className="py-2.5 px-2.5 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Approved Date</span>
                  {renderSortIcon('approvedDate')}
                </div>
              </th>

              <th
                onClick={() => handleSort('assignedTo')}
                className="py-2.5 px-2.5 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Assigned To</span>
                  {renderSortIcon('assignedTo')}
                </div>
              </th>

              <th className="py-2.5 px-2.5 border-r border-slate-100 text-center w-16" title="Priority (prioridad de Navisworks)">Priority</th>
              <th className="py-2.5 px-2.5 border-r border-slate-100">Resolved By</th>
              <th className="py-2.5 px-2.5 border-r border-slate-100">Date Resolved</th>
              <th className="py-2.5 px-2.5 border-r border-slate-100 min-w-[140px]">Description</th>
              {/* NEW COLUMN: Comentarios (Comments) next to Assigned To */}
              <th
                onClick={() => handleSort('comments')}
                className="py-2.5 px-2.5 border-r border-slate-100 cursor-pointer hover:bg-slate-50 transition min-w-[130px]"
              >
                <div className="flex items-center justify-between gap-1">
                  <span>Comentarios</span>
                  {renderSortIcon('comments')}
                </div>
              </th>

              <th
                onClick={() => handleSort('distance')}
                className="py-2.5 px-3 cursor-pointer hover:bg-slate-50 transition text-right"
              >
                <div className="flex items-center justify-end gap-1">
                  <span>Distance</span>
                  {renderSortIcon('distance')}
                </div>
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 font-sans">
            {processedClashes.length > 0 ? (
              rows.map((row) => {
                if ('group' in row) {
                  const open = !collapsed.has(row.group);
                  const act = activeGroup === row.group;
                  return (
                    <tr key={'g:' + row.group} className={act ? 'bg-amber-100' : 'bg-amber-50/70'}>
                      <td colSpan={14} className="py-1.5 px-3">
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            onClick={() => {
                              const n = new Set(collapsed);
                              if (open) n.add(row.group);
                              else n.delete(row.group);
                              setCollapsed(n);
                            }}
                            className="p-0.5 rounded hover:bg-amber-200"
                            title={open ? 'Plegar el grupo' : 'Desplegar el grupo'}
                          >
                            {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </button>
                          <Layers className="w-3.5 h-3.5 text-amber-700" />
                          {onSelectGroup ? (
                            <button onClick={() => onSelectGroup(act ? '' : row.group)} className="font-bold text-amber-900 hover:underline text-left" title="Seleccionar el grupo: resalta en el modelo todos los elementos que lo integran">
                              {row.group}
                            </button>
                          ) : (
                            <b className="text-amber-900">{row.group}</b>
                          )}
                          <span className="text-[10px] font-mono text-amber-800 bg-amber-200/70 rounded px-1.5">{row.count} clash(es)</span>
                          {onSelectGroup && (
                            <button
                              onClick={() => onSelectGroup(act ? '' : row.group)}
                              className={`ml-auto flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${act ? 'bg-amber-600 text-white border-amber-600' : 'border-amber-300 text-amber-800 hover:bg-amber-100'}`}
                              title="Ver todos los clashes del grupo en el modelo"
                            >
                              <Eye className="w-3 h-3" /> {act ? 'Viendo en el modelo' : 'Ver grupo en el modelo'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                }
                const clash = row.clash;
                const isSelected = selectedClash?.id === clash.id;
                const statusStyle = statusColors[clash.status] || {
                  bg: 'bg-red-600',
                  text: 'text-white',
                  hex: '#ef4444',
                };
                const commentsCount = clash.comments?.length ?? 0;
                const latestComment = commentsCount > 0 ? clash.comments[commentsCount - 1] : null;

                return (
                  <tr
                    key={clash.id}
                    data-clash-row={clash.id}
                    onClick={() => onSelectClash(clash)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-blue-50/90 font-medium text-slate-900 border-l-4 border-l-blue-600'
                        : 'hover:bg-slate-50/80 text-slate-700'
                    }`}
                  >
                    {/* Clash Name & Viewpoint Image Indicator */}
                    <td className={`py-2 px-3 font-medium border-r border-slate-100 truncate ${editable ? 'max-w-[220px]' : 'max-w-[170px]'}`}>
                      <div className="flex items-center gap-2">
                        <div
                          className={`${editable ? 'w-[84px] h-[62px]' : 'w-6 h-6'} rounded overflow-hidden bg-slate-900 border border-slate-300 shrink-0 flex items-center justify-center shadow-2xs group`}
                          title={`Interferencia: ${clash.name} | ${clash.imageName || 'Snapshot'}`}
                        >
                          <img
                            src={clash.imageUrl || generateClashSnapshotSvg(clash)}
                            loading="lazy"
                            alt=""
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                          />
                        </div>
                        <span className="text-slate-900 font-semibold truncate">{clash.name}</span>
                      </div>
                    </td>

                    {/* Element ID de cada elemento en clash */}
                    {[clash.item1, clash.item2].map((it, i) => (
                      <td key={i} className="py-2 px-2.5 border-r border-slate-100 max-w-[150px]">
                        {it?.elementId ? (
                          <div className="leading-tight">
                            <span className="font-mono text-[11px] font-semibold text-slate-800 select-all">{it.elementId}</span>
                            {it.itemName && <div className="text-[10px] text-slate-400 truncate" title={it.itemName}>{it.itemName}</div>}
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    ))}

                    {/* Status Pill */}
                    <td className="py-2 px-2 border-r border-slate-100 text-center">
                      {editable ? (
                        <select
                          value={clash.status}
                          disabled={!canEditFields}
                          title="Cambiar estatus"
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onEditClash!(clash, { status: e.target.value as ClashStatus })}
                          className={`px-1.5 py-0.5 text-[9px] font-bold uppercase rounded-full tracking-wider border-0 cursor-pointer disabled:cursor-default ${statusStyle.bg} ${statusStyle.text}`}
                        >
                          {(['new', 'active', 'reviewed', 'approved', 'resolved'] as ClashStatus[]).map((st) => (
                            <option key={st} value={st} className="bg-white text-slate-800 font-semibold">
                              {st.toUpperCase()}
                            </option>
                          ))}
                        </select>
                      ) : (
                      <span
                        className={`inline-block px-2 py-0.5 text-[9px] font-bold uppercase rounded-full tracking-wider ${statusStyle.bg} ${statusStyle.text}`}
                      >
                        {clash.status}
                      </span>
                      )}
                    </td>

                    {/* Found Date */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-500 italic truncate max-w-[140px]">
                      {clash.foundDate}
                    </td>

                    {/* Approved By */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-600 truncate max-w-[150px]">
                      {editable ? (
                        <MemberSelect value={clash.approvedBy} members={members ?? []} disabled={!canEditFields} onChange={(v) => onEditClash!(clash, { approvedBy: v })} />
                      ) : (
                        clash.approvedBy || '—'
                      )}
                    </td>

                    {/* Approved Date */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-500 truncate max-w-[150px]">
                      {editable ? (
                        <input
                          type="date"
                          value={toIsoDate(clash.approvedDate)}
                          disabled={!canEditFields}
                          title={clash.approvedDate ? `Del XML / guardada: ${clash.approvedDate}` : 'Elegir fecha de aprobación'}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onEditClash!(clash, { approvedDate: e.target.value })}
                          className="w-full bg-transparent border border-slate-200 hover:border-blue-400 rounded px-1 py-0.5 text-[11px] text-slate-700 disabled:opacity-60 disabled:hover:border-slate-200"
                        />
                      ) : (
                        clash.approvedDate || '—'
                      )}
                    </td>

                    {/* Assigned To */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-700 font-medium truncate max-w-[150px]">
                      {editable ? (
                        <MemberSelect value={clash.assignedTo} members={members ?? []} disabled={!canEditFields} empty="Sin Asignar" onChange={(v) => onEditClash!(clash, { assignedTo: v })} />
                      ) : clash.assignedTo ? (
                        <span className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded border border-indigo-100 text-[10px]">
                          {clash.assignedTo}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Sin Asignar</span>
                      )}
                    </td>

                    {/* Priority */}
                    <td className="py-2 px-2 border-r border-slate-100 text-[11px] text-center">
                      {editable ? (
                        <input
                          type="number"
                          min={0}
                          defaultValue={clash.priority ?? ''}
                          disabled={!canEditFields}
                          onClick={(e) => e.stopPropagation()}
                          onBlur={(e) => {
                            const v = e.target.value === '' ? undefined : Number(e.target.value);
                            if (v !== clash.priority) onEditClash!(clash, { priority: v });
                          }}
                          className="w-12 bg-transparent border border-slate-200 hover:border-blue-400 rounded px-1 py-0.5 text-[11px] text-center disabled:opacity-60"
                        />
                      ) : (
                        clash.priority ?? '—'
                      )}
                    </td>

                    {/* Resolved By */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-600 truncate max-w-[150px]">
                      {editable ? (
                        <MemberSelect value={clash.resolvedBy} members={members ?? []} disabled={!canEditFields} onChange={(v) => onEditClash!(clash, { resolvedBy: v })} />
                      ) : (
                        clash.resolvedBy || '—'
                      )}
                    </td>

                    {/* Date Resolved */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-500 truncate max-w-[150px]">
                      {editable ? (
                        <input
                          type="date"
                          value={toIsoDate(clash.resolvedDate)}
                          disabled={!canEditFields}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => onEditClash!(clash, { resolvedDate: e.target.value })}
                          className="w-full bg-transparent border border-slate-200 hover:border-blue-400 rounded px-1 py-0.5 text-[11px] text-slate-700 disabled:opacity-60 disabled:hover:border-slate-200"
                        />
                      ) : (
                        clash.resolvedDate || '—'
                      )}
                    </td>

                    {/* Description */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-600 max-w-[200px]">
                      {editable ? (
                        <input
                          type="text"
                          defaultValue={clash.description ?? ''}
                          disabled={!canEditFields}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            if (v !== (clash.description ?? '')) onEditClash!(clash, { description: v });
                          }}
                          className="w-full bg-transparent border border-slate-200 hover:border-blue-400 rounded px-1 py-0.5 text-[11px] disabled:opacity-60"
                        />
                      ) : (
                        <span className="truncate block" title={clash.description}>{clash.description || '—'}</span>
                      )}
                    </td>

                    {/* Comentarios (Comments) Column */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] max-w-[170px]">
                      {commentsCount > 0 ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectClash(clash);
                            if (onAddCommentText) setCommentsFor(clash.id);
                            else setActiveViewTab('comments');
                          }}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition text-[10px] font-semibold truncate max-w-full text-left cursor-pointer group"
                          title={latestComment ? `${latestComment.author}: ${latestComment.body}` : `${commentsCount} comentarios`}
                        >
                          <MessageSquare className="w-3 h-3 text-blue-600 shrink-0" />
                          <span className="font-bold">{commentsCount}</span>
                          <span className="truncate text-slate-600 group-hover:text-blue-800 font-normal">
                            {latestComment?.body ? `- ${latestComment.body}` : ''}
                          </span>
                        </button>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectClash(clash);
                            if (onAddCommentText) setCommentsFor(clash.id);
                            else setActiveViewTab('comments');
                          }}
                          className="text-slate-400 hover:text-blue-600 text-[10px] inline-flex items-center gap-1 transition cursor-pointer"
                          title="Añadir comentario"
                        >
                          <MessageCircle className="w-3 h-3 opacity-60" />
                          <span className="italic">Agregar...</span>
                        </button>
                      )}
                    </td>

                    {/* Distance */}
                    <td className="py-2 px-3 text-right font-mono text-[11px] text-slate-800">
                      {clash.distance.toFixed(3)}m
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={14} className="py-8 text-center text-slate-400 italic">
                  No hay interferencias que coincidan con los criterios de búsqueda.
                </td>
              </tr>
            )}
            {processedClashes.length > shown && (
              <tr>
                <td colSpan={14} className="py-3 text-center">
                  <span className="text-slate-500 text-xs mr-3">Mostrando {shown.toLocaleString('es-MX')} de {processedClashes.length.toLocaleString('es-MX')}</span>
                  <button onClick={() => setLimit(shown + 500)} className="text-xs font-semibold text-blue-700 border border-blue-200 rounded px-3 py-1 hover:bg-blue-50">Mostrar 500 más</button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Action View Buttons Row matching Bento Grid / Navisworks */}
      <div className="p-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center space-x-2">
          {!hideViewTabs && (<>
          <button
            id="btn-show-items"
            onClick={() => setActiveViewTab('items')}
            className={`px-3 py-1 rounded text-[11px] font-semibold transition flex items-center gap-1.5 ${
              activeViewTab === 'items'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>Show Items</span>
          </button>

          <button
            id="btn-show-comments"
            onClick={() => setActiveViewTab('comments')}
            className={`px-3 py-1 rounded text-[11px] font-semibold transition flex items-center gap-1.5 ${
              activeViewTab === 'comments'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <MessageSquare className="w-3 h-3" />
            <span>Show Comments</span>
          </button>

          <button
            id="btn-show-viewpoint"
            onClick={() => setActiveViewTab('image')}
            className={`px-3 py-1 rounded text-[11px] font-semibold transition flex items-center gap-1.5 ${
              activeViewTab === 'image'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <ImageIcon className="w-3 h-3 text-amber-500" />
            <span>Ver Imagen</span>
          </button>
          </>)}

          <button
            id="btn-show-image"
            onClick={onOpenImageModal}
            className="px-3 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded text-[11px] font-semibold transition flex items-center gap-1.5 shadow-xs"
          >
            <Sparkles className="w-3 h-3 text-blue-600" />
            <span>Intersección 3D</span>
          </button>
        </div>

        {selectedClash && (
          <div className="text-[11px] text-slate-500 font-mono">
            Selected: <strong className="text-slate-800">{selectedClash.name}</strong> (
            {selectedClash.status})
          </div>
        )}
      </div>

      {/* Clash List PDF Generator Modal */}
      <ClashListPdfModal
        isOpen={isPdfListModalOpen}
        onClose={() => setIsPdfListModalOpen(false)}
        clashes={clashes}
        testName={testName}
        projectName={projectName}
        statusColors={statusColors}
      />
      {commentsFor && (() => {
        const c = clashes.find((x) => x.id === commentsFor);
        return c ? (
          <CommentsEditor
            clash={c}
            canEdit={!!canEditComments}
            onClose={() => setCommentsFor(null)}
            onAdd={(body) => onAddCommentText?.(c, body)}
            onEdit={(id, body) => onEditComment?.(c, id, body)}
          />
        ) : null;
      })()}
    </div>
  );
};



// ---------------------------------------------------------------------------
// Edición en celdas (plataforma)
// ---------------------------------------------------------------------------
/** Convierte la fecha del XML (o guardada) a AAAA-MM-DD para el calendario. */
function toIsoDate(v?: string): string {
  if (!v) return '';
  const t = v.trim();
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) {
    // Navisworks exporta M/D/AAAA (formato EE. UU.)
    const a = +m[1], b = +m[2];
    const [mm, dd] = a > 12 ? [b, a] : [a, b];
    return `${m[3]}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  }
  const d = new Date(t);
  return isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

function MemberSelect({ value, members, onChange, disabled, empty = '—' }: { value?: string; members: string[]; onChange: (v: string) => void; disabled?: boolean; empty?: string }) {
  const opts = value && !members.includes(value) ? [value, ...members] : members;
  return (
    <select
      value={value ?? ''}
      disabled={disabled}
      title={value ? value : 'Elegir integrante del equipo'}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => onChange(e.target.value)}
      className={`w-full max-w-[140px] truncate bg-transparent border rounded px-1 py-0.5 text-[11px] disabled:opacity-70 ${
        value ? 'border-indigo-200 bg-indigo-50 text-indigo-700 font-semibold' : 'border-slate-200 text-slate-400 italic'
      } hover:border-blue-400`}
    >
      <option value="">{empty}</option>
      {opts.map((m) => (
        <option key={m} value={m}>
          {m}
          {value === m && !members.includes(m) ? ' (XML)' : ''}
        </option>
      ))}
    </select>
  );
}

export function CommentsEditor({
  clash,
  canEdit,
  onClose,
  onAdd,
  onEdit,
}: {
  clash: ClashResult;
  canEdit: boolean;
  onClose: () => void;
  onAdd: (body: string) => void;
  onEdit: (id: string, body: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const list = clash.comments ?? [];
  return (
    <div className="fixed inset-0 z-[200] bg-slate-900/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 py-3 border-b flex items-center justify-between">
          <div>
            <div className="font-bold text-slate-800 text-sm">Comentarios · {clash.name}</div>
            <div className="text-[11px] text-slate-500">Se leen los del XML de Navisworks y los agregados en la plataforma.</div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-lg leading-none">×</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
          {list.length === 0 && <div className="text-xs text-slate-400 italic">Sin comentarios.</div>}
          {list.map((cm) => {
            const val = edits[cm.id] ?? cm.body;
            const changed = edits[cm.id] !== undefined && edits[cm.id] !== cm.body;
            return (
              <div key={cm.id} className="rounded-lg border border-slate-200 p-2.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span><b className="text-slate-700">{cm.author}</b> · {cm.date}</span>
                  <span className={`rounded px-1.5 py-0.5 font-semibold ${cm.id.startsWith('db-') ? 'bg-blue-50 text-blue-700' : 'bg-amber-50 text-amber-700'}`}>
                    {cm.id.startsWith('db-') ? 'Plataforma' : 'XML Navisworks'}
                  </span>
                </div>
                <textarea
                  value={val}
                  disabled={!canEdit}
                  onChange={(e) => setEdits({ ...edits, [cm.id]: e.target.value })}
                  rows={Math.min(5, Math.max(2, Math.ceil(val.length / 70)))}
                  className="w-full text-xs border border-slate-200 rounded p-1.5 focus:outline-blue-500 disabled:bg-slate-50"
                />
                {changed && (
                  <div className="flex justify-end gap-2">
                    <button className="text-xs text-slate-500" onClick={() => setEdits(({ [cm.id]: _, ...rest }) => rest)}>Descartar</button>
                    <button
                      className="text-xs bg-blue-600 hover:bg-blue-700 text-white rounded px-2.5 py-1 font-semibold"
                      onClick={() => {
                        onEdit(cm.id, val.trim());
                        setEdits(({ [cm.id]: _, ...rest }) => rest);
                      }}
                    >
                      Guardar cambio
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {canEdit ? (
          <div className="border-t p-3 flex gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Escribe un comentario…"
              rows={2}
              className="flex-1 text-xs border border-slate-300 rounded p-1.5 focus:outline-blue-500"
            />
            <button
              disabled={!draft.trim()}
              onClick={() => {
                onAdd(draft.trim());
                setDraft('');
              }}
              className="self-end text-xs bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded px-3 py-2 font-semibold"
            >
              Agregar
            </button>
          </div>
        ) : (
          <div className="border-t p-3 text-[11px] text-slate-500">Tu rol es de solo lectura: no puedes editar comentarios.</div>
        )}
      </div>
    </div>
  );
}
