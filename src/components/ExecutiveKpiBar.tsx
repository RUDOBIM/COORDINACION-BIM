import React, { useRef } from 'react';
import { ClashTest, ClashTestSummary, FilterState } from '../types';
import {
  Upload,
  Download,
  Eraser,
  HelpCircle,
  FolderOpen,
  Layers,
  Activity,
  CheckCircle2,
  AlertCircle,
  FileCode,
  Sparkles,
  Database,
  Radio,
  FileText,
  GitCompare
} from 'lucide-react';

interface ExecutiveKpiBarProps {
  currentTest: ClashTest | null;
  tests: ClashTest[];
  totalFilteredClashes: number;
  onFileUpload: (files: FileList | null) => void;
  onFolderUpload?: (files: FileList | null) => void;
  onResetFilters: () => void;
  onExportCSV: () => void;
  onOpenPdfReport?: () => void;
  onOpenVersionCompare?: () => void;
  isVersionCompareActive?: boolean;
  onLoadSampleHVAC: () => void;
  onLoadSampleARC: () => void;
  onShowHelp: () => void;
  linkedImagesCount?: number;
  /** En la plataforma: sin carga manual ni reportes (están en Rondas / Reportes / Comparar versiones) */
  platformMode?: boolean;
}

export const ExecutiveKpiBar: React.FC<ExecutiveKpiBarProps> = ({
  platformMode,
  currentTest,
  tests,
  totalFilteredClashes,
  onFileUpload,
  onFolderUpload,
  onResetFilters,
  onExportCSV,
  onOpenPdfReport,
  onOpenVersionCompare,
  isVersionCompareActive = false,
  onLoadSampleHVAC,
  onLoadSampleARC,
  onShowHelp,
  linkedImagesCount = 0,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const summary = currentTest?.summary || {
    total: 0,
    newCount: 0,
    activeCount: 0,
    reviewedCount: 0,
    approvedCount: 0,
    resolvedCount: 0,
  };

  const resolvedPct = summary.total > 0 ? ((summary.resolvedCount / summary.total) * 100).toFixed(1) : '0.0';
  const newPct = summary.total > 0 ? Math.round((summary.newCount / summary.total) * 100) : 0;
  const activePct = summary.total > 0 ? Math.round((summary.activeCount / summary.total) * 100) : 0;

  return (
    <div id="executive-kpi-bar" className="flex flex-col gap-3">
      {/* Top Header matching Bento Grid theme */}
      <header className="flex flex-wrap items-center justify-between px-5 py-3.5 bg-[#1e293b] text-white rounded-lg shadow-sm border border-slate-700/60 gap-3">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 bg-blue-500 rounded flex items-center justify-center font-bold text-lg text-white shadow-sm italic">
            B
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-white flex items-center gap-2">
              BIM Clash <span className="text-slate-500 font-normal">|</span> <span className="text-blue-400 font-normal">Advanced Dashboard</span>
            </h1>
            <p className="text-[11px] text-slate-400 hidden sm:block">
              Autodesk Navisworks Clash Detective XML Inspector & 3D Spatial Coordination
            </p>
          </div>
        </div>

        {/* Action Controls & Project Info */}
        <div className="flex items-center space-x-4 sm:space-x-6 flex-wrap gap-y-2">
          {!platformMode && <>
          <div className="text-right hidden md:block">
            <p className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Current Test</p>
            <p className="text-xs font-mono font-medium text-slate-200 truncate max-w-[220px]">
              {currentTest?.name || 'No Test Loaded'}
            </p>
          </div>

          {/* Sample quick switcher */}
          <div className="flex items-center bg-slate-800/90 p-1 rounded border border-slate-700 text-xs">
            <span className="text-[10px] font-semibold text-slate-400 px-1.5 uppercase tracking-wider">Samples:</span>
            <button
              onClick={onLoadSampleHVAC}
              className="px-2 py-0.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white font-medium transition text-[11px]"
              title="Load HVAC vs Agua Purificada XML dataset"
            >
              HVAC (48)
            </button>
            <button
              onClick={onLoadSampleARC}
              className="px-2 py-0.5 rounded hover:bg-slate-700 text-slate-300 hover:text-white font-medium transition text-[11px]"
              title="Load ARC vs MEP XML dataset"
            >
              ARC (106)
            </button>
          </div>
          </>}

          {/* Hidden File Inputs for Individual Files and Whole Folder */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".xml,image/*,.jpg,.jpeg,.png,.webp,.bmp"
            multiple
            className="hidden"
            onChange={(e) => onFileUpload(e.target.files)}
          />

          <input
            ref={folderInputRef}
            type="file"
            {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
            multiple
            className="hidden"
            onChange={(e) => (onFolderUpload ? onFolderUpload(e.target.files) : onFileUpload(e.target.files))}
          />

          {!platformMode && <>
          {/* Upload Folder Button */}
          <button
            onClick={() => folderInputRef.current?.click()}
            className="flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded text-xs font-semibold shadow-xs transition-colors"
            title="Cargar carpeta raíz completa exportada por Navisworks (incluye archivo XML y subcarpeta de imágenes)"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>Cargar Carpeta</span>
          </button>

          {/* Upload XML / Images Button */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded text-xs font-semibold shadow-xs transition-colors"
            title="Cargar uno o varios archivos XML o imágenes (.jpg, .png)"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Cargar XML / Fotos</span>
          </button>
          </>}

          {!platformMode && onOpenVersionCompare && (
            <button
              onClick={onOpenVersionCompare}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold shadow-xs transition-colors border ${
                isVersionCompareActive
                  ? 'bg-indigo-600 text-white border-indigo-400 ring-2 ring-indigo-400/40'
                  : 'bg-indigo-900/60 hover:bg-indigo-700 text-indigo-200 border-indigo-500/50'
              }`}
              title="Comparar interferencias entre diferentes versiones o revisiones del proyecto"
            >
              <GitCompare className="w-3.5 h-3.5 text-indigo-300" />
              <span>COMPARAR VERSIONES</span>
            </button>
          )}

          {!platformMode && onOpenPdfReport && (
            <button
              onClick={onOpenPdfReport}
              className="flex items-center gap-1.5 bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded text-xs font-bold shadow-xs transition-colors"
              title="Generar reporte formal en PDF con tablas y gráficas de pastel por test y estatus"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>REPORTE PDF</span>
            </button>
          )}

          {!platformMode && <button
            onClick={onExportCSV}
            className="flex items-center gap-1.5 bg-slate-700 hover:bg-slate-600 text-slate-100 px-3 py-1.5 rounded text-xs font-semibold transition-colors border border-slate-600"
            title="Export filtered clash table to CSV"
          >
            <Download className="w-3.5 h-3.5" />
            <span>EXPORT CSV</span>
          </button>}

          {!platformMode && <button
            onClick={onResetFilters}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded text-xs font-medium transition"
            title="Reset all filter dropdowns to default"
          >
            <Eraser className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">Reset</span>
          </button>}

          <button
            onClick={onShowHelp}
            className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded border border-slate-700 transition"
            title="How to use & XML format specs"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Bento Grid KPI Row (4 modular Bento cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Bento Card 1: Total Clashes */}
        <div className="bg-white p-4 rounded-lg shadow-xs border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Total Clashes</p>
            <p className="text-2xl sm:text-3xl font-bold text-slate-800 font-mono mt-0.5">{summary.total}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="text-red-600 text-xs font-bold bg-red-50 border border-red-100 px-2 py-0.5 rounded">
              {summary.newCount} new
            </span>
            <span className="text-[10px] text-slate-400">
              Filtered: {totalFilteredClashes}
            </span>
          </div>
        </div>

        {/* Bento Card 2: % Resolved with horizontal progress indicator */}
        <div className="bg-white p-4 rounded-lg shadow-xs border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider">% Resolved</p>
            <p className="text-2xl sm:text-3xl font-bold text-slate-800 font-mono mt-0.5">{resolvedPct}%</p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <div className="w-20 h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
              <div
                className="h-full bg-amber-400 transition-all duration-500 rounded-full"
                style={{ width: `${Math.min(100, parseFloat(resolvedPct))}%` }}
              />
            </div>
            <span className="text-[10px] text-slate-500 font-mono">
              {summary.resolvedCount} of {summary.total} resolved
            </span>
          </div>
        </div>

        {/* Bento Card 3: Active Tests */}
        <div className="bg-white p-4 rounded-lg shadow-xs border border-slate-200 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider">Active Tests</p>
            <p className="text-2xl sm:text-3xl font-bold text-slate-800 font-mono mt-0.5">{tests.length}</p>
          </div>
          <div className="text-right">
            <span className="text-blue-600 font-mono text-xs font-semibold bg-blue-50 border border-blue-100 px-2 py-1 rounded block truncate max-w-[140px]">
              {currentTest ? currentTest.name : 'None'}
            </span>
            <span className="text-[10px] text-slate-400 mt-1 block">
              {summary.activeCount} active conflicts
            </span>
          </div>
        </div>

        {/* Bento Card 4: Data Source Card */}
        <div className="bg-slate-800 text-white p-4 rounded-lg shadow-xs flex flex-col justify-center border-l-4 border-blue-500">
          <p className="text-[10px] text-slate-400 uppercase font-semibold tracking-wider">Data Source</p>
          <p className="text-xs sm:text-sm font-medium truncate text-slate-100 mt-0.5">
            {currentTest ? `${currentTest.name}.xml` : 'Navisworks_Report.xml'}
          </p>
          <div className="mt-2 flex items-center justify-between text-[10px] text-slate-300">
            <div className="flex items-center">
              <span className="w-2 h-2 bg-emerald-400 rounded-full mr-1.5 animate-pulse"></span>
              <span>Parser Connected</span>
            </div>
            <span className="text-amber-400 font-mono font-medium">
              {linkedImagesCount > 0 ? `${linkedImagesCount} fotos vinculadas` : `${summary.total} viewpoints`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
