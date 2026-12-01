import type { ClashItem } from '../types';
import type { LoadedElement, LoadedModel } from './three/modelLoaders';

/** Modelos cargados por ronda (se comparten entre visores de la sesión). */
export const sessionCache = new Map<string, LoadedModel[]>();
/** Cámara (posición, objetivo y ficha enfocada) por ronda: se respeta al cambiar de visualización. */
export const cameraState = new Map<string, { pos: [number, number, number]; target: [number, number, number]; focus?: string }>();
/** Rondas en las que ya se mostró la vista general inicial en esta sesión. */
export const overviewShown = new Set<string>();

/** Claves con que un elemento puede aparecer en un reporte de Navisworks. */
export function elementKeys(e: LoadedElement): string[] {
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

export function itemKeys(it?: ClashItem): string[] {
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

const indexCache = new WeakMap<LoadedModel[], Map<string, LoadedElement>>();
export function elementIndex(models: LoadedModel[]): Map<string, LoadedElement> {
  let map = indexCache.get(models);
  if (!map) {
    map = new Map();
    for (const m of models) for (const e of m.elements) for (const k of elementKeys(e)) if (!map.has(k)) map.set(k, e);
    indexCache.set(models, map);
  }
  return map;
}

export function findElement(models: LoadedModel[], it?: ClashItem): LoadedElement | undefined {
  const idx = elementIndex(models);
  for (const k of itemKeys(it)) {
    const e = idx.get(k);
    if (e) return e;
  }
  return undefined;
}

/** ¿Hay geometría real cargada para los elementos de una interferencia? */
export function clashGeometry(roundId: string, item1?: ClashItem, item2?: ClashItem) {
  const models = sessionCache.get(roundId) ?? [];
  if (!models.length) return null;
  const a = findElement(models, item1);
  const b = findElement(models, item2);
  if (!a && !b) return null;
  return { models, a, b };
}

