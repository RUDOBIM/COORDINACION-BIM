/**
 * Archivo del proyecto en una carpeta local sincronizada con OneDrive.
 * Usa la File System Access API (Edge / Chrome de escritorio). El permiso lo concede el usuario
 * y el "handle" de la carpeta se recuerda por proyecto en este navegador (IndexedDB).
 */
import type { ClashTest } from '../types';

type DirHandle = any; // FileSystemDirectoryHandle

const DB = 'bl-archive';
const STORE = 'handles';

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbDo<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => res(req.result as T);
    req.onerror = () => rej(req.error);
  });
}

export const archiveSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

export async function getLinkedFolder(projectId: string): Promise<DirHandle | null> {
  try {
    return (await idbDo<DirHandle>('readonly', (s) => s.get(projectId))) ?? null;
  } catch {
    return null;
  }
}

export async function linkFolder(projectId: string): Promise<DirHandle> {
  const h = await (window as any).showDirectoryPicker({ id: `bl-${projectId.slice(0, 8)}`, mode: 'readwrite', startIn: 'documents' });
  await idbDo('readwrite', (s) => s.put(h, projectId));
  return h;
}

export async function unlinkFolder(projectId: string) {
  await idbDo('readwrite', (s) => s.delete(projectId));
}

/** Pide (si hace falta) el permiso de lectura/escritura. Debe llamarse desde un clic del usuario. */
export async function ensurePermission(h: DirHandle, write = true): Promise<boolean> {
  const opts = { mode: write ? 'readwrite' : 'read' };
  if ((await h.queryPermission(opts)) === 'granted') return true;
  return (await h.requestPermission(opts)) === 'granted';
}

export const safeName = (s: string) =>
  s
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
    .slice(0, 80) || 'sin_nombre';

export function roundFolderName(r: { number: number; name: string; issued_at: string }) {
  return `${r.issued_at}_R${String(r.number).padStart(2, '0')}_${safeName(r.name)}`;
}

async function writeFile(dir: DirHandle, name: string, data: Blob | string) {
  const fh = await dir.getFileHandle(safeName(name), { create: true });
  const w = await fh.createWritable();
  if (typeof data === 'string') await w.write(data);
  else if (data.size > 64 * 1024 * 1024 && (data as any).stream) {
    await (data as any).stream().pipeTo(w); // archivos grandes sin cargarlos completos en memoria
    return;
  } else await w.write(data);
  await w.close();
}

export interface RoundArchiveInput {
  round: { number: number; name: string; issued_at: string; notes?: string | null; source: string };
  projectName: string;
  xml?: File[];
  images?: { name: string; blob: Blob }[];
  models?: { name: string; blob: Blob }[];
  tests: ClashTest[];
  onProgress?: (msg: string, pct: number) => void;
}

/** Escribe RONDAS/<fecha>_R##_<nombre>/{MODELOS,XML,IMAGENES} + RESUMEN.csv + INTERFERENCIAS.json */
export async function writeRoundArchive(root: DirHandle, input: RoundArchiveInput): Promise<string> {
  const p = input.onProgress ?? (() => undefined);
  const rondas = await root.getDirectoryHandle('RONDAS', { create: true });
  const folder = roundFolderName(input.round);
  const dir = await rondas.getDirectoryHandle(folder, { create: true });
  const tag = `R${String(input.round.number).padStart(2, '0')}`;

  const models = input.models ?? [];
  if (models.length) {
    const d = await dir.getDirectoryHandle('MODELOS', { create: true });
    for (let i = 0; i < models.length; i++) {
      p(`OneDrive: copiando modelo ${models[i].name}…`, 5 + (i / models.length) * 45);
      await writeFile(d, models[i].name, models[i].blob);
    }
  }
  if (input.xml?.length) {
    const d = await dir.getDirectoryHandle('XML', { create: true });
    for (const f of input.xml) await writeFile(d, f.name, f);
  }
  const imgs = input.images ?? [];
  if (imgs.length) {
    const d = await dir.getDirectoryHandle('IMAGENES', { create: true });
    const used = new Set<string>();
    for (let i = 0; i < imgs.length; i++) {
      let n = safeName(imgs[i].name);
      while (used.has(n.toLowerCase())) n = n.replace(/(\.[^.]+)?$/, `_${i}$1`);
      used.add(n.toLowerCase());
      await writeFile(d, n, imgs[i].blob);
      if (i % 10 === 0) p(`OneDrive: imágenes ${i + 1}/${imgs.length}…`, 50 + (i / imgs.length) * 40);
    }
  }
  p('OneDrive: escribiendo resumen…', 95);
  await writeFile(dir, `RESUMEN_${tag}.csv`, roundCsv(input.tests));
  await writeFile(
    dir,
    `INTERFERENCIAS_${tag}.json`,
    JSON.stringify(
      {
        proyecto: input.projectName,
        ronda: input.round,
        generado: new Date().toISOString(),
        tests: input.tests.map((t) => ({ ...t, results: t.results.map(({ imageUrl, rawXml, ...r }) => r) })),
      },
      null,
      1
    )
  );
  p('OneDrive: listo', 100);
  return `RONDAS\\${folder}`;
}

export function roundCsv(tests: ClashTest[]): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Test', 'Interferencia', 'Estado', 'Distancia (m)', 'Ubicación', 'Grupo', 'Elemento 1', 'Categoría 1', 'Disciplina 1', 'Elemento 2', 'Categoría 2', 'Disciplina 2', 'GUID', 'X', 'Y', 'Z', 'Imagen'];
  const rows = tests.flatMap((t) =>
    t.results.map((r) =>
      [t.name, r.name, r.status, r.distance?.toFixed(3), r.gridLocation, r.clashGroup, r.item1?.itemName, r.item1?.itemType, r.item1?.discipline, r.item2?.itemName, r.item2?.itemType, r.item2?.discipline, r.guid, r.clashPoint?.x?.toFixed(3), r.clashPoint?.y?.toFixed(3), r.clashPoint?.z?.toFixed(3), r.imageName]
        .map(esc)
        .join(',')
    )
  );
  return '﻿' + [head.map(esc).join(','), ...rows].join('\r\n');
}

/** Lista modelos IFC/GLB dentro de la carpeta vinculada (hasta 4 niveles). */
export async function listModelFiles(root: DirHandle, depth = 4): Promise<{ path: string; handle: any; size: number; modified: number }[]> {
  const out: { path: string; handle: any; size: number; modified: number }[] = [];
  async function walk(dir: DirHandle, prefix: string, d: number) {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'directory') {
        if (d > 0) await walk(h, `${prefix}${name}\\`, d - 1);
      } else if (/\.(ifc|glb|gltf|fbx)$/i.test(name)) {
        const f = await h.getFile();
        out.push({ path: prefix + name, handle: h, size: f.size, modified: f.lastModified });
      }
    }
  }
  await walk(root, '', depth);
  return out.sort((a, b) => b.modified - a.modified);
}
