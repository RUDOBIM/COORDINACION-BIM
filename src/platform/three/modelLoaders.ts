import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as WEBIFC from 'web-ifc';
import '../webIfcPatch';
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
  format: 'glb' | 'ifc' | 'fbx';
  /** escala a metros y orientación aplicadas al modelo */
  transform?: { scale: number; zUp: boolean };
  root: THREE.Group;
  elements: LoadedElement[];
  byUid: Map<string, LoadedElement>;
  categories: string[];
  sizeBytes: number;
  /** archivo original (para archivarlo en la carpeta de la ronda) */
  source?: Blob;
  fileName?: string;
}

export type ProgressFn = (msg: string, pct?: number) => void;

/**
 * Origen de trabajo de la sesión. Los modelos georreferenciados (coordenadas de cientos de km) se
 * trasladan cerca de (0,0,0) restando este origen en doble precisión; si no, la GPU (float32)
 * redondea vértices y cámara y el modelo "tiembla" al navegar. Todos los modelos usan el mismo
 * origen, así que siguen alineados entre sí; las coordenadas reportadas se reconstruyen sumándolo.
 */
export const worldOrigin = new THREE.Vector3();
let originSet = false;
const FAR = 1000; // m: a partir de aquí se recentra
function maybeSetOrigin(p: THREE.Vector3) {
  if (originSet || p.length() < FAR) return;
  worldOrigin.set(Math.round(p.x), Math.round(p.y), Math.round(p.z));
  originSet = true;
}

/** Traslada un modelo GLB/FBX al origen de trabajo y recalcula sus cajas. */
export function recenterModel(m: LoadedModel) {
  m.root.position.set(0, 0, 0);
  m.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m.root);
  if (!box.isEmpty()) maybeSetOrigin(box.getCenter(new THREE.Vector3()));
  if (originSet) m.root.position.copy(worldOrigin).negate();
  m.root.updateMatrixWorld(true);
  m.elements.forEach((e) => {
    e.box.makeEmpty();
    e.meshes.forEach((mesh) => e.box.expandByObject(mesh));
  });
}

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
  // Supabase Storage responde 429 (demasiadas solicitudes) si se piden muchas imágenes/modelos a la vez:
  // se reintenta con espera creciente antes de dar el error
  let res: Response | null = null;
  for (let i = 0; i < 6; i++) {
    res = await fetch(url);
    if (res.ok || ![429, 500, 502, 503, 504].includes(res.status)) break;
    const wait = Number(res.headers.get('retry-after')) * 1000 || 1000 * 2 ** i;
    onProgress?.('Servidor ocupado, reintentando descarga…');
    await new Promise((r) => setTimeout(r, Math.min(wait, 15000)));
  }
  if (!res || !res.ok) throw new Error(`No se pudo descargar el modelo (HTTP ${res?.status}).`);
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
  // hijos con identificador BIM propio y distinto (GUID / Element ID) son elementos distintos aunque se llamen
  // igual (p. ej. columnas o registros anidados que comparten nombre y Element ID): no se juntan
  const idOf = (c: THREE.Object3D) => {
    const u = (c.userData ?? {}) as Record<string, unknown>;
    const v = u.guid ?? u.uniqueid ?? u.UniqueId ?? u.ifcguid ?? u.globalid ?? u.elementid ?? u.ElementId;
    return v == null ? '' : String(v);
  };
  const own = idOf(m);
  if (own && p.children.some((c) => c !== m && idOf(c) && idOf(c) !== own)) return m;
  const base = p.name.replace(/[_\s]+$/, '');
  const derived = (c: THREE.Object3D) => !c.name || (!!base && c.name.startsWith(base));
  // varias primitivas con el mismo nombre = un solo objeto; un hijo único solo se agrupa si su nombre deriva del padre
  const ok = p.children.length === 1 ? derived(p.children[0]) : p.children.every((c) => derived(c) || c.name === p.children[0].name);
  return ok ? p : m;
}

export async function loadGlb(buffer: ArrayBuffer, id: string, name: string, discipline: string, onProgress?: ProgressFn): Promise<LoadedModel> {
  onProgress?.('Procesando GLB…', 55);
  const gltf = await new Promise<any>((res, rej) => getGltfLoader().parse(buffer, new URL('./', document.baseURI).href, res, rej));
  applyGeoref(gltf.scene);
  dequantize(gltf.scene);
  const model = sceneToModel(gltf.scene, id, name, discipline, 'glb', buffer.byteLength);
  recenterModel(model);
  return model;
}

/**
 * GLB exportados con "Exportar GLB" de BIM Loading Tools: vienen relativos al punto base del proyecto
 * y orientados al norte del proyecto (extras.georef de la escena). Navisworks reporta los clashes en
 * coordenadas compartidas (norte real), así que se lleva el GLB a ese mismo sistema:
 *   escena = rotY(ángulo norte real) · glb + (E, Z, −N) del punto base compartido.
 * Sin esta rotación las esferas quedan desfasadas aunque se corrija el desplazamiento.
 */
