import type { ClashComment, ClashResult, ClashStatus, ClashTest } from '../types';
import { clashMatchKey } from './clashKey';
import type { DbComment } from './types';

/** «Web to XML»: reporte XML de Clash Detective (formato Navisworks «exchange») con los cambios de la plataforma.
 *  Si existe el XML original de la ronda, se conserva COMPLETO y solo se actualizan los campos editados
 *  (estatus, aprobado por, fecha de aprobación, asignado a, comentarios y conteos del resumen).
 *  Si no existe, se reconstruye a partir de los datos guardados en la plataforma. */

const NAV_STATUS: Record<ClashStatus, string> = { new: 'New', active: 'Active', reviewed: 'Reviewed', approved: 'Approved', resolved: 'Resolved' };
const pad = (n: number) => String(n).padStart(2, '0');

/** Convierte fechas guardadas (ISO, m/d/aaaa del XML, o Date) en partes. */
export function dateParts(v?: string | Date | null): { y: number; m: number; d: number; h: number; mi: number; s: number } | null {
  if (!v) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate(), h: v.getHours(), mi: v.getMinutes(), s: v.getSeconds() };
  const t = String(v).trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return { y: +m[1], m: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) };
  // m/d/aaaa h:mm:ss AM (formato en que el lector guarda las fechas del XML)
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i);
  if (m) {
    let h = +(m[4] ?? 0);
    if (m[7]?.toUpperCase() === 'PM' && h < 12) h += 12;
    if (m[7]?.toUpperCase() === 'AM' && h === 12) h = 0;
    return { y: +m[3], m: +m[1], d: +m[2], h, mi: +(m[5] ?? 0), s: +(m[6] ?? 0) };
  }
  const dt = new Date(t);
  return isNaN(dt.getTime()) ? null : dateParts(dt);
}

function setDateEl(doc: XMLDocument, parent: Element, v?: string | Date | null) {
  const p = dateParts(v);
  parent.textContent = '';
  if (!p) return false;
  const d = doc.createElement('date');
  d.setAttribute('year', String(p.y));
  d.setAttribute('month', String(p.m));
  d.setAttribute('day', String(p.d));
  d.setAttribute('hour', String(p.h));
  d.setAttribute('minute', String(p.mi));
  d.setAttribute('second', String(p.s));
  parent.appendChild(d);
  return true;
}

const ORDER = ['description', 'resultstatus', 'clashpoint', 'gridlocation', 'createddate', 'approvedby', 'approveddate', 'assignedto', 'comments', 'clashobjects'];
/** Devuelve el hijo directo `tag`, creándolo en el orden de Navisworks si no existe. */
function child(doc: XMLDocument, cr: Element, tag: string): Element {
  const found = Array.from(cr.children).find((c) => c.tagName.toLowerCase() === tag);
  if (found) return found;
  const el = doc.createElement(tag);
  const idx = ORDER.indexOf(tag);
  const after = Array.from(cr.children).find((c) => ORDER.indexOf(c.tagName.toLowerCase()) > idx);
  cr.insertBefore(el, after ?? null);
  return el;
}
function removeChild(cr: Element, tag: string) {
  Array.from(cr.children).filter((c) => c.tagName.toLowerCase() === tag).forEach((c) => c.remove());
}

const realComments = (r: ClashResult) => (r.comments ?? []).filter((c) => !c.id.startsWith('db-') && c.id !== 'default-1');

function commentEl(doc: XMLDocument, id: number, c: { author: string; body: string; date?: string | Date | null; status?: string }) {
  const el = doc.createElement('comment');
  el.setAttribute('id', String(id));
  el.setAttribute('status', c.status ?? 'new');
  const u = doc.createElement('user');
  u.textContent = c.author;
  const b = doc.createElement('body');
  b.textContent = c.body;
  const cd = doc.createElement('createddate');
  setDateEl(doc, cd, c.date);
  el.append(u, b, cd);
  return el;
}

