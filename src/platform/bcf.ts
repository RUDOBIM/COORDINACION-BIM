// BCF 2.1 (BIM Collaboration Format): exporta las interferencias de una ronda como incidencias para
// BIMcollab, Solibri, Autodesk Construction Cloud, Revizto, etc., e importa los BCF que regresan
// (comentarios y estado) al seguimiento de la plataforma.
import type { ClashResult, ClashTest } from '../types';
import { clashMatchKey } from './clashKey';
import type { DbComment, Round, Tracking, TrackingStatus } from './types';

// ------------------------------------------------------------------ ZIP mínimo (sin dependencias)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(d: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC_TABLE[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Crea un ZIP sin compresión (método «store»): suficiente para BCF y lo leen todas las herramientas. */
export function makeZip(files: { name: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true); // nombres UTF-8
    h.setUint16(8, 0, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, f.data.length, true);
    h.setUint32(22, f.data.length, true);
    h.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, f.data.length, true);
    c.setUint32(24, f.data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, size, true);
  e.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(e.buffer)] as BlobPart[], { type: 'application/octet-stream' });
}

/** Lee un ZIP (store o deflate) y devuelve sus archivos. */
export async function readZip(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const v = new DataView(buf);
  const out = new Map<string, Uint8Array>();
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--)
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('El archivo no es un BCF válido (ZIP dañado).');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true);
    const xlen = v.getUint16(p + 30, true);
    const clen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = new Uint8Array(buf.slice(start, start + csize));
    if (method === 0) out.set(name, raw);
    else if (method === 8) {
      const ds = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat));
      out.set(name, new Uint8Array(await new Response(ds).arrayBuffer()));
    }
  }
  return out;
}

// ------------------------------------------------------------------ utilidades
const esc = (s: unknown) =>
  String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** UUID estable a partir de un texto (para interferencias sin GUID de Navisworks). */