function applyGeoref(scene: THREE.Object3D) {
  const g = scene.userData?.georef;
  const o = g?.pbp_compartido_m;
  const origen = String(scene.userData?.origen ?? '').toLowerCase();
  if (!g || !Array.isArray(o) || o.length < 3 || origen.includes('interno')) return;
  const ang = Number(g.angulo_norte_real) || 0;
  scene.rotation.set(0, THREE.MathUtils.degToRad(ang), 0);
  scene.position.set(o[0], o[2], -o[1]);
  scene.updateMatrixWorld(true);
}

/**
 * GLB cuantizados (KHR_mesh_quantization, p. ej. «Exportar GLB» de BIM Loading para Navisworks):
 * posiciones/normales enteras normalizadas → Float32, para que el resto de la plataforma (cajas,
 * selección, clash engine) trabaje igual que con cualquier GLB.
 */
function dequantize(scene: THREE.Object3D) {
  scene.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!(o as THREE.Mesh).isMesh || !g) return;
    for (const k of ['position', 'normal'] as const) {
      const a = g.getAttribute(k) as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
      if (!a || ((a as THREE.BufferAttribute).array instanceof Float32Array && !a.normalized)) continue;
      const f = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) {
        f[i * 3] = a.getX(i);
        f[i * 3 + 1] = a.getY(i);
        f[i * 3 + 2] = a.getZ(i);
      }
      g.setAttribute(k, new THREE.BufferAttribute(f, 3));
    }
    g.computeBoundingBox();
    g.computeBoundingSphere();
  });
}

/** FBX exportado desde Navisworks (Output → Export Scene → FBX). */
export async function loadFbx(buffer: ArrayBuffer, id: string, name: string, discipline: string, onProgress?: ProgressFn): Promise<LoadedModel> {
  onProgress?.('Procesando FBX…', 55);
  const scene = new FBXLoader().parse(buffer, new URL('./', document.baseURI).href) as THREE.Group;
  // materiales FBX (Phong) → estándar, doble cara para modelos BIM
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const noNormals = !m.geometry.getAttribute('normal');
    if (noNormals) m.geometry.computeVertexNormals();
    const conv = (mat: any) => new THREE.MeshStandardMaterial({ color: mat?.color ?? 0xcccccc, transparent: (mat?.opacity ?? 1) < 1, opacity: mat?.opacity ?? 1, side: THREE.DoubleSide, roughness: 0.8, flatShading: noNormals });
    m.material = Array.isArray(m.material) ? m.material.map(conv) : conv(m.material);
  });
  const model = sceneToModel(scene, id, name, discipline, 'fbx', buffer.byteLength);
  // orientación y unidades estimadas: Navisworks suele exportar Z arriba y en unidades del modelo
  const meta = readFbxGlobals(buffer);
  const size = new THREE.Box3().setFromObject(model.root).getSize(new THREE.Vector3());
  const zUp = meta.upAxis != null ? meta.upAxis === 2 : size.z < size.y * 0.8;
  const diag = size.length();
  const scale = meta.unitCm != null ? meta.unitCm / 100 : diag > 10000 ? 0.001 : diag > 1500 ? 0.01 : 1;
  applyModelTransform(model, { scale, zUp });
  recenterModel(model);
  return model;
}

/** Lee UnitScaleFactor (cm por unidad) y UpAxis de GlobalSettings, en FBX binario o ASCII. */
export function readFbxGlobals(buffer: ArrayBuffer): { unitCm?: number; upAxis?: number } {
  const bytes = new Uint8Array(buffer);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 20));
  const out: { unitCm?: number; upAxis?: number } = {};
  if (!head.startsWith('Kaydara FBX Binary')) {
    const txt = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 4_000_000)));
    const u = txt.match(/"UnitScaleFactor"\s*,[^,]*,[^,]*,[^,]*,\s*([-\d.eE+]+)/);
    const a = txt.match(/"UpAxis"\s*,[^,]*,[^,]*,[^,]*,\s*(-?\d+)/);
    if (u) out.unitCm = parseFloat(u[1]);
    if (a) out.upAxis = parseInt(a[1], 10);
    return out;
  }
  const dv = new DataView(buffer);
  const find = (needle: string) => {
    const n = new TextEncoder().encode(needle);
    const lim = Math.min(bytes.length - n.length, 8_000_000);
    outer: for (let i = 0; i < lim; i++) {
      for (let j = 0; j < n.length; j++) if (bytes[i + j] !== n[j]) continue outer;
      return i + n.length;
    }
    return -1;
  };
  // tras el nombre vienen 3 cadenas ('S' + uint32 + texto) y luego el valor tipado
  const readAfter = (name: string): number | undefined => {
    let o = find(name);
    if (o < 0) return undefined;
    for (let k = 0; k < 3; k++) {
      if (String.fromCharCode(bytes[o]) !== 'S') return undefined;
      o += 5 + dv.getUint32(o + 1, true);
    }
    const t = String.fromCharCode(bytes[o]);
    if (t === 'D') return dv.getFloat64(o + 1, true);
    if (t === 'I') return dv.getInt32(o + 1, true);
    if (t === 'F') return dv.getFloat32(o + 1, true);
    return undefined;
  };
  out.unitCm = readAfter('UnitScaleFactor');
  out.upAxis = readAfter('UpAxis');
  return out;
}

