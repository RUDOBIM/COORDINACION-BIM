import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useProject } from './ProjectShell';
import { fetchAll, listModels, modelUrl, saveRound, setRoundModels, uploadRoundModels } from './api';
import { supabase } from './supabase';
import type { ModelRecord } from './types';
import { Viewer3D } from './three/Viewer3D';
import { disposeModel, fetchWithProgress, loadModelBuffer, MODEL_ACCEPT, type LoadedElement, type LoadedModel } from './three/modelLoaders';
import { ModelTransformControl } from './ModelTransformControl';
import { GeometryCache, nwToScene, resummarize, runRule, type ClashRule } from './three/clashEngine';
import { clashMatchKey, guessDiscipline } from './clashKey';
import type { ClashResult, ClashTest } from '../types';
import type { ImageMap } from '../utils/imageMatcher';
import { Button, Field, inputCls, Modal, Progress, cx } from './ui';
import { ArchiveCard, useArchive } from './ArchiveCard';
import { ensurePermission, listModelFiles, roundFolderName, safeName, writeRoundArchive } from './archive';
import { nextRoundNumber } from './RoundsPanel';
import { navigate } from './PlatformApp';
import {
  Box,
  ChevronDown,
  Cpu,
  Eye,
  EyeOff,
  FolderOpen,
  Library,
  Maximize,
  Play,
  Plus,
  Save,
  Square,
  Trash2,
  Wand2,
  X,
  Info,
  Cloud,
} from 'lucide-react';

const uid = () => Math.random().toString(36).slice(2, 9);

function CategoryPicker({ all, value, onChange }: { all: string[]; value: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} className={inputCls + ' flex items-center justify-between text-left !text-xs'}>
        <span className="truncate">{value.length === 0 ? 'Todas las categorías' : `${value.length} categoría(s)`}</span>
        <ChevronDown className="w-3 h-3 shrink-0" />
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-64 max-h-60 overflow-auto bg-white border rounded-md shadow-lg p-1 text-xs">
          <div className="flex justify-between px-1 py-1 border-b mb-1">
            <button type="button" className="text-blue-600" onClick={() => onChange([])}>Todas</button>
            <button type="button" className="text-slate-500" onClick={() => setOpen(false)}>Cerrar</button>
          </div>
          {all.map((c) => (
            <label key={c} className="flex items-center gap-1.5 px-1 py-0.5 hover:bg-slate-50 rounded">
              <input type="checkbox" checked={value.includes(c)} onChange={(e) => onChange(e.target.checked ? [...value, c] : value.filter((x) => x !== c))} />
              {c}
            </label>
          ))}
          {all.length === 0 && <div className="p-2 text-slate-400">Carga modelos primero</div>}
        </div>
      )}
    </div>
  );
}

