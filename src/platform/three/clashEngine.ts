import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { worldOrigin, type LoadedElement, type LoadedModel } from './modelLoaders';
import type { ClashItem, ClashResult, ClashTest } from '../../types';

export interface ClashRule {
  id: string;
  name: string;
  aModels: string[];
  aCats: string[]; // vacío = todas
  bModels: string[];
  bCats: string[];
  type: 'hard' | 'clearance';
  toleranceMm: number;
  ignoreSameModel: boolean;
}

export interface EngineProgress {
  phase: string;
  pct: number;
}

/** Mapeo entre la escena (Y arriba, glTF/web-ifc) y Navisworks (Z arriba). */
export const sceneToNw = (p: THREE.Vector3) => {
  const w = p.clone().add(worldOrigin); // coordenadas reales (se suma el origen de trabajo)
  return { x: w.x, y: -w.z, z: w.y };
};
export const nwToScene = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.z, -p.y).sub(worldOrigin);

// --- hash determinista → GUID estable para la misma pareja de elementos y regla
function cyrb53(str: string, seed = 0) {
  let h1 = 0xdeadbeef ^ seed,
    h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}
export function stableGuid(s: string) {
  const h = cyrb53(s, 1) + cyrb53(s, 2);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Geometría en coordenadas de mundo con BVH, cacheada por elemento. */
export class GeometryCache {
  private cache = new Map<string, { geo: THREE.BufferGeometry; bvh: MeshBVH }>();
  get(el: LoadedElement) {
    let c = this.cache.get(el.uid);
    if (!c) {
      const parts = el.meshes.map((m) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', (m.geometry.getAttribute('position') as THREE.BufferAttribute).clone());
        if (m.geometry.index) g.setIndex(m.geometry.index.clone());
        g.applyMatrix4(m.matrixWorld);
        return g;
      });
      const geo = parts.length === 1 ? parts[0] : mergeGeometries(parts, false) ?? parts[0];
      const bvh = new MeshBVH(geo, { maxLeafTris: 8 });
      (geo as any).boundsTree = bvh;
      c = { geo, bvh };
      this.cache.set(el.uid, c);
    }
    return c;
  }
  clear() {
    this.cache.forEach((c) => c.geo.dispose());
    this.cache.clear();
  }
}

const I = new THREE.Matrix4();

function selectElements(models: LoadedModel[], ids: string[], cats: string[]) {
  const out: LoadedElement[] = [];
  models
    .filter((m) => ids.includes(m.id))
    .forEach((m) => m.elements.forEach((e) => (cats.length === 0 || cats.includes(e.category)) && !e.box.isEmpty() && out.push(e)));
  return out;
}

function toItem(el: LoadedElement, model: LoadedModel): ClashItem {
  return {
    id: el.guid,
    guid: el.guid,
    elementId: el.guid.split(':').pop(),
    layer: el.level || undefined,
    itemName: el.name,
    itemType: el.category,
    path: [model.name, el.level, el.category, el.name].filter(Boolean) as string[],
    properties: [{ name: 'Modelo', value: model.name }, { name: 'Disciplina', value: model.discipline }, { name: 'Categoría', value: el.category }, ...(el.level ? [{ name: 'Nivel', value: el.level }] : []), ...el.props],
    discipline: model.discipline || undefined,
    category: el.category,
  };
}

