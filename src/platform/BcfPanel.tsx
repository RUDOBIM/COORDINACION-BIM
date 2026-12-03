import React, { useRef, useState } from 'react';
import { addComment, listComments, listTracking, updateTracking } from './api';
import { exportRoundBcf, matchBcf, parseBcf } from './bcf';
import { useProject } from './ProjectShell';
import type { ClashTest } from '../types';
import type { Round, TrackingStatus } from './types';
import { TRACKING_LABEL } from './types';
import { Download, Loader2, Upload } from 'lucide-react';

const box = 'bg-white rounded-xl border border-slate-200 shadow-sm p-4';

/** Exportar la ronda a BCF 2.1 y traer de vuelta los BCF de otras herramientas (comentarios y estado). */
export function BcfPanel({ round, getTests }: { round: Round; getTests: (id: string) => Promise<ClashTest[]> }) {
  const { project, userName, toast, canEdit } = useProject();
  const [busy, setBusy] = useState('');
  const [images, setImages] = useState(true);
  const [report, setReport] = useState<string[] | null>(null);
  const inp = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    setBusy('Preparando…');
    try {
      const [tests, comments, tracking] = await Promise.all([getTests(round.id), listComments(project.id), listTracking(project.id)]);
      const { blob, topics } = await exportRoundBcf({
        projectName: project.name,
        projectId: project.id,
        round,
        tests,
        comments,
        tracking,
        author: userName,
        images,
        onProgress: (d, t) => d % 25 === 0 && setBusy(`Incidencias ${d}/${t}…`),
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `BCF_${(project.code || project.name).replace(/[^\w.-]+/g, '_')}_R${round.number}.bcfzip`;
      a.click();
      toast.ok(`BCF generado con ${topics} incidencias.`);
    } catch (e) {
      toast.err(e);
    } finally {
      setBusy('');
    }
  };

  const doImport = async (f: File) => {
    setBusy('Leyendo BCF…');
    setReport(null);
    try {
      const topics = await parseBcf(f);
      if (!topics.length) throw new Error('El archivo no contiene incidencias BCF (markup.bcf).');
      const tests = await getTests(round.id);
      const matched = matchBcf(topics, tests);
      const existing = await listComments(project.id);
      const have = new Set(existing.map((c) => `${c.clash_key}|${c.body.trim()}`));
      let comments = 0;
      const statusChanges = new Map<TrackingStatus, string[]>();
      const lines: string[] = [];
      let i = 0;
      for (const m of matched) {
        setBusy(`Aplicando ${++i}/${matched.length}…`);
        if (!m.key) continue;
        for (const c of m.topic.comments) {
          const body = c.body.replace(/^\[R\d+\]\s*/, '').trim();
          if (have.has(`${m.key}|${body}`) || have.has(`${m.key}|${c.body.trim()}`)) continue;
          await addComment(project.id, m.key, body, `${c.author || 'BCF'} (BCF)`, round.number);
          have.add(`${m.key}|${body}`);
          comments++;
        }
        if (m.tracking) statusChanges.set(m.tracking, [...(statusChanges.get(m.tracking) ?? []), m.key]);
      }
      for (const [st, keys] of statusChanges) await updateTracking(project.id, keys, { tracking_status: st });
      const found = matched.filter((m) => m.key).length;
      lines.push(`Incidencias en el BCF: ${topics.length}`);
      lines.push(`Relacionadas con interferencias de R${round.number}: ${found}`);
      lines.push(`Comentarios nuevos agregados: ${comments}`);
      for (const [st, keys] of statusChanges) lines.push(`Seguimiento → ${TRACKING_LABEL[st]}: ${keys.length}`);
      const miss = matched.filter((m) => !m.key);
      if (miss.length) {
        lines.push(`Sin interferencia en esta ronda: ${miss.length}`);
        miss.slice(0, 15).forEach((m) => lines.push(`   · ${m.topic.title || m.topic.guid}`));
      }
      setReport(lines);
      toast.ok(`BCF importado: ${found} incidencias relacionadas, ${comments} comentarios nuevos.`);
    } catch (e) {
      toast.err(e);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className={box}>
        <h3 className="font-bold text-slate-800 mb-1">Exportar BCF · R{round.number}</h3>
        <p className="text-sm text-slate-600 mb-3">
          Genera un archivo <b>.bcfzip (BCF 2.1)</b> con una incidencia por interferencia: título, test, distancia, elementos (Element ID),
          responsable, fecha compromiso, estado de seguimiento, comentarios, cámara apuntando al clash y su captura. Se abre en BIMcollab,
          Solibri, Autodesk Construction Cloud, Revizto, Trimble Connect y Revit (con su complemento BCF).
        </p>
        <label className="flex items-center gap-2 text-sm text-slate-700 mb-3">
          <input type="checkbox" checked={images} onChange={(e) => setImages(e.target.checked)} /> Incluir capturas (archivo más pesado)
        </label>
        <button onClick={doExport} disabled={!!busy} className="rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-4 py-2 flex items-center gap-2">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Descargar BCF
        </button>
        <p className="text-xs text-slate-500 mt-2">También puedes usar el botón azul «Generar BCF» de arriba.</p>
      </div>
      <div className={box}>
        <h3 className="font-bold text-slate-800 mb-1">Importar BCF (regreso de otras herramientas)</h3>
        <p className="text-sm text-slate-600 mb-3">
          Carga el BCF que te regresan (exportado desde esta plataforma y comentado en otra herramienta). Cada incidencia se relaciona con su
          interferencia por GUID; se agregan los <b>comentarios nuevos</b> (sin duplicar) y el <b>estado</b> se pasa al seguimiento
          (Open → Abierta, In Progress → En proceso, Resolved → Resuelta, Closed → Validada).
        </p>
        <input ref={inp} type="file" hidden accept=".bcf,.bcfzip,.zip" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) doImport(f); }} />
        <button
          onClick={() => inp.current?.click()}
          disabled={!!busy || !canEdit}
          title={canEdit ? '' : 'Tu rol es solo de consulta'}
          className="rounded-lg border border-blue-600 text-blue-700 hover:bg-blue-50 disabled:opacity-50 font-semibold px-4 py-2 flex items-center gap-2"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} {busy || 'Elegir archivo BCF…'}
        </button>
        {report && <pre className="mt-3 text-xs bg-slate-50 border rounded-lg p-3 whitespace-pre-wrap text-slate-700">{report.join('\n')}</pre>}
      </div>
    </div>
  );
}
