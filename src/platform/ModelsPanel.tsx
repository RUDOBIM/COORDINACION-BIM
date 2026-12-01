import React, { useEffect, useRef, useState } from 'react';
import { useProject } from './ProjectShell';
import { addModelFromFile, addModelFromUrl, deleteModel, listModels, modelUrl } from './api';
import type { ModelRecord } from './types';
import { Button, Card, Empty, Field, inputCls, Modal, Progress } from './ui';
import { navigate } from './PlatformApp';
import { Box, Cpu, Eye, Link2, Trash2, Upload, X, Maximize } from 'lucide-react';
import { ModelTransformControl } from './ModelTransformControl';

const MAX_UPLOAD = 50 * 1024 * 1024;

export function ModelsPanel() {
  const { project, canCoordinate, toast } = useProject();
  const [models, setModels] = useState<ModelRecord[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<ModelRecord | null>(null);
  const load = () => listModels(project.id).then(setModels).catch(toast.err);
  useEffect(() => {
    load();
  }, []);

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 flex flex-col gap-4">
      <Card
        title="Biblioteca de modelos (IFC / GLB / FBX)"
        icon={<Box className="w-4 h-4 text-blue-600" />}
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => navigate({ page: 'project', id: project.id, tab: 'generar' })}>
              <Cpu className="w-3.5 h-3.5" /> Usar en «Generar»
            </Button>
            {canCoordinate && (
              <Button size="sm" onClick={() => setAdding(true)}>
                <Upload className="w-3.5 h-3.5" /> Agregar modelo
              </Button>
            )}
          </>
        }
      >
        {models === null ? null : models.length === 0 ? (
          <Empty icon={<Box className="w-12 h-12" />} title="Sin modelos registrados">
            Registra los modelos de cada disciplina: súbelos (hasta 50 MB) o pega el enlace donde ya los publicas (por ejemplo tu repositorio de GitHub Pages en
            modelos.bimloading.com). Así cualquier coordinador del proyecto puede cargarlos en el visor o en la detección.
          </Empty>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b">
                <th className="py-2">Modelo</th>
                <th>Disciplina</th>
                <th>Formato</th>
                <th>Versión</th>
                <th>Origen</th>
                <th className="text-right">Tamaño</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {models.map((m) => (
                <tr key={m.id} className="border-b last:border-0">
                  <td className="py-2 font-semibold">{m.name}</td>
                  <td>{m.discipline ?? '—'}</td>
                  <td className="uppercase text-xs">{m.format}</td>
                  <td className="text-xs">{m.version_label ?? '—'}</td>
                  <td className="text-xs">{m.external_url ? <span title={m.external_url} className="text-blue-600">Enlace</span> : 'Nube del proyecto'}</td>
                  <td className="text-right text-xs tabular-nums">{m.size_bytes ? `${(m.size_bytes / 1e6).toFixed(1)} MB` : '—'}</td>
                  <td className="text-right whitespace-nowrap">
                    <Button size="sm" variant="outline" onClick={() => setViewing(m)}><Eye className="w-3.5 h-3.5" /> Ver</Button>
                    {canCoordinate && (
                      <button
                        className="ml-1 p-1 text-slate-400 hover:text-red-600 align-middle"
                        onClick={async () => {
                          if (!confirm(`¿Quitar "${m.name}" de la biblioteca?${m.storage_path ? ' El archivo subido se eliminará.' : ''}`)) return;
                          await deleteModel(m).catch(toast.err);
                          load();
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
        )}
      </Card>
      {adding && <AddModelModal onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}
      {viewing && <ModelViewerModal model={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function AddModelModal({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const { project, toast } = useProject();
  const [mode, setMode] = useState<'file' | 'url'>('url');
  const [file, setFile] = useState<File | null>(null);
  const [f, setF] = useState({ name: '', url: '', discipline: '', version: '' });
  const [busy, setBusy] = useState('');

  return (
    <Modal title="Agregar modelo" onClose={onClose}>
      <div className="flex gap-1 mb-4 bg-slate-100 rounded-lg p-1">
        <button className={`flex-1 py-1.5 rounded-md text-sm font-semibold ${mode === 'url' ? 'bg-white shadow' : 'text-slate-500'}`} onClick={() => setMode('url')}>
          <Link2 className="w-3.5 h-3.5 inline mr-1" /> Enlace (cualquier tamaño)
        </button>
        <button className={`flex-1 py-1.5 rounded-md text-sm font-semibold ${mode === 'file' ? 'bg-white shadow' : 'text-slate-500'}`} onClick={() => setMode('file')}>
          <Upload className="w-3.5 h-3.5 inline mr-1" /> Subir (≤ 50 MB)
        </button>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            if (mode === 'file') {
              if (!file) return;
              if (file.size > MAX_UPLOAD) return toast.err('El archivo supera 50 MB. Publícalo en GitHub Pages u otro servidor y regístralo como enlace.');
              await addModelFromFile(project.id, file, f.discipline, f.version, setBusy);
            } else {
              await addModelFromUrl(project.id, f.name || f.url.split('/').pop()!.replace(/\.[^.]+$/, ''), f.url, f.discipline, f.version);
            }
            onAdded();
          } catch (err) {
            toast.err(err);
          } finally {
            setBusy('');
          }
        }}
      >
        {mode === 'file' ? (
          <Field label="Archivo IFC / GLB / FBX" hint="NWC/NWD: expórtalo antes a FBX desde Navisworks (Output → Export Scene → FBX).">
            <input type="file" accept=".ifc,.glb,.gltf,.fbx,.nwc,.nwd" className={inputCls} onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
          </Field>
        ) : (
          <>
            <Field label="URL directa del archivo" hint="Debe ser un enlace directo al .glb/.ifc con CORS habilitado (GitHub Pages funciona; los enlaces «insertar» de OneDrive no).">
              <input type="url" className={inputCls} placeholder="https://modelos.bimloading.com/proyecto/HVAC.glb (o .ifc / .fbx)" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} required />
            </Field>
            <Field label="Nombre"><input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          </>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Disciplina">
            <select className={inputCls} value={f.discipline} onChange={(e) => setF({ ...f, discipline: e.target.value })}>
              <option value="">—</option>
              {project.disciplines.map((d) => <option key={d}>{d}</option>)}
            </select>
          </Field>
          <Field label="Versión"><input className={inputCls} placeholder="v03 / 2026-11-30" value={f.version} onChange={(e) => setF({ ...f, version: e.target.value })} /></Field>
        </div>
        {busy && <Progress pct={60} label={busy} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button loading={!!busy}>Agregar</Button>
        </div>
      </form>
    </Modal>
  );
}

function ModelViewerModal({ model, onClose }: { model: ModelRecord; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<any>(null);
  const [state, setState] = useState<{ msg: string; pct: number } | null>({ msg: 'Preparando visor…', pct: 2 });
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [loaded, setLoaded] = useState<any>(null);
  const [, force] = useState(0);

  useEffect(() => {
    let disposed = false;
    (async () => {
      try {
        const [{ Viewer3D }, loaders] = await Promise.all([import('./three/Viewer3D'), import('./three/modelLoaders')]);
        if (disposed) return;
        const v = new Viewer3D(host.current!);
        viewerRef.current = v;
        v.onPick = (el) => setInfo(el ? `${el.name} · ${el.category}${el.level ? ' · ' + el.level : ''}` : '');
        const url = await modelUrl(model);
        const buf = await loaders.fetchWithProgress(url, (msg, pct) => setState({ msg, pct: pct ?? 20 }));
        const m = await loaders.loadModelBuffer(buf, `${model.name}.${model.format}`, model.id, model.discipline ?? '', (msg, pct) => setState({ msg, pct: pct ?? 60 }));
        if (disposed) return;
        v.addModel(m);
        v.fitAll();
        setLoaded(m);
        setInfo(`${m.elements.length.toLocaleString()} elementos · ${m.categories.length} categorías`);
        setState(null);
      } catch (e: any) {
        setErr(e.message);
        setState(null);
      }
    })();
    return () => {
      disposed = true;
      viewerRef.current?.dispose();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[200] bg-slate-900/70 flex flex-col p-3 sm:p-6">
      <div className="bg-slate-900 text-white rounded-t-xl px-4 py-2 flex items-center justify-between">
        <div className="font-semibold">{model.name} <span className="text-xs text-slate-400">{model.discipline} · {model.format.toUpperCase()}</span></div>
        <div className="flex items-center gap-2">
          {loaded && (
            <ModelTransformControl dark model={loaded} onChange={() => { viewerRef.current?.fitAll(); force((x) => x + 1); }} />
          )}
          <button className="p-1 hover:bg-slate-700 rounded" title="Ajustar" onClick={() => viewerRef.current?.fitAll()}><Maximize className="w-4 h-4" /></button>
          <button className="p-1 hover:bg-slate-700 rounded" onClick={onClose}><X className="w-5 h-5" /></button>
        </div>
      </div>
      <div className="relative flex-1 bg-slate-200 rounded-b-xl overflow-hidden">
        <div ref={host} className="absolute inset-0" />
        {state && <div className="absolute inset-x-0 top-1/2 mx-auto w-80"><Progress pct={state.pct} label={state.msg} /></div>}
        {err && <div className="absolute inset-0 flex items-center justify-center text-red-700 text-sm p-6 text-center">{err}</div>}
        {info && <div className="absolute bottom-2 left-2 bg-white/90 rounded px-2 py-1 text-xs">{info}</div>}
      </div>
    </div>
  );
}