export async function runRule(
  rule: ClashRule,
  models: LoadedModel[],
  cache: GeometryCache,
  onProgress: (p: EngineProgress) => void,
  cancel: { cancelled: boolean }
): Promise<ClashTest> {
  const tol = Math.max(0, rule.toleranceMm) / 1000;
  const pad = rule.type === 'clearance' ? tol : 0;
  const A = selectElements(models, rule.aModels, rule.aCats);
  const B = selectElements(models, rule.bModels, rule.bCats);
  const modelOf = new Map(models.map((m) => [m.id, m]));

  // --- fase amplia: barrido y poda sobre X con cajas expandidas
  type Item = { el: LoadedElement; a: boolean; b: boolean; minX: number };
  const all = new Map<string, Item>();
  A.forEach((el) => all.set(el.uid, { el, a: true, b: false, minX: el.box.min.x - pad }));
  B.forEach((el) => {
    const it = all.get(el.uid);
    if (it) it.b = true;
    else all.set(el.uid, { el, a: false, b: true, minX: el.box.min.x - pad });
  });
  const items = [...all.values()].sort((p, q) => p.minX - q.minX);
  const pairs: [LoadedElement, LoadedElement][] = [];
  let active: Item[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const bi = it.el.box;
    if (i % 256 === 0) active = active.filter((j) => j.el.box.max.x + pad >= it.minX);
    for (const j of active) {
      const bj = j.el.box;
      if (bj.max.x + pad < bi.min.x) continue;
      if (!((it.a && j.b) || (it.b && j.a))) continue;
      if (bi.min.y > bj.max.y + pad || bj.min.y > bi.max.y + pad || bi.min.z > bj.max.z + pad || bj.min.z > bi.max.z + pad) continue;
      if (rule.ignoreSameModel && it.el.modelId === j.el.modelId) continue;
      const k = it.el.uid < j.el.uid ? it.el.uid + '~' + j.el.uid : j.el.uid + '~' + it.el.uid;
      if (seen.has(k)) continue;
      seen.add(k);
      // orientar: primero el de A
      pairs.push(it.a && j.b ? [it.el, j.el] : [j.el, it.el]);
    }
    active.push(it);
    if (i % 2000 === 0) {
      onProgress({ phase: `${rule.name}: fase amplia ${i}/${items.length}`, pct: (i / items.length) * 20 });
      await tick();
      if (cancel.cancelled) throw new Error('Cancelado');
    }
  }

  // --- fase precisa: triángulos con BVH
  const results: ClashResult[] = [];
  const t1 = {} as any;
  const t2 = {} as any;
  let last = performance.now();
  const now = new Date().toLocaleString('es-MX');
  for (let i = 0; i < pairs.length; i++) {
    const [ea, eb] = pairs[i];
    const ga = cache.get(ea);
    const gb = cache.get(eb);
    let hit = false;
    let distance = 0;
    const point = new THREE.Vector3();
    const inter = ea.box.clone().intersect(eb.box);
    if (rule.type === 'hard') {
      if (!inter.isEmpty() && ga.bvh.intersectsGeometry(gb.geo, I)) {
        const s = inter.getSize(new THREE.Vector3());
        const depth = Math.min(s.x, s.y, s.z);
        if (depth >= tol) {
          hit = true;
          distance = -depth;
          inter.getCenter(point);
        }
      }
    } else {
      if (!inter.isEmpty() && ga.bvh.intersectsGeometry(gb.geo, I)) {
        hit = true;
        const s = inter.getSize(new THREE.Vector3());
        distance = -Math.min(s.x, s.y, s.z);
        inter.getCenter(point);
      } else {
        const r = ga.bvh.closestPointToGeometry(gb.geo, I, t1, t2, 0, tol);
        if (r && t1.distance <= tol) {
          hit = true;
          distance = t1.distance;
          point.copy(t1.point).add(t2.point).multiplyScalar(0.5);
        }
      }
    }
    if (hit) {
      const ma = modelOf.get(ea.modelId)!;
      const mb = modelOf.get(eb.modelId)!;
      const guid = stableGuid(`${rule.name}|${[ea.guid, eb.guid].sort().join('|')}`);
      const n = results.length + 1;
      results.push({
        id: `web-${guid}`,
        guid,
        name: `Interferencia ${n}`,
        status: 'new',
        distance: Number(distance.toFixed(4)),
        foundDate: now,
        createdDate: now,
        description: rule.type === 'hard' ? 'Choque duro' : `Holgura ${rule.toleranceMm} mm`,
        gridLocation: [ea.level, eb.level].filter(Boolean).filter((v, idx, arr) => arr.indexOf(v) === idx).join(' / ') || undefined,
        clashPoint: sceneToNw(point),
        clashGroup: `${ea.category} × ${eb.category}`,
        testName: rule.name,
        item1: toItem(ea, ma),
        item2: toItem(eb, mb),
        comments: [],
      });
    }
    if (performance.now() - last > 40) {
      onProgress({ phase: `${rule.name}: ${i + 1}/${pairs.length} pares · ${results.length} interferencias`, pct: 20 + ((i + 1) / pairs.length) * 80 });
      await tick();
      last = performance.now();
      if (cancel.cancelled) throw new Error('Cancelado');
    }
  }

  results.sort((p, q) => p.distance - q.distance).forEach((r, i) => (r.name = `Interferencia ${i + 1}`));
  return {
    name: rule.name,
    units: 'm',
    testType: rule.type === 'hard' ? 'Hard' : 'Clearance',
    status: 'done',
    tolerance: tol,
    summary: {
      name: rule.name,
      total: results.length,
      newCount: results.length,
      activeCount: 0,
      reviewedCount: 0,
      approvedCount: 0,
      resolvedCount: 0,
      tolerance: tol,
      testType: rule.type === 'hard' ? 'Hard' : 'Clearance',
      status: 'done',
      units: 'm',
    },
    results,
  };
}

/** Recalcula el resumen de un test tras ajustar estados. */
export function resummarize(t: ClashTest): ClashTest {
  const c = (s: string) => t.results.filter((r) => r.status === s).length;
  return {
    ...t,
    summary: { ...t.summary, total: t.results.length, newCount: c('new'), activeCount: c('active'), reviewedCount: c('reviewed'), approvedCount: c('approved'), resolvedCount: c('resolved') },
  };
}
