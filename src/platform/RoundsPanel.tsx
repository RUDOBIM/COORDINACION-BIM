import React, { useMemo, useRef, useState } from 'react';
import { useProject } from './ProjectShell';
import { CLOUD_LIMIT, deleteRound, loadRoundTests, MODEL_FILE_RE, replaceRoundReport, saveRound, setRoundModels, uploadRoundModels, VIEWABLE_RE } from './api';
import { guessDiscipline } from './clashKey';
import { ArchiveCard, useArchive } from './ArchiveCard';
import { ensurePermission, roundFolderName, safeName, writeRoundArchive } from './archive';
import type { Round } from './types';
import { parseNavisworksXML } from '../utils/xmlParser';
import { applyImagesToTests, buildImageMap, type ImageMap } from '../utils/imageMatcher';
import type { ClashTest } from '../types';
import { Button, Card, Empty, Field, inputCls, Modal, Progress } from './ui';
import { navigate } from './PlatformApp';
import { FileCode2, FolderOpen, Layers, Plus, Search, Trash2, Upload, Cloud, Box, Image as ImageIcon } from 'lucide-react';
import { resolveClashImage } from '../utils/imageMatcher';
import { supabase } from './supabase';
import { fetchAll } from './api';
import type { RoundModel } from './types';

export function RoundsPanel() {
  const { project, rounds, reloadRounds, canCoordinate, toast } = useProject();
  const [open, setOpen] = useState(false);
  const archive = useArchive();
  const [exporting, setExporting] = useState<{ id: string; msg: string } | null>(null);
  const [attachTo, setAttachTo] = useState<Round | null>(null);
  const [xmlFor, setXmlFor] = useState<Round | null>(null);
  const [modelsFor, setModelsFor] = useState<Round | null>(null);

  const exportRound = async (r: Round) => {
    if (!archive.handle) return;
    if (!(await ensurePermission(archive.handle, true))) return toast.err('No se concedió permiso para escribir en la carpeta.');
    try {
      setExporting({ id: r.id, msg: 'Leyendo ronda…' });
      const tests = await loadRoundTests(r);
      const images: { name: string; blob: Blob }[] = [];
      const flat = tests.flatMap((t) => t.results).filter((c) => c.hasCustomImage && c.imageUrl);
      for (let i = 0; i < flat.length; i++) {
        const c = flat[i];
        try {
          const blob = await (await fetch(c.imageUrl!)).blob();
          images.push({ name: c.imageName || `${c.guid}.jpg`, blob });
        } catch {
          /* imagen no disponible */
        }
        if (i % 10 === 0) setExporting({ id: r.id, msg: `Descargando capturas ${i + 1}/${flat.length}…` });
      }
      const path = await writeRoundArchive(archive.handle, {
        round: r,
        projectName: project.name,
        images,
        tests,
        onProgress: (msg) => setExporting({ id: r.id, msg }),
      });
      toast.ok(`Ronda R${r.number} guardada en ${archive.handle.name}\\${path}`);
    } catch (e) {
      toast.err(e);
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 flex flex-col gap-3">
      {archive.ready && <ArchiveCard archive={archive} />}
      <Card
        title="Rondas de coordinación"
        icon={<Layers className="w-4 h-4 text-blue-600" />}
        actions={
          canCoordinate && (
            <>

              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> Cargar reporte Navisworks
              </Button>
            </>
          )
        }
      >
        {rounds.length === 0 ? (
          <Empty icon={<Layers className="w-12 h-12" />} title="Sin rondas todavía">
            Cada ronda es una emisión de reportes de interferencias (XML de Navisworks) con sus imágenes y modelos. Con dos o más rondas se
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
                      {canCoordinate && (
                        <Button size="sm" variant="outline" className="mr-1" title="Cargar o reemplazar el reporte XML de esta ronda" onClick={() => setXmlFor(r)}>
                          <FileCode2 className="w-3.5 h-3.5 text-blue-600" /> XML
                        </Button>
                      )}
                      {canCoordinate && (
                        <Button size="sm" variant="outline" className="mr-1" title="Cargar modelos (IFC, GLB o FBX) a esta ronda" onClick={() => setModelsFor(r)}>
                          <Box className="w-3.5 h-3.5 text-violet-600" /> Modelos
                          {(r.models?.length ?? 0) > 0 && <span className="ml-0.5 text-[10px] bg-violet-100 text-violet-700 rounded px-1">{r.models!.length}</span>}
                        </Button>
                      )}
                      {canCoordinate && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="mr-1"
                          title="Agregar a esta ronda los modelos e imágenes de una carpeta"
                          onClick={() => setAttachTo(r)}
                        >
                          <FolderOpen className="w-3.5 h-3.5" /> Carpeta
                          {(r.models?.length ?? 0) > 0 && <span className="ml-0.5 text-[10px] bg-violet-100 text-violet-700 rounded px-1">{r.models!.length}</span>}
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => navigate({ page: 'project', id: project.id, tab: 'detective', arg: r.id })}>
                        <Search className="w-3.5 h-3.5" /> Abrir
                      </Button>
                      {archive.handle && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="ml-1"
                          title={exporting?.id === r.id ? exporting.msg : 'Guardar resumen, JSON y capturas en la carpeta de OneDrive'}
                          loading={exporting?.id === r.id}
                          disabled={!!exporting}
                          onClick={() => exportRound(r)}
                        >
                          <Cloud className="w-3.5 h-3.5" />
                        </Button>
                      )}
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
      {open && <NewRoundModal archive={archive} onClose={() => setOpen(false)} />}
      {attachTo && <AttachFolderModal round={attachTo} onClose={() => setAttachTo(null)} />}
      {xmlFor && <RoundXmlModal round={xmlFor} onClose={() => setXmlFor(null)} />}
      {modelsFor && <RoundModelsModal round={modelsFor} onClose={() => setModelsFor(null)} />}
      {exporting && <div className="text-xs text-sky-700">{exporting.msg}</div>}
    </div>
  );
}

export function nextRoundNumber(rounds: { number: number }[]) {
  return rounds.reduce((m, r) => Math.max(m, r.number), 0) + 1;
}

function NewRoundModal({ onClose, archive }: { onClose: () => void; archive: ReturnType<typeof useArchive> }) {
  const { project, rounds, reloadRounds, toast } = useProject();
  const num = nextRoundNumber(rounds);
  const [meta, setMeta] = useState({ number: num, name: `Ronda ${num}`, issuedAt: new Date().toISOString().slice(0, 10), notes: '' });
  const [tests, setTests] = useState<ClashTest[]>([]);
  const [imageMap, setImageMap] = useState<ImageMap>({});
  const [files, setFiles] = useState<string[]>([]);
  const [xmlFiles, setXmlFiles] = useState<File[]>([]);
  const [modelFiles, setModelFiles] = useState<File[]>([]);
  const [toArchive, setToArchive] = useState<boolean>(!!archive.handle);
  const [toCloud, setToCloud] = useState(true);
  const modelRef = useRef<HTMLInputElement>(null);
  const modelDirRef = useRef<HTMLInputElement>(null);
  const addModels = (fl: File[]) => {
    const ok = fl.filter((f) => MODEL_FILE_RE.test(f.name));
    setModelFiles((p) => [...p.filter((x) => !ok.some((n) => n.name === x.name)), ...ok]);
  };
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const xmlRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  const [scan, setScan] = useState<{ busy: boolean; info: string; warn: string }>({ busy: false, info: '', warn: '' });

  const handle = async (list: File[] | null) => {
    if (!list || list.length === 0) {
      setScan({ busy: false, info: '', warn: 'No se recibió ningún archivo. Si el navegador preguntó «¿Subir archivos a este sitio?», elige «Subir».' });
      return;
    }
    const arr = list;
    setScan({ busy: true, info: `Leyendo ${arr.length} archivo(s)…`, warn: '' });
    try {
      const xmls = arr.filter((f) => f.name.toLowerCase().endsWith('.xml'));
      const imgs = arr.filter((f) => /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name));
      const htmls = arr.filter((f) => /\.html?$/i.test(f.name));
      const map = imgs.length ? { ...imageMap, ...buildImageMap(imgs) } : imageMap;
      setImageMap(map);
      const errs: string[] = [];
      const parsed: ClashTest[] = [];
      for (const f of xmls) {
        try {
          const r = parseNavisworksXML(await f.text());
          if (r.error) errs.push(`${f.name}: ${r.error}`);
          else if (!r.tests.length) errs.push(`${f.name}: el XML no contiene tests de Clash Detective.`);
          else parsed.push(...r.tests);
        } catch (e: any) {
          errs.push(`${f.name}: ${e?.message ?? e}`);
        }
      }
      setErrors(errs);
      setFiles((p) => [...p, ...xmls.map((f) => f.name)]);
      setXmlFiles((p) => [...p.filter((x) => !xmls.some((n) => n.name === x.name)), ...xmls]);
      setTests((prev) => {
        const merged = [...prev.filter((t) => !parsed.some((n) => n.name === t.name)), ...parsed];
        return applyImagesToTests(merged, map);
      });
      const info = `Se leyeron ${arr.length} archivo(s): ${xmls.length} XML, ${imgs.length} imagen(es)${htmls.length ? `, ${htmls.length} HTML` : ''}.`;
      let warn = '';
      if (!xmls.length && !tests.length)
        warn = htmls.length
          ? 'La carpeta contiene un reporte HTML pero ningún XML. En Navisworks exporta el reporte con Formato de reporte = «XML» (Clash Detective → pestaña Reporte) y vuelve a seleccionar la carpeta.'
          : 'No se encontró ningún archivo .xml. Exporta el reporte de Clash Detective con Formato = «XML».';
      setScan({ busy: false, info, warn });
    } catch (e: any) {
      setScan({ busy: false, info: '', warn: `Error al leer los archivos: ${e?.message ?? e}` });
    }
  };

  const total = useMemo(() => tests.reduce((s, t) => s + t.results.length, 0), [tests]);
  const withImg = useMemo(() => tests.reduce((s, t) => s + t.results.filter((r) => r.hasCustomImage).length, 0), [tests]);

  return (
    <Modal title="Nueva ronda desde Navisworks" onClose={progress ? () => undefined : onClose} wide>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
          <Field label="Número"><input type="number" min={1} className={inputCls} value={meta.number} onChange={(e) => setMeta({ ...meta, number: +e.target.value })} /></Field>
          <div className="md:col-span-3"><Field label="Nombre"><input className={inputCls} value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field></div>
          <div className="col-span-2"><Field label="Fecha de emisión"><input type="date" className={inputCls} value={meta.issuedAt} onChange={(e) => setMeta({ ...meta, issuedAt: e.target.value })} /></Field></div>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {/* 1 · XML */}
          <div className="flex flex-col gap-2">
            <div className={`rounded-lg border-2 border-dashed p-4 text-center ${tests.length ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-300 bg-slate-50'}`}>
              <FileCode2 className="w-8 h-8 mx-auto text-blue-500" />
              <div className="text-sm font-bold mt-1">1 · Carpeta del reporte XML</div>
              <div className="text-xs text-slate-500">XML de Clash Detective y, si la tienes, la carpeta de imágenes del reporte.</div>
              <div className="flex justify-center gap-2 mt-3">
                <Button size="sm" onClick={() => dirRef.current?.click()}><FolderOpen className="w-3.5 h-3.5" /> Elegir carpeta</Button>
                <Button size="sm" variant="outline" onClick={() => xmlRef.current?.click()}><FileCode2 className="w-3.5 h-3.5" /> Archivos</Button>
              </div>
              <input ref={xmlRef} type="file" accept=".xml,image/*" multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; handle(fl); }} />
              <input ref={dirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; handle(fl); }} />
            </div>
            {scan.busy && <Progress pct={40} label={scan.info} />}
            {!scan.busy && scan.info && <div className="text-xs text-slate-600">{scan.info}</div>}
            {scan.warn && <div className="text-xs rounded-md bg-amber-50 border border-amber-200 text-amber-800 p-2">{scan.warn}</div>}
            {tests.length > 0 && (
              <div className="rounded-lg bg-blue-50 border border-blue-100 p-3 text-sm">
                <div className="font-semibold text-blue-900">{tests.length} test(s) · {total} interferencias · {withImg} con captura</div>
                <ul className="mt-1 text-xs text-blue-800 max-h-24 overflow-auto">
                  {tests.map((t) => <li key={t.name}>• {t.name}: {t.results.length}</li>)}
                </ul>
              </div>
            )}
            {errors.map((e) => <div key={e} className="text-xs text-red-600">{e}</div>)}
          </div>

          {/* 2 · MODELOS */}
          <div className="flex flex-col gap-2">
            <div className={`rounded-lg border-2 border-dashed p-4 text-center ${modelFiles.length ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-300 bg-slate-50'}`}>
              <Box className="w-8 h-8 mx-auto text-violet-500" />
              <div className="text-sm font-bold mt-1">2 · Carpeta de los modelos</div>
              <div className="text-xs text-slate-500">IFC, GLB o FBX se podrán ver en el Clash Detective. NWC, NWD y RVT solo se archivan.</div>
              <div className="flex justify-center gap-2 mt-3">
                <Button size="sm" onClick={() => modelDirRef.current?.click()}><FolderOpen className="w-3.5 h-3.5" /> Elegir carpeta</Button>
                <Button size="sm" variant="outline" onClick={() => modelRef.current?.click()}><Box className="w-3.5 h-3.5" /> Archivos</Button>
              </div>
              <input ref={modelRef} type="file" multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; addModels(fl); }} />
              <input ref={modelDirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; addModels(fl); }} />
            </div>
            {modelFiles.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-white p-2 text-xs max-h-40 overflow-auto">
                {modelFiles.map((f) => (
                  <div key={f.name} className="flex items-center gap-2 py-0.5">
                    <span className={`px-1 rounded text-[10px] font-bold uppercase ${VIEWABLE_RE.test(f.name) ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{f.name.split('.').pop()}</span>
                    <span className="flex-1 truncate" title={f.name}>{f.name}</span>
                    <span className="text-slate-400 whitespace-nowrap">{(f.size / 1e6).toFixed(1)} MB</span>
                    <button className="text-slate-400 hover:text-red-600" onClick={() => setModelFiles((p) => p.filter((x) => x !== f))}>×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-3 text-xs">
          <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-2.5">
            <input type="checkbox" className="mt-0.5" checked={toCloud} onChange={(e) => setToCloud(e.target.checked)} />
            <span>
              <b>Subir a la nube los modelos de hasta 50 MB</b> (IFC/GLB/FBX), para verlos desde cualquier equipo.
              {modelFiles.some((f) => VIEWABLE_RE.test(f.name) && f.size > CLOUD_LIMIT) && (
                <span className="block text-amber-700 mt-0.5">Los de más de 50 MB se abrirán desde la carpeta de OneDrive.</span>
              )}
            </span>
          </label>
          {archive.handle ? (
            <label className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-2.5 text-sky-900">
              <input type="checkbox" className="mt-0.5" checked={toArchive} onChange={(e) => setToArchive(e.target.checked)} />
              <span><b>Guardar copia en OneDrive</b> ({archive.handle.name}\RONDAS): XML, imágenes, modelos y resumen.</span>
            </label>
          ) : (
            <div className="rounded-lg border border-dashed border-slate-300 p-2.5 text-slate-500">
              Vincula la carpeta de OneDrive del proyecto (arriba, en Rondas) para archivar la ronda completa y abrir modelos grandes.
            </div>
          )}
        </div>
        <Field label="Notas"><textarea rows={2} className={inputCls} value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} placeholder="Versión de cada disciplina, observaciones…" /></Field>
      </div>
      {progress && <div className="mt-4"><Progress pct={progress.pct} label={progress.msg} /></div>}
      <div className="flex justify-end gap-2 mt-5">
        <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
        <Button
          disabled={tests.length === 0}
          loading={!!progress}
          onClick={async () => {
            if (rounds.some((r) => r.number === meta.number)) return toast.err(`Ya existe la ronda R${meta.number}.`);
            const archiveOk = toArchive && archive.handle ? await ensurePermission(archive.handle, true) : false;
            if (toArchive && archive.handle && !archiveOk) toast.err('Sin permiso para la carpeta de OneDrive; la ronda se guardará solo en la nube.');
            try {
              const saved = await saveRound({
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
              let where = '';
              if (archiveOk) {
                try {
                  const urlToFile = new Map(Object.values(imageMap).filter((e) => e.file).map((e) => [e.url, e.file!]));
                  const used = new Set<string>();
                  tests.forEach((t) => t.results.forEach((r) => r.hasCustomImage && r.imageUrl && urlToFile.has(r.imageUrl) && used.add(r.imageUrl)));
                  where = await writeRoundArchive(archive.handle, {
                    round: saved,
                    projectName: project.name,
                    xml: xmlFiles,
                    images: [...used].map((u) => ({ name: urlToFile.get(u)!.name, blob: urlToFile.get(u)! })),
                    models: modelFiles.map((f) => ({ name: f.name, blob: f })),
                    tests,
                    onProgress: (msg, pct) => setProgress({ msg, pct }),
                  });
                } catch (e: any) {
                  toast.err(`La ronda se guardó en la nube, pero falló la copia en OneDrive: ${e.message}`);
                }
              }
              if (modelFiles.length) {
                try {
                  const folder = roundFolderName(saved);
                  const list = await uploadRoundModels(
                    project.id,
                    saved.id,
                    modelFiles.map((f) => ({
                      name: f.name,
                      blob: f,
                      discipline: guessDiscipline({ path: [f.name], properties: [], id: '' } as any, project.disciplines),
                      archive_path: where ? `RONDAS/${folder}/MODELOS/${safeName(f.name)}` : null,
                    })),
                    toCloud,
                    (msg, pct) => setProgress({ msg, pct })
                  );
                  await setRoundModels(saved.id, list);
                } catch (e: any) {
                  toast.err(`La ronda se guardó, pero falló el registro de modelos: ${e.message}`);
                }
              }
              await reloadRounds();
              toast.ok(`Ronda R${meta.number} guardada con ${total} interferencias.` + (where ? ` Copia en ${archive.handle.name}\\${where}` : ''));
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


/** Agrega a una ronda existente los modelos e imágenes de una carpeta (sin volver a cargar el XML). */
function AttachFolderModal({ round, onClose }: { round: Round; onClose: () => void }) {
  const { project, reloadRounds, toast } = useProject();
  const dirRef = useRef<HTMLInputElement>(null);
  const [models, setModels] = useState<File[]>([]);
  const [images, setImages] = useState<File[]>([]);
  const [matches, setMatches] = useState<{ rowId: string; data: any; file: File }[] | null>(null);
  const [toCloud, setToCloud] = useState(true);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const [scanning, setScanning] = useState(false);

  const scan = async (fl: File[]) => {
    setScanning(true);
    try {
      const mods = fl.filter((f) => MODEL_FILE_RE.test(f.name));
      const imgs = fl.filter((f) => /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name));
      setModels(mods);
      setImages(imgs);
      // empatar imágenes con interferencias que aún no tienen captura
      const rows = await fetchAll<any>((a, b) => supabase.from('clashes').select('id,data,seq,test_name').eq('round_id', round.id).range(a, b));
      const map = buildImageMap(imgs);
      const fileByUrl = new Map(Object.values(map).map((e) => [e.url, e.file!]));
      const m: { rowId: string; data: any; file: File }[] = [];
      rows.forEach((r) => {
        if (r.data?.imagePath) return;
        const res = resolveClashImage({ ...r.data, imageUrl: undefined }, r.seq ?? 0, map);
        if (res.hasCustomImage && res.imageUrl && fileByUrl.get(res.imageUrl)) m.push({ rowId: r.id, data: r.data, file: fileByUrl.get(res.imageUrl)! });
      });
      setMatches(m);
    } catch (e) {
      toast.err(e);
    } finally {
      setScanning(false);
    }
  };

  const apply = async () => {
    try {
      // 1. modelos
      if (models.length) {
        const list = await uploadRoundModels(
          project.id,
          round.id,
          models.map((f) => ({ name: f.name, blob: f, discipline: guessDiscipline({ path: [f.name], properties: [], id: '' } as any, project.disciplines) })),
          toCloud,
          (msg, pct) => setProgress({ msg, pct: pct * 0.5 })
        );
        const prev: RoundModel[] = round.models ?? [];
        const merged = [...prev.filter((p) => !list.some((n) => n.name === p.name)), ...list];
        await setRoundModels(round.id, merged);
      }
      // 2. capturas
      const ms = matches ?? [];
      for (let i = 0; i < ms.length; i++) {
        const { rowId, data, file } = ms[i];
        const path = `${project.id}/${round.id}/att_${i}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error } = await supabase.storage.from('clash-images').upload(path, file, { upsert: true, contentType: file.type || 'image/jpeg' });
        if (!error) await supabase.from('clashes').update({ data: { ...data, imagePath: path, imageName: file.name } }).eq('id', rowId);
        if (i % 5 === 0) setProgress({ msg: `Subiendo capturas ${i + 1}/${ms.length}…`, pct: 50 + (i / ms.length) * 50 });
      }
      await reloadRounds();
      toast.ok(`R${round.number}: ${models.length} modelo(s) y ${ms.length} captura(s) agregadas.`);
      onClose();
    } catch (e) {
      setProgress(null);
      toast.err(e);
    }
  };

  const viewable = models.filter((f) => VIEWABLE_RE.test(f.name));
  return (
    <Modal title={`Agregar carpeta a R${round.number} · ${round.name}`} onClose={progress ? () => undefined : onClose}>
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-slate-600">
          Elige la carpeta con los <b>modelos</b> (IFC, GLB, FBX; también NWC/NWD/RVT para archivo) y, si las tienes, las <b>imágenes</b> del reporte de Navisworks.
          Las imágenes se asignan solas a las interferencias que aún no tienen captura.
        </p>
        <Button onClick={() => dirRef.current?.click()} loading={scanning}>
          <FolderOpen className="w-4 h-4" /> Seleccionar carpeta
        </Button>
        <input ref={dirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; scan(fl); }} />
        {matches && (
          <div className="rounded-lg border bg-slate-50 p-3 flex flex-col gap-1.5 text-xs">
            <div className="flex items-center gap-2"><Box className="w-4 h-4 text-violet-600" /> <b>{models.length}</b> modelo(s) · {viewable.length} visibles en el Clash Detective</div>
            {models.length > 0 && <div className="pl-6 text-slate-500 max-h-24 overflow-auto">{models.map((f) => <div key={f.name}>{f.name} · {(f.size / 1e6).toFixed(1)} MB</div>)}</div>}
            <div className="flex items-center gap-2"><ImageIcon className="w-4 h-4 text-blue-600" /> <b>{matches.length}</b> captura(s) coinciden con interferencias sin imagen ({images.length} imágenes en la carpeta)</div>
            {models.length > 0 && (
              <label className="flex items-center gap-2 mt-1"><input type="checkbox" checked={toCloud} onChange={(e) => setToCloud(e.target.checked)} /> Subir a la nube los modelos de hasta 50 MB</label>
            )}
          </div>
        )}
        {progress && <Progress pct={progress.pct} label={progress.msg} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
          <Button onClick={apply} loading={!!progress} disabled={!matches || (!models.length && !matches.length)}>Agregar a la ronda</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Botón XML: cargar / reemplazar el reporte de una ronda ----------------
function RoundXmlModal({ round, onClose }: { round: Round; onClose: () => void }) {
  const { project, reloadRounds, toast } = useProject();
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);
  const [tests, setTests] = useState<ClashTest[]>([]);
  const [imageMap, setImageMap] = useState<ImageMap>({});
  const [info, setInfo] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);

  const read = async (fl: File[]) => {
    const xmls = fl.filter((f) => f.name.toLowerCase().endsWith('.xml'));
    const imgs = fl.filter((f) => /\.(jpe?g|png|webp|bmp|gif)$/i.test(f.name));
    const map = imgs.length ? buildImageMap(imgs) : {};
    const errs: string[] = [];
    const parsed: ClashTest[] = [];
    for (const f of xmls) {
      try {
        const r = parseNavisworksXML(await f.text());
        if (r.error) errs.push(`${f.name}: ${r.error}`);
        else if (!r.tests.length) errs.push(`${f.name}: el XML no contiene tests de Clash Detective.`);
        else parsed.push(...r.tests);
      } catch (e: any) {
        errs.push(`${f.name}: ${e?.message ?? e}`);
      }
    }
    if (!xmls.length) errs.push('No se encontró ningún archivo .xml. Exporta el reporte de Clash Detective con Formato = «XML».');
    setErrors(errs);
    setImageMap(map);
    setTests(applyImagesToTests(parsed, map));
    setInfo(`${xmls.length} XML · ${imgs.length} imagen(es)`);
  };

  const total = tests.reduce((s2, t) => s2 + t.results.length, 0);
  const withImg = tests.reduce((s2, t) => s2 + t.results.filter((r) => r.hasCustomImage).length, 0);

  const apply = async () => {
    try {
      await replaceRoundReport({ round, tests, imageMap, disciplines: project.disciplines, onProgress: (msg, pct) => setProgress({ msg, pct }) });
      await reloadRounds();
      toast.ok(`R${round.number}: reporte XML actualizado (${total} interferencias).`);
      onClose();
    } catch (e) {
      setProgress(null);
      toast.err(e);
    }
  };

  return (
    <Modal title={`Cargar XML · R${round.number} · ${round.name}`} onClose={progress ? () => undefined : onClose}>
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-slate-600">
          Elige el reporte <b>XML</b> de Clash Detective de esta ronda. Puedes elegir solo el archivo, o la <b>carpeta</b> del reporte para incluir también sus imágenes.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => fileRef.current?.click()}><FileCode2 className="w-4 h-4" /> Archivo XML</Button>
          <Button variant="outline" onClick={() => dirRef.current?.click()}><FolderOpen className="w-4 h-4" /> Carpeta (XML + imágenes)</Button>
        </div>
        <input ref={fileRef} type="file" accept=".xml" multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; read(fl); }} />
        <input ref={dirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; read(fl); }} />
        {info && (
          <div className="rounded-lg border bg-slate-50 p-3 text-xs flex flex-col gap-1">
            <div>Archivos leídos: {info}</div>
            {tests.length > 0 && <div><b>{tests.length}</b> test(s) · <b>{total}</b> interferencias · <b>{withImg}</b> con captura</div>}
            {errors.map((e) => <div key={e} className="text-red-600">{e}</div>)}
          </div>
        )}
        {tests.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
            Se reemplazará el reporte actual de R{round.number} ({round.stats.total} interferencias) por este XML. Los comentarios, asignaciones y el seguimiento se conservan;
            las capturas anteriores se mantienen en las interferencias que no traigan imagen nueva.
          </div>
        )}
        {progress && <Progress pct={progress.pct} label={progress.msg} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
          <Button onClick={apply} loading={!!progress} disabled={!tests.length}>Reemplazar reporte</Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Botón Modelos: elegir formato y cargar modelos a una ronda ----------------
const MODEL_FORMATS = [
  { id: 'ifc', label: 'IFC', accept: '.ifc', desc: 'Modelo BIM abierto (Revit → Exportar IFC). Conserva GUID y propiedades.' },
  { id: 'glb', label: 'GLB / GLTF', accept: '.glb,.gltf', desc: 'Modelo ligero para web. Rápido de abrir en el visor.' },
  { id: 'fbx', label: 'FBX', accept: '.fbx', desc: 'Exportado desde Navisworks o Revit. Conserva la jerarquía de elementos.' },
] as const;

function RoundModelsModal({ round, onClose }: { round: Round; onClose: () => void }) {
  const { project, reloadRounds, toast } = useProject();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fmt, setFmt] = useState<(typeof MODEL_FORMATS)[number]['id'] | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const current = MODEL_FORMATS.find((f) => f.id === fmt);
  const exts = current ? current.accept.split(',') : [];

  const pick = (fl: File[]) => {
    const ok = fl.filter((f) => exts.some((x) => f.name.toLowerCase().endsWith(x)));
    if (ok.length < fl.length) toast.err(`Se ignoraron ${fl.length - ok.length} archivo(s) que no son ${current?.label}.`);
    setFiles((p) => [...p.filter((x) => !ok.some((n) => n.name === x.name)), ...ok]);
  };

  const big = files.filter((f) => f.size > CLOUD_LIMIT);

  const apply = async () => {
    try {
      const list = await uploadRoundModels(
        project.id,
        round.id,
        files.map((f) => ({ name: f.name, blob: f, discipline: guessDiscipline({ path: [f.name], properties: [], id: '' } as any, project.disciplines) })),
        true,
        (msg, pct) => setProgress({ msg, pct })
      );
      const prev: RoundModel[] = round.models ?? [];
      await setRoundModels(round.id, [...prev.filter((p) => !list.some((n) => n.name === p.name)), ...list]);
      await reloadRounds();
      toast.ok(`R${round.number}: ${list.length} modelo(s) ${current?.label} agregado(s).`);
      onClose();
    } catch (e) {
      setProgress(null);
      toast.err(e);
    }
  };

  return (
    <Modal title={`Cargar modelos · R${round.number} · ${round.name}`} onClose={progress ? () => undefined : onClose}>
      <div className="flex flex-col gap-3 text-sm">
        <div className="text-xs font-bold text-slate-600 uppercase tracking-wide">1 · Elige el formato</div>
        <div className="grid grid-cols-3 gap-2">
          {MODEL_FORMATS.map((f) => (
            <button
              key={f.id}
              onClick={() => { setFmt(f.id); setFiles([]); }}
              className={`rounded-lg border-2 p-3 text-left transition ${fmt === f.id ? 'border-violet-600 bg-violet-50' : 'border-slate-200 hover:border-violet-300'}`}
            >
              <div className="flex items-center gap-1.5 font-bold text-slate-800"><Box className="w-4 h-4 text-violet-600" /> {f.label}</div>
              <div className="text-[11px] text-slate-500 mt-1 leading-snug">{f.desc}</div>
            </button>
          ))}
        </div>

        {current && (
          <>
            <div className="text-xs font-bold text-slate-600 uppercase tracking-wide mt-1">2 · Selecciona los archivos {current.label}</div>
            <Button variant="outline" onClick={() => inputRef.current?.click()}><Upload className="w-4 h-4" /> Seleccionar archivos {current.label}</Button>
            <input ref={inputRef} type="file" accept={current.accept} multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; pick(fl); }} />
            {files.length > 0 && (
              <div className="rounded-lg border bg-slate-50 p-3 text-xs flex flex-col gap-1 max-h-40 overflow-auto">
                {files.map((f) => (
                  <div key={f.name} className="flex justify-between gap-2">
                    <span className="truncate">{f.name}</span>
                    <span className={f.size > CLOUD_LIMIT ? 'text-amber-700 font-semibold' : 'text-slate-500'}>{(f.size / 1e6).toFixed(1)} MB</span>
                  </div>
                ))}
              </div>
            )}
            {big.length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
                {big.length} archivo(s) pasan de 50 MB: se registran en la ronda pero no se suben a la nube. Para verlos en el visor, reduce su tamaño (por ejemplo, exporta GLB con compresión Draco).
              </div>
            )}
          </>
        )}

        {(round.models?.length ?? 0) > 0 && (
          <div className="text-xs text-slate-500">
            Modelos actuales de la ronda: {round.models!.map((m) => `${m.name} (${m.format.toUpperCase()})`).join(' · ')}
          </div>
        )}
        {progress && <Progress pct={progress.pct} label={progress.msg} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
          <Button onClick={apply} loading={!!progress} disabled={!files.length}>Agregar a la ronda</Button>
        </div>
      </div>
    </Modal>
  );
}