/** Aplica escala a metros y giro Z→Y; recalcula las cajas de los elementos. */
export function applyModelTransform(m: LoadedModel, t: { scale: number; zUp: boolean }) {
  m.transform = t;
  m.root.scale.setScalar(t.scale);
  m.root.rotation.set(t.zUp ? -Math.PI / 2 : 0, 0, 0);
  recenterModel(m);
}

/** FBXLoader "desenvuelve" el nodo raíz único (el archivo NWC/NWD); lo reponemos para leer archivo > nivel > categoría. */
function navisChain(scene: THREE.Object3D, chain: string[]): string[] {
  return scene.name && /\.(nwc|nwd|nwf|rvt|ifc|dwg)$/i.test(scene.name.replace(/_/g, '.')) || (scene.name && chain.length < 4) ? [scene.name, ...chain] : chain;
}

function sceneToModel(scene: THREE.Group, id: string, name: string, discipline: string, format: 'glb' | 'fbx', sizeBytes: number): LoadedModel {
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
      if (format === 'fbx') {
        const full = navisChain(scene, chain);
        if (full.length >= 4) cat = full[2].replace(/_/g, ' '); // Navisworks: archivo > nivel > categoría > …
      } else cat = chain.length > 1 ? chain[0] : undefined;
    }
    // sin agrupación: la categoría suele ser el nombre sin el Id ("Vigas estructurales [123456]")
    if (!cat) cat = rawName.replace(/[_\s]*\[?\d{4,}\]?\s*$/, '').replace(/_/g, ' ').trim() || undefined;
    let level = (pick(ud, ['level', 'nivel', 'storey', 'basislevel']) as string) ?? '';
    if (!level && format === 'fbx') {
      let a: THREE.Object3D | null = node;
      const chain: string[] = [];
      while (a && a !== scene) { chain.unshift(a.name); a = a.parent; }
      const full = navisChain(scene, chain);
      if (full.length >= 4) level = full[1].replace(/_/g, ' ');
    }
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
  return finish({ id, name, discipline, format, root, elements, byUid, categories: [], sizeBytes });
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
    try {
      const rels = api.GetLineIDsWithType(modelID, WEBIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE);
      for (let i = 0; i < rels.size(); i++) {
        try {
          const rel = api.GetLine(modelID, rels.get(i));
          const st = rel?.RelatingStructure?.value ? api.GetLine(modelID, rel.RelatingStructure.value) : null;
          const lname = st?.Name?.value ?? st?.LongName?.value ?? '';
          (rel?.RelatedElements ?? []).forEach((e: any) => levelOf.set(e.value, lname));
        } catch {
          /* relación ilegible: se omite el nivel */
        }
      }
    } catch (e) {
      console.warn('[IFC] Sin niveles', e);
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
      let typeCode = 0;
      try {
        typeCode = api.GetLineType(modelID, expressID);
      } catch {
        /* tipo ilegible */
      }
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
        const mtx = new THREE.Matrix4().fromArray(pg.flatTransformation);
        maybeSetOrigin(new THREE.Vector3(mtx.elements[12], mtx.elements[13], mtx.elements[14]));
        mtx.elements[12] -= worldOrigin.x;
        mtx.elements[13] -= worldOrigin.y;
        mtx.elements[14] -= worldOrigin.z;
        bg.applyMatrix4(mtx);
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
      let typeName = 'Elemento';
      try {
        typeName = prettyType(api.GetNameFromTypeCode(typeCode) || 'Elemento');
      } catch {
        /* sin nombre de tipo */
      }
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
        { name: 'Tipo IFC', value: typeName },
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

export const NAVIS_HELP =
  'Los archivos NWC/NWD son un formato cerrado de Autodesk que ningún navegador puede leer. Ábrelo en Navisworks y expórtalo a FBX: pestaña Output → Export Scene → FBX. Después carga ese .fbx aquí.';

export const MODEL_ACCEPT = '.ifc,.glb,.gltf,.fbx,.nwc,.nwd';

export async function loadModelBuffer(buffer: ArrayBuffer, fileName: string, id: string, discipline: string, onProgress?: ProgressFn) {
  const name = fileName.replace(/\.[^.]+$/, '');
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'nwc' || ext === 'nwd' || ext === 'nwf') throw new Error(NAVIS_HELP);
  if (ext === 'ifc') return loadIfc(buffer, id, name, discipline, onProgress);
  if (ext === 'fbx') return loadFbx(buffer, id, name, discipline, onProgress);
  return loadGlb(buffer, id, name, discipline, onProgress);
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
