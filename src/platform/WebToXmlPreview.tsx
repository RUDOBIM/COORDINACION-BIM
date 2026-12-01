import { useRef } from 'react';
import type { ClashTest } from '../types';
import { fmtDate, navStatusLabel } from './webToXml';
import { STATUS_COLORS } from '../App';
import { FileCode2, Upload, CheckCircle2, AlertTriangle } from 'lucide-react';

export interface WebXmlData {
  tests: ClashTest[];
  commentsByKey: Map<string, number>;
  sources: { name: string; text: string }[];
}

/** Vista previa de «Web to XML»: qué base se usará y la tabla con los datos que van al XML. */
export function WebToXmlPreview({ data, keyOf, canEdit, onAttach }: { data: WebXmlData; keyOf: (r: any) => string; canEdit: boolean; onAttach: (f: File[]) => void }) {
  const inp = useRef<HTMLInputElement>(null);
  const rows = data.tests.flatMap((t) => t.results.map((r) => ({ t: t.name, r })));
  return (
    <div className="bg-white rounded-xl border p-4 flex flex-col gap-3 text-sm">
      <div className="flex items-start gap-3">
        <FileCode2 className="w-8 h-8 text-blue-600 shrink-0" />
        <div className="flex-1">
          <div className="font-bold text-slate-800">Web to XML · reporte de Clash Detective (formato Navisworks)</div>
          {data.sources.length ? (
            <div className="text-emerald-700 flex items-center gap-1 mt-1">
              <CheckCircle2 className="w-4 h-4" /> Se usará el XML original de la ronda completo ({data.sources.map((s) => s.name).join(', ')}) y solo se actualizarán los campos editados en la plataforma.
            </div>
          ) : (
            <div className="text-amber-700 flex items-start gap-1 mt-1">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Esta ronda no tiene guardado su XML original (se cargó antes de esta función). El XML se reconstruirá con los datos de la plataforma. Para conservar
                <b> todas</b> las columnas del archivo de Navisworks, adjunta aquí el XML original de esta ronda (solo se usa como base; no cambia los datos).
              </span>
            </div>
          )}
        </div>
        {canEdit && (
          <>
            <input ref={inp} type="file" accept=".xml" multiple hidden onChange={(e) => e.target.files?.length && onAttach(Array.from(e.target.files))} />
            <button onClick={() => inp.current?.click()} className="shrink-0 flex items-center gap-1.5 text-xs font-semibold border rounded-lg px-3 py-2 hover:bg-slate-50">
              <Upload className="w-4 h-4" /> {data.sources.length ? 'Cambiar XML original' : 'Adjuntar XML original'}
            </button>
          </>
        )}
      </div>
      <div className="rounded-lg bg-slate-50 border p-3 text-xs text-slate-600 flex flex-wrap items-center gap-3">
        <span>
          Navisworks no lee por sí solo los estatus y comentarios de un XML. Instala una vez el complemento <b>BIM Loading · Web to XML</b> (Navisworks Manage 2025, 2026 y 2027) y en Navisworks usa
          <b> Complementos de herramientas → Web to XML</b> para cargar este archivo.
        </span>
        <a href={`${import.meta.env.BASE_URL}descargas/BIMLoading_WebToXml_Navisworks.zip`} download className="ml-auto shrink-0 font-semibold text-blue-700 border border-blue-200 bg-white rounded-lg px-3 py-1.5 hover:bg-blue-50">
          Descargar complemento para Navisworks (.zip)
        </a>
      </div>
      <div className="text-xs text-slate-500">{rows.length} interferencias en {data.tests.length} test(s). Datos que se escriben en el XML:</div>
      <div className="overflow-auto max-h-[calc(100vh-460px)] min-h-[260px] border rounded-lg">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 sticky top-0">
            <tr className="text-left text-slate-500">
              <th className="p-2">Test</th><th>Clash</th><th>Status</th><th>Approved By</th><th>Approved Date</th><th>Assigned To</th><th>Comentarios</th><th>Distancia</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 1500).map(({ t, r }) => (
              <tr key={t + r.id} className="border-t">
                <td className="p-2 max-w-[180px] truncate" title={t}>{t}</td>
                <td className="font-semibold">{r.name}</td>
                <td><span className="px-1.5 py-0.5 rounded text-white text-[10px] font-bold" style={{ background: STATUS_COLORS[r.status]?.hex }}>{navStatusLabel(r.status)}</span></td>
                <td>{r.approvedBy || '—'}</td>
                <td>{fmtDate(r.approvedDate) || '—'}</td>
                <td>{r.assignedTo || '—'}</td>
                <td>{(r.comments ?? []).filter((c) => !c.id.startsWith('db-') && c.id !== 'default-1').length + (data.commentsByKey.get(keyOf(r)) ?? 0)}</td>
                <td>{r.distance?.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
