import React, { useMemo, useRef, useState } from 'react';
import { useProject } from './ProjectShell';
import { deleteRound, saveRound } from './api';
import { parseNavisworksXML } from '../utils/xmlParser';
import { applyImagesToTests, buildImageMap, type ImageMap } from '../utils/imageMatcher';
import type { ClashTest } from '../types';
import { Button, Card, Empty, Field, inputCls, Modal, Progress } from './ui';
import { navigate } from './PlatformApp';
import { FileCode2, FolderOpen, Layers, Plus, Search, Trash2, Upload, Cpu } from 'lucide-react';

export function RoundsPanel() {
  const { project, rounds, reloadRounds, canCoordinate, toast } = useProject();
  const [open, setOpen] = useState(false);

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6">
      <Card
        title="Rondas de coordinación"
        icon={<Layers className="w-4 h-4 text-blue-600" />}
        actions={
          canCoordinate && (
            <>
              <Button size="sm" variant="outline" onClick={() => navigate({ page: 'project', id: project.id, tab: 'generar' })}>
                <Cpu className="w-3.5 h-3.5" /> Generar en web
              </Button>
              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> Cargar reporte Navisworks
              </Button>
            </>
          )
        }
      >
        {rounds.length === 0 ? (
          <Empty icon={<Layers className="w-12 h-12" />} title="Sin rondas todavía">
            Cada ronda es una emisión de reportes de interferencias (XML de Navisworks o detección hecha en la web). Con dos o más rondas se
            activan la comparación y las curvas de seguimiento.
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b">
                  <th className="py-2">#</th>
                  <th>Ronda</th>
                  <th>Fecha</th>
                  <th>Origen</th>
                  <th className="text-right">Tests</th>
                  <th className="text-right">Total</th>
                  <th className="text-right text-red-600">Nuevas</th>
                  <th className="text-right text-sky-600">Activas</th>
                  <th className="text-right text-orange-600">Revisadas</th>
                  <th className="text-right text-emerald-600">Aprobadas</th>
                  <th className="text-right text-amber-600">Resueltas</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[...rounds].reverse().map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-slate-50">
                    <td className="py-2 font-mono font-bold text-slate-500">R{r.number}</td>
                    <td>
                      <div className="font-semibold">{r.name}</div>
                      {r.notes && <div className="text-xs text-slate-500 truncate max-w-xs">{r.notes}</div>}
                    </td>
                    <td className="text-xs">{r.issued_at}</td>
                    <td>
                      <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded ${r.source === 'web' ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-600'}`}>
                        {r.source === 'web' ? 'Web' : 'Navisworks'}
                      </span>
                    </td>
                    <td className="text-right tabular-nums">{r.stats.tests}</td>
                    <td className="text-right tabular-nums font-bold">{r.stats.total}</td>
                    <td className="text-right tabular-nums">{r.stats.new}</td>
                    <td className="text-right tabular-nums">{r.stats.active}</td>
                    <td className="text-right tabular-nums">{r.stats.reviewed}</td>
                    <td className="text-right tabular-nums">{r.stats.approved}</td>
                    <td className="text-right tabular-nums">{r.stats.resolved}</td>
                    <td className="text-right whitespace-nowrap">
                      <Button size="sm" variant="outline" onClick={() => navigate({ page: 'project', id: project.id, tab: 'detective', arg: r.id })}>
                        <Search className="w-3.5 h-3.5" /> Abrir
                      </Button>
                      {canCoordinate && (
                        <button
                          className="ml-1 p-1 text-slate-400 hover:text-red-600 align-middle"
                          title="Eliminar ronda"
                          onClick={async () => {
                            if (!confirm(`¿Eliminar la ronda R${r.number} "${r.name}" con sus ${r.stats.total} interferencias? No se puede deshacer.`)) return;
                            try {
                              await deleteRound(r.id);
                              await reloadRounds();
                            } catch (e) {
                              toast.err(e);
                            }
                          }}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && <NewRoundModal onClose={() => setOpen(false)} />}
    </div>
  );
}

export function nextRoundNumber(rounds: { number: number }[]) {
  return rounds.reduce((m, r) => Math.max(m, r.number), 0) + 1;
}

function NewRoundModal({ onClose }: { onClose: () => void }) {
  const { project, rounds, reloadRounds, toast } = useProject();
  const num = nextRoundNumber(rounds);
  const [meta, setMeta] = useState({ number: num, name: `Ronda ${num}`, issuedAt: new Date().toISOString().slice(0, 10), notes: '' });
  const [tests, setTests] = useState<ClashTest[]>([]);
  const [imageMap, setImageMap] = useState<ImageMap>({});
  const [files, setFiles] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const xmlRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  const handle = async (list: FileList | null) => {
    if (!list) return;
    const arr = Array.from(list);
    const xmls = arr.filter((f) => f.name.toLowerCase().endsWith('.xml'));
    const imgs = arr.filter((f) => /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name));
    const map = imgs.length ? { ...imageMap, ...buildImageMap(imgs) } : imageMap;
    setImageMap(map);
    const errs: string[] = [];
    const parsed: ClashTest[] = [];
    for (const f of xmls) {
      const r = parseNavisworksXML(await f.text());
      if (r.error) errs.push(`${f.name}: ${r.error}`);
      else parsed.push(...r.tests);
    }
    setErrors(errs);
    setFiles((p) => [...p, ...xmls.map((f) => f.name)]);
    setTests((prev) => {
      const merged = [...prev.filter((t) => !parsed.some((n) => n.name === t.name)), ...parsed];
      return applyImagesToTests(merged, map);
    });
  };

  const total = useMemo(() => tests.reduce((s, t) => s + t.results.length, 0), [tests]);
  const withImg = useMemo(() => tests.reduce((s, t) => s + t.results.filter((r) => r.hasCustomImage).length, 0), [tests]);

  return (
    <Modal title="Nueva ronda desde Navisworks" onClose={progress ? () => undefined : onClose} wide>
      <div className="grid md:grid-cols-2 gap-5">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2">
            <Field label="Número"><input type="number" min={1} className={inputCls} value={meta.number} onChange={(e) => setMeta({ ...meta, number: +e.target.value })} /></Field>
            <div className="col-span-2"><Field label="Nombre"><input className={inputCls} value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field></div>
          </div>
          <Field label="Fecha de emisión"><input type="date" className={inputCls} value={meta.issuedAt} onChange={(e) => setMeta({ ...meta, issuedAt: e.target.value })} /></Field>
          <Field label="Notas"><textarea rows={3} className={inputCls} value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} placeholder="Modelos usados, versión de cada disciplina…" /></Field>
        </div>
        <div className="flex flex-col gap-3">
          <div className="rounded-lg border-2 border-dashed border-slate-300 p-4 text-center bg-slate-50">
            <Upload className="w-8 h-8 mx-auto text-blue-500" />
            <div className="text-sm font-semibold mt-1">Reporte XML de Clash Detective</div>
            <div className="text-xs text-slate-500">Uno o varios XML. Opcional: la carpeta de imágenes del reporte HTML.</div>
            <div className="flex justify-center gap-2 mt-3">
              <Button size="sm" onClick={() => xmlRef.current?.click()}><FileCode2 className="w-3.5 h-3.5" /> Archivos XML</Button>
              <Button size="sm" variant="outline" onClick={() => dirRef.current?.click()}><FolderOpen className="w-3.5 h-3.5" /> Carpeta (XML + imágenes)</Button>
            </div>
            <input ref={xmlRef} type="file" accept=".xml,image/*" multiple className="hidden" onChange={(e) => handle(e.target.files)} />
            <input ref={dirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => handle(e.target.files)} />
          </div>
          {files.length > 0 && <div className="text-xs text-slate-500">Archivos: {files.join(', ')}</div>}
          {tests.length > 0 && (
            <div className="rounded-lg bg-blue-50 border border-blue-100 p-3 text-sm">
              <div className="font-semibold text-blue-900">{tests.length} test(s) · {total} interferencias · {withImg} con captura</div>
              <ul className="mt-1 text-xs text-blue-800 max-h-28 overflow-auto">
                {tests.map((t) => <li key={t.name}>• {t.name}: {t.results.length}</li>)}
              </ul>
            </div>
          )}
          {errors.map((e) => <div key={e} className="text-xs text-red-600">{e}</div>)}
        </div>
      </div>
      {progress && <div className="mt-4"><Progress pct={progress.pct} label={progress.msg} /></div>}
      <div className="flex justify-end gap-2 mt-5">
        <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
        <Button
          disabled={tests.length === 0}
          loading={!!progress}
          onClick={async () => {
            if (rounds.some((r) => r.number === meta.number)) return toast.err(`Ya existe la ronda R${meta.number}.`);
            try {
              await saveRound({
                projectId: project.id,
                number: meta.number,
                name: meta.name,
                issuedAt: meta.issuedAt,
                notes: meta.notes,
                source: 'navisworks',
                tests,
                imageMap,
                disciplines: project.disciplines,
                onProgress: (msg, pct) => setProgress({ msg, pct }),
              });
              await reloadRounds();
              toast.ok(`Ronda R${meta.number} guardada con ${total} interferencias.`);
              onClose();
            } catch (e) {
              setProgress(null);
              toast.err(e);
            }
          }}
        >
          Guardar ronda
        </Button>
      </div>
    </Modal>
  );
}
