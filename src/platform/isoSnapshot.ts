/**
 * Vista isométrica de los modelos de una ronda con las esferas de interferencias por estatus,
 * para el reporte ejecutivo. Usa los mismos modelos de la sesión (si ya se abrieron en el Detective)
 * o los descarga de la nube.
 */
import * as THREE from 'three';
import type { ClashResult, ClashTest } from '../types';
import type { Round } from './types';
import { Viewer3D } from './three/Viewer3D';
import { fetchWithProgress, loadModelBuffer, type LoadedElement, type LoadedModel } from './three/modelLoaders';
import { nwToScene } from './three/clashEngine';
import { supabase } from './supabase';
import { sessionCache, elementKeys, itemKeys } from './roundModelStore';

export const ISO_STATUS: Record<string, { label: string; color: string }> = {
  new: { label: 'Nuevo (New)', color: '#ef4444' },
  active: { label: 'Activo (Active)', color: '#0ea5e9' },
  reviewed: { label: 'Revisado (Reviewed)', color: '#f97316' },
  approved: { label: 'Aprobado (Approved)', color: '#22c55e' },
  resolved: { label: 'Resuelto (Resolved)', color: '#eab308' },
};
const UNIT_TO_M: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001, ft: 0.3048, in: 0.0254, feet: 0.3048, inches: 0.0254 };

export interface IsoView {
  src: string; // data URL
  legend: { key: string; label: string; color: string; count: number }[];
  placed: number; // esferas dibujadas
  total: number;
}

const cache = new Map<string, IsoView>();

/** Descarga (si hace falta) los modelos visibles de la ronda que están en la nube. */
async function roundModels(round: Round, onMsg: (m: string) => void): Promise<LoadedModel[]> {
  const have = sessionCache.get(round.id) ?? [];
  const out = [...have];
  const viewable = (round.models ?? []).filter((m) => /^(ifc|glb|gltf|fbx)$/.test(m.format) && m.storage_path);
  for (const rm of viewable) {
    const name = rm.name.replace(/\.[^.]+$/, '');
    if (out.some((x) => x.name === name)) continue;
    onMsg(`Descargando ${rm.name}…`);
    const { data, error } = await supabase.storage.from('models').createSignedUrl(rm.storage_path!, 3600);
    if (error) throw error;
    const buf = await fetchWithProgress(data.signedUrl, (msg) => onMsg(`${rm.name}: ${msg}`));
    const m = await loadModelBuffer(buf, rm.name, rm.name, rm.discipline ?? '', (msg) => onMsg(`${rm.name}: ${msg}`));
    m.id = m.name;
    m.elements.forEach((e) => (e.modelId = m.id));
    out.push(m);
  }
  // se comparten con el visor del Detective (no se vuelven a descargar)
  sessionCache.set(round.id, out);
  return out;
}

/** Posición de cada interferencia en la escena (misma lógica de alineación que el visor). */
function clashPositions(clashes: ClashResult[], models: LoadedModel[], units: string) {
  const factor = UNIT_TO_M[(units || 'm').toLowerCase()] ?? 1;
  const index = new Map<string, LoadedElement>();
  models.forEach((m) => m.elements.forEach((e) => elementKeys(e).forEach((k) => !index.has(k) && index.set(k, e))));
  const find = (it?: ClashResult['item1']) => {
    for (const k of itemKeys(it)) {
      const e = index.get(k);
      if (e) return e;
    }
    return null;
  };
  const d: THREE.Vector3[] = [];
  for (const c of clashes) {
    if (!c.clashPoint || d.length >= 200) continue;
    const a = find(c.item1),
      b = find(c.item2);
    if (!a && !b) continue;
    const box = new THREE.Box3();
    if (a && b) box.copy(a.box).intersect(b.box);
    if (box.isEmpty()) {
      box.makeEmpty();
      if (a) box.union(a.box);
      if (b) box.union(b.box);
    }
    const p = nwToScene({ x: c.clashPoint.x * factor, y: c.clashPoint.y * factor, z: c.clashPoint.z * factor });
    d.push(box.getCenter(new THREE.Vector3()).sub(p));
  }
  let cal = new THREE.Vector3();
  if (d.length >= 2) {
    const med = (k: 'x' | 'y' | 'z') => d.map((v) => v[k]).sort((x, y) => x - y)[Math.floor(d.length / 2)];
    const v = new THREE.Vector3(med('x'), med('y'), med('z'));
    if (v.length() > 0.5) cal = v;
  }
  const pos = new Map<string, THREE.Vector3>();
  clashes.forEach((c) => {
    if (c.clashPoint) pos.set(c.id, nwToScene({ x: c.clashPoint.x * factor, y: c.clashPoint.y * factor, z: c.clashPoint.z * factor }).add(cal));
    else {
      const a = find(c.item1),
        b = find(c.item2);
      if (a || b) {
        const box = new THREE.Box3();
        if (a) box.union(a.box);
        if (b) box.union(b.box);
        pos.set(c.id, box.getCenter(new THREE.Vector3()));
      }
    }
  });
  return pos;
}

