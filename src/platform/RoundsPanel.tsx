import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useProject } from './ProjectShell';
import { CLOUD_LIMIT, deleteRound, recoverRoundGroups, loadRoundTests, MODEL_FILE_RE, replaceRoundReport, saveRound, saveRoundXmlSources, setRoundModels, uploadRoundModels, VIEWABLE_RE } from './api';
import { guessDiscipline } from './clashKey';
import { ArchiveCard, useArchive } from './ArchiveCard';
import { ensurePermission, roundFolderName, safeName, writeRoundArchive } from './archive';
import type { Round } from './types';
import { parseNavisworksXML } from '../utils/xmlParser';
import { applyImagesToTests, buildImageMap, type ImageMap } from '../utils/imageMatcher';
import type { ClashTest } from '../types';
import { Button, Card, Empty, Field, inputCls, Modal, Progress } from './ui';
import { navigate } from './PlatformApp';
import { ChevronDown, ChevronRight, Loader2, Pencil, FileCode2, FolderOpen, FolderTree, Layers, Plus, Search, Trash2, Upload, Cloud, Box, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { resolveClashImage } from '../utils/imageMatcher';
import { supabase } from './supabase';
import { fetchAll } from './api';
import type { RoundModel } from './types';

export function RoundsPanel() {
  const { project, rounds, reloadRounds, canCoordinate, toast } = useProject();
  const [groupsBusy, setGroupsBusy] = useState('');
  const [open, setOpen] = useState(false);
  const archive = useArchive();
  const [exporting, setExporting] = useState<{ id: string; msg: string } | null>(null);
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

  const [viewBy, setViewBy] = useState<'ronda' | 'test'>(() => { try { return (localStorage.getItem('roundsViewBy') as 'ronda' | 'test') || 'ronda'; } catch { return 'ronda'; } });
  const changeView = (v: 'ronda' | 'test') => { setViewBy(v); try { localStorage.setItem('roundsViewBy', v); } catch { /* */ } };
  const [testRows, setTestRows] = useState<{ round_id: string; name: string; summary: any; sort_order: number }[] | null>(null);
  const [closedTests, setClosedTests] = useState<Set<string>>(new Set());
  const roundsKey = rounds.map((r) => r.id + ':' + r.stats.total).join(',');
  useEffect(() => {
    if (viewBy !== 'test' || !rounds.length) return;
    let alive = true;
    setTestRows(null);
    fetchAll<{ round_id: string; name: string; summary: any; sort_order: number }>((a, b) =>
      supabase.from('clash_tests').select('round_id,name,summary,sort_order').eq('project_id', project.id).order('round_id').order('sort_order').range(a, b)
    )
      .then((rows) => alive && setTestRows(rows))
      .catch((e) => { if (alive) { setTestRows([]); toast.err(e); } });
    return () => { alive = false; };
  }, [viewBy, roundsKey, project.id]);
  /** Test → rondas en las que aparece (en orden de ronda) */
  const byTest = useMemo(() => {
    if (!testRows) return [];
    const rById = new Map(rounds.map((r) => [r.id, r]));
    const groups = new Map<string, { name: string; order: number; items: { round: Round; s: any }[] }>();
    testRows.forEach((t) => {
      const r = rById.get(t.round_id);
      if (!r) return;
      const key = (t.name || 'Sin nombre').trim().toLowerCase();
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { name: (t.name || 'Sin nombre').trim(), order: t.sort_order ?? 0, items: [] }));
      g.order = Math.min(g.order, t.sort_order ?? 0);
      g.items.push({ round: r, s: t.summary ?? {} });
    });
    const out = [...groups.values()];
    out.forEach((g) => g.items.sort((a, b) => a.round.number - b.round.number));
    out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'es'));
    return out;
  }, [testRows, rounds]);
  const num = (v: any) => (typeof v === 'number' ? v : Number(v) || 0);

  /** Nombre personalizado de la ronda (p. ej. «ESTRUCTURA VS ELÉCTRICA · entrega 2»). */
  const renameRound = async (r: Round) => {
    const name = prompt(`Nombre de la ronda R${r.number}:`, r.name)?.trim();
    if (!name || name === r.name) return;
    const { error } = await supabase.from('rounds').update({ name: name.slice(0, 200) }).eq('id', r.id);
    if (error) return toast.err(error);
    await reloadRounds();
    toast.ok(`R${r.number} ahora se llama «${name}».`);
  };
  const nameCell = (r: Round) => (
    <div className="flex items-center gap-1.5 group">
      <span className="font-semibold">{r.name}</span>
      {canCoordinate && (
        <button onClick={() => renameRound(r)} title="Cambiar el nombre de la ronda" className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 opacity-60 group-hover:opacity-100">
          <Pencil className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );

  // ---- Sincronizar: la plataforma pide a Navisworks aplicar su información (Assigned To, Status, Priority…)
  type SyncReq = { id: string; round_id: string; test_name: string | null; direction: string; requested_name: string | null; created_at: string; applied_at: string | null; applied_name: string | null };
  const [syncs, setSyncs] = useState<SyncReq[]>([]);
  const loadSyncs = async () => {
    const { data } = await supabase
      .from('sync_requests')
      .select('id,round_id,test_name,direction,requested_name,created_at,applied_at,applied_name')
      .eq('project_id', project.id)
      .order('created_at', { ascending: false })
      .limit(200);
    setSyncs((data as SyncReq[]) ?? []);
  };
  useEffect(() => {
    loadSyncs();
    const t = setInterval(loadSyncs, 20000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id]);
  const syncOf = (r: Round, test?: string) =>
    syncs.find((q) => q.round_id === r.id && (!test || !q.test_name || q.test_name.toLowerCase() === test.toLowerCase()));
  const fmt = (d: string) => new Date(d).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
  const [syncFor, setSyncFor] = useState<{ round: Round; test?: string } | null>(null);
  const requestSync = (r: Round, test?: string) => setSyncFor({ round: r, test });
  const sendSync = async (r: Round, test?: string) => {
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from('sync_requests').insert({
      project_id: project.id,
      round_id: r.id,
      test_name: test ?? null,
      direction: 'to_navisworks',
      requested_name: (u.user?.user_metadata?.full_name as string) || u.user?.email || null,
    });
    if (error) return toast.err(error);
    await loadSyncs();
  };
  const cancelSync = async (id: string) => {
    const { error } = await supabase.from('sync_requests').delete().eq('id', id).is('applied_at', null);
    if (error) return toast.err(error);
    await loadSyncs();
  };

  const actionsFor = (r: Round, test?: string) => (
    <>
        {canCoordinate && (
          <Button size="sm" variant="outline" className="mr-1" title="Sustituir el reporte XML (y sus imágenes) de esta ronda" onClick={() => setXmlFor(r)}>
            <FileCode2 className="w-3.5 h-3.5 text-blue-600" /> XML
          </Button>
        )}
        {canCoordinate && (
          <Button
            size="sm"
            variant="outline"
            className="mr-1"
            disabled={groupsBusy === r.id}
            title="Recuperar los grupos de Navisworks (clash groups) desde el XML original guardado de esta ronda"
            onClick={async () => {
              setGroupsBusy(r.id);
              try {
                const res = await recoverRoundGroups(project.id, r.id);
                if (!res.files) toast.err('Esta ronda no tiene XML original guardado. Usa «XML» para volver a cargarlo.');
                else if (!res.groups) toast.ok(`El XML de R${r.number} no tiene grupos de Navisworks.`);
                else toast.ok(`R${r.number}: ${res.groups} grupo(s) recuperado(s) en ${res.updated.toLocaleString('es-MX')} interferencias.`);
              } catch (e) {
                toast.err(e);
              } finally {
                setGroupsBusy('');
              }
            }}
          >
            <FolderTree className="w-3.5 h-3.5 text-amber-600" /> {groupsBusy === r.id ? 'Leyendo…' : 'Grupos'}
          </Button>
        )}
        {canCoordinate && (
          <Button size="sm" variant="outline" className="mr-1" title="Sustituir los modelos (IFC, GLB o FBX) de esta ronda" onClick={() => setModelsFor(r)}>
            <Box className="w-3.5 h-3.5 text-violet-600" /> Modelos
            {(r.models?.length ?? 0) > 0 && <span className="ml-0.5 text-[10px] bg-violet-100 text-violet-700 rounded px-1">{r.models!.length}</span>}
          </Button>
        )}
        {canCoordinate &&
          (() => {
            const q = syncOf(r, test);
            const pending = q && q.direction === 'to_navisworks' && !q.applied_at;
            const tip = !q
              ? 'Sincronizar: enviar a Navisworks lo de la plataforma (Status, Assigned To, Priority, Description, Approved / Resolved, comentarios)'
              : pending
                ? `Pendiente: pedido por ${q.requested_name ?? 'el equipo'} el ${fmt(q.created_at)}. Navisworks lo aplica al tener abierto el «Panel en vivo» o al pulsar «Sincronizar».`
                : `Última sincronización ${q.direction === 'to_navisworks' ? 'plataforma → Navisworks' : 'Navisworks → plataforma'}: ${fmt(q.applied_at!)}${q.applied_name ? ` (${q.applied_name})` : ''}`;
            return (
              <Button size="sm" variant="outline" className="mr-1" title={tip} onClick={() => requestSync(r, test)}>
                <RefreshCw className={`w-3.5 h-3.5 ${pending ? 'text-amber-500 animate-spin' : 'text-emerald-600'}`} style={pending ? { animationDuration: '2.5s' } : undefined} />
                {pending ? 'Pendiente' : 'Sincronizar'}
              </Button>
            );
          })()}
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

    </>
  );

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 flex flex-col gap-3">
      {archive.ready && <ArchiveCard archive={archive} />}
      <Card
        title="Rondas de coordinación"
        icon={<Layers className="w-4 h-4 text-blue-600" />}
        actions={
          <>
            {rounds.length > 0 && (
              <div className="inline-flex rounded-lg border bg-slate-50 p-0.5 text-xs mr-2">
                <span className="px-2 py-1 text-slate-500">Agrupar por:</span>
                {(['ronda', 'test'] as const).map((v) => (
                  <button key={v} onClick={() => changeView(v)} className={`px-2.5 py-1 rounded-md font-semibold ${viewBy === v ? 'bg-white shadow text-blue-700' : 'text-slate-500 hover:text-slate-700'}`}>
                    {v === 'ronda' ? 'Ronda' : 'Test'}
                  </button>
                ))}
              </div>
            )}
          {canCoordinate && (
            <>

              <Button size="sm" onClick={() => setOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> Cargar reporte Navisworks
              </Button>
            </>
          )}
          </>
        }
      >
        {rounds.length === 0 ? (
          <Empty icon={<Layers className="w-12 h-12" />} title="Sin rondas todavía">
            Cada ronda es una emisión de reportes de interferencias (XML de Navisworks) con sus imágenes y modelos. Con dos o más rondas se
            activan la comparación y las curvas de seguimiento.
          </Empty>
        ) : viewBy === 'test' ? (
          !testRows ? (
            <div className="flex items-center gap-2 text-sm text-slate-500 py-6 justify-center"><Loader2 className="w-4 h-4 animate-spin" /> Leyendo tests de las rondas…</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm [&_th]:pl-3">
                <thead>
                  <tr className="text-left text-xs text-slate-500 border-b">
                    <th className="py-2">#</th>
                    <th>Ronda</th>
                    <th>Fecha</th>
                    <th className="text-right">Total</th>
                    <th className="text-right text-red-600">Nuevas</th>
                    <th className="text-right text-sky-600">Activas</th>
                    <th className="text-right text-orange-600">Revisadas</th>
                    <th className="text-right text-emerald-600">Aprobadas</th>
                    <th className="text-right text-amber-600">Resueltas</th>
                    <th />
                  </tr>
                </thead>
                {byTest.map((g) => {
                  const closed = closedTests.has(g.name);
                  const last = g.items[g.items.length - 1];
                  return (
                    <tbody key={g.name}>
                      <tr
                        className="bg-slate-100 border-y cursor-pointer select-none hover:bg-slate-200/70"
                        onClick={() => setClosedTests((p) => { const n = new Set(p); if (n.has(g.name)) n.delete(g.name); else n.add(g.name); return n; })}
                      >
                        <td colSpan={10} className="py-2 px-2">
                          <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                            {closed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            {g.name}
                            <span className="text-[11px] font-normal text-slate-500">· {g.items.length} ronda(s) · última R{last.round.number}: {num(last.s.total).toLocaleString('es-MX')} interferencias</span>
                          </span>
                        </td>
                      </tr>
                      {!closed && g.items.map(({ round: r, s: t }) => (
                        <tr key={r.id} className="border-b last:border-0 hover:bg-slate-50">
                          <td className="py-2 pl-7 font-mono font-bold text-slate-500">R{r.number}</td>
                          <td>{nameCell(r)}</td>
                          <td className="text-xs">{r.issued_at}</td>
                          <td className="text-right tabular-nums font-bold">{num(t.total).toLocaleString('es-MX')}</td>
                          <td className="text-right tabular-nums">{num(t.newCount)}</td>
                          <td className="text-right tabular-nums">{num(t.activeCount)}</td>
                          <td className="text-right tabular-nums">{num(t.reviewedCount)}</td>
                          <td className="text-right tabular-nums">{num(t.approvedCount)}</td>
                          <td className="text-right tabular-nums">{num(t.resolvedCount)}</td>
                          <td className="text-right whitespace-nowrap">{actionsFor(r, g.name)}</td>
                        </tr>
                      ))}
                    </tbody>
                  );
                })}
                {!byTest.length && <tbody><tr><td colSpan={10} className="text-center text-slate-400 py-6">Las rondas no tienen tests registrados.</td></tr></tbody>}
              </table>
            </div>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm [&_th]:pl-3">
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
                {[...rounds].sort((a, b) => a.number - b.number).map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-slate-50">
                    <td className="py-2 font-mono font-bold text-slate-500">R{r.number}</td>
                    <td>
                      {nameCell(r)}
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
                    <td className="text-right whitespace-nowrap">{actionsFor(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && <NewRoundModal archive={archive} onClose={() => setOpen(false)} />}
      {xmlFor && <RoundXmlModal round={xmlFor} onClose={() => setXmlFor(null)} />}
      {modelsFor && <RoundModelsModal round={modelsFor} onClose={() => setModelsFor(null)} />}
      {syncFor && (
        <SyncModal
          round={syncFor.round}
          test={syncFor.test}
          syncs={syncs.filter((q) => q.round_id === syncFor.round.id && (!syncFor.test || !q.test_name || q.test_name.toLowerCase() === syncFor.test.toLowerCase()))}
          reload={loadSyncs}
          onSend={() => sendSync(syncFor.round, syncFor.test)}
          onCancelReq={cancelSync}
          onClose={() => setSyncFor(null)}
        />
      )}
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
    await new Promise((r) => setTimeout(r, 30)); // deja que se dibuje el aviso antes del trabajo pesado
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
              <a href={`${import.meta.env.BASE_URL}descargas/BIMLoading_NWC_a_GLB.zip`} download className="text-xs text-violet-700 font-semibold hover:underline" title="Convierte NWC a GLB ligeros (< 50 MB) alineados con el Clash Detective, sin abrir Navisworks">
                ¿Tienes NWC? Descarga el convertidor NWC a GLB
              </a>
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
              await saveRoundXmlSources(project.id, saved.id, xmlFiles).catch(() => undefined);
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
  const xmlRef = useRef<File[]>([]);

  const read = async (fl: File[]) => {
    const xmls = fl.filter((f) => f.name.toLowerCase().endsWith('.xml'));
    xmlRef.current = xmls;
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
      await saveRoundXmlSources(project.id, round.id, xmlRef.current).catch(() => undefined);
      await reloadRounds();
      toast.ok(`R${round.number}: reporte XML actualizado (${total} interferencias).`);
      onClose();
    } catch (e) {
      setProgress(null);
      toast.err(e);
    }
  };

  return (
    <Modal title={`Sustituir XML · R${round.number} · ${round.name}`} onClose={progress ? () => undefined : onClose}>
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

// nombre base de un modelo sin extensión ni sufijo de versión (-A00, -V01, _R2…)
const modelBase = (n: string) =>
  n
    .replace(/\.[^.]+$/, '')
    .replace(/[-_ ]?(?:[AVR]\d{1,3}|rev\s*\d+)$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

function RoundModelsModal({ round, onClose }: { round: Round; onClose: () => void }) {
  const { project, reloadRounds, toast } = useProject();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fmt, setFmt] = useState<(typeof MODEL_FORMATS)[number]['id'] | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  // archivo nuevo -> nombre del modelo actual que sustituye ('' = agregar como nuevo)
  const [replaces, setReplaces] = useState<Record<string, string>>({});
  // acciones directas sobre cada modelo cargado
  const [swap, setSwap] = useState<Record<string, File>>({}); // modelo actual -> archivo nuevo (cualquier formato)
  const [removeSet, setRemoveSet] = useState<Set<string>>(new Set());
  const swapRef = useRef<HTMLInputElement>(null);
  const [swapTarget, setSwapTarget] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const current = MODEL_FORMATS.find((f) => f.id === fmt);
  const exts = current ? current.accept.split(',') : [];
  const prev: RoundModel[] = round.models ?? [];
  const discOf = (name: string) => guessDiscipline({ path: [name], properties: [], id: '' } as any, project.disciplines);

  const guessTarget = (f: File, taken: Set<string>) => {
    const free = prev.filter((m) => !taken.has(m.name) && !swap[m.name] && !removeSet.has(m.name));
    const same = free.find((m) => m.name === f.name);
    if (same) return same.name;
    const base = modelBase(f.name);
    const byBase = free.find((m) => modelBase(m.name) === base);
    if (byBase) return byBase.name;
    const d = discOf(f.name);
    const byDisc = d ? free.filter((m) => discOf(m.name) === d) : [];
    return byDisc.length === 1 ? byDisc[0].name : '';
  };

  const pick = (fl: File[]) => {
    const ok = fl.filter((f) => exts.some((x) => f.name.toLowerCase().endsWith(x)));
    if (ok.length < fl.length) toast.err(`Se ignoraron ${fl.length - ok.length} archivo(s) que no son ${current?.label}.`);
    const all = [...files.filter((x) => !ok.some((n) => n.name === x.name)), ...ok];
    const taken = new Set<string>();
    const r: Record<string, string> = {};
    all.forEach((f) => {
      const t = replaces[f.name] !== undefined && files.some((x) => x.name === f.name) ? replaces[f.name] : guessTarget(f, taken);
      r[f.name] = t;
      if (t) taken.add(t);
    });
    setFiles(all);
    setReplaces(r);
  };

  const swapFiles = Object.values(swap);
  const big = [...files, ...swapFiles].filter((f) => f.size > CLOUD_LIMIT);
  const replacedNames = new Set([...Object.values(replaces).filter(Boolean), ...Object.keys(swap), ...removeSet]);
  const pending = files.length + swapFiles.length + removeSet.size;

  const apply = async () => {
    try {
      const upFiles = [...swapFiles, ...files];
      const list = upFiles.length
        ? await uploadRoundModels(
            project.id,
            round.id,
            upFiles.map((f) => ({ name: f.name, blob: f, discipline: discOf(f.name) })),
            true,
            (msg, pct) => setProgress({ msg, pct: pct * 0.9 })
          )
        : [];
      const newNames = new Set(list.map((n) => n.name));
      const removed = prev.filter((m) => replacedNames.has(m.name) || newNames.has(m.name));
      // el modelo sustituido conserva su lugar en la lista
      const byName = new Map(list.map((n) => [n.name, n]));
      const placed = new Set<string>();
      const ordered: RoundModel[] = [];
      prev.forEach((m) => {
        const sw = swap[m.name];
        if (sw && byName.get(sw.name)) {
          ordered.push(byName.get(sw.name)!);
          placed.add(sw.name);
        } else if (!removed.includes(m)) ordered.push(m);
      });
      list.forEach((n) => !placed.has(n.name) && ordered.push(n));
      await setRoundModels(round.id, ordered);
      // borrar de la nube los archivos sustituidos (sin tocar los recién subidos)
      const newPaths = new Set(list.map((n) => n.storage_path).filter(Boolean));
      const toDelete = removed.map((m) => m.storage_path).filter((p): p is string => !!p && !newPaths.has(p));
      if (toDelete.length) {
        setProgress({ msg: 'Quitando los modelos sustituidos…', pct: 95 });
        await supabase.storage.from('models').remove(toDelete);
      }
      await reloadRounds();
      toast.ok(`R${round.number}: ${list.length} modelo(s) cargado(s)${removed.length ? `, ${removed.length} quitado(s) o sustituido(s)` : ''}.`);
      onClose();
    } catch (e) {
      setProgress(null);
      toast.err(e);
    }
  };

  return (
    <Modal title={`Modelos · R${round.number} · ${round.name}`} onClose={progress ? () => undefined : onClose} wide>
      <div className="flex flex-col gap-3 text-sm">
        <div className="rounded-lg border bg-slate-50 p-3 text-xs">
          <div className="font-bold text-slate-700 mb-1">Modelos cargados en esta ronda</div>
          {prev.length === 0 ? (
            <div className="text-slate-500">Ninguno todavía.</div>
          ) : (
            prev.map((m) => (
              <div key={m.name} className="py-1 border-b last:border-b-0 border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <div className={`min-w-0 flex-1 ${replacedNames.has(m.name) ? 'line-through text-red-500' : 'text-slate-700'}`}>
                    <div className="truncate font-semibold">{m.name}</div>
                    <div className="text-slate-500 no-underline">
                      {m.format.toUpperCase()} · {(m.size / 1e6).toFixed(1)} MB{!m.storage_path && ' · no está en la nube'}
                    </div>
                  </div>
                  {swap[m.name] || removeSet.has(m.name) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const n = { ...swap };
                        delete n[m.name];
                        setSwap(n);
                        const r = new Set(removeSet);
                        r.delete(m.name);
                        setRemoveSet(r);
                      }}
                    >
                      Deshacer
                    </Button>
                  ) : (
                    <>
                      <Button size="sm" variant="outline" onClick={() => { setSwapTarget(m.name); swapRef.current?.click(); }}>
                        <Upload className="w-3.5 h-3.5" /> Sustituir
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setRemoveSet(new Set([...removeSet, m.name]))}>
                        <Trash2 className="w-3.5 h-3.5 text-red-600" /> Quitar
                      </Button>
                    </>
                  )}
                </div>
                {swap[m.name] && (
                  <div className="mt-1 text-emerald-700 font-semibold">
                    → se sustituye por {swap[m.name].name} ({swap[m.name].name.split('.').pop()!.toUpperCase()} · {(swap[m.name].size / 1e6).toFixed(1)} MB)
                  </div>
                )}
                {removeSet.has(m.name) && <div className="mt-1 text-red-600 font-semibold">→ se quitará de la ronda</div>}
              </div>
            ))
          )}
        </div>

        <input
          ref={swapRef}
          type="file"
          accept=".ifc,.glb,.gltf,.fbx"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f || !swapTarget) return;
            if (!VIEWABLE_RE.test(f.name)) return toast.err('Formato no válido: usa IFC, GLB, GLTF o FBX.');
            setSwap({ ...swap, [swapTarget]: f });
            setSwapTarget(null);
          }}
        />

        <div className="text-xs font-bold text-slate-600 uppercase tracking-wide">Agregar modelos nuevos · elige el formato</div>
        <div className="grid grid-cols-3 gap-2">
          {MODEL_FORMATS.map((f) => (
            <button
              key={f.id}
              onClick={() => { setFmt(f.id); setFiles([]); setReplaces({}); }}
              className={`rounded-lg border-2 p-3 text-left transition ${fmt === f.id ? 'border-violet-600 bg-violet-50' : 'border-slate-200 hover:border-violet-300'}`}
            >
              <div className="flex items-center gap-1.5 font-bold text-slate-800"><Box className="w-4 h-4 text-violet-600" /> {f.label}</div>
              <div className="text-[11px] text-slate-500 mt-1 leading-snug">{f.desc}</div>
            </button>
          ))}
        </div>

        {current && (
          <>
            <div className="text-xs font-bold text-slate-600 uppercase tracking-wide mt-1">Selecciona los archivos {current.label}</div>
            <Button variant="outline" onClick={() => inputRef.current?.click()}><Upload className="w-4 h-4" /> Seleccionar archivos {current.label}</Button>
            <input ref={inputRef} type="file" accept={current.accept} multiple className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; pick(fl); }} />
          </>
        )}

        {files.length > 0 && (
          <>
            <div className="text-xs font-bold text-slate-600 uppercase tracking-wide mt-1">Confirma si cada archivo nuevo sustituye a un modelo cargado</div>
            <div className="rounded-lg border divide-y text-xs">
              {files.map((f) => (
                <div key={f.name} className="p-2 flex flex-col md:flex-row md:items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{f.name}</div>
                    <div className={f.size > CLOUD_LIMIT ? 'text-amber-700' : 'text-slate-500'}>{(f.size / 1e6).toFixed(1)} MB</div>
                  </div>
                  <span className="text-slate-500">sustituye a</span>
                  <select
                    className={inputCls + ' md:!w-80 !py-1 text-xs'}
                    value={replaces[f.name] ?? ''}
                    onChange={(e) => setReplaces({ ...replaces, [f.name]: e.target.value })}
                  >
                    <option value="">— Ninguno (agregar como nuevo) —</option>
                    {prev.map((m) => (
                      <option key={m.name} value={m.name} disabled={!!swap[m.name] || removeSet.has(m.name) || Object.entries(replaces).some(([k, v]) => v === m.name && k !== f.name)}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </>
        )}
        {replacedNames.size > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
            Los modelos tachados se quitarán de la ronda y su archivo se borrará de la nube.
          </div>
        )}
        {big.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
            {big.length} archivo(s) pasan de 50 MB: se registran en la ronda pero no se suben a la nube. Para verlos en el visor, reduce su tamaño (por ejemplo, exporta GLB con compresión Draco).
          </div>
        )}

        {progress && <Progress pct={progress.pct} label={progress.msg} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
          <Button onClick={apply} loading={!!progress} disabled={!pending}>
            Aplicar cambios{pending ? ` (${pending})` : ''}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Ventana flotante «Sincronizar» (plataforma → Navisworks) ----------------
type SyncRow = { id: string; round_id: string; test_name: string | null; direction: string; requested_name: string | null; created_at: string; applied_at: string | null; applied_name: string | null; result?: any };
const SYNC_FIELDS = ['Status', 'Assigned To', 'Priority', 'Description', 'Approved By', 'Date Approved', 'Resolved By', 'Date Resolved', 'Comments'];

function SyncModal({
  round,
  test,
  syncs,
  reload,
  onSend,
  onCancelReq,
  onClose,
}: {
  round: Round;
  test?: string;
  syncs: SyncRow[];
  reload: () => Promise<void>;
  onSend: () => Promise<void>;
  onCancelReq: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const pending = syncs.find((q) => q.direction === 'to_navisworks' && !q.applied_at && (q.test_name ?? '') === (test ?? ''));
  const [sentAt, setSentAt] = useState<number | null>(pending ? new Date(pending.created_at).getTime() : null);
  const [results, setResults] = useState<Record<string, any>>({});
  const lastDone = syncs.find((q) => q.applied_at);
  const justApplied = sentAt && lastDone && lastDone.direction === 'to_navisworks' && new Date(lastDone.applied_at!).getTime() >= sentAt - 2000 ? lastDone : null;
  const fmt = (d: string) => new Date(d).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

  // mientras espera a Navisworks, revisa cada 4 s
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void reload(), 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.id]);
  // resultado de las sincronizaciones aplicadas (cuántas encontró / cambió)
  useEffect(() => {
    const ids = syncs.filter((q) => q.applied_at && !(q.id in results)).map((q) => q.id);
    if (!ids.length) return;
    supabase
      .from('sync_requests')
      .select('id,result')
      .in('id', ids)
      .then(({ data }) => setResults((r) => ({ ...r, ...Object.fromEntries((data ?? []).map((x: any) => [x.id, x.result ?? {}])) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncs]);

  const step = justApplied ? 3 : pending ? 2 : 1;
  const Step = ({ n, title, sub }: { n: number; title: string; sub: React.ReactNode }) => (
    <div className="flex gap-3 items-start">
      <div
        className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-bold ${
          step > n || (n === 3 && step === 3) ? 'bg-emerald-500 text-white' : step === n ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-500'
        }`}
      >
        {step > n || (n === 3 && step === 3) ? '✓' : step === n && n === 2 ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : n}
      </div>
      <div className="text-sm">
        <div className="font-semibold text-slate-800">{title}</div>
        <div className="text-xs text-slate-500">{sub}</div>
      </div>
    </div>
  );
  const res = justApplied ? results[justApplied.id] : null;

  return (
    <Modal title={`Sincronizar · R${round.number}${test ? ` · ${test}` : ''}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center justify-center gap-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
          <span className="px-3 py-1 rounded-md bg-blue-600 text-white text-sm font-semibold">Plataforma</span>
          <RefreshCw className={`w-5 h-5 ${pending ? 'text-amber-500 animate-spin' : 'text-emerald-600'}`} style={pending ? { animationDuration: '2.5s' } : undefined} />
          <span className="px-3 py-1 rounded-md bg-slate-800 text-white text-sm font-semibold">Navisworks</span>
        </div>
        <div>
          <div className="text-xs font-semibold text-slate-500 mb-1.5">Se envía {test ? `el test «${test}»` : 'todos los tests de la ronda'}:</div>
          <div className="flex flex-wrap gap-1.5">
            {SYNC_FIELDS.map((f) => (
              <span key={f} className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                {f}
              </span>
            ))}
          </div>
        </div>
        <div className="space-y-3 border-t pt-3">
          <Step n={1} title="Enviar desde la plataforma" sub={pending ? `Enviada por ${pending.requested_name ?? 'el equipo'} · ${fmt(pending.created_at)}` : 'Presiona «Enviar a Navisworks».'} />
          <Step
            n={2}
            title="Navisworks la aplica en Clash Detective"
            sub={
              <>
                Con el proyecto vinculado, abre el <b>Panel en vivo</b> (se aplica sola) o pulsa <b>Sincronizar</b> en la pestaña BIM Loading.
              </>
            }
          />
          <Step
            n={3}
            title="Aplicada"
            sub={
              justApplied
                ? `${fmt(justApplied.applied_at!)}${justApplied.applied_name ? ` · ${justApplied.applied_name}` : ''}${res ? ` · ${res.found ?? 0} encontradas, ${res.changed ?? 0} con cambios, ${res.comments ?? 0} comentario(s)` : ''}. Guarda el NWF/NWD en Navisworks.`
                : 'Aquí verás el resultado en cuanto Navisworks termine.'
            }
          />
        </div>
        {syncs.filter((q) => q.applied_at).length > 0 && (
          <div className="border-t pt-3">
            <div className="text-xs font-semibold text-slate-500 mb-1">Historial</div>
            <ul className="text-xs text-slate-600 space-y-0.5 max-h-28 overflow-auto">
              {syncs
                .filter((q) => q.applied_at)
                .slice(0, 6)
                .map((q) => (
                  <li key={q.id}>
                    {fmt(q.applied_at!)} · {q.direction === 'to_navisworks' ? 'Plataforma → Navisworks' : 'Navisworks → Plataforma'}
                    {q.test_name ? ` · ${q.test_name}` : ''}
                    {q.applied_name ? ` · ${q.applied_name}` : ''}
                  </li>
                ))}
            </ul>
          </div>
        )}
        <div className="flex justify-between gap-2 border-t pt-3">
          {pending ? (
            <Button variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await onCancelReq(pending.id); setSentAt(null); } finally { setBusy(false); } }}>
              Cancelar solicitud
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose}>
              {pending ? 'Cerrar (sigue pendiente)' : 'Cerrar'}
            </Button>
            {!pending && (
              <Button
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    setSentAt(Date.now());
                    await onSend();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <RefreshCw className="w-4 h-4" /> {justApplied ? 'Enviar otra vez' : 'Enviar a Navisworks'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
