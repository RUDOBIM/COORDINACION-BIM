import { supabase } from './supabase';
import type { Member } from './types';

export interface TRecipient {
  email: string;
  name: string;
  company: string;
  member_id?: string | null;
}
export interface TFile {
  name: string;
  path: string; // ruta relativa dentro de la carpeta de OneDrive
  size: number;
  modified: number;
  storage_path?: string;
}
export interface Transmittal {
  id: string;
  project_id: string;
  number: number;
  title: string;
  message: string | null;
  round_id: string | null;
  sender_id: string | null;
  sender_name: string | null;
  sender_email: string | null;
  sender_company: string | null;
  recipients: TRecipient[];
  files: TFile[];
  status: 'borrador' | 'enviado' | 'anulado';
  public_token: string;
  created_at: string;
}
export interface TEvent {
  transmittal_id: string;
  email: string;
  kind: 'view' | 'download';
  file_path: string | null;
  created_at: string;
}

const fail = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};

/** Empresa a partir del dominio del correo: rodolfo@construccionescct.com → CONSTRUCCIONESCCT */
export const companyFromEmail = (email?: string | null) => {
  const d = (email ?? '').split('@')[1] ?? '';
  const base = d.split('.')[0] ?? '';
  return ['gmail', 'hotmail', 'outlook', 'yahoo', 'live', 'icloud'].includes(base.toLowerCase()) ? '' : base.toUpperCase();
};

export const memberToRecipient = (m: Member): TRecipient => ({
  email: (m.email ?? '').toLowerCase(),
  name: m.display_name || (m.email ?? '').split('@')[0],
  company: companyFromEmail(m.email),
  member_id: m.id,
});

export const tCode = (n: number) => `TR-${String(n).padStart(3, '0')}`;
export const publicLink = (t: Pick<Transmittal, 'public_token'>) =>
  `${window.location.origin}${window.location.pathname}#/t/${t.public_token}`;

export const fmtSize = (b: number) =>
  b >= 1024 * 1024 * 1024 ? `${(b / 1024 ** 3).toFixed(2)} GB` : b >= 1024 * 1024 ? `${(b / 1024 ** 2).toFixed(1)} MB` : b <= 0 ? "0 KB" : `${Math.max(1, Math.round(b / 1024))} KB`;

export const initials = (s: string) =>
  s
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

export async function listTransmittals(projectId: string): Promise<{ list: Transmittal[]; events: TEvent[] }> {
  const { data, error } = await supabase.from('transmittals').select('*').eq('project_id', projectId).order('number', { ascending: false });
  fail(error);
  const list = (data ?? []) as Transmittal[];
  let events: TEvent[] = [];
  if (list.length) {
    const { data: ev, error: e2 } = await supabase
      .from('transmittal_events')
      .select('transmittal_id,email,kind,file_path,created_at')
      .in('transmittal_id', list.map((t) => t.id))
      .order('created_at');
    fail(e2);
    events = (ev ?? []) as TEvent[];
  }
  return { list, events };
}

/** Crea el transmittal y sube sus archivos a la nube (para que los destinatarios puedan descargarlos). */
export async function createTransmittal(
  o: {
    projectId: string;
    title: string;
    message: string;
    roundId: string | null;
    senderName: string;
    senderEmail: string;
    senderCompany: string;
    recipients: TRecipient[];
    files: (TFile & { handle: any })[];
  },
  onProgress: (msg: string, pct: number) => void
): Promise<Transmittal> {
  onProgress('Creando transmittal…', 2);
  const { data, error } = await supabase
    .from('transmittals')
    .insert({
      project_id: o.projectId,
      title: o.title.trim(),
      message: o.message.trim() || null,
      round_id: o.roundId,
      sender_name: o.senderName,
      sender_email: o.senderEmail,
      sender_company: o.senderCompany || null,
      recipients: o.recipients,
      files: [],
      status: 'borrador',
    })
    .select()
    .single();
  fail(error);
  const t = data as Transmittal;
  try {
    const out: TFile[] = [];
    const total = o.files.reduce((a, f) => a + f.size, 0) || 1;
    let done = 0;
    for (const f of o.files) {
      onProgress(`Subiendo ${f.name}…`, 5 + (done / total) * 90);
      const file: File = f.handle instanceof File ? f.handle : await f.handle.getFile();
      const safe = f.path.replace(/[^a-zA-Z0-9._/-]/g, '_');
      const storage_path = `${o.projectId}/${t.id}/${safe}`;
      const { error: up } = await supabase.storage.from('transmittals').upload(storage_path, file, { upsert: false, contentType: file.type || 'application/octet-stream' });
      fail(up);
      out.push({ name: f.name, path: f.path, size: f.size, modified: f.modified, storage_path });
      done += f.size;
    }
    onProgress('Guardando…', 97);
    const { data: upd, error: e2 } = await supabase.from('transmittals').update({ files: out, status: 'enviado' }).eq('id', t.id).select().single();
    fail(e2);
    onProgress('Listo', 100);
    return upd as Transmittal;
  } catch (e) {
    // no dejar transmittals a medias
    const paths = (await supabase.storage.from('transmittals').list(`${o.projectId}/${t.id}`, { limit: 1000 })).data ?? [];
    if (paths.length) await supabase.storage.from('transmittals').remove(paths.map((p) => `${o.projectId}/${t.id}/${p.name}`));
    await supabase.from('transmittals').delete().eq('id', t.id);
    throw e;
  }
}

