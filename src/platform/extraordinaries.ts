import { supabase } from './supabase';
import type { ClashResult } from '../types';
import type { Annotation } from '../components/AnnotationLayer';
import type { Priority, Round, TrackingStatus } from './types';
import { ensurePermission, getLinkedFolder, roundFolderName, safeName } from './archive';

export interface Extra {
  id: string;
  project_id: string;
  number: number;
  round_id: string | null;
  round_number: number | null;
  clash_key: string | null;
  clash_id: string | null;
  clash_name: string | null;
  test_name: string | null;
  clash_data: {
    status?: string;
    distance?: number;
    gridLocation?: string;
    description?: string;
    item1?: { itemName?: string; elementId?: string; layer?: string };
    item2?: { itemName?: string; elementId?: string; layer?: string };
    clashPoint?: { x: number; y: number; z: number };
    assignedTo?: string;
    approvedBy?: string;
  };
  annotations: Annotation[];
  image_path: string | null;
  onedrive_path: string | null;
  tracking_status: TrackingStatus;
  priority: Priority;
  responsible_email: string | null;
  responsible_discipline: string | null;
  due_date: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
}

const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};
export const extCode = (n: number) => `EXT-${String(n).padStart(3, '0')}`;
export const extKey = (id: string) => `ext:${id}`;

export async function listExtras(projectId: string): Promise<Extra[]> {
  const { data, error } = await supabase.from('extraordinaries').select('*').eq('project_id', projectId).order('number');
  fail(error);
  return (data ?? []) as Extra[];
}

export async function signedImages(paths: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  const ps = paths.filter(Boolean);
  for (let i = 0; i < ps.length; i += 200) {
    const { data } = await supabase.storage.from('clash-images').createSignedUrls(ps.slice(i, i + 200), 60 * 60 * 8);
    data?.forEach((d) => d.signedUrl && d.path && m.set(d.path, d.signedUrl));
  }
  return m;
}

export async function updateExtra(id: string, patch: Partial<Extra>) {
  const { error } = await supabase.from('extraordinaries').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
  fail(error);
}

/**
 * Guarda un extraordinario: registro en la nube + imagen, y copia en la carpeta de la ronda en OneDrive
 * (RONDAS/<ronda>/EXTRAORDINARIOS) si la carpeta está vinculada; si no, descarga la imagen para guardarla ahí.
 */
export async function createExtra(o: {
  projectId: string;
  round: Round;
  clash: ClashResult;
  clashKey: string;
  image: Blob;
  annotations: Annotation[];
  userName: string;
  fileHandle?: any;
}): Promise<{ extra: Extra; savedTo: 'carpeta' | 'onedrive' | 'descarga' }> {
  const c = o.clash;
  const pick = (it?: ClashResult['item1']) => (it ? { itemName: it.itemName, elementId: it.elementId, layer: it.layer } : undefined);
  const { data, error } = await supabase
    .from('extraordinaries')
    .insert({
      project_id: o.projectId,
      round_id: o.round.id,
      round_number: o.round.number,
      clash_key: o.clashKey,
      clash_id: c.id,
      clash_name: c.name,
      test_name: c.testName ?? null,
      clash_data: {
        status: c.status,
        distance: c.distance,
        gridLocation: c.gridLocation,
        description: c.description,
        item1: pick(c.item1),
        item2: pick(c.item2),
        clashPoint: c.clashPoint,
        assignedTo: c.assignedTo,
        approvedBy: c.approvedBy,
      },
      annotations: o.annotations,
      created_by_name: o.userName,
    })
    .select()
    .single();
  fail(error);
  let extra = data as Extra;
  const code = extCode(extra.number);
  const fileName = `${code}_${safeName(c.name)}.png`;

  // imagen en la nube
  const path = `${o.projectId}/extra/${extra.id}.png`;
  const { error: up } = await supabase.storage.from('clash-images').upload(path, o.image, { contentType: 'image/png' });
  if (up) {
    await supabase.from('extraordinaries').delete().eq('id', extra.id);
    throw new Error(up.message);
  }

  // 1) carpeta elegida por el usuario («Guardar como…»)
  if (o.fileHandle) {
    try {
      const w = await o.fileHandle.createWritable();
      await w.write(o.image);
      await w.close();
      const where = `${o.fileHandle.name}`;
      await supabase.from('extraordinaries').update({ image_path: path, onedrive_path: where }).eq('id', extra.id);
      extra = { ...extra, image_path: path, onedrive_path: where };
      return { extra, savedTo: 'carpeta' as const };
    } catch {
      /* si falla, sigue con OneDrive / descarga */
    }
  }
  // 2) copia en OneDrive (carpeta de la ronda)
  let onedrive: string | null = null;
  try {
    const root = await getLinkedFolder(o.projectId);
    if (root && (await ensurePermission(root, true))) {
      const folder = roundFolderName(o.round);
      const dir = await (await (await root.getDirectoryHandle('RONDAS', { create: true })).getDirectoryHandle(folder, { create: true })).getDirectoryHandle('EXTRAORDINARIOS', { create: true });
      const fh = await dir.getFileHandle(fileName, { create: true });
      const w = await fh.createWritable();
      await w.write(o.image);
      await w.close();
      const info = await dir.getFileHandle(fileName.replace(/\.png$/, '.json'), { create: true });
      const wi = await info.createWritable();
      await wi.write(JSON.stringify({ id: code, ronda: o.round.number, interferencia: c.name, test: c.testName, ...extra.clash_data, anotaciones: o.annotations, creado_por: o.userName, fecha: extra.created_at }, null, 2));
      await wi.close();
      onedrive = `${root.name}/RONDAS/${folder}/EXTRAORDINARIOS/${fileName}`;
    }
  } catch {
    onedrive = null;
  }
  if (!onedrive) {
    // sin carpeta vinculada: se descarga para guardarla en RONDAS/<ronda>/EXTRAORDINARIOS
    const a = document.createElement('a');
    a.href = URL.createObjectURL(o.image);
    a.download = fileName;
    a.click();
  }
  await supabase.from('extraordinaries').update({ image_path: path, onedrive_path: onedrive }).eq('id', extra.id);
  extra = { ...extra, image_path: path, onedrive_path: onedrive };
  return { extra, savedTo: onedrive ? 'onedrive' : 'descarga' };
}
