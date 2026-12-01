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
  projectName?: string;
}

type SortField = 'name' | 'status' | 'foundDate' | 'approvedBy' | 'approvedDate' | 'assignedTo' | 'distance' | 'comments';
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
}) => {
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
          (c.item2.itemName && c.item2.itemName.toLowerCase().includes(q)) ||
          (c.comments && c.comments.some((cm) => cm.body.toLowerCase().includes(q) || cm.author.toLowerCase().includes(q)))
      );
    }

    result.sort((a, b) => {
      let aVal: any = a[sortField];
      let bVal: any = b[sortField];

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
              processedClashes.map((clash) => {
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
                    <td className="py-2 px-3 font-medium border-r border-slate-100 truncate max-w-[170px]">
                      <div className="flex items-center gap-2">
                        <div
                          className="w-6 h-6 rounded overflow-hidden bg-slate-900 border border-slate-300 shrink-0 flex items-center justify-center shadow-2xs group"
                          title={`Interferencia: ${clash.name} | ${clash.imageName || 'Snapshot'}`}
                        >
                          <img
                            src={clash.imageUrl || generateClashSnapshotSvg(clash)}
                            alt=""
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                          />
                        </div>
                        <span className="text-slate-900 font-semibold truncate">{clash.name}</span>
                      </div>
                    </td>

                    {/* Status Pill */}
                    <td className="py-2 px-2 border-r border-slate-100 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 text-[9px] font-bold uppercase rounded-full tracking-wider ${statusStyle.bg} ${statusStyle.text}`}
                      >
                        {clash.status}
                      </span>
                    </td>

                    {/* Found Date */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-500 italic truncate max-w-[140px]">
                      {clash.foundDate}
                    </td>

                    {/* Approved By */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-600 truncate max-w-[110px]">
                      {clash.approvedBy || '—'}
                    </td>

                    {/* Approved Date */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-500 truncate max-w-[110px]">
                      {clash.approvedDate || '—'}
                    </td>

                    {/* Assigned To */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] text-slate-700 font-medium truncate max-w-[110px]">
                      {clash.assignedTo ? (
                        <span className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded border border-indigo-100 text-[10px]">
                          {clash.assignedTo}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">Sin Asignar</span>
                      )}
                    </td>

                    {/* Comentarios (Comments) Column */}
                    <td className="py-2 px-2.5 border-r border-slate-100 text-[11px] max-w-[170px]">
                      {commentsCount > 0 ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectClash(clash);
                            setActiveViewTab('comments');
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
                            setActiveViewTab('comments');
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
                <td colSpan={8} className="py-8 text-center text-slate-400 italic">
                  No hay interferencias que coincidan con los criterios de búsqueda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Action View Buttons Row matching Bento Grid / Navisworks */}
      <div className="p-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 flex-wrap shrink-0">
        <div className="flex items-center space-x-2">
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
    </div>
  );
};