/**
 * Genera (o devuelve de caché) la vista isométrica. `widthPx` es el ancho del contenido de la página.
 * Devuelve null si la ronda no tiene modelos visibles en la nube.
 */
export async function makeIsoView(round: Round, tests: ClashTest[], widthPx: number, onMsg: (m: string) => void): Promise<IsoView | null> {
  const key = `${round.id}|${widthPx}`;
  if (cache.has(key)) return cache.get(key)!;
  const hasCloud = (round.models ?? []).some((m) => /^(ifc|glb|gltf|fbx)$/.test(m.format) && m.storage_path);
  if (!hasCloud && !(sessionCache.get(round.id) ?? []).length) return null;

  const models = await roundModels(round, onMsg);
  if (!models.length) return null;
  onMsg('Generando vista isométrica…');

  const clashes = tests.flatMap((t) => t.results);
  const pos = clashPositions(clashes, models, tests[0]?.units ?? 'm');

  const W = Math.round(widthPx * 2);
  const H = Math.round(W * 0.56);
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${W / 2}px;height:${H / 2}px;`;
  document.body.appendChild(host);
  const v = new Viewer3D(host);
  try {
    models.forEach((m) => v.addModel(m));
    const box = new THREE.Box3();
    models.forEach((m) => m.root.visible && box.expandByObject(m.root));
    const size = box.isEmpty() ? 20 : box.getSize(new THREE.Vector3()).length();
    const r = Math.max(0.2, size / 120);
    v.highlight([], true); // modelo atenuado para que destaquen las esferas
    v.setMarkers(
      clashes
        .filter((c) => pos.has(c.id))
        .map((c) => ({ id: c.id, p: pos.get(c.id)!, color: new THREE.Color(ISO_STATUS[c.status]?.color ?? '#94a3b8').getHex(), size: r, opacity: 0.9 }))
    );
    // cámara isométrica (sureste, 35° de elevación), con lente cerrada para aplanar la perspectiva
    v.camera.fov = 22;
    const c = box.getCenter(new THREE.Vector3());
    v.controls.target.copy(c);
    v.camera.position.copy(c).add(new THREE.Vector3(1, 0.82, 1).normalize().multiplyScalar(size));
    // encuadre: modelos + esferas (ninguna queda fuera)
    const fit = box.clone();
    pos.forEach((p) => fit.expandByPoint(p));
    v.fitBox(fit.isEmpty() ? box : fit, 1.04);
    const blob = await v.snapshot(W, H, 'image/jpeg');
    const src = await new Promise<string>((res) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result as string);
      fr.readAsDataURL(blob);
    });
    const legend = Object.entries(ISO_STATUS).map(([k, s]) => ({ key: k, label: s.label, color: s.color, count: clashes.filter((x) => x.status === k).length }));
    const view: IsoView = { src, legend, placed: pos.size, total: clashes.length };
    cache.set(key, view);
    return view;
  } finally {
    v.highlight([], false); // restaurar materiales (los modelos se comparten con el Detective)
    v.setMarkers([]);
    models.forEach((m) => v.removeModel(m.id));
    v.dispose();
    host.remove();
  }
}
