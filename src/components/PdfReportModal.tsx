import React, { useState, useRef } from 'react';
import { ClashTest, ClashResult } from '../types';
import { computeGlobalProjectStats } from '../utils/pdfReportStats';
import { generateSearchableNavisworksPdf } from '../utils/generateSearchablePdf';
import { generateNavisworksWordReport } from '../utils/generateWordReport';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import {
  FileText,
  Download,
  Printer,
  X,
  Layers,
  PieChart as PieIcon,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Building2,
  User,
  Activity,
  ShieldCheck,
  Clock,
  Loader2,
  ChevronRight,
  Info,
  Search,
  FileCode,
} from 'lucide-react';

interface PdfReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  tests: ClashTest[];
  currentTest: ClashTest | null;
  statusColors: Record<string, { hex: string; bg: string; text: string; label: string }>;
}

const TEST_PIE_COLORS = [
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

const ASSIGNEE_COLORS = [
  '#2563eb',
  '#0d9488',
  '#7c3aed',
  '#ea580c',
  '#059669',
  '#d97706',
  '#db2777',
  '#4f46e5',
  '#0284c7',
  '#64748b',
];

export const PdfReportModal: React.FC<PdfReportModalProps> = ({
  isOpen,
  onClose,
  tests,
  currentTest,
  statusColors,
}) => {
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isGeneratingWord, setIsGeneratingWord] = useState(false);
  const [projectName, setProjectName] = useState('PROYECTO COORDINACIÓN BIM MEP & ARC');
  const [coordinatorName, setCoordinatorName] = useState('Ing. Coordinador BIM');
  const [companyName, setCompanyName] = useState('BIM Loading / Navisworks Clash Detective');
  const [reportDate, setReportDate] = useState(new Date().toISOString().split('T')[0]);

  const reportContainerRef = useRef<HTMLDivElement>(null);

  if (!isOpen) return null;

  // Generate 100% Searchable, Letter-size, Portrait 72 DPI vector PDF
  const handleDownloadPdf = async () => {
    setIsGeneratingPdf(true);

    try {
      // Yield to let UI update loader
      await new Promise((r) => setTimeout(r, 80));

      const doc = generateSearchableNavisworksPdf({
        projectName,
        coordinatorName,
        companyName,
        reportDate,
        tests,
        statusColors,
      });

      const cleanFileName = `Reporte_Conflictos_Navisworks_${reportDate || 'BIM'}.pdf`;
      doc.save(cleanFileName);
    } catch (error) {
      console.error('Error generating PDF:', error);
      alert('Hubo un problema generando el archivo PDF buscable. Por favor verifica los datos e inténtalo nuevamente.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleNativePrint = () => {
    window.print();
  };

  const handleDownloadWord = () => {
    setIsGeneratingWord(true);
    try {
      generateNavisworksWordReport({
        projectName,
        coordinatorName,
        companyName,
        reportDate,
        tests,
        statusColors,
      });
    } catch (error) {
      console.error('Error generating Word report:', error);
      alert('Hubo un problema generando el archivo Word. Por favor inténtalo nuevamente.');
    } finally {
      setIsGeneratingWord(false);
    }
  };

  return (
    <div
      id="pdf-report-modal"
      className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
    >
      <div className="bg-slate-100 rounded-xl shadow-2xl border border-slate-700 w-full max-w-5xl max-h-[95vh] flex flex-col overflow-hidden">
        {/* Top Modal Controls Header */}
        <div className="bg-slate-900 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-red-600 flex items-center justify-center text-white shadow-xs">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold tracking-tight">Reporte Ejecutivo BIM (Navisworks)</h2>
                <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded border border-emerald-500/40 font-mono">
                  <Search className="w-2.5 h-2.5" /> Texto Buscable
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Tamaño Carta (Letter 8.5x11") • Exportación PDF y Word • Asignaciones incluidas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Prominent IMPRIMIR Button */}
            <button
              id="btn-report-print"
              onClick={handleNativePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold border border-slate-600 transition shadow-2xs cursor-pointer"
              title="Imprimir directamente o usar el generador PDF del navegador en formato Carta"
            >
              <Printer className="w-3.5 h-3.5 text-blue-400" />
              <span>IMPRIMIR</span>
            </button>

            {/* Prominent WORD Button */}
            <button
              id="btn-report-word"
              disabled={isGeneratingWord}
              onClick={handleDownloadWord}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-600 text-white text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
              title="Descargar reporte ejecutivo en formato Microsoft Word (.doc)"
            >
              <FileCode className="w-3.5 h-3.5 text-blue-200" />
              <span>WORD</span>
            </button>

            {/* Prominent PDF Download Button */}
            <button
              id="btn-report-pdf"
              disabled={isGeneratingPdf}
              onClick={handleDownloadPdf}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-md transition disabled:opacity-50 cursor-pointer"
              title="Descargar PDF vectorial con texto 100% seleccionable y buscable (Carta, Vertical, 72 DPI)"
            >
              {isGeneratingPdf ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generando PDF...</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar PDF</span>
                </>
              )}
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Metadata Configuration Bar */}
        <div className="bg-white border-b border-slate-200 px-5 py-2.5 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs shrink-0">
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
              Proyecto
            </label>
            <input
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded text-slate-800 font-semibold focus:bg-white focus:outline-blue-500"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
              Coordinador BIM
            </label>
            <input
              type="text"
              value={coordinatorName}
              onChange={(e) => setCoordinatorName(e.target.value)}
              className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded text-slate-800 focus:bg-white focus:outline-blue-500"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
              Empresa / Organización
            </label>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded text-slate-800 focus:bg-white focus:outline-blue-500"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">
              Fecha de Emisión
            </label>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="w-full px-2 py-1 bg-slate-50 border border-slate-200 rounded text-slate-800 focus:bg-white focus:outline-blue-500"
            />
          </div>
        </div>

        {/* Printable Report Document Body (A4 Styled container) */}
        <div
          ref={reportContainerRef}
          id="printable-report-document"
          className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-200/60 flex justify-center"
        >
          <ExecutiveReportDocument
            projectName={projectName}
            coordinatorName={coordinatorName}
            companyName={companyName}
            reportDate={reportDate}
            tests={tests}
            statusColors={statusColors}
          />
        </div>
      </div>
    </div>
  );
};


export interface ExecutiveReportDocumentProps {
  projectName: string;
  coordinatorName: string;
  companyName: string;
  reportDate: string;
  tests: ClashTest[];
  statusColors: Record<string, { hex: string; bg: string; text: string; label: string }>;
  /** ancho de página en px (vista previa a tamaño de papel) */
  pageWidth?: number;
  /** vista isométrica del modelo con esferas por estatus (antes del punto 1) */
  isoView?: { src: string; legend: { key: string; label: string; color: string; count: number }[]; placed: number; total: number } | null;
  isoNote?: string;
}

/** Documento del reporte ejecutivo (formato actual), reutilizable en la vista previa de Reportes. */
export const ExecutiveReportDocument: React.FC<ExecutiveReportDocumentProps> = ({
  projectName,
  coordinatorName,
  companyName,
  reportDate,
  tests,
  statusColors,
  pageWidth,
  isoView,
  isoNote,
}) => {
  const globalStats = computeGlobalProjectStats(tests);

  // Data for Section 1: Clashes by Test (Pie Chart)
  const testPieData = globalStats.testStats.map((t, idx) => ({
    name: t.name,
    value: t.total,
    color: TEST_PIE_COLORS[idx % TEST_PIE_COLORS.length],
    pct: t.projectSharePct,
  }));

  // Data for Section 2: Global Status Breakdown (Pie Chart)
  const globalStatusPieData = [
    { name: 'Nuevo', key: 'new', value: globalStats.totalNew, color: statusColors.new?.hex || '#ef4444', pct: globalStats.newPct },
    { name: 'Activo', key: 'active', value: globalStats.totalActive, color: statusColors.active?.hex || '#3b82f6', pct: globalStats.activePct },
    { name: 'Revisado', key: 'reviewed', value: globalStats.totalReviewed, color: statusColors.reviewed?.hex || '#f97316', pct: globalStats.reviewedPct },
    { name: 'Aprobado', key: 'approved', value: globalStats.totalApproved, color: statusColors.approved?.hex || '#10b981', pct: globalStats.approvedPct },
    { name: 'Resuelto', key: 'resolved', value: globalStats.totalResolved, color: statusColors.resolved?.hex || '#eab308', pct: globalStats.resolvedPct },
  ].filter((d) => d.value > 0);

  // Data for Section 3: Assignees Breakdown (Pie Chart)
  const assigneePieData = (globalStats.assigneeStats || []).map((a, idx) => ({
    name: a.name,
    value: a.total,
    color: a.name === 'Sin Asignar' ? '#94a3b8' : ASSIGNEE_COLORS[idx % ASSIGNEE_COLORS.length],
    pct: a.projectSharePct,
  })).filter((d) => d.value > 0);

  return (
          <div data-report-page style={pageWidth ? { width: pageWidth } : undefined} className={`bg-white ${pageWidth ? '' : 'w-full max-w-[850px]'} shadow-lg rounded-sm border border-slate-300 p-8 sm:p-10 flex flex-col gap-6 text-slate-800 font-sans`}>
            {/* REPORT HEADER */}
            <div className="border-b-2 border-slate-900 pb-4 flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 bg-blue-600 rounded flex items-center justify-center font-bold text-white text-sm">
                    B
                  </div>
                  <span className="text-xs font-bold uppercase tracking-widest text-blue-600">
                    REPORTE DE COORDINACIÓN ESPACIAL BIM
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  {projectName}
                </h1>
                <p className="text-xs text-slate-500">
                  Detección de Interferencias Navisworks Clash Detective
                </p>
              </div>

              <div className="text-right text-xs space-y-0.5 border-l-2 border-slate-200 pl-3">
                <p className="text-slate-500 font-medium">Fecha: <strong className="text-slate-800">{reportDate}</strong></p>
                <p className="text-slate-500 font-medium">Coordinador: <strong className="text-slate-800">{coordinatorName}</strong></p>
                <p className="text-slate-500 font-medium">Organización: <strong className="text-slate-800">{companyName}</strong></p>
                <p className="text-slate-500 font-medium">Tests Analizados: <strong className="text-blue-600 font-bold">{globalStats.totalTests}</strong></p>
              </div>
            </div>

            {/* EXECUTIVE SUMMARY METRIC STRIP */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200">
              <div className="border-r border-slate-200 pr-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Conflictos</span>
                <p className="text-2xl font-black font-mono text-slate-900">{globalStats.totalClashes}</p>
                <span className="text-[10px] text-slate-500">En {globalStats.totalTests} suites</span>
              </div>
              <div className="border-r border-slate-200 pr-2 pl-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-red-600">Nuevos + Activos</span>
                <p className="text-2xl font-black font-mono text-red-600">
                  {globalStats.totalNew + globalStats.totalActive}
                </p>
                <span className="text-[10px] text-slate-500">Pendientes de atención</span>
              </div>
              <div className="border-r border-slate-200 pr-2 pl-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">Aprobados / Resueltos</span>
                <p className="text-2xl font-black font-mono text-emerald-600">
                  {globalStats.totalApproved + globalStats.totalResolved}
                </p>
                <span className="text-[10px] text-slate-500">Solventados</span>
              </div>
              <div className="pl-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600">Tasa de Resolución</span>
                <p className="text-2xl font-black font-mono text-blue-600">{globalStats.resolutionRate}%</p>
                <span className="text-[10px] text-slate-500">Eficiencia global</span>
              </div>
            </div>

            {/* VISTA ISOMÉTRICA DEL MODELO CON ESFERAS POR ESTATUS */}
            {(isoView || isoNote) && (
              <section className="flex flex-col gap-2">
                <div className="flex items-center gap-2 border-b border-slate-300 pb-1.5">
                  <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">Vista isométrica del modelo · Interferencias por estatus</h2>
                </div>
                {isoView ? (
                  <figure className="flex flex-col gap-2">
                    <img src={isoView.src} alt="Vista isométrica del modelo con las interferencias por estatus" className="w-full rounded border border-slate-200" style={{ aspectRatio: "1 / 0.56", objectFit: "cover" }} />
                    <figcaption className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-[11px] text-slate-700">
                      {isoView.legend.map((l) => (
                        <span key={l.key} className="flex items-center gap-1.5">
                          <span className="inline-block w-3 h-3 rounded-full border border-white shadow" style={{ background: l.color }} />
                          <span className="font-semibold">{l.label}</span>
                          <span className="font-mono text-slate-500">{l.count}</span>
                        </span>
                      ))}
                      <span className="w-full text-center text-[10px] text-slate-400">
                        Código de colores por estatus de Navisworks · {isoView.placed} de {isoView.total} interferencias ubicadas en el modelo
                      </span>
                    </figcaption>
                  </figure>
                ) : (
                  <p className="text-xs text-slate-500 italic">{isoNote}</p>
                )}
              </section>
            )}

            {/* ============================================================ */}
            {/* SECCIÓN 1: TOTAL DE CONFLICTOS POR TEST EN TABLA Y PIE */}
            {/* ============================================================ */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center gap-2 border-b border-slate-300 pb-1.5">
                <div className="w-5 h-5 rounded bg-indigo-600 text-white flex items-center justify-center text-xs font-bold">
                  1
                </div>
                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  1. Total de Conflictos por Test (Tabla y Gráfica Circular)
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                {/* Pie Chart: Clashes per Test */}
                <div className="md:col-span-5 bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-col items-center">
                  <span className="text-[10px] uppercase font-bold text-slate-500 mb-1">
                    Distribución de Conflictos por Test
                  </span>
                  <div className="w-full h-[180px] relative">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Tooltip />
                        <Pie
                          data={testPieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={36}
                          outerRadius={62}
                          paddingAngle={testPieData.length > 1 ? 2 : 0}
                          isAnimationActive={false}
                        >
                          {testPieData.map((entry, idx) => (
                            <Cell key={`test-cell-${idx}`} fill={entry.color} stroke="#fff" strokeWidth={1.5} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-[9px] text-slate-400 uppercase font-bold">Total</span>
                      <span className="text-base font-black font-mono text-slate-800">{globalStats.totalClashes}</span>
                    </div>
                  </div>
                </div>

                {/* Table: Clashes per Test */}
                <div className="md:col-span-7 overflow-x-auto">
                  <table className="w-full text-left text-xs border border-slate-200 rounded overflow-hidden">
                    <thead>
                      <tr className="bg-slate-800 text-white text-[10px] uppercase font-bold">
                        <th className="py-2 px-2.5">Test</th>
                        <th className="py-2 px-2 text-center">Tol.</th>
                        <th className="py-2 px-2 text-center">Conflictos</th>
                        <th className="py-2 px-2 text-center">% Proyecto</th>
                        <th className="py-2 px-2 text-center text-emerald-300">Resolución</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono text-[11px]">
                      {globalStats.testStats.map((t, idx) => (
                        <tr key={t.name} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'}>
                          <td className="py-1.5 px-2.5 font-sans font-semibold text-slate-900 truncate max-w-[160px]">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: TEST_PIE_COLORS[idx % TEST_PIE_COLORS.length] }}
                              />
                              <span className="truncate">{t.name}</span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-center text-slate-500">
                            {t.tolerance} {t.units}
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold text-slate-900">
                            {t.total}
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold text-indigo-600">
                            {t.projectSharePct}%
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold text-emerald-600">
                            {t.resolutionPct}%
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-slate-100 font-bold border-t-2 border-slate-300">
                        <td className="py-2 px-2.5 font-sans text-slate-900">TOTAL GLOBAL</td>
                        <td className="py-2 px-2 text-center text-slate-500">-</td>
                        <td className="py-2 px-2 text-center text-slate-900">{globalStats.totalClashes}</td>
                        <td className="py-2 px-2 text-center text-indigo-600">100%</td>
                        <td className="py-2 px-2 text-center text-emerald-600">{globalStats.resolutionRate}%</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* ============================================================ */}
            {/* SECCIÓN 2: ESTATUS DEL TOTAL DE CONFLICTOS */}
            {/* ============================================================ */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center gap-2 border-b border-slate-300 pb-1.5">
                <div className="w-5 h-5 rounded bg-blue-600 text-white flex items-center justify-center text-xs font-bold">
                  2
                </div>
                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  2. Estatus del Total de Conflictos (Consolidado Global)
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                {/* Global Status Pie Chart */}
                <div className="md:col-span-5 bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-col items-center">
                  <span className="text-[10px] uppercase font-bold text-slate-500 mb-1">
                    Distribución por Estatus Global
                  </span>
                  <div className="w-full h-[180px] relative">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Tooltip />
                        <Pie
                          data={globalStatusPieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={36}
                          outerRadius={62}
                          paddingAngle={globalStatusPieData.length > 1 ? 2 : 0}
                          isAnimationActive={false}
                        >
                          {globalStatusPieData.map((entry, idx) => (
                            <Cell key={`status-cell-${idx}`} fill={entry.color} stroke="#fff" strokeWidth={1.5} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-[9px] text-slate-400 uppercase font-bold">Estatus</span>
                      <span className="text-base font-black font-mono text-slate-800">{globalStats.totalClashes}</span>
                    </div>
                  </div>
                </div>

                {/* Global Status Table / Badges */}
                <div className="md:col-span-7 flex flex-col gap-2">
                  <div className="grid grid-cols-5 gap-1.5 text-center">
                    <div className="bg-red-50 border border-red-200 rounded p-2">
                      <span className="text-[9px] font-bold uppercase text-red-700 block">Nuevo</span>
                      <span className="text-lg font-black font-mono text-red-700 block">{globalStats.totalNew}</span>
                      <span className="text-[10px] text-red-600 font-bold">{globalStats.newPct}%</span>
                    </div>

                    <div className="bg-blue-50 border border-blue-200 rounded p-2">
                      <span className="text-[9px] font-bold uppercase text-blue-700 block">Activo</span>
                      <span className="text-lg font-black font-mono text-blue-700 block">{globalStats.totalActive}</span>
                      <span className="text-[10px] text-blue-600 font-bold">{globalStats.activePct}%</span>
                    </div>

                    <div className="bg-orange-50 border border-orange-200 rounded p-2">
                      <span className="text-[9px] font-bold uppercase text-orange-700 block">Revisado</span>
                      <span className="text-lg font-black font-mono text-orange-700 block">{globalStats.totalReviewed}</span>
                      <span className="text-[10px] text-orange-600 font-bold">{globalStats.reviewedPct}%</span>
                    </div>

                    <div className="bg-emerald-50 border border-emerald-200 rounded p-2">
                      <span className="text-[9px] font-bold uppercase text-emerald-700 block">Aprobado</span>
                      <span className="text-lg font-black font-mono text-emerald-700 block">{globalStats.totalApproved}</span>
                      <span className="text-[10px] text-emerald-600 font-bold">{globalStats.approvedPct}%</span>
                    </div>

                    <div className="bg-amber-50 border border-amber-200 rounded p-2">
                      <span className="text-[9px] font-bold uppercase text-amber-700 block">Resuelto</span>
                      <span className="text-lg font-black font-mono text-amber-700 block">{globalStats.totalResolved}</span>
                      <span className="text-[10px] text-amber-600 font-bold">{globalStats.resolvedPct}%</span>
                    </div>
                  </div>

                  {/* Progress Distribution Bar */}
                  <div className="mt-1 space-y-1">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      Barra de Composición Proporcional
                    </span>
                    <div className="w-full h-4 bg-slate-200 rounded-full overflow-hidden flex shadow-inner">
                      {globalStats.totalNew > 0 && (
                        <div
                          style={{ width: `${globalStats.newPct}%` }}
                          className="bg-red-500 h-full"
                          title={`Nuevo: ${globalStats.totalNew} (${globalStats.newPct}%)`}
                        />
                      )}
                      {globalStats.totalActive > 0 && (
                        <div
                          style={{ width: `${globalStats.activePct}%` }}
                          className="bg-blue-500 h-full"
                          title={`Activo: ${globalStats.totalActive} (${globalStats.activePct}%)`}
                        />
                      )}
                      {globalStats.totalReviewed > 0 && (
                        <div
                          style={{ width: `${globalStats.reviewedPct}%` }}
                          className="bg-orange-500 h-full"
                          title={`Revisado: ${globalStats.totalReviewed} (${globalStats.reviewedPct}%)`}
                        />
                      )}
                      {globalStats.totalApproved > 0 && (
                        <div
                          style={{ width: `${globalStats.approvedPct}%` }}
                          className="bg-emerald-500 h-full"
                          title={`Aprobado: ${globalStats.totalApproved} (${globalStats.approvedPct}%)`}
                        />
                      )}
                      {globalStats.totalResolved > 0 && (
                        <div
                          style={{ width: `${globalStats.resolvedPct}%` }}
                          className="bg-amber-500 h-full"
                          title={`Resuelto: ${globalStats.totalResolved} (${globalStats.resolvedPct}%)`}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* ============================================================ */}
            {/* SECCIÓN 3: ASIGNACIONES (RESPONSABLES DE CONFLICTO) */}
            {/* ============================================================ */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center gap-2 border-b border-slate-300 pb-1.5">
                <div className="w-5 h-5 rounded bg-purple-600 text-white flex items-center justify-center text-xs font-bold">
                  3
                </div>
                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  3. Distribución por Asignación (ASSIGNED TO / ASIGNACIONES)
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                {/* Assignees Pie Chart */}
                <div className="md:col-span-5 bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-col items-center">
                  <span className="text-[10px] uppercase font-bold text-slate-500 mb-1">
                    Carga de Trabajo por Responsable
                  </span>
                  <div className="w-full h-[180px] relative">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Tooltip />
                        <Pie
                          data={assigneePieData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={36}
                          outerRadius={62}
                          paddingAngle={assigneePieData.length > 1 ? 2 : 0}
                          isAnimationActive={false}
                        >
                          {assigneePieData.map((entry, idx) => (
                            <Cell key={`assignee-cell-${idx}`} fill={entry.color} stroke="#fff" strokeWidth={1.5} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-[9px] text-slate-400 uppercase font-bold">Asignados</span>
                      <span className="text-base font-black font-mono text-slate-800">
                        {globalStats.assigneeStats?.length || 0}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Assignees Table */}
                <div className="md:col-span-7 overflow-x-auto">
                  <table className="w-full text-left text-xs border border-slate-200 rounded overflow-hidden">
                    <thead>
                      <tr className="bg-purple-900 text-white text-[10px] uppercase font-bold">
                        <th className="py-2 px-2.5">Responsable</th>
                        <th className="py-2 px-2 text-center">Total</th>
                        <th className="py-2 px-2 text-center">% Proy.</th>
                        <th className="py-2 px-2 text-center text-emerald-300">Resueltos</th>
                        <th className="py-2 px-2 text-center text-purple-200">% Resol.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono text-[11px]">
                      {(globalStats.assigneeStats || []).map((a, idx) => (
                        <tr key={a.name} className={idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/70'}>
                          <td className="py-1.5 px-2.5 font-sans font-semibold text-slate-900 truncate max-w-[160px]">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: a.name === 'Sin Asignar' ? '#94a3b8' : ASSIGNEE_COLORS[idx % ASSIGNEE_COLORS.length] }}
                              />
                              <span className="truncate">{a.name}</span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold text-slate-900">
                            {a.total}
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold text-purple-600">
                            {a.projectSharePct}%
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold text-emerald-600">
                            {a.resolvedCount + a.approvedCount}
                          </td>
                          <td className="py-1.5 px-2 text-center font-bold text-emerald-600">
                            {a.resolutionPct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>

            {/* ============================================================ */}
            {/* SECCIÓN 4: ESTATUS PARTICULAR POR CADA TEST */}
            {/* ============================================================ */}
            <section className="flex flex-col gap-3">
              <div className="flex items-center gap-2 border-b border-slate-300 pb-1.5">
                <div className="w-5 h-5 rounded bg-emerald-600 text-white flex items-center justify-center text-xs font-bold">
                  4
                </div>
                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                  4. Estatus Particular por Cada Test
                </h2>
              </div>

              {/* Master-Detail Matrix of Tests */}
              <div className="space-y-4">
                {tests.map((test, index) => {
                  const stat = globalStats.testStats.find((s) => s.name === test.name) || {
                    name: test.name,
                    tolerance: test.summary?.tolerance ?? 0.001,
                    units: test.summary?.units ?? 'm',
                    total: test.summary?.total ?? test.results.length,
                    newCount: test.summary?.newCount ?? 0,
                    activeCount: test.summary?.activeCount ?? 0,
                    reviewedCount: test.summary?.reviewedCount ?? 0,
                    approvedCount: test.summary?.approvedCount ?? 0,
                    resolvedCount: test.summary?.resolvedCount ?? 0,
                    projectSharePct: 0,
                    resolutionPct: 0,
                  };

                  const testPie = [
                    { name: 'Nuevo', value: stat.newCount, color: statusColors.new?.hex || '#ef4444' },
                    { name: 'Activo', value: stat.activeCount, color: statusColors.active?.hex || '#3b82f6' },
                    { name: 'Revisado', value: stat.reviewedCount, color: statusColors.reviewed?.hex || '#f97316' },
                    { name: 'Aprobado', value: stat.approvedCount, color: statusColors.approved?.hex || '#10b981' },
                    { name: 'Resuelto', value: stat.resolvedCount, color: statusColors.resolved?.hex || '#eab308' },
                  ].filter((d) => d.value > 0);

                  return (
                    <div
                      key={test.name}
                      className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/50 flex flex-col gap-2.5"
                    >
                      {/* Test Sub-Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-full"
                            style={{ backgroundColor: TEST_PIE_COLORS[index % TEST_PIE_COLORS.length] }}
                          />
                          <h3 className="text-xs sm:text-sm font-bold text-slate-900">{test.name}</h3>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <span className="bg-slate-200/80 px-2 py-0.5 rounded text-slate-700">
                            Tol: <strong>{stat.tolerance} {stat.units}</strong>
                          </span>
                          <span className="bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded text-indigo-700 font-bold">
                            Total: {stat.total}
                          </span>
                        </div>
                      </div>

                      {/* Particular Test Breakdown Matrix */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                        <div className="sm:col-span-8 overflow-x-auto">
                          <table className="w-full text-center text-xs border border-slate-200 rounded bg-white font-mono">
                            <thead>
                              <tr className="bg-slate-100 text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
                                <th className="py-1 px-1.5 text-red-600">Nuevo</th>
                                <th className="py-1 px-1.5 text-blue-600">Activo</th>
                                <th className="py-1 px-1.5 text-orange-600">Revisado</th>
                                <th className="py-1 px-1.5 text-emerald-600">Aprobado</th>
                                <th className="py-1 px-1.5 text-amber-600">Resuelto</th>
                                <th className="py-1 px-1.5 bg-slate-200 text-slate-800">Resolución</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-[11px]">
                              <tr>
                                <td className="py-1.5 px-1.5 font-bold text-red-600 bg-red-50/40">
                                  {stat.newCount}
                                  <span className="block text-[9px] font-normal text-slate-500">
                                    {stat.total > 0 ? ((stat.newCount / stat.total) * 100).toFixed(0) : 0}%
                                  </span>
                                </td>
                                <td className="py-1.5 px-1.5 font-bold text-blue-600 bg-blue-50/40">
                                  {stat.activeCount}
                                  <span className="block text-[9px] font-normal text-slate-500">
                                    {stat.total > 0 ? ((stat.activeCount / stat.total) * 100).toFixed(0) : 0}%
                                  </span>
                                </td>
                                <td className="py-1.5 px-1.5 font-bold text-orange-600 bg-orange-50/40">
                                  {stat.reviewedCount}
                                  <span className="block text-[9px] font-normal text-slate-500">
                                    {stat.total > 0 ? ((stat.reviewedCount / stat.total) * 100).toFixed(0) : 0}%
                                  </span>
                                </td>
                                <td className="py-1.5 px-1.5 font-bold text-emerald-600 bg-emerald-50/40">
                                  {stat.approvedCount}
                                  <span className="block text-[9px] font-normal text-slate-500">
                                    {stat.total > 0 ? ((stat.approvedCount / stat.total) * 100).toFixed(0) : 0}%
                                  </span>
                                </td>
                                <td className="py-1.5 px-1.5 font-bold text-amber-600 bg-amber-50/40">
                                  {stat.resolvedCount}
                                  <span className="block text-[9px] font-normal text-slate-500">
                                    {stat.total > 0 ? ((stat.resolvedCount / stat.total) * 100).toFixed(0) : 0}%
                                  </span>
                                </td>
                                <td className="py-1.5 px-1.5 font-black text-slate-900 bg-slate-100">
                                  {stat.resolutionPct}%
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        {/* Mini Test Bar Distribution */}
                        <div className="sm:col-span-4 flex flex-col gap-1">
                          <span className="text-[9px] uppercase font-bold text-slate-400">
                            Distribución de estados
                          </span>
                          <div className="w-full h-3 bg-slate-200 rounded-full overflow-hidden flex">
                            {stat.newCount > 0 && (
                              <div
                                style={{ width: `${(stat.newCount / stat.total) * 100}%` }}
                                className="bg-red-500 h-full"
                              />
                            )}
                            {stat.activeCount > 0 && (
                              <div
                                style={{ width: `${(stat.activeCount / stat.total) * 100}%` }}
                                className="bg-blue-500 h-full"
                              />
                            )}
                            {stat.reviewedCount > 0 && (
                              <div
                                style={{ width: `${(stat.reviewedCount / stat.total) * 100}%` }}
                                className="bg-orange-500 h-full"
                              />
                            )}
                            {stat.approvedCount > 0 && (
                              <div
                                style={{ width: `${(stat.approvedCount / stat.total) * 100}%` }}
                                className="bg-emerald-500 h-full"
                              />
                            )}
                            {stat.resolvedCount > 0 && (
                              <div
                                style={{ width: `${(stat.resolvedCount / stat.total) * 100}%` }}
                                className="bg-amber-500 h-full"
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* REPORT FOOTER */}
            <div className="border-t border-slate-300 pt-3 flex flex-wrap items-center justify-between text-[10px] text-slate-400 gap-2">
              <span>Generado con Navisworks Clash Detective Dashboard & spatial BIM inspector</span>
              <span>Página 1 de 1 | Documento Oficial de Coordinación</span>
            </div>
          </div>
  );
};
