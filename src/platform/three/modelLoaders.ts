import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as WEBIFC from 'web-ifc';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ElementProp {
  name: string;
  value: string;
}

export interface LoadedElement {
  uid: string; // único en la sesión: modelId + clave local
  guid: string; // estable entre exportaciones (GlobalId, UniqueId o ElementId)
  name: string;
  category: string;
  level: string;
  modelId: string;
  meshes: THREE.Mesh[];
  box: THREE.Box3;
  props: ElementProp[];
}

export interface LoadedModel {
  id: string;
  name: string;
  discipline: string;
  format: 'glb' | 'ifc';
  root: THREE.Group;
  elements: LoadedElement[];
  byUid: Map<string, LoadedElement>;
  categories: string[];
  sizeBytes: number;
}

export type ProgressFn = (msg: string, pct?: number) => void;

let gltfLoader: GLTFLoader | null = null;
function getGltfLoader() {
  if (gltfLoader) return gltfLoader;
  gltfLoader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath(new URL('draco/', document.baseURI).href);
  gltfLoader.setDRACOLoader(draco);
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  return gltfLoader;
}

const pick = (o: Record<string, any> | undefined, keys: string[]) => {
  if (!o) return undefined;
  for (const k of Object.keys(o)) if (keys.includes(k.toLowerCase())) return o[k];
  return undefined;
};

export async function fetchWithProgress(url: string, onProgress?: ProgressFn): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo descargar el modelo (HTTP ${res.status}).`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress?.(`Descargando ${(got / 1e6).toFixed(0)} / ${(total / 1e6).toFixed(0)} MB`, (got / total) * 50);
  }
  const out = new Uint8Array(got);
  let o = 0;
  chunks.forEach((c) => {
    out.set(c, o);
    o += c.length;
  });
  return out.buffer;
}

// ---------------------------------------------------------------- GLB
/**
 * Un nodo padre representa un solo elemento cuando sus hijos son primitivas del mismo objeto
 * (un único hijo, o todos mallas con nombre vacío / derivado del nombre del padre).
 * Si el padre agrupa mallas con nombres distintos (p. ej. una categoría), cada malla es un elemento.
 */
function elementNodeOf(m: THREE.Mesh, scene: THREE.Object3D): THREE.Object3D {
  const p = m.parent;
  if (!p || p === scene) return m;
  if (!p.children.every((c) => (c as THREE.Mesh).isMesh)) return m;
  if (p.children.length === 1) return p;
  const base = p.name.replace(/[_\s]+$/, '');
  const ok = p.children.every((c) => !c.name || (base && c.name.startsWith(base)) || c.name === p.children[0].name);
  return ok ? p : m;
}

export async function loadGlb(buffer: ArrayBuffer, id: string, name: string, discipline: string, onProgress?: ProgressFn): Promise<LoadedModel> {
  onProgress?.('Procesando GLB…', 55);
  const gltf = await new Promise<any>((res, rej) => getGltfLoader().parse(buffer, new URL('./', document.baseURI).href, res, rej));
  const scene: THREE.Group = gltf.scene;
  const root = new THREE.Group();
  root.name = name;
  root.add(scene);
  root.updateMatrixWorld(true);

  // Agrupar mallas por elemento: un nodo cuyos hijos son solo mallas (primitivas multimaterial) es un elemento
  const groups = new Map<THREE.Object3D, THREE.Mesh[]>();
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const node = elementNodeOf(m, scene);
    if (!groups.has(node)) groups.set(node, []);
    groups.get(node)!.push(m);
  });

  const elements: LoadedElement[] = [];
  const byUid = new Map<string, LoadedElement>();
  const usedGuids = new Map<string, number>();
  let i = 0;
  for (const [node, meshes] of groups) {
    const ud = { ...(meshes[0].userData ?? {}), ...(node.userData ?? {}) } as Record<string, any>;
    const rawName = node.name || meshes[0].name || `Elemento ${i}`;
    const nameClean = rawName.replace(/_/g, ' ').trim();
    const idMatch = rawName.match(/\[(\d+)\]\s*$/) || rawName.match(/(?:^|[^\d])(\d{5,9})$/);
    // categoría: extras o ancestro de primer nivel (exportadores de Revit suelen agrupar por categoría)
    let cat = pick(ud, ['category', 'categoria', 'categoría', 'revitcategory', 'ifctype', 'type']) as string | undefined;
    if (!cat) {
      let a: THREE.Object3D | null = node;
      const chain: string[] = [];
      while (a && a !== scene) {
        chain.unshift(a.name);
        a = a.parent;
      }
      cat = chain.length > 1 ? chain[0] : undefined;
    }
    // sin agrupación: la categoría suele ser el nombre sin el Id ("Vigas estructurales [123456]")
    if (!cat) cat = rawName.replace(/[_\s]*\[?\d{4,}\]?\s*$/, '').replace(/_/g, ' ').trim() || undefined;
    const level = (pick(ud, ['level', 'nivel', 'storey', 'basislevel']) as string) ?? '';
    let guid =
      (pick(ud, ['uniqueid', 'ifcguid', 'globalid', 'guid', 'elementid', 'id']) as string | undefined)?.toString() ??
      (idMatch ? `${name}:${idMatch[1]}` : `${name}:${rawName}`);
    const n = usedGuids.get(guid) ?? 0;
    usedGuids.set(guid, n + 1);
    if (n) guid = `${guid}#${n}`;
    const box = new THREE.Box3();
    meshes.forEach((m) => box.expandByObject(m));
    const uid = `${id}|${i++}`;
    const props: ElementProp[] = Object.entries(ud)
      .filter(([, v]) => v != null && typeof v !== 'object')
      .slice(0, 60)
      .map(([k, v]) => ({ name: k, value: String(v) }));
    const el: LoadedElement = {
      uid,
      guid,
      name: nameClean,
      category: (cat || 'Sin categoría').replace(/_/g, ' '),
      level,
      modelId: id,
      meshes,
      box,
      props,
    };
    meshes.forEach((m) => (m.userData.__uid = uid));
    elements.push(el);
    byUid.set(uid, el);
  }
  return finish({ id, name, discipline, format: 'glb', root, elements, byUid, categories: [], sizeBytes: buffer.byteLength });
}

