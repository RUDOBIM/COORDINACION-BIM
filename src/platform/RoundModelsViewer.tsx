import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ClashItem, ClashResult } from '../types';
import type { RoundModel } from './types';
import { Viewer3D } from './three/Viewer3D';
import { disposeModel, fetchWithProgress, loadModelBuffer, MODEL_ACCEPT, type LoadedElement, type LoadedModel } from './three/modelLoaders';
import { nwToScene } from './three/clashEngine';
import { ensurePermission, getLinkedFolder } from './archive';
import { supabase } from './supabase';
import { ModelTransformControl } from './ModelTransformControl';
import { Box, CloudDownload, Eye, EyeOff, FolderOpen, Layers, Loader2, Maximize, Plus, AlertTriangle } from 'lucide-react';

export interface ModelsViewerProps {
  projectId: string;
  roundId: string;
  roundModels: RoundModel[];
  clashes: ClashResult[];
  selectedClash: ClashResult | null;
  onSelectClash: (c: ClashResult) => void;
  units?: string;
}

/** Modelos cargados por ronda: se conservan al cambiar de modo de vista. */
const sessionCache = new Map<string, LoadedModel[]>();

const UNIT_TO_M: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001, ft: 0.3048, in: 0.0254, feet: 0.3048, inches: 0.0254 };

/** Claves con que un elemento puede aparecer en un reporte de Navisworks. */
function elementKeys(e: LoadedElement): string[] {
  const keys = new Set<string>();
  const add = (v?: string | null) => {
    if (!v) return;
    const s = String(v).trim();
    if (!s) return;
    keys.add(s.toLowerCase());
    const tail = s.split(':').pop()!.replace(/#\d+$/, '');
    keys.add(tail.toLowerCase());
    const digits = tail.replace(/\D/g, '');
    if (digits.length >= 4) keys.add(digits);
  };
  add(e.guid);
  e.props.forEach((p) => {
    if (/^(tag|element ?id|elementid|id|uniqueid|unique id|globalid|ifcguid|guid|ifc guid)$/i.test(p.name.trim())) add(p.value);
  });
  const m = e.name.match(/(\d{4,})\s*\]?\s*$/);
  if (m) keys.add(m[1]);
  return [...keys];
}

function itemKeys(it?: ClashItem): string[] {
  if (!it) return [];
  const out: string[] = [];
  [it.guid, it.id, it.elementId].forEach((v) => {
    if (!v) return;
    const s = String(v).trim();
    out.push(s.toLowerCase());
    const d = s.replace(/\D/g, '');
    if (d.length >= 4) out.push(d);
  });
  return out;
}