function uuidFrom(text: string) {
  const h = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b].map((seed) => {
    let x = seed >>> 0;
    for (let i = 0; i < text.length; i++) x = Math.imul(x ^ text.charCodeAt(i), 0x01000193) >>> 0;
    return x.toString(16).padStart(8, '0');
  });
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-a${s.slice(17, 20)}-${s.slice(20, 32)}`;
}
const iso = (v?: string | null) => {
  if (!v) return new Date().toISOString();
  const d = new Date(v);
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
};
export const topicGuidOf = (r: ClashResult) => (UUID_RE.test(r.guid || '') ? r.guid.toLowerCase() : uuidFrom(clashMatchKey(r)));

const TRACK_TO_BCF: Record<TrackingStatus, string> = { abierta: 'Open', en_proceso: 'In Progress', resuelta: 'Resolved', validada: 'Closed', no_aplica: 'Closed' };
const BCF_TO_TRACK = (s: string): TrackingStatus | null => {
  const v = s.trim().toLowerCase();
  if (!v) return null;
  if (v.startsWith('open') || v.startsWith('abiert') || v === 'active' || v === 'new' || v.startsWith('reopen')) return 'abierta';
  if (v.includes('progress') || v.includes('proceso') || v.startsWith('assigned')) return 'en_proceso';
  if (v.startsWith('resolv') || v.startsWith('fixed') || v.startsWith('resuel')) return 'resuelta';
  if (v.startsWith('clos') || v.startsWith('done') || v.startsWith('cerrad') || v.startsWith('valid')) return 'validada';
  return null;
};

async function toPng(url: string): Promise<Uint8Array | null> {
  try {
    const blob = await (await fetch(url)).blob();
    if (blob.type === 'image/png') return new Uint8Array(await blob.arrayBuffer());
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    const png: Blob | null = await new Promise((r) => c.toBlob(r, 'image/png'));
    return png ? new Uint8Array(await png.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ exportar
export async function exportRoundBcf(o: {
  projectName: string;
  projectId: string;
  round: Round;
  tests: ClashTest[];
  comments: DbComment[];
  tracking: Tracking[];
  author: string;
  images?: boolean;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ blob: Blob; topics: number }> {
  const enc = new TextEncoder();
  const files: { name: string; data: Uint8Array }[] = [];
  const put = (name: string, text: string) => files.push({ name, data: enc.encode(text) });
  put('bcf.version', `<?xml version="1.0" encoding="UTF-8"?>\n<Version VersionId="2.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><DetailedVersion>2.1</DetailedVersion></Version>`);
  put('project.bcfp', `<?xml version="1.0" encoding="UTF-8"?>\n<ProjectExtension xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Project ProjectId="${esc(o.projectId)}"><Name>${esc(o.projectName)}</Name></Project><ExtensionSchema></ExtensionSchema></ProjectExtension>`);
  const trk = new Map(o.tracking.map((t) => [t.clash_key, t]));
  const byKey = new Map<string, DbComment[]>();
  o.comments.forEach((c) => byKey.set(c.clash_key, [...(byKey.get(c.clash_key) ?? []), c]));
  const all = o.tests.flatMap((t) => t.results.map((r) => ({ t, r })));
  let i = 0;
  for (const { t, r } of all) {
    o.onProgress?.(++i, all.length);
    const key = clashMatchKey(r);
    const tg = topicGuidOf(r);
    const tr = trk.get(key);
    const status = tr ? TRACK_TO_BCF[tr.tracking_status] : r.status === 'resolved' ? 'Resolved' : r.status === 'approved' ? 'Closed' : 'Open';
    const vpGuid = uuidFrom(`vp:${tg}`);
    const coms = [
      ...(r.comments ?? []).filter((c) => !c.id.startsWith('db-') && c.id !== 'default-1').map((c) => ({ author: c.author, body: c.body, date: c.date })),
      ...(byKey.get(key) ?? []).map((c) => ({ author: c.author_name ?? 'Usuario', body: (c.round_number ? `[R${c.round_number}] ` : '') + c.body, date: c.created_at })),
    ];
    const desc = [
      `Test: ${t.name}`,
      `Distancia: ${Number(r.distance ?? 0).toFixed(3)} ${t.units || 'm'}`,
      r.gridLocation ? `Ubicación: ${r.gridLocation}` : '',
      `Elemento 1: ${r.item1?.itemName ?? ''} ${r.item1?.elementId ? `[${r.item1.elementId}]` : ''}`,
      `Elemento 2: ${r.item2?.itemName ?? ''} ${r.item2?.elementId ? `[${r.item2.elementId}]` : ''}`,
      `Ronda: R${o.round.number} · ${o.round.name}`,
    ].filter(Boolean).join('\n');
    const markup = `<?xml version="1.0" encoding="UTF-8"?>
<Markup xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Topic Guid="${tg}" TopicType="Clash" TopicStatus="${status}">
    <Title>${esc(`${r.name} · ${t.name}`)}</Title>
    <Priority>${esc(tr?.priority === 'alta' ? 'High' : tr?.priority === 'baja' ? 'Low' : 'Normal')}</Priority>
    <Labels>${esc(t.name)}</Labels>
    <CreationDate>${iso(r.createdDate || r.foundDate)}</CreationDate>
    <CreationAuthor>${esc(o.author)}</CreationAuthor>
    ${tr?.responsible_email ? `<AssignedTo>${esc(tr.responsible_email)}</AssignedTo>` : r.assignedTo ? `<AssignedTo>${esc(r.assignedTo)}</AssignedTo>` : ''}
    ${tr?.due_date ? `<DueDate>${iso(tr.due_date)}</DueDate>` : ''}
    <Description>${esc(desc)}</Description>
  </Topic>
${coms
  .map(
    (c) => `  <Comment Guid="${uuidFrom(`c:${tg}:${c.date}:${c.body}`)}">
    <Date>${iso(c.date)}</Date>
    <Author>${esc(c.author)}</Author>
    <Comment>${esc(c.body)}</Comment>
    <Viewpoint Guid="${vpGuid}"/>
  </Comment>`
  )
  .join('\n')}
  <Viewpoints Guid="${vpGuid}">
    <Viewpoint>viewpoint.bcfv</Viewpoint>
    <Snapshot>snapshot.png</Snapshot>
  </Viewpoints>
</Markup>`;
    put(`${tg}/markup.bcf`, markup);
    // cámara: mirando al punto del clash desde una diagonal (coordenadas del modelo, metros)
    const p = r.clashPoint ?? { x: 0, y: 0, z: 0 };
    const d = 4;
    const comps = [r.item1, r.item2]
      .filter((it) => it && (it.guid || it.elementId))
      .map((it) => `<Component IfcGuid="${esc(it!.guid ?? '')}"><OriginatingSystem>Navisworks</OriginatingSystem><AuthoringToolId>${esc(it!.elementId ?? '')}</AuthoringToolId></Component>`)
      .join('');
    put(
      `${tg}/viewpoint.bcfv`,
      `<?xml version="1.0" encoding="UTF-8"?>
<VisualizationInfo Guid="${vpGuid}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Components><Selection>${comps}</Selection><Visibility DefaultVisibility="true"/></Components>
  <PerspectiveCamera>
    <CameraViewPoint><X>${p.x + d}</X><Y>${p.y - d}</Y><Z>${p.z + d}</Z></CameraViewPoint>
    <CameraDirection><X>${-0.577}</X><Y>${0.577}</Y><Z>${-0.577}</Z></CameraDirection>
    <CameraUpVector><X>0</X><Y>0</Y><Z>1</Z></CameraUpVector>
    <FieldOfView>60</FieldOfView>
  </PerspectiveCamera>
</VisualizationInfo>`
    );
    if (o.images !== false && r.imageUrl) {
      const png = await toPng(r.imageUrl);
      if (png) files.push({ name: `${tg}/snapshot.png`, data: png });
    }
  }
  return { blob: makeZip(files), topics: all.length };
}