// ---------------------------------------------------------------- IFC
let ifcApi: WEBIFC.IfcAPI | null = null;
async function getIfcApi() {
  if (ifcApi) return ifcApi;
  const api = new WEBIFC.IfcAPI();
  api.SetWasmPath(new URL('wasm/', document.baseURI).href, true);
  await api.Init();
  ifcApi = api;
  return api;
}

const prettyType = (t: string) =>
  t
    .replace(/^IFC/, '')
    .replace(/STANDARDCASE$/, '')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

export async function loadIfc(buffer: ArrayBuffer, id: string, name: string, discipline: string, onProgress?: ProgressFn): Promise<LoadedModel> {
  onProgress?.('Iniciando motor IFC…', 52);
  const api = await getIfcApi();
  const modelID = api.OpenModel(new Uint8Array(buffer), { COORDINATE_TO_ORIGIN: false, USE_FAST_BOOLS: true } as any);
  try {
    // niveles por contención espacial
    const levelOf = new Map<number, string>();
    const rels = api.GetLineIDsWithType(modelID, WEBIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE);
    for (let i = 0; i < rels.size(); i++) {
      const rel = api.GetLine(modelID, rels.get(i));
      const st = rel.RelatingStructure?.value ? api.GetLine(modelID, rel.RelatingStructure.value) : null;
      const lname = st?.Name?.value ?? st?.LongName?.value ?? '';
      (rel.RelatedElements ?? []).forEach((e: any) => levelOf.set(e.value, lname));
    }

    const root = new THREE.Group();
    root.name = name;
    const matCache = new Map<string, THREE.MeshStandardMaterial>();
    const elements: LoadedElement[] = [];
    const byUid = new Map<string, LoadedElement>();
    const skip = new Set([WEBIFC.IFCSPACE, WEBIFC.IFCOPENINGELEMENT]);
    let count = 0;
    onProgress?.('Generando geometría IFC…', 60);

    api.StreamAllMeshes(modelID, (flat: WEBIFC.FlatMesh) => {
      const expressID = flat.expressID;
      const typeCode = api.GetLineType(modelID, expressID);
      if (skip.has(typeCode)) return;
      const byMat = new Map<string, THREE.BufferGeometry[]>();
      const placed = flat.geometries;
      for (let i = 0; i < placed.size(); i++) {
        const pg = placed.get(i);
        const g = api.GetGeometry(modelID, pg.geometryExpressID);
        const v = api.GetVertexArray(g.GetVertexData(), g.GetVertexDataSize());
        const idx = api.GetIndexArray(g.GetIndexData(), g.GetIndexDataSize());
        const pos = new Float32Array(v.length / 2);
        const nor = new Float32Array(v.length / 2);
        for (let k = 0, j = 0; k < v.length; k += 6, j += 3) {
          pos[j] = v[k]; pos[j + 1] = v[k + 1]; pos[j + 2] = v[k + 2];
          nor[j] = v[k + 3]; nor[j + 1] = v[k + 4]; nor[j + 2] = v[k + 5];
        }
        const bg = new THREE.BufferGeometry();
        bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        bg.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        bg.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
        bg.applyMatrix4(new THREE.Matrix4().fromArray(pg.flatTransformation));
        const c = pg.color;
        const key = `${c.x.toFixed(2)}_${c.y.toFixed(2)}_${c.z.toFixed(2)}_${c.w.toFixed(2)}`;
        if (!byMat.has(key)) byMat.set(key, []);
        byMat.get(key)!.push(bg);
        if ((g as any).delete) (g as any).delete();
      }
      if (!byMat.size) return;
      let line: any = {};
      try {
        line = api.GetLine(modelID, expressID);
      } catch {
        /* sin propiedades */
      }
      const typeName = prettyType(api.GetNameFromTypeCode(typeCode) || 'Elemento');
      const guid = line?.GlobalId?.value ?? `${name}:${expressID}`;
      const uid = `${id}|${expressID}`;
      const meshes: THREE.Mesh[] = [];
      byMat.forEach((geoms, key) => {
        let mat = matCache.get(key);
        if (!mat) {
          const [r, g, b, a] = key.split('_').map(Number);
          mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(r, g, b), transparent: a < 1, opacity: a, side: THREE.DoubleSide, roughness: 0.8 });
          matCache.set(key, mat);
        }
        const merged = geoms.length === 1 ? geoms[0] : mergeGeometries(geoms, false) ?? geoms[0];
        const mesh = new THREE.Mesh(merged, mat);
        mesh.userData.__uid = uid;
        root.add(mesh);
        meshes.push(mesh);
      });
      const box = new THREE.Box3();
      meshes.forEach((m) => {
        m.geometry.computeBoundingBox();
        box.union(m.geometry.boundingBox!);
      });
      const props: ElementProp[] = [
        { name: 'GlobalId', value: guid },
        { name: 'Tipo IFC', value: api.GetNameFromTypeCode(typeCode) },
        { name: 'ExpressID', value: String(expressID) },
      ];
      if (line?.ObjectType?.value) props.push({ name: 'ObjectType', value: line.ObjectType.value });
      if (line?.Tag?.value) props.push({ name: 'Tag', value: line.Tag.value });
      const el: LoadedElement = {
        uid,
        guid,
        name: line?.Name?.value || `${typeName} ${expressID}`,
        category: typeName,
        level: levelOf.get(expressID) ?? '',
        modelId: id,
        meshes,
        box,
        props,
      };
      elements.push(el);
      byUid.set(uid, el);
      if (++count % 500 === 0) onProgress?.(`Elementos IFC: ${count}`, 70);
    });
    root.updateMatrixWorld(true);
    return finish({ id, name, discipline, format: 'ifc', root, elements, byUid, categories: [], sizeBytes: buffer.byteLength });
  } finally {
    api.CloseModel(modelID);
  }
}

function finish(m: LoadedModel): LoadedModel {
  m.categories = [...new Set(m.elements.map((e) => e.category))].sort((a, b) => a.localeCompare(b));
  m.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.userData.__baseMaterial = mesh.material;
      mesh.matrixAutoUpdate = false;
    }
  });
  return m;
}

export async function loadModelBuffer(buffer: ArrayBuffer, fileName: string, id: string, discipline: string, onProgress?: ProgressFn) {
  const name = fileName.replace(/\.[^.]+$/, '');
  return fileName.toLowerCase().endsWith('.ifc') ? loadIfc(buffer, id, name, discipline, onProgress) : loadGlb(buffer, id, name, discipline, onProgress);
}

/** Libera la memoria GPU/CPU de un modelo. */
export function disposeModel(m: LoadedModel) {
  m.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((x) => x.dispose());
    }
  });
  m.root.removeFromParent();
}