export async function setTransmittalStatus(id: string, status: Transmittal['status']) {
  const { error } = await supabase.from('transmittals').update({ status }).eq('id', id);
  fail(error);
}

export async function downloadTransmittalFile(t: Transmittal, f: TFile, myEmail: string) {
  if (!f.storage_path) return;
  const { data, error } = await supabase.storage.from('transmittals').createSignedUrl(f.storage_path, 600, { download: f.name });
  fail(error);
  await supabase.from('transmittal_events').insert({ transmittal_id: t.id, email: myEmail.toLowerCase(), kind: 'download', file_path: f.storage_path });
  window.location.href = data!.signedUrl;
}

export async function logView(t: Transmittal, myEmail: string) {
  if (!t.recipients.some((r) => r.email.toLowerCase() === myEmail.toLowerCase())) return;
  await supabase.from('transmittal_events').insert({ transmittal_id: t.id, email: myEmail.toLowerCase(), kind: 'view' });
}

/** Abre el correo (Outlook / cliente predeterminado) con destinatarios, asunto y enlace. */
export function openMail(t: Transmittal, projectName: string) {
  const to = t.recipients.map((r) => r.email).filter(Boolean).join(',');
  const subject = `Transmittal ${tCode(t.number)} · ${t.title} · ${projectName}`;
  const files = t.files.slice(0, 25).map((f) => `  - ${f.path}`);
  if (t.files.length > 25) files.push(`  … y ${t.files.length - 25} archivo(s) más`);
  const body = [
    `Proyecto: ${projectName}`,
    `Transmittal: ${tCode(t.number)} – ${t.title}`,
    `Enviado por: ${t.sender_name ?? ''}${t.sender_company ? ` (${t.sender_company})` : ''}`,
    '',
    ...(t.message ? [t.message, ''] : []),
    `Archivos (${t.files.length}):`,
    ...files,
    '',
    'Descarga los archivos en el siguiente enlace (se pide confirmar tu correo):',
    publicLink(t),
  ].join('\n');
  window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ---------------- OneDrive (carpeta local vinculada) ----------------
export interface FsNode {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  handle: any;
  size?: number;
  modified?: number;
  children?: FsNode[];
}

export async function readDir(dir: any, base: string): Promise<FsNode[]> {
  const out: FsNode[] = [];
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith('.') || name.startsWith('~$')) continue;
    const path = base ? `${base}/${name}` : name;
    if (h.kind === 'directory') out.push({ name, path, kind: 'directory', handle: h });
    else {
      const f = await h.getFile();
      out.push({ name, path, kind: 'file', handle: h, size: f.size, modified: f.lastModified });
    }
  }
  return out.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'es', { numeric: true }) : a.kind === 'directory' ? -1 : 1));
}

/** Todos los archivos dentro de una carpeta (recursivo). */
export async function walkFiles(node: FsNode): Promise<FsNode[]> {
  if (node.kind === 'file') return [node];
  const kids = node.children ?? (await readDir(node.handle, node.path));
  const out: FsNode[] = [];
  for (const k of kids) out.push(...(await walkFiles(k)));
  return out;
}
