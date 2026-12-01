import React, { useEffect, useState } from 'react';
import { useProject } from './ProjectShell';
import { loadRoundTests } from './api';
import { roundCsv } from './archive';
import type { ClashTest } from '../types';
import { Button, Card, Empty, inputCls } from './ui';
import { navigate } from './PlatformApp';
import { PdfReportModal } from '../components/PdfReportModal';
import { ClashListPdfModal } from '../components/ClashListPdfModal';
import { generateNavisworksWordReport } from '../utils/generateWordReport';
import { STATUS_COLORS } from '../App';
import { exportClashesCsv } from '../utils/exportClashesCsv';
import { ClipboardList, Download, FileSpreadsheet, FileText, FileType2, GitCompare, ListChecks, Loader2 } from 'lucide-react';

const PDF_STATUS: Record<string, { hex: string; bg: string; text: string; label: string }> = Object.fromEntries(
  Object.entries(STATUS_COLORS).map(([k, v]) => [k, { hex: v.hex, bg: v.bg, text: v.text, label: k.charAt(0).toUpperCase() + k.slice(1) }])
);

export function ReportsPanel() {
  const { project, rounds, userName, toast } = useProject();
  const [roundId, setRoundId] = useState(rounds[rounds.length - 1]?.id ?? '');
  const [tests, setTests] = useState<ClashTest[] | null>(null);
  const [testName, setTestName] = useState('');
  const [open, setOpen] = useState<'' | 'pdf' | 'lista'>('');
  const round = rounds.find((r) => r.id === roundId);

  useEffect(() => {
    if (!round) return;
    setTests(null);
    loadRoundTests(round)
      .then((t) => {
        setTests(t);
        setTestName(t[0]?.name ?? '');
      })
      .catch(toast.err);
  }, [roundId]);

  if (!rounds.length)
    return (
      <div className="max-w-3xl mx-auto p-6">
        <div className="bg-white rounded-xl border">
          <Empty icon={<FileText className="w-12 h-12" />} title="Sin rondas para reportar">Carga una ronda en «Rondas» para generar reportes.</Empty>
        </div>
      </div>
    );

  const current = tests?.find((t) => t.name === testName) ?? tests?.[0] ?? null;
  const fileBase = `${project.code || project.name}_R${round?.number ?? ''}`.replace(/[^\w.-]+/g, '_');

  const downloadCsv = () => {
    if (!tests) return;
    const blob = new Blob([roundCsv(tests)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Interferencias_${fileBase}.csv`;
    a.click();
  };

  const tile = (icon: React.ReactNode, title: string, desc: string, action: React.ReactNode) => (
    <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col gap-2 shadow-sm">
      <div className="flex items-center gap-2 font-bold text-slate-800">{icon} {title}</div>
      <p className="text-xs text-slate-500 flex-1">{desc}</p>
      {action}
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 flex flex-col gap-4">
      <Card title="Reportes de la ronda" icon={<FileText className="w-4 h-4 text-blue-600" />}>
        <div className="flex flex-wrap gap-3 items-end">
          <label className="text-xs font-semibold text-slate-600">
            Ronda
            <select className={inputCls + ' mt-1'} value={roundId} onChange={(e) => setRoundId(e.target.value)}>
              {[...rounds].reverse().map((r) => (
                <option key={r.id} value={r.id}>R{r.number} · {r.name} ({r.stats.total})</option>
              ))}
            </select>
          </label>
          {tests && tests.length > 1 && (
            <label className="text-xs font-semibold text-slate-600">
              Test (lista PDF y CSV)
              <select className={inputCls + ' mt-1'} value={testName} onChange={(e) => setTestName(e.target.value)}>
                {tests.map((t) => <option key={t.name}>{t.name}</option>)}
              </select>
            </label>
          )}
          {!tests && <span className="text-sm text-slate-500 flex items-center gap-2 pb-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando ronda…</span>}
        </div>
      </Card>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {tile(
          <FileText className="w-5 h-5 text-red-600" />,
          'Reporte ejecutivo PDF',
          'Portada, gráficas por test y estatus, tablas de resumen y detalle de interferencias.',
          <Button disabled={!tests} onClick={() => setOpen('pdf')}><FileText className="w-4 h-4" /> Generar PDF</Button>
        )}
        {tile(
          <ListChecks className="w-5 h-5 text-red-600" />,
          'Lista de interferencias PDF',
          'Lista con capturas, estatus, responsables y comentarios, filtrable por estatus o asignado.',
          <Button disabled={!current} onClick={() => setOpen('lista')}><ListChecks className="w-4 h-4" /> Lista PDF</Button>
        )}
        {tile(
          <FileSpreadsheet className="w-5 h-5 text-emerald-600" />,
          'Export CSV',
          'Exportación original del Clash Detective (test seleccionado). También el CSV extendido con disciplinas y coordenadas de toda la ronda.',
          <div className="flex flex-wrap gap-2">
            <Button disabled={!current} onClick={() => current && exportClashesCsv(current.results, `${current.name}_Clashes_Export.csv`)}><Download className="w-4 h-4" /> Export CSV</Button>
            <Button disabled={!tests} variant="outline" onClick={downloadCsv}><Download className="w-4 h-4" /> CSV extendido</Button>
          </div>
        )}
        {tile(
          <FileType2 className="w-5 h-5 text-blue-700" />,
          'Reporte Word',
          'Documento editable (.doc) con el resumen ejecutivo de la ronda.',
          <Button
            disabled={!tests}
            variant="outline"
            onClick={() =>
              tests &&
              generateNavisworksWordReport({
                projectName: project.name,
                coordinatorName: userName,
                companyName: 'BIM Loading',
                reportDate: new Date().toLocaleDateString('es-MX'),
                tests,
                statusColors: PDF_STATUS,
              })
            }
          >
            <Download className="w-4 h-4" /> Reporte Word
          </Button>
        )}
        {tile(
          <GitCompare className="w-5 h-5 text-indigo-600" />,
          'Comparación entre rondas',
          'Nuevas, resueltas y persistentes entre dos rondas, con su PDF.',
          <Button variant="outline" onClick={() => navigate({ page: 'project', id: project.id, tab: 'comparar' })}><GitCompare className="w-4 h-4" /> Ir a Comparar versiones</Button>
        )}
        {tile(
          <ClipboardList className="w-5 h-5 text-amber-600" />,
          'Asignaciones y seguimiento',
          'Responsables, fechas compromiso y estados; exportable a CSV desde Asignaciones.',
          <Button variant="outline" onClick={() => navigate({ page: 'project', id: project.id, tab: 'asignaciones' })}><ClipboardList className="w-4 h-4" /> Ir a Asignaciones</Button>
        )}
      </div>

      {tests && (
        <PdfReportModal isOpen={open === 'pdf'} onClose={() => setOpen('')} tests={tests} currentTest={current} statusColors={PDF_STATUS} />
      )}
      {current && (
        <ClashListPdfModal
          isOpen={open === 'lista'}
          onClose={() => setOpen('')}
          clashes={current.results}
          testName={current.name}
          projectName={project.name}
          statusColors={STATUS_COLORS}
        />
      )}
    </div>
  );
}
