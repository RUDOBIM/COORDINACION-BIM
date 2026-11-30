import React, { useState, useMemo } from 'react';
import { ClashResult, ClashStatus } from '../types';
import { generateClashListPdf } from '../utils/generateClashListPdf';
import {
  FileText,
  Download,
  Printer,
  X,
  Filter,
  Users,
  Image as ImageIcon,
  MessageSquare,
  Loader2,
  CheckCircle2,
} from 'lucide-react';

interface ClashListPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  clashes: ClashResult[];
  testName?: string;
  projectName?: string;
  availableAssignees?: string[];
  statusColors: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }>;
}

export const ClashListPdfModal: React.FC<ClashListPdfModalProps> = ({
  isOpen,
  onClose,
  clashes,
  testName = 'Clash Detective Test',
  projectName = 'PROYECTO DE COORDINACIÓN BIM',
  availableAssignees = [],
  statusColors,
}) => {
  const [selectedAssignee, setSelectedAssignee] = useState<string>('All');
  const [selectedStatus, setSelectedStatus] = useState<string>('All');
  const [includeImages, setIncludeImages] = useState<boolean>(true);
  const [includeComments, setIncludeComments] = useState<boolean>(true);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  // Extract distinct assignees if not supplied
  const distinctAssignees = useMemo(() => {
    if (availableAssignees.length > 0) return availableAssignees;
    const set = new Set<string>();
    clashes.forEach((c) => {
      if (c.assignedTo?.trim()) set.add(c.assignedTo.trim());
      else set.add('Sin Asignar');
    });
    return Array.from(set).sort();
  }, [clashes, availableAssignees]);

  // Filtered clash count
  const filteredClashes = useMemo(() => {
    return clashes.filter((c) => {
      if (selectedAssignee !== 'All') {
        const a = c.assignedTo?.trim() || 'Sin Asignar';
        if (a !== selectedAssignee) return false;
      }
      if (selectedStatus !== 'All' && c.status !== selectedStatus) {
        return false;
      }
      return true;
    });
  }, [clashes, selectedAssignee, selectedStatus]);

  if (!isOpen) return null;

  const handleGeneratePdf = async (action: 'download' | 'print') => {
    setIsGenerating(true);
    try {
      // Small pause for state update
      await new Promise((r) => setTimeout(r, 60));

      const doc = await generateClashListPdf({
        projectName,
        testName,
        clashes: filteredClashes,
        assignedToFilter: selectedAssignee,
        statusFilter: selectedStatus,
        includeImages,
        includeComments,
        statusColors,
      });

      if (action === 'download') {
        const cleanName = `Lista_Clash_${testName.replace(/[^a-z0-9]/gi, '_')}_${
          selectedAssignee === 'All' ? 'Todos' : selectedAssignee.replace(/[^a-z0-9]/gi, '_')
        }.pdf`;
        doc.save(cleanName);
      } else {
        // Open PDF in print window
        const blob = doc.output('blob');
        const url = URL.createObjectURL(blob);
        const printWindow = window.open(url);
        if (printWindow) {
          printWindow.onload = () => {
            printWindow.print();
          };
        }
      }
    } catch (err) {
      console.error('Error generating Clash List PDF:', err);
      alert('Error generando la lista PDF de interferencias. Por favor inténtalo de nuevo.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div
      id="clash-list-pdf-modal"
      className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-xl shadow-2xl border border-slate-700 w-full max-w-lg overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center text-white">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold tracking-tight">Exportar Lista PDF (Clash Results)</h3>
              <p className="text-[11px] text-slate-400">Tabla de resultados con imágenes de colisión vinculadas</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-5 flex flex-col gap-4 text-xs">
          {/* Slicer: Filter by ASSIGNED TO */}
          <div className="flex flex-col gap-1.5">
            <label className="font-bold text-slate-700 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-indigo-600" />
              <span>Filtrar por Columna "ASSIGNED TO" (Responsable):</span>
            </label>
            <select
              value={selectedAssignee}
              onChange={(e) => setSelectedAssignee(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-md px-3 py-2 text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="All">Todos los Responsables ({clashes.length} conflictos)</option>
              {distinctAssignees.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>

          {/* Slicer: Filter by STATUS */}
          <div className="flex flex-col gap-1.5">
            <label className="font-bold text-slate-700 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-blue-600" />
              <span>Filtrar por Estatus de Conflicto:</span>
            </label>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-md px-3 py-2 text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="All">Todos los Estatus</option>
              <option value="new">Nuevo (New)</option>
              <option value="active">Activo (Active)</option>
              <option value="reviewed">Revisado (Reviewed)</option>
              <option value="approved">Aprobado (Approved)</option>
              <option value="resolved">Resuelto (Resolved)</option>
            </select>
          </div>

          {/* Toggle Switches: Include Images & Comments */}
          <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-col gap-2.5">
            <label className="flex items-center justify-between cursor-pointer">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-emerald-600" />
                <span className="font-semibold text-slate-800">Incluir Imagen vinculada al Clash</span>
              </div>
              <input
                type="checkbox"
                checked={includeImages}
                onChange={(e) => setIncludeImages(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between cursor-pointer">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-blue-600" />
                <span className="font-semibold text-slate-800">Incluir Columna de Comentarios</span>
              </div>
              <input
                type="checkbox"
                checked={includeComments}
                onChange={(e) => setIncludeComments(e.target.checked)}
                className="w-4 h-4 text-blue-600 rounded cursor-pointer"
              />
            </label>
          </div>

          {/* Result Info Card */}
          <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-600" />
              <span className="text-slate-700">Conflictos que se incluirán en el PDF:</span>
            </div>
            <span className="font-mono font-bold text-blue-800 text-sm bg-white px-2.5 py-0.5 rounded border border-blue-200">
              {filteredClashes.length} item(s)
            </span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 font-medium transition cursor-pointer"
          >
            Cancelar
          </button>

          <button
            onClick={() => handleGeneratePdf('print')}
            disabled={isGenerating || filteredClashes.length === 0}
            className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-medium transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir</span>
          </button>

          <button
            onClick={() => handleGeneratePdf('download')}
            disabled={isGenerating || filteredClashes.length === 0}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold transition flex items-center gap-2 shadow-xs cursor-pointer disabled:opacity-50"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generando PDF...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Descargar Lista PDF</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