/** Aplica a un <clashresult> los datos de la plataforma. */
function patchResult(doc: XMLDocument, cr: Element, r: ClashResult, db: DbComment[]) {
  cr.setAttribute('status', r.status);
  child(doc, cr, 'resultstatus').textContent = NAV_STATUS[r.status] ?? r.status;
  if (r.approvedBy) child(doc, cr, 'approvedby').textContent = r.approvedBy;
  else removeChild(cr, 'approvedby');
  if (r.approvedDate && dateParts(r.approvedDate)) setDateEl(doc, child(doc, cr, 'approveddate'), r.approvedDate);
  else removeChild(cr, 'approveddate');
  if (r.assignedTo) child(doc, cr, 'assignedto').textContent = r.assignedTo;
  else removeChild(cr, 'assignedto');

  // comentarios: los del XML (con su texto editado) + los agregados en la plataforma
  const xmlC = realComments(r);
  const existing = Array.from(cr.querySelectorAll(':scope > comments > comment'));
  if (!existing.length && !xmlC.length && !db.length) return;
  const wrap = child(doc, cr, 'comments');
  existing.forEach((el, i) => {
    const c = xmlC[i];
    if (!c) return;
    const b = el.querySelector(':scope > body');
    if (b) b.textContent = c.body;
    else if (!el.children.length) el.textContent = c.body;
  });
  let next = existing.length;
  xmlC.slice(existing.length).forEach((c) => wrap.appendChild(commentEl(doc, ++next, { author: c.author, body: c.body, date: c.date })));
  db.forEach((m) =>
    wrap.appendChild(
      commentEl(doc, ++next, {
        author: m.author_name ?? 'Usuario',
        body: (m.round_number ? `[R${m.round_number}] ` : '') + m.body,
        date: new Date(m.created_at),
        status: m.status_change ? 'active' : 'new',
      })
    )
  );
}

/** Crea un <clashresult> completo desde los datos de la plataforma (cuando no hay XML original). */
function buildResult(doc: XMLDocument, r: ClashResult, db: DbComment[]): Element {
  const cr = doc.createElement('clashresult');
  cr.setAttribute('name', r.name);
  cr.setAttribute('guid', r.guid || r.id);
  if (r.href) cr.setAttribute('href', r.href);
  cr.setAttribute('status', r.status);
  cr.setAttribute('distance', String(r.distance ?? 0));
  child(doc, cr, 'description').textContent = r.description || 'Hard';
  if (r.clashPoint) {
    const cp = child(doc, cr, 'clashpoint');
    const p = doc.createElement('pos3f');
    p.setAttribute('x', String(r.clashPoint.x));
    p.setAttribute('y', String(r.clashPoint.y));
    p.setAttribute('z', String(r.clashPoint.z));
    cp.appendChild(p);
  }
  if (r.gridLocation) child(doc, cr, 'gridlocation').textContent = r.gridLocation;
  if (dateParts(r.createdDate || r.foundDate)) setDateEl(doc, child(doc, cr, 'createddate'), r.createdDate || r.foundDate);
  const objs = child(doc, cr, 'clashobjects');
  for (const it of [r.item1, r.item2]) {
    if (!it) continue;
    const o = doc.createElement('clashobject');
    const attr = (n: string, v?: string) => {
      if (!v) return;
      const a = doc.createElement('objectattribute');
      const nn = doc.createElement('name');
      nn.textContent = n;
      const vv = doc.createElement('value');
      vv.textContent = v;
      a.append(nn, vv);
      o.appendChild(a);
    };
    attr('Element ID', it.elementId);
    if (it.guid) attr('GUID', it.guid);
    if (it.layer) {
      const l = doc.createElement('layer');
      l.textContent = it.layer;
      o.appendChild(l);
    }
    if (it.path?.length) {
      const pl = doc.createElement('pathlink');
      it.path.forEach((n) => {
        const nd = doc.createElement('node');
        nd.textContent = n;
        pl.appendChild(nd);
      });
      o.appendChild(pl);
    }
    const tags = doc.createElement('smarttags');
    const tag = (n: string, v?: string) => {
      if (!v) return;
      const t = doc.createElement('smarttag');
      const nn = doc.createElement('name');
      nn.textContent = n;
      const vv = doc.createElement('value');
      vv.textContent = v;
      t.append(nn, vv);
      tags.appendChild(t);
    };
    tag('Item Name', it.itemName);
    tag('Item Type', it.itemType);
    (it.properties ?? []).forEach((p) => !['element id', 'item name', 'item type', 'guid'].includes(p.name.toLowerCase()) && tag(p.name, p.value));
    o.appendChild(tags);
    objs.appendChild(o);
  }
  patchResult(doc, cr, r, db);
  return cr;
}