export function RoundModelsViewer({ projectId, roundId, roundModels, clashes, selectedClash, onSelectClash, units }: ModelsViewerProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer3D | null>(null);
  const [models, setModels] = useState<LoadedModel[]>(() => sessionCache.get(roundId) ?? []);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<{ msg: string; pct: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [ghost, setGhost] = useState(true);
  const [notFound, setNotFound] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);
  const autoTried = useRef(false);

  useEffect(() => {
    const v = new Viewer3D(hostRef.current!);
    viewerRef.current = v;
    (sessionCache.get(roundId) ?? []).forEach((m) => v.addModel(m));
    if (sessionCache.get(roundId)?.length) setTimeout(() => v.fitAll(), 30);
    return () => v.dispose();
  }, [roundId]);

  useEffect(() => {
    sessionCache.set(roundId, models);
  }, [models, roundId]);

  // índice de elementos
  const index = useMemo(() => {
    const map = new Map<string, LoadedElement>();
    models.forEach((m) => m.elements.forEach((e) => elementKeys(e).forEach((k) => !map.has(k) && map.set(k, e))));
    return map;
  }, [models, models.map((m) => m.transform?.scale).join()]);

  const find = (it?: ClashItem) => {
    for (const k of itemKeys(it)) {
      const e = index.get(k);
      if (e) return e;
    }
    return undefined;
  };

  // clic en un elemento → interferencia que lo contiene
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    v.onPick = (el) => {
      if (!el) return;
      const keys = new Set(elementKeys(el));
      const c = clashes.find((x) => itemKeys(x.item1).some((k) => keys.has(k)) || itemKeys(x.item2).some((k) => keys.has(k)));
      if (c) onSelectClash(c);
    };
  }, [clashes, index]);

  const addModel = (m: LoadedModel) => {
    setModels((prev) => {
      if (prev.some((p) => p.name === m.name)) return prev;
      m.id = m.name;
      m.elements.forEach((e) => (e.modelId = m.id));
      viewerRef.current?.addModel(m);
      if (prev.length === 0) setTimeout(() => viewerRef.current?.fitAll(), 30);
      return [...prev, m];
    });
  };

  const loadBuffer = async (buf: ArrayBuffer, name: string, discipline = '') => {
    const m = await loadModelBuffer(buf, name, name, discipline, (msg, pct) => setLoading({ msg: `${name}: ${msg}`, pct: pct ?? 60 }));
    addModel(m);
  };

  const loadFiles = async (files: File[]) => {
    const errs: string[] = [];
    for (const f of files) {
      if (!/\.(ifc|glb|gltf|fbx|nwc|nwd)$/i.test(f.name)) continue;
      try {
        setLoading({ msg: `Leyendo ${f.name}…`, pct: 5 });
        await loadBuffer(await f.arrayBuffer(), f.name);
      } catch (e: any) {
        errs.push(`${f.name}: ${e.message}`);
      }
    }
    setErrors(errs);
    setLoading(null);
  };

  const viewable = roundModels.filter((m) => /^(ifc|glb|gltf|fbx)$/.test(m.format));
  const pending = viewable.filter((m) => !models.some((x) => x.name === m.name.replace(/\.[^.]+$/, '')));

  /** Carga los modelos registrados en la ronda: nube primero, luego carpeta de OneDrive vinculada. */
  const loadRoundModels = async (withGesture: boolean) => {
    const errs: string[] = [];
    let folder: any = null;
    for (const rm of pending) {
      try {
        let buf: ArrayBuffer | null = null;
        if (rm.storage_path) {
          setLoading({ msg: `Descargando ${rm.name}…`, pct: 5 });
          const { data, error } = await supabase.storage.from('models').createSignedUrl(rm.storage_path, 3600);
          if (error) throw error;
          buf = await fetchWithProgress(data.signedUrl, (msg, pct) => setLoading({ msg: `${rm.name}: ${msg}`, pct: pct ?? 20 }));
        } else if (rm.archive_path && withGesture) {
          if (!folder) {
            folder = await getLinkedFolder(projectId);
            if (!folder) throw new Error('vincula la carpeta de OneDrive del proyecto (pestaña Rondas) o elige la carpeta de modelos a mano.');
            if (!(await ensurePermission(folder, false))) throw new Error('no se concedió permiso para leer la carpeta de OneDrive.');
          }
          let dir = folder;
          const parts = rm.archive_path.split(/[\\/]/).filter(Boolean);
          for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
          const file: File = await (await dir.getFileHandle(parts[parts.length - 1])).getFile();
          setLoading({ msg: `Leyendo ${rm.name} desde OneDrive…`, pct: 10 });
          buf = await file.arrayBuffer();
        } else continue;
        await loadBuffer(buf, rm.name, rm.discipline ?? '');
      } catch (e: any) {
        errs.push(`${rm.name}: ${e.message}`);
      }
    }
    setErrors(errs);
    setLoading(null);
  };

  // carga automática de lo que está en la nube
  useEffect(() => {
    if (autoTried.current) return;
    autoTried.current = true;
    if (pending.some((m) => m.storage_path)) loadRoundModels(false);
  }, []);

  // resaltar la interferencia seleccionada
  useEffect(() => {
    const v = viewerRef.current;
    if (!v || !models.length) return;
    const factor = UNIT_TO_M[(units || 'm').toLowerCase()] ?? 1;
    const pts = clashes
      .filter((c) => c.clashPoint)
      .map((c) => ({
        p: nwToScene({ x: c.clashPoint!.x * factor, y: c.clashPoint!.y * factor, z: c.clashPoint!.z * factor }),
        color: c.id === selectedClash?.id ? 0xf59e0b : 0xdc2626,
        active: c.id === selectedClash?.id,
      }));
    if (!selectedClash) {
      v.clearHighlight();
      v.setMarkers(pts, 0.12);
      return;
    }
    const a = find(selectedClash.item1);
    const b = find(selectedClash.item2);
    v.highlight([a && { el: a, color: 0xef4444 }, b && { el: b, color: 0x22c55e }].filter(Boolean) as any, ghost && !!(a || b));
    if (a || b) {
      const box = new THREE.Box3();
      if (a) box.union(a.box);
      if (b) box.union(b.box);
      v.fitBox(box, 1.6);
      setNotFound(!a || !b ? `No se encontró ${!a ? `el elemento 1 (${selectedClash.item1?.itemName ?? ''})` : `el elemento 2 (${selectedClash.item2?.itemName ?? ''})`} en los modelos cargados.` : '');
      v.setMarkers([], 0.1);
    } else {
      setNotFound('Los elementos de esta interferencia no están en los modelos cargados (se buscan por Element ID / GUID). Se muestra su punto de choque.');
      v.setMarkers(pts, 0.12);
      const sel = pts.find((p) => p.active);
      if (sel) v.fitBox(new THREE.Box3().setFromCenterAndSize(sel.p, new THREE.Vector3(6, 6, 6)));
    }
  }, [selectedClash?.id, models, index, ghost]);

  return (
    <div className="h-full w-full flex flex-col rounded-lg overflow-hidden border border-slate-800 bg-slate-900">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-slate-900 text-white text-xs border-b border-slate-800">
        <Layers className="w-4 h-4 text-cyan-300" />
        <span className="font-bold">Modelos de la ronda</span>
        {pending.length > 0 && (
          <button onClick={() => loadRoundModels(true)} className="flex items-center gap-1 bg-blue-600 hover:bg-blue-700 rounded px-2 py-1 font-semibold">
            <CloudDownload className="w-3.5 h-3.5" /> Cargar modelos de la ronda ({pending.length})
          </button>
        )}
        <button onClick={() => dirRef.current?.click()} className="flex items-center gap-1 bg-slate-700 hover:bg-slate-600 rounded px-2 py-1">
          <FolderOpen className="w-3.5 h-3.5" /> Carpeta de modelos
        </button>
        <button onClick={() => fileRef.current?.click()} className="flex items-center gap-1 bg-slate-700 hover:bg-slate-600 rounded px-2 py-1">
          <Plus className="w-3.5 h-3.5" /> Archivos
        </button>
        <input ref={fileRef} type="file" multiple accept={MODEL_ACCEPT} className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; loadFiles(fl); }} />
        <input ref={dirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; loadFiles(fl); }} />
        <span className="mx-1 h-4 w-px bg-slate-700" />
        <button onClick={() => viewerRef.current?.fitAll()} className="flex items-center gap-1 hover:bg-slate-700 rounded px-2 py-1"><Maximize className="w-3.5 h-3.5" /> Ajustar</button>
        <label className="flex items-center gap-1"><input type="checkbox" checked={ghost} onChange={(e) => setGhost(e.target.checked)} /> Atenuar el resto</label>
        <div className="flex flex-wrap gap-1 ml-auto">
          {models.map((m) => (
            <span key={m.id} className="flex items-center gap-1 bg-slate-800 rounded px-1.5 py-0.5">
              <button title="Mostrar/ocultar" onClick={() => {
                const h = new Set(hidden);
                h.has(m.id) ? h.delete(m.id) : h.add(m.id);
                setHidden(h);
                viewerRef.current?.setModelVisible(m.id, !h.has(m.id));
              }}>
                {hidden.has(m.id) ? <EyeOff className="w-3 h-3 text-slate-500" /> : <Eye className="w-3 h-3" />}
              </button>
              <Box className="w-3 h-3 text-cyan-300" /> {m.name}
              {m.format === 'fbx' && <ModelTransformControl dark model={m} onChange={() => { setModels((p) => [...p]); viewerRef.current?.fitAll(); }} />}
              <button title="Quitar" className="text-slate-500 hover:text-red-400" onClick={() => {
                viewerRef.current?.removeModel(m.id);
                disposeModel(m);
                setModels((p) => p.filter((x) => x.id !== m.id));
              }}>×</button>
            </span>
          ))}
        </div>
      </div>
      {(errors.length > 0 || notFound) && (
        <div className="px-3 py-1.5 bg-amber-950/60 text-amber-200 text-[11px] flex flex-col gap-0.5 border-b border-amber-900">
          {notFound && models.length > 0 && <span className="flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> {notFound}</span>}
          {errors.map((e) => <span key={e}>{e}</span>)}
        </div>
      )}
      <div className="relative flex-1 min-h-0">
        <div ref={hostRef} className="absolute inset-0" />
        {loading && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-slate-900/90 text-white text-xs rounded-lg px-4 py-2 flex items-center gap-2 shadow">
            <Loader2 className="w-4 h-4 animate-spin" /> {loading.msg}
          </div>
        )}
        {!models.length && !loading && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="text-center text-slate-400 text-sm max-w-md px-6">
              <Box className="w-10 h-10 mx-auto mb-2 text-slate-500" />
              {viewable.length > 0
                ? `Esta ronda tiene ${viewable.length} modelo(s) registrados. Pulsa «Cargar modelos de la ronda».`
                : 'Esta ronda no tiene modelos registrados. Elige la carpeta de modelos (IFC, GLB o FBX) para verlos y resaltar las interferencias.'}
            </div>
          </div>
        )}
        {selectedClash && models.length > 0 && (
          <div className="absolute bottom-2 left-2 bg-slate-900/90 text-white text-[11px] rounded px-2 py-1 flex gap-3">
            <span><span className="inline-block w-2 h-2 rounded-full bg-red-500 mr-1" />{selectedClash.item1?.itemName}</span>
            <span><span className="inline-block w-2 h-2 rounded-full bg-green-500 mr-1" />{selectedClash.item2?.itemName}</span>
          </div>
        )}
      </div>
    </div>
  );
}
