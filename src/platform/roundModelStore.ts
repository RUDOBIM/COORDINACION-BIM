import * as THREE from 'three';
import type { ClashItem } from '../types';
import type { LoadedElement, LoadedModel } from './three/modelLoaders';

/** Modelos cargados por ronda (se comparten entre visores de la sesión). */
export const sessionCache = new Map<string, LoadedModel[]>();
/** Cámara (posición, objetivo y ficha enfocada) por ronda: se respeta al cambiar de visualización. */
export const cameraState = new Map<string, { pos: [number, number, number]; target: [number, number, number]; focus?: string }>();
/** Rondas en las que ya se mostró la vista general inicial en esta sesión. */
export const overviewShown = new Set<string>();

/** Claves con que un elemento puede aparecer en un reporte de Navisworks. */
const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-[0-9a-f]{8})?$/i;

export function elementKeys(e: LoadedElement): string[] {
  const keys = new Set<string>();
  const add = (v?: string | null) => {
    if (!v) return;
    const s = String(v).trim();
    if (!s) return;
    keys.add(s.toLowerCase());
    const tail = s.split(':').pop()!.replace(/#\d+$/, '');
    if (GUID_RE.test(tail)) { keys.add(tail.toLowerCase()); return; } // un GUID se compara completo (sus dígitos sueltos se repiten entre elementos)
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

export function itemKeys(it?: ClashItem): string[] {
  if (!it) return [];
  const out: string[] = [];
  // primero el GUID (único entre archivos); el Element ID solo si el GUID no está en los modelos
  [it.guid, it.id, it.elementId].forEach((v) => {
    if (!v) return;
    const s = String(v).trim();
    out.push(s.toLowerCase());
    if (GUID_RE.test(s)) return;
    const d = s.replace(/\D/g, '');
    if (d.length >= 4) out.push(d);
  });
  return out;
}

const indexCache = new WeakMap<LoadedModel[], Map<string, LoadedElement[]>>();
/** Índice llave → elementos. Los Element ID de Revit se repiten entre archivos, así que una llave puede tener varios. */
export function elementIndexAll(models: LoadedModel[]): Map<string, LoadedElement[]> {
  let map = indexCache.get(models);
  if (!map) {
    map = new Map();
    for (const m of models)
      for (const e of m.elements)
        for (const k of elementKeys(e)) {
          const l = map.get(k);
          if (!l) map.set(k, [e]);
          else if (!l.includes(e)) l.push(e);
        }
    indexCache.set(models, map);
  }
  return map;
}
/** Compatibilidad: primer elemento de cada llave. */
export function elementIndex(models: LoadedModel[]): Map<string, LoadedElement> {
  const out = new Map<string, LoadedElement>();
  elementIndexAll(models).forEach((l, k) => out.set(k, l[0]));
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/\.(nwc|nwd|nwf|rvt|ifc|glb|gltf|fbx|dwg)$/i, '').replace(/[^a-z0-9]/g, '');

/** Archivo de origen del elemento según Navisworks (primer nodo de la ruta, p. ej. «1HH-IA-GRL.nwc»). */
function sourceFile(it?: ClashItem): string {
  const p = it?.path ?? [];
  const f = p.find((n) => /\.(nwc|nwd|rvt|ifc|dwg|fbx)$/i.test(n)) ?? p[0] ?? '';
  return norm(f);
}

/**
 * Elemento del modelo que corresponde a un elemento de la interferencia. Con varios modelos, el mismo
 * Element ID puede existir en archivos distintos: se elige el del archivo que indica Navisworks.
 */
export function pickElement(
  cands: LoadedElement[] | undefined,
  models: LoadedModel[],
  it?: ClashItem,
  near?: THREE.Vector3,
  maxDist?: number
): LoadedElement | undefined {
  if (!cands?.length) return undefined;
  let list = cands;
  // 1) archivo de origen (NWC): si ese modelo está cargado, solo se acepta un elemento de ESE modelo.
  //    Así un Element ID repetido en otro archivo (otra disciplina) no se pinta por error.
  const src = sourceFile(it);
  if (src && !/navisnewclash/.test(norm((it?.path ?? [])[0] ?? ''))) {
    // primero el nombre exacto (p. ej. «E_DEC» no debe confundirse con «E_DEC_ALUMBRADO», que comparte Element ID)
    let own = models.filter((m) => norm(m.name) === src);
    if (!own.length) own = models.filter((m) => { const mn = norm(m.name); return !!mn && (mn.includes(src) || src.includes(mn)); });
    if (own.length) {
      const ids = new Set(own.map((m) => m.id));
      list = list.filter((e) => ids.has(e.modelId));
      if (!list.length) return undefined; // el elemento no está en su modelo (p. ej. se borró): no se inventa otro
    }
  }
  // 2) punto de choque: el elemento debe tocarlo (con margen); el más cercano entre varios
  if (near) {
    let best: LoadedElement | undefined, bd = Infinity;
    for (const e of list) {
      const d = e.box.isEmpty() ? Infinity : e.box.distanceToPoint(near);
      if (d < bd) (bd = d), (best = e);
    }
    if (maxDist != null && bd > maxDist) return undefined; // el único con ese ID está lejos: es de otro archivo
    if (best && bd < Infinity) return best;
  }
  if (list.length === 1) return list[0];
  // 3) por nombre del elemento (p. ej. «Rectangular Duct»)
  const nm = (it?.itemName ?? '').toLowerCase();
  if (nm) {
    const hit = list.find((e) => (e.name ?? '').toLowerCase().includes(nm) || (e.category ?? '').toLowerCase().includes(nm));
    if (hit) return hit;
  }
  return list[0];
}

export function findElement(models: LoadedModel[], it?: ClashItem, near?: THREE.Vector3): LoadedElement | undefined {
  const idx = elementIndexAll(models);
  for (const k of itemKeys(it)) {
    const e = pickElement(idx.get(k), models, it, near);
    if (e) return e;
  }
  return undefined;
}

/** ¿Hay geometría real cargada para los elementos de una interferencia? */
export function clashGeometry(roundId: string, item1?: ClashItem, item2?: ClashItem) {
  const models = sessionCache.get(roundId) ?? [];
  if (!models.length) return null;
  // si un Element ID se repite entre archivos, se elige el que toca al otro elemento de la interferencia
  let a = findElement(models, item1);
  const b = findElement(models, item2, a ? a.box.getCenter(new THREE.Vector3()) : undefined);
  if (b) a = findElement(models, item1, b.box.getCenter(new THREE.Vector3()));
  if (!a && !b) return null;
  return { models, a, b };
}