/** Agrega un resultado respetando su grupo de Navisworks (<clashgroup>), creándolo si no existe. */
function appendInGroup(doc: XMLDocument, wrap: Element, r: ClashResult, el: Element) {
  const g = r.clashGroup?.trim();
  if (!g) {
    wrap.appendChild(el);
    return;
  }
  let grp = Array.from(wrap.children).find((c) => c.tagName.toLowerCase() === 'clashgroup' && c.getAttribute('name') === g);
  if (!grp) {
    grp = doc.createElement('clashgroup');
    grp.setAttribute('name', g);
    grp.setAttribute('guid', groupGuid(g));
    grp.setAttribute('status', r.status);
    grp.appendChild(doc.createElement('clashresults'));
    wrap.appendChild(grp);
  }
  const inner = Array.from(grp.children).find((c) => c.tagName.toLowerCase() === 'clashresults') ?? grp.appendChild(doc.createElement('clashresults'));
  inner.appendChild(el);
}

/** GUID estable para un grupo a partir de su nombre. */
function groupGuid(name: string) {
  let h1 = 0x811c9dc5, h2 = 0x1234567;
  for (let i = 0; i < name.length; i++) {
    h1 = Math.imul(h1 ^ name.charCodeAt(i), 16777619);
    h2 = Math.imul(h2 ^ name.charCodeAt(i), 2246822519);
  }
  const hex = ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).repeat(2);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function updateSummary(doc: XMLDocument, testEl: Element, results: ClashResult[]) {
  const s = Array.from(testEl.children).find((c) => c.tagName.toLowerCase() === 'summary') ?? testEl.insertBefore(doc.createElement('summary'), testEl.firstChild);
  const cnt = (st: ClashStatus) => String(results.filter((r) => r.status === st).length);
  s.setAttribute('total', String(results.length));
  s.setAttribute('new', cnt('new'));
  s.setAttribute('active', cnt('active'));
  s.setAttribute('reviewed', cnt('reviewed'));
  s.setAttribute('approved', cnt('approved'));
  s.setAttribute('resolved', cnt('resolved'));
}

export interface WebXmlResult {
  xml: string;
  fromOriginal: boolean;
  matched: number;
  added: number;
  total: number;
}