export default function GeneratorPanel() {
  const { project, rounds, canCoordinate, toast, reloadRounds } = useProject();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer3D | null>(null);
  const cacheRef = useRef(new GeometryCache());
  const [models, setModels] = useState<LoadedModel[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<{ msg: string; pct: number } | null>(null);
  const [library, setLibrary] = useState<ModelRecord[]>([]);
  const [showLib, setShowLib] = useState(false);
  const storeKey = `bl-rules-${project.id}`;
  const [rules, setRules] = useState<ClashRule[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(storeKey) || '[]');
    } catch {
      return [];
    }
  });
  const [running, setRunning] = useState<{ phase: string; pct: number } | null>(null);
  const cancelRef = useRef({ cancelled: false });
  const [tests, setTests] = useState<ClashTest[]>([]);
  const [activeTest, setActiveTest] = useState('');
  const [selected, setSelected] = useState<ClashResult | null>(null);
  const [picked, setPicked] = useState<LoadedElement | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const archive = useArchive();
  const [odFiles, setOdFiles] = useState<{ path: string; handle: any; size: number; modified: number }[] | null>(null);
  const [odSel, setOdSel] = useState<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(storeKey, JSON.stringify(rules));
    } catch {
      /* almacenamiento no disponible */
    }
  }, [rules]);

  useEffect(() => {
    const v = new Viewer3D(hostRef.current!);
    viewerRef.current = v;
    v.onPick = (el) => setPicked(el);
    listModels(project.id).then(setLibrary).catch(() => undefined);
    return () => {
      v.dispose();
      cacheRef.current.clear();
    };
  }, []);

  const addLoaded = (m: LoadedModel) => {
    setModels((prev) => {
      let id = m.name;
      let n = 2;
      while (prev.some((p) => p.id === id)) id = `${m.name} (${n++})`;
      m.id = id;
      m.elements.forEach((e) => (e.modelId = id));
      viewerRef.current!.addModel(m);
      const next = [...prev, m];
      if (prev.length === 0) setTimeout(() => viewerRef.current?.fitAll(), 50);
      return next;
    });
  };

  const loadFiles = async (files: FileList | File[] | null) => {
    if (!files) return;
    for (const f of Array.from(files)) {
      try {
        setLoading({ msg: `Leyendo ${f.name}…`, pct: 5 });
        const buf = await f.arrayBuffer();
        const disc = guessDiscipline({ path: [f.name], properties: [], id: '' } as any, project.disciplines) ?? '';
        const m = await loadModelBuffer(buf, f.name, uid(), disc, (msg, pct) => setLoading({ msg: `${f.name}: ${msg}`, pct: pct ?? 50 }));
        m.source = f;
        m.fileName = f.name;
        addLoaded(m);
      } catch (e: any) {
        toast.err(`${f.name}: ${e.message}`);
      }
    }
    setLoading(null);
  };

  const loadFromLibrary = async (rec: ModelRecord) => {
    try {
      setShowLib(false);
      setLoading({ msg: `Descargando ${rec.name}…`, pct: 2 });
      const url = await modelUrl(rec);
      const buf = await fetchWithProgress(url, (msg, pct) => setLoading({ msg: `${rec.name}: ${msg}`, pct: pct ?? 30 }));
      const m = await loadModelBuffer(buf, `${rec.name}.${rec.format}`, uid(), rec.discipline ?? '', (msg, pct) => setLoading({ msg: `${rec.name}: ${msg}`, pct: pct ?? 60 }));
      m.source = new Blob([buf]);
      m.fileName = `${rec.name}.${rec.format}`;
      addLoaded(m);
    } catch (e: any) {
      toast.err(`${rec.name}: ${e.message}. Si es un enlace externo, el servidor debe permitir CORS (GitHub Pages sí lo permite).`);
    } finally {
      setLoading(null);
    }
  };

  const removeModel = (m: LoadedModel) => {
    viewerRef.current?.removeModel(m.id);
    disposeModel(m);
    cacheRef.current.clear();
    setModels((p) => p.filter((x) => x.id !== m.id));
  };

  const catsFor = (ids: string[]): string[] => [...new Set<string>(models.filter((m) => ids.includes(m.id)).flatMap((m) => m.categories))].sort();

  const autoRules = () => {
    const byDisc = new Map<string, string[]>();
    models.forEach((m) => {
      const d = m.discipline || m.name;
      byDisc.set(d, [...(byDisc.get(d) ?? []), m.id]);
    });
    const ds = [...byDisc.keys()];
    const out: ClashRule[] = [];
    for (let i = 0; i < ds.length; i++)
      for (let j = i + 1; j < ds.length; j++)
        out.push({
          id: uid(),
          name: `${ds[i]} vs ${ds[j]}`,
          aModels: byDisc.get(ds[i])!,
          aCats: [],
          bModels: byDisc.get(ds[j])!,
          bCats: [],
          type: 'hard',
          toleranceMm: 10,
          ignoreSameModel: true,
        });
    if (!out.length) return toast.err('Carga al menos dos modelos de disciplinas distintas.');
    setRules((r) => [...r.filter((x) => !out.some((o) => o.name === x.name)), ...out]);
  };

  const validRules = rules.filter((r) => r.aModels.some((id) => models.some((m) => m.id === id)) && r.bModels.some((id) => models.some((m) => m.id === id)));

  const run = async () => {
    cancelRef.current = { cancelled: false };
    const out: ClashTest[] = [];
    try {
      for (let i = 0; i < validRules.length; i++) {
        const r = validRules[i];
        const t = await runRule(r, models, cacheRef.current, (p) => setRunning({ phase: `[${i + 1}/${validRules.length}] ${p.phase}`, pct: (i * 100 + p.pct) / validRules.length }), cancelRef.current);
        out.push(t);
      }
      setTests(out);
      setActiveTest(out[0]?.name ?? '');
      setSelected(null);
      toast.ok(`Detección terminada: ${out.reduce((s, t) => s + t.results.length, 0)} interferencias en ${out.length} test(s).`);
    } catch (e: any) {
      if (e.message !== 'Cancelado') toast.err(e);
    } finally {
      setRunning(null);
    }
  };

  const findEl = (item: ClashResult['item1']): LoadedElement | undefined => {
    const modelName = item.properties.find((p) => p.name === 'Modelo')?.value;
    const m = models.find((x) => x.name === modelName || x.id === modelName) ?? models.find((x) => x.elements.some((e) => e.guid === item.guid));
    return m?.elements.find((e) => e.guid === item.guid);
  };

  const current = tests.find((t) => t.name === activeTest);

  const focus = (r: ClashResult, ghost = true) => {
    const v = viewerRef.current!;
    const a = findEl(r.item1);
    const b = findEl(r.item2);
    const groups = [a && { el: a, color: 0xef4444 }, b && { el: b, color: 0x22c55e }].filter(Boolean) as { el: LoadedElement; color: number }[];
    v.highlight(groups, ghost);
    const box = new THREE.Box3();
    if (a) box.union(a.box);
    if (b) box.union(b.box);
    if (r.clashPoint) {
      const p = nwToScene(r.clashPoint);
      const focusBox = new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(3, 3, 3));
      v.fitBox(box.isEmpty() ? focusBox : box.intersect(focusBox.expandByScalar(2)).union(focusBox), 1.3);
    } else v.fitBox(box);
    if (current)
      v.setMarkers(
        current.results.filter((x) => x.clashPoint).map((x) => ({ p: nwToScene(x.clashPoint!), color: x.id === r.id ? 0xf59e0b : 0xdc2626, active: x.id === r.id })),
        0.08
      );
  };

  useEffect(() => {
    if (selected) focus(selected);
  }, [selected?.id]);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    if (current && !selected) v.setMarkers(current.results.filter((x) => x.clashPoint).map((x) => ({ p: nwToScene(x.clashPoint!), color: 0xdc2626 })), 0.12);
    if (!current) v.setMarkers([]);
  }, [activeTest, tests]);

  const totalElements = models.reduce((s, m) => s + m.elements.length, 0);

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-102px)] min-h-[560px]">
      {/* Panel izquierdo */}
      <aside className="w-full lg:w-[360px] shrink-0 bg-white border-r border-slate-200 overflow-y-auto flex flex-col">
        <section className="p-3 border-b">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold uppercase text-slate-500">1 · Modelos ({models.length})</h3>
            <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={() => setShowLib(true)} title="Biblioteca del proyecto"><Library className="w-3.5 h-3.5" /></Button>
              {archive.handle && (
                <Button
                  size="sm"
                  variant="outline"
                  title="Modelos de la carpeta OneDrive del proyecto"
                  onClick={async () => {
                    if (!(await ensurePermission(archive.handle, false))) return toast.err('No se concedió permiso para leer la carpeta.');
                    setOdSel(new Set());
                    setOdFiles(await listModelFiles(archive.handle));
                  }}
                >
                  <Cloud className="w-3.5 h-3.5" />
                </Button>
              )}
              <Button size="sm" onClick={() => fileRef.current?.click()}><FolderOpen className="w-3.5 h-3.5" /> Abrir modelo</Button>
            </div>
            <input ref={fileRef} type="file" accept={MODEL_ACCEPT} multiple className="hidden" onChange={(e) => { loadFiles(e.target.files); e.target.value = ''; }} />
          </div>
          {archive.ready && <div className="mb-2"><ArchiveCard archive={archive} compact /></div>}
          {loading && <Progress pct={loading.pct} label={loading.msg} />}
          {models.length === 0 && !loading && (
            <p className="text-xs text-slate-500">
              Carga los modelos federados de cada disciplina: IFC, GLB o FBX (los NWC/NWD se exportan a FBX desde Navisworks), con el mismo origen de
              coordenadas. Se procesan en tu navegador; no se suben a la nube.
            </p>
          )}
          <ul className="flex flex-col gap-1.5">
            {models.map((m) => (
              <li key={m.id} className="rounded-md border border-slate-200 p-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <Box className={cx('w-3.5 h-3.5', m.format === 'ifc' ? 'text-emerald-600' : 'text-violet-600')} />
                  <span className="font-semibold truncate flex-1" title={m.name}>{m.name}</span>
                  <button title="Mostrar/ocultar" onClick={() => {
                    const h = new Set(hidden);
                    h.has(m.id) ? h.delete(m.id) : h.add(m.id);
                    setHidden(h);
                    viewerRef.current?.setModelVisible(m.id, !h.has(m.id));
                  }}>
                    {hidden.has(m.id) ? <EyeOff className="w-3.5 h-3.5 text-slate-400" /> : <Eye className="w-3.5 h-3.5 text-slate-600" />}
                  </button>
                  <button title="Quitar" onClick={() => removeModel(m)}><X className="w-3.5 h-3.5 text-slate-400 hover:text-red-600" /></button>
                </div>
                <div className="flex items-center gap-2 mt-1 text-slate-500">
                  <select
                    className="border rounded px-1 py-0.5 text-[11px]"
                    value={m.discipline}
                    onChange={(e) => setModels((p) => p.map((x) => (x.id === m.id ? Object.assign(x, { discipline: e.target.value }) : x)))}
                  >
                    <option value="">Disciplina…</option>
                    {project.disciplines.map((d) => <option key={d}>{d}</option>)}
                  </select>
                  <span>{m.elements.length.toLocaleString()} elem.</span>
                  <span>{(m.sizeBytes / 1e6).toFixed(0)} MB</span>
                  <span className="uppercase">{m.format}</span>
                </div>
                {m.format === 'fbx' && (
                  <div className="mt-1 text-slate-600">
                    <ModelTransformControl
                      model={m}
                      onChange={() => {
                        cacheRef.current.clear();
                        setModels((p) => [...p]);
                        viewerRef.current?.fitAll();
                      }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="p-3 border-b">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold uppercase text-slate-500">2 · Reglas / tests ({rules.length})</h3>
            <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={autoRules} title="Crear un test por cada par de disciplinas"><Wand2 className="w-3.5 h-3.5" /> Matriz</Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setRules((r) => [...r, { id: uid(), name: `Test ${r.length + 1}`, aModels: models.slice(0, 1).map((m) => m.id), aCats: [], bModels: models.slice(1, 2).map((m) => m.id), bCats: [], type: 'hard', toleranceMm: 10, ignoreSameModel: true }])
                }
              >
                <Plus className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            {rules.map((r) => {
              const upd = (patch: Partial<ClashRule>) => setRules((all) => all.map((x) => (x.id === r.id ? { ...x, ...patch } : x)));
              const valid = validRules.includes(r);
              return (
                <details key={r.id} className={cx('rounded-md border text-xs', valid ? 'border-slate-200' : 'border-amber-300 bg-amber-50/40')}>
                  <summary className="px-2 py-1.5 cursor-pointer flex items-center gap-1.5">
                    <span className="font-semibold flex-1 truncate">{r.name}</span>
                    <span className="text-[10px] text-slate-500">{r.type === 'hard' ? 'Duro' : 'Holgura'} · {r.toleranceMm} mm</span>
                    <button onClick={(e) => { e.preventDefault(); setRules((all) => all.filter((x) => x.id !== r.id)); }}>
                      <Trash2 className="w-3.5 h-3.5 text-slate-400 hover:text-red-600" />
                    </button>
                  </summary>
                  <div className="p-2 pt-0 flex flex-col gap-2">
                    {!valid && <div className="text-amber-700">Faltan modelos cargados para esta regla.</div>}
                    <input className={inputCls + ' !text-xs'} value={r.name} onChange={(e) => upd({ name: e.target.value })} />
                    {(['a', 'b'] as const).map((side) => {
                      const ids = side === 'a' ? r.aModels : r.bModels;
                      return (
                        <div key={side} className="rounded bg-slate-50 p-1.5">
                          <div className="font-bold text-slate-600 mb-1">Selección {side.toUpperCase()}</div>
                          <div className="flex flex-wrap gap-1 mb-1">
                            {models.map((m) => (
                              <label key={m.id} className={cx('px-1.5 py-0.5 rounded border cursor-pointer', ids.includes(m.id) ? 'bg-blue-600 text-white border-blue-600' : 'bg-white')}>
                                <input
                                  type="checkbox"
                                  className="hidden"
                                  checked={ids.includes(m.id)}
                                  onChange={(e) => {
                                    const next = e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id);
                                    upd(side === 'a' ? { aModels: next } : { bModels: next });
                                  }}
                                />
                                {m.discipline ? `${m.discipline} · ` : ''}{m.name}
                              </label>
                            ))}
                          </div>
                          <CategoryPicker all={catsFor(ids)} value={side === 'a' ? r.aCats : r.bCats} onChange={(v) => upd(side === 'a' ? { aCats: v } : { bCats: v })} />
                        </div>
                      );
                    })}
                    <div className="grid grid-cols-2 gap-2">
                      <select className={inputCls + ' !text-xs'} value={r.type} onChange={(e) => upd({ type: e.target.value as ClashRule['type'] })}>
                        <option value="hard">Duro (penetración)</option>
                        <option value="clearance">Holgura (distancia)</option>
                      </select>
                      <label className="flex items-center gap-1">
                        <input type="number" min={0} step={1} className={inputCls + ' !text-xs'} value={r.toleranceMm} onChange={(e) => upd({ toleranceMm: +e.target.value })} />
                        <span>mm</span>
                      </label>
                    </div>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={r.ignoreSameModel} onChange={(e) => upd({ ignoreSameModel: e.target.checked })} /> Ignorar choques dentro del mismo modelo
                    </label>
                  </div>
                </details>
              );
            })}
            {rules.length === 0 && <p className="text-xs text-slate-500">Usa «Matriz» para crear automáticamente un test por cada par de disciplinas, o agrega uno manual.</p>}
          </div>
        </section>

        <section className="p-3">
          <h3 className="text-xs font-bold uppercase text-slate-500 mb-2">3 · Ejecutar</h3>
          {running ? (
            <div className="flex flex-col gap-2">
              <Progress pct={running.pct} label={running.phase} />
              <Button size="sm" variant="danger" onClick={() => (cancelRef.current.cancelled = true)}><Square className="w-3.5 h-3.5" /> Cancelar</Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Button onClick={run} disabled={!validRules.length || !!loading}>
                <Play className="w-4 h-4" /> Detectar interferencias ({validRules.length} test{validRules.length === 1 ? '' : 's'})
              </Button>
              {tests.length > 0 && canCoordinate && (
                <Button variant="outline" onClick={() => setSaveOpen(true)}><Save className="w-4 h-4" /> Guardar como ronda</Button>
              )}
              <p className="text-[11px] text-slate-400 flex gap-1">
                <Info className="w-3 h-3 shrink-0 mt-0.5" /> {totalElements.toLocaleString()} elementos cargados. Duro: reporta penetraciones mayores a la tolerancia. Holgura: reporta
                separaciones menores a la tolerancia.
              </p>
            </div>
          )}
        </section>
      </aside>

      {/* Visor */}
      <div className="flex-1 relative min-h-[320px] bg-slate-200">
        <div ref={hostRef} className="absolute inset-0" />
        <div className="absolute top-2 left-2 flex gap-1">
          <Button size="sm" variant="outline" onClick={() => viewerRef.current?.fitAll()}><Maximize className="w-3.5 h-3.5" /> Ajustar</Button>
          <Button size="sm" variant="outline" onClick={() => { viewerRef.current?.clearHighlight(); setSelected(null); }}>Restablecer vista</Button>
        </div>
        {models.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="text-center text-slate-500">
              <Cpu className="w-12 h-12 mx-auto text-slate-400" />
              <div className="font-semibold mt-2">Motor de detección en el navegador</div>
              <div className="text-sm">Carga modelos IFC o GLB para empezar</div>
            </div>
          </div>
        )}
        {picked && (
          <div className="absolute bottom-2 left-2 w-80 max-h-64 overflow-auto bg-white/95 rounded-lg shadow-lg border text-xs p-3">
            <div className="flex justify-between items-start">
              <div>
                <div className="font-bold">{picked.name}</div>
                <div className="text-slate-500">{picked.category}{picked.level ? ` · ${picked.level}` : ''}</div>
              </div>
              <button onClick={() => setPicked(null)}><X className="w-3.5 h-3.5" /></button>
            </div>
            <table className="mt-2 w-full">
              <tbody>
                <tr><td className="text-slate-500 pr-2">Modelo</td><td>{picked.modelId}</td></tr>
                <tr><td className="text-slate-500 pr-2">ID</td><td className="font-mono break-all">{picked.guid}</td></tr>
                {picked.props.map((p) => <tr key={p.name}><td className="text-slate-500 pr-2 align-top">{p.name}</td><td className="break-all">{p.value}</td></tr>)}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Resultados */}
      {tests.length > 0 && (
        <aside className="w-full lg:w-[340px] shrink-0 bg-white border-l border-slate-200 flex flex-col">
          <div className="p-2 border-b flex flex-col gap-2">
            <select className={inputCls + ' !text-xs'} value={activeTest} onChange={(e) => { setActiveTest(e.target.value); setSelected(null); viewerRef.current?.clearHighlight(); }}>
              {tests.map((t) => <option key={t.name} value={t.name}>{t.name} ({t.results.length})</option>)}
            </select>
          </div>
          <div className="flex-1 overflow-auto">
            {current?.results.length === 0 && <div className="p-4 text-sm text-emerald-700">Sin interferencias en este test.</div>}
            {current?.results.map((r) => (
              <button
                key={r.id}
                onClick={() => setSelected(r)}
                className={cx('w-full text-left px-3 py-2 border-b text-xs hover:bg-blue-50', selected?.id === r.id && 'bg-blue-50 border-l-4 border-l-blue-600')}
              >
                <div className="flex justify-between">
                  <b>{r.name}</b>
                  <span className="font-mono text-red-600">{(r.distance * 1000).toFixed(0)} mm</span>
                </div>
                <div className="truncate text-slate-600"><span className="inline-block w-2 h-2 rounded-full bg-red-500 mr-1" />{r.item1.itemName}</div>
                <div className="truncate text-slate-600"><span className="inline-block w-2 h-2 rounded-full bg-green-500 mr-1" />{r.item2.itemName}</div>
                <div className="text-slate-400 truncate">{r.clashGroup}{r.gridLocation ? ` · ${r.gridLocation}` : ''}</div>
              </button>
            ))}
          </div>
        </aside>
      )}

      {odFiles && (
        <Modal title={`Modelos en OneDrive · ${archive.handle?.name ?? ''}`} onClose={() => setOdFiles(null)}>
          {odFiles.length === 0 ? (
            <div className="text-sm text-slate-500">No se encontraron archivos IFC, GLB o FBX en la carpeta (se revisan 4 niveles de subcarpetas).</div>
          ) : (
            <>
              <ul className="divide-y max-h-[55vh] overflow-auto text-sm">
                {odFiles.map((f) => (
                  <li key={f.path} className="py-1.5 flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={odSel.has(f.path)}
                      onChange={(e) => {
                        const n = new Set(odSel);
                        e.target.checked ? n.add(f.path) : n.delete(f.path);
                        setOdSel(n);
                      }}
                    />
                    <span className="flex-1 min-w-0 truncate" title={f.path}>{f.path}</span>
                    <span className="text-xs text-slate-500 whitespace-nowrap">{(f.size / 1e6).toFixed(0)} MB · {new Date(f.modified).toLocaleDateString('es-MX')}</span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-end mt-3">
                <Button
                  disabled={!odSel.size}
                  onClick={async () => {
                    const chosen = odFiles.filter((f) => odSel.has(f.path));
                    setOdFiles(null);
                    const fl: File[] = [];
                    for (const c of chosen) fl.push(await c.handle.getFile());
                    loadFiles(fl);
                  }}
                >
                  Cargar {odSel.size || ''} modelo(s)
                </Button>
              </div>
            </>
          )}
        </Modal>
      )}

      {showLib && (
        <Modal title="Biblioteca de modelos del proyecto" onClose={() => setShowLib(false)}>
          {library.length === 0 ? (
            <div className="text-sm text-slate-500">
              No hay modelos en la biblioteca.{' '}
              <button className="text-blue-600 font-semibold" onClick={() => navigate({ page: 'project', id: project.id, tab: 'modelos' })}>Agregar modelos</button>
            </div>
          ) : (
            <ul className="divide-y">
              {library.map((m) => (
                <li key={m.id} className="py-2 flex items-center gap-2 text-sm">
                  <Box className="w-4 h-4 text-violet-600" />
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{m.name}</div>
                    <div className="text-xs text-slate-500">{m.discipline ?? '—'} · {m.format.toUpperCase()} {m.version_label ? `· ${m.version_label}` : ''}</div>
                  </div>
                  <Button size="sm" onClick={() => loadFromLibrary(m)}>Cargar</Button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}

      {saveOpen && (
        <SaveRoundModal
          tests={tests}
          onClose={() => setSaveOpen(false)}
          snapshot={async (r) => {
            focus(r, true);
            await new Promise((res) => requestAnimationFrame(() => res(null)));
            return viewerRef.current!.snapshot(800, 500);
          }}
          onSaved={async (roundId) => {
            setSaveOpen(false);
            await reloadRounds();
            navigate({ page: 'project', id: project.id, tab: 'detective', arg: roundId });
          }}
          models={models}
          archive={archive}
        />
      )}
    </div>
  );
}

function SaveRoundModal({
  tests,
  onClose,
  snapshot,
  onSaved,
  models,
  archive,
}: {
  tests: ClashTest[];
  onClose: () => void;
  snapshot: (r: ClashResult) => Promise<Blob>;
  onSaved: (roundId: string) => void;
  models: LoadedModel[];
  archive: ReturnType<typeof useArchive>;
}) {
  const { project, rounds, toast } = useProject();
  const num = nextRoundNumber(rounds);
  const [meta, setMeta] = useState({
    number: num,
    name: `Ronda ${num} (web)`,
    issuedAt: new Date().toISOString().slice(0, 10),
    notes: `Modelos: ${models.map((m) => `${m.discipline ? m.discipline + ' ' : ''}${m.name}`).join(', ')}`,
    shots: true,
    toArchive: !!archive.handle,
    copyModels: true,
    toCloud: true,
  });
  const total = tests.reduce((s, t) => s + t.results.length, 0);
  const [progress, setProgress] = useState<{ msg: string; pct: number } | null>(null);
  const MAX_SHOTS = 400;

  const save = async () => {
    if (rounds.some((r) => r.number === meta.number)) return toast.err(`Ya existe la ronda R${meta.number}.`);
    const archiveOk = meta.toArchive && archive.handle ? await ensurePermission(archive.handle, true) : false;
    try {
      // Estados: lo que ya existía en la ronda previa pasa a "activa"
      const prev = rounds[rounds.length - 1];
      const prevKeys = new Set<string>();
      if (prev) {
        const data = await fetchAll<{ clash_key: string }>((a, b) => supabase.from('clashes').select('clash_key').eq('round_id', prev.id).range(a, b));
        data.forEach((d) => prevKeys.add(d.clash_key));
      }
      let work = tests.map((t) => resummarize({ ...t, results: t.results.map((r) => ({ ...r, status: prevKeys.has(clashMatchKey(r)) ? 'active' : 'new' })) }));

      const imageMap: ImageMap = {};
      if (meta.shots) {
        const flat = work.flatMap((t) => t.results).slice(0, MAX_SHOTS);
        for (let i = 0; i < flat.length; i++) {
          const r = flat[i];
          const blob = await snapshot(r);
          const file = new File([blob], `${r.guid}.jpg`, { type: 'image/jpeg' });
          const url = URL.createObjectURL(file);
          imageMap[r.guid] = { url, file, name: file.name };
          r.imageUrl = url;
          r.imageName = file.name;
          r.hasCustomImage = true;
          if (i % 5 === 0) setProgress({ msg: `Generando capturas ${i + 1}/${flat.length}…`, pct: (i / flat.length) * 30 });
        }
      }
      const round = await saveRound({
        projectId: project.id,
        number: meta.number,
        name: meta.name,
        issuedAt: meta.issuedAt,
        notes: meta.notes,
        source: 'web',
        tests: work,
        imageMap,
        disciplines: project.disciplines,
        onProgress: (msg, pct) => setProgress({ msg, pct: 30 + pct * 0.7 }),
      });
      let where = '';
      if (archiveOk) {
        try {
          where = await writeRoundArchive(archive.handle, {
            round,
            projectName: project.name,
            images: Object.values(imageMap).map((e) => ({ name: e.name, blob: e.file! })),
            models: meta.copyModels ? models.filter((m) => m.source).map((m) => ({ name: m.fileName || `${m.name}.${m.format}`, blob: m.source! })) : [],
            tests: work,
            onProgress: (msg, pct) => setProgress({ msg, pct }),
          });
        } catch (e: any) {
          toast.err(`La ronda se guardó en la nube, pero falló la copia en OneDrive: ${e.message}`);
        }
      }
      try {
        const folder = roundFolderName(round);
        const list = await uploadRoundModels(
          project.id,
          round.id,
          models
            .filter((m) => m.source)
            .map((m) => {
              const name = m.fileName || `${m.name}.${m.format}`;
              return { name, blob: m.source!, discipline: m.discipline || null, archive_path: where && meta.copyModels ? `RONDAS/${folder}/MODELOS/${safeName(name)}` : null };
            }),
          meta.toCloud,
          (msg, pct) => setProgress({ msg, pct })
        );
        await setRoundModels(round.id, list);
      } catch (e: any) {
        toast.err(`La ronda se guardó, pero falló el registro de modelos: ${e.message}`);
      }
      Object.values(imageMap).forEach((e) => URL.revokeObjectURL(e.url));
      toast.ok(`Ronda R${meta.number} guardada con ${total} interferencias.` + (where ? ` Copia en ${archive.handle.name}\\${where}` : ''));
      onSaved(round.id);
    } catch (e) {
      setProgress(null);
      toast.err(e);
    }
  };

  return (
    <Modal title="Guardar detección como ronda" onClose={progress ? () => undefined : onClose}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-3 gap-2">
          <Field label="Número"><input type="number" className={inputCls} value={meta.number} onChange={(e) => setMeta({ ...meta, number: +e.target.value })} /></Field>
          <div className="col-span-2"><Field label="Nombre"><input className={inputCls} value={meta.name} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field></div>
        </div>
        <Field label="Fecha"><input type="date" className={inputCls} value={meta.issuedAt} onChange={(e) => setMeta({ ...meta, issuedAt: e.target.value })} /></Field>
        <Field label="Notas"><textarea rows={3} className={inputCls} value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={meta.shots} onChange={(e) => setMeta({ ...meta, shots: e.target.checked })} />
          Generar captura 3D de cada interferencia {total > MAX_SHOTS ? `(primeras ${MAX_SHOTS})` : ''}
        </label>
        {archive.handle ? (
          <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm flex flex-col gap-1.5">
            <label className="flex items-center gap-2 font-semibold text-sky-900">
              <input type="checkbox" checked={meta.toArchive} onChange={(e) => setMeta({ ...meta, toArchive: e.target.checked })} />
              Guardar copia en OneDrive ({archive.handle.name}\RONDAS)
            </label>
            {meta.toArchive && (
              <label className="flex items-center gap-2 text-xs text-sky-900 pl-6">
                <input type="checkbox" checked={meta.copyModels} onChange={(e) => setMeta({ ...meta, copyModels: e.target.checked })} />
                Copiar los modelos usados ({(models.reduce((s, m) => s + (m.source?.size ?? 0), 0) / 1e6).toFixed(0)} MB)
              </label>
            )}
          </div>
        ) : (
          <div className="text-xs text-slate-400">Sin carpeta de OneDrive vinculada: la ronda se guardará solo en la nube.</div>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={meta.toCloud} onChange={(e) => setMeta({ ...meta, toCloud: e.target.checked })} />
          Subir a la nube los modelos de hasta 50 MB (para verlos en el Clash Detective desde cualquier equipo)
        </label>
        <div className="text-xs text-slate-500">
          {tests.length} test(s) · {total} interferencias. Las que ya existían en la ronda anterior se marcan como «Activas»; las demás como «Nuevas».
        </div>
        {progress && <Progress pct={progress.pct} label={progress.msg} />}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={!!progress}>Cancelar</Button>
          <Button onClick={save} loading={!!progress}><Save className="w-4 h-4" /> Guardar</Button>
        </div>
      </div>
    </Modal>
  );
}