// ------------------------------------------------------------------ importar
export interface BcfTopicIn {
  guid: string;
  title: string;
  status: string;
  assignedTo: string;
  comments: { guid: string; author: string; date: string; body: string }[];
}

export async function parseBcf(file: File): Promise<BcfTopicIn[]> {
  const zip = await readZip(await file.arrayBuffer());
  const dec = new TextDecoder();
  const out: BcfTopicIn[] = [];
  for (const [name, data] of zip) {
    if (!/(^|\/)markup\.bcf$/i.test(name)) continue;
    const doc = new DOMParser().parseFromString(dec.decode(data), 'application/xml');
    const topic = doc.querySelector('Topic');
    if (!topic) continue;
    const txt = (el: Element | null | undefined, tag: string) => el?.getElementsByTagName(tag)[0]?.textContent?.trim() ?? '';
    out.push({
      guid: (topic.getAttribute('Guid') || name.split('/')[0]).toLowerCase(),
      title: txt(topic, 'Title'),
      status: topic.getAttribute('TopicStatus') || '',
      assignedTo: txt(topic, 'AssignedTo'),
      comments: Array.from(doc.getElementsByTagName('Comment'))
        .filter((c) => c.parentElement?.tagName === 'Markup')
        .map((c) => ({
          guid: c.getAttribute('Guid') || '',
          author: txt(c, 'Author'),
          date: txt(c, 'Date'),
          body: Array.from(c.children).find((x) => x.tagName === 'Comment')?.textContent?.trim() ?? '',
        }))
        .filter((c) => c.body),
    });
  }
  return out;
}

/** Relaciona cada incidencia BCF con su interferencia (por GUID del tema, o por nombre en el título). */
export function matchBcf(topics: BcfTopicIn[], tests: ClashTest[]) {
  const byGuid = new Map<string, ClashResult>();
  const byName = new Map<string, ClashResult>();
  tests.forEach((t) =>
    t.results.forEach((r) => {
      byGuid.set(topicGuidOf(r), r);
      byName.set(`${r.name} · ${t.name}`.toLowerCase(), r);
    })
  );
  return topics.map((tp) => {
    const r = byGuid.get(tp.guid) ?? byName.get(tp.title.toLowerCase()) ?? null;
    return { topic: tp, clash: r, key: r ? clashMatchKey(r) : null, tracking: BCF_TO_TRACK(tp.status) };
  });
}