export function buildWebToXml(tests: ClashTest[], dbComments: DbComment[], sources: string[], batchName: string): WebXmlResult {
  const byKey = new Map<string, DbComment[]>();
  dbComments.forEach((c) => byKey.set(c.clash_key, [...(byKey.get(c.clash_key) ?? []), c]));
  const dbOf = (r: ClashResult) => byKey.get(clashMatchKey(r)) ?? [];
  const total = tests.reduce((a, t) => a + t.results.length, 0);
  let matched = 0;
  let added = 0;

  const docs = sources.map((s) => new DOMParser().parseFromString(s, 'application/xml')).filter((d) => !d.querySelector('parsererror') && d.querySelector('clashtest'));
  let doc: XMLDocument;
  if (docs.length) {
    doc = docs[0];
    // varios XML de la misma ronda: se juntan todos los tests en un solo archivo
    const tgt = doc.querySelector('clashtests') ?? doc.querySelector('clashtest')!.parentElement!;
    docs.slice(1).forEach((d) => d.querySelectorAll('clashtest').forEach((t) => tgt.appendChild(doc.importNode(t, true))));
    const testEls = Array.from(doc.querySelectorAll('clashtest'));
    for (const t of tests) {
      let tEl = testEls.find((e) => (e.getAttribute('name') || e.getAttribute('internal_name')) === t.name);
      if (!tEl) {
        tEl = doc.createElement('clashtest');
        tEl.setAttribute('name', t.name);
        tEl.setAttribute('test_type', (t.testType || 'hard').toLowerCase());
        tEl.setAttribute('status', (t.status || 'ok').toLowerCase());
        tEl.setAttribute('tolerance', String(t.tolerance ?? 0.001));
        tgt.appendChild(tEl);
      }
      const resWrap = tEl.querySelector(':scope > clashresults') ?? tEl.appendChild(doc.createElement('clashresults'));
      const els = Array.from(tEl.querySelectorAll('clashresult'));
      const byGuid = new Map(els.map((e) => [(e.getAttribute('guid') || '').toLowerCase(), e]));
      const byName = new Map(els.map((e) => [e.getAttribute('name') || '', e]));
      for (const r of t.results) {
        const el = byGuid.get((r.guid || r.id || '').toLowerCase()) ?? byName.get(r.name);
        if (el) {
          patchResult(doc, el, r, dbOf(r));
          matched++;
        } else {
          appendInGroup(doc, resWrap, r, buildResult(doc, r, dbOf(r)));
          added++;
        }
      }
      updateSummary(doc, tEl, t.results);
    }
  } else {
    doc = document.implementation.createDocument(null, 'exchange', null);
    const units = tests[0]?.units || 'm';
    doc.documentElement.setAttribute('units', units);
    doc.documentElement.setAttribute('filename', batchName);
    const bt = doc.createElement('batchtest');
    bt.setAttribute('name', batchName);
    bt.setAttribute('internal_name', batchName);
    bt.setAttribute('units', units);
    const cts = doc.createElement('clashtests');
    bt.appendChild(cts);
    doc.documentElement.appendChild(bt);
    for (const t of tests) {
      const tEl = doc.createElement('clashtest');
      tEl.setAttribute('name', t.name);
      tEl.setAttribute('test_type', (t.testType || 'hard').toLowerCase());
      tEl.setAttribute('status', (t.status || 'ok').toLowerCase());
      tEl.setAttribute('tolerance', String(t.tolerance ?? 0.001));
      const s = doc.createElement('summary');
      const tt = doc.createElement('testtype');
      tt.textContent = t.testType || 'Hard';
      const ts = doc.createElement('teststatus');
      ts.textContent = t.status || 'OK';
      s.append(tt, ts);
      tEl.appendChild(s);
      const rw = doc.createElement('clashresults');
      t.results.forEach((r) => {
        appendInGroup(doc, rw, r, buildResult(doc, r, dbOf(r)));
        added++;
      });
      tEl.appendChild(rw);
      updateSummary(doc, tEl, t.results);
      cts.appendChild(tEl);
    }
  }
  const body = new XMLSerializer().serializeToString(doc).replace(/^<\?xml[^>]*\?>\s*/, '');
  return { xml: `<?xml version="1.0" encoding="UTF-8" ?>\n${body}`, fromOriginal: docs.length > 0, matched, added, total };
}

export const navStatusLabel = (s: ClashStatus) => NAV_STATUS[s] ?? s;
export const fmtDate = (v?: string | null) => {
  const p = dateParts(v);
  return p ? `${pad(p.d)}/${pad(p.m)}/${p.y}` : '';
};
export type { ClashComment };
