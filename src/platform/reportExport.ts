import * as XLSX from 'xlsx';
import { wordHeaderFooter, wordPageCss } from '../utils/wordPaging';
import { PAPERS, type PaperId, type ReportMeta, type ReportModel, type ReportTable } from './reportDocs';

const save = (blob: Blob, name: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};

/**
 * Imprime las hojas ya paginadas de la vista previa (mismo tamaño de papel, encabezado y pie).
 * Abre el diálogo de impresión del navegador (impresora o «Guardar como PDF»).
 */
export async function printReport(el: HTMLElement, paper: PaperId, title: string) {
  const p = PAPERS[paper];
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  const styles = [...document.querySelectorAll('style, link[rel="stylesheet"]')]
    .map((n) => (n instanceof HTMLLinkElement ? `<link rel="stylesheet" href="${n.href}">` : n.outerHTML))
    .join('\n');
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${styles}
<style>
  @page { size: ${p.w}in ${p.h}in; margin: 0; }
  html, body { background: #fff !important; margin: 0; padding: 0; }
  * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  .rp-sheet { box-shadow: none !important; margin: 0 !important; break-after: page; page-break-after: always; }
  .rp-sheet:last-child { break-after: auto; page-break-after: auto; }
</style></head><body>${el.innerHTML}</body></html>`);
  doc.close();
  await Promise.all(
    [...doc.querySelectorAll('link[rel="stylesheet"]')].map(
      (l) => new Promise((res) => ((l as HTMLLinkElement).sheet ? res(null) : ((l as HTMLLinkElement).onload = (l as HTMLLinkElement).onerror = () => res(null))))
    )
  );
  // esperar a que carguen las capturas (máx. 20 s)
  await Promise.race([
    Promise.all([...doc.images].map((im) => (im.complete ? null : new Promise((res) => (im.onload = im.onerror = () => res(null)))))),
    new Promise((r) => setTimeout(r, 20000)),
  ]);
  await new Promise((r) => setTimeout(r, 300));
  frame.contentWindow!.focus();
  frame.contentWindow!.print();
  setTimeout(() => frame.remove(), 60000);
}

// ---------------------------------------------------------------- Word
const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function wordTable(t: ReportTable) {
  const th = t.head.map((h) => `<th style="background:#1e293b;color:#fff;font-size:8pt;padding:4px 6px;border:1px solid #cbd5e1;">${esc(h)}</th>`).join('');
  const rows = t.rows
    .map(
      (r, i) =>
        `<tr>${r
          .map((c, j) => `<td style="font-size:8.5pt;padding:3px 6px;border:1px solid #e2e8f0;${i % 2 ? 'background:#f8fafc;' : ''}${j ? 'text-align:center;' : 'font-weight:bold;'}">${esc(c)}</td>`)
          .join('')}</tr>`
    )
    .join('');
  const foot = t.foot ? `<tr>${t.foot.map((c, j) => `<td style="font-size:8.5pt;font-weight:bold;padding:4px 6px;border:1px solid #cbd5e1;background:#f1f5f9;${j ? 'text-align:center;' : ''}">${esc(c)}</td>`).join('')}</tr>` : '';
  return `<table style="width:100%;border-collapse:collapse;margin:4pt 0 10pt;">${`<tr>${th}</tr>`}${rows}${foot}</table>`;
}

export function downloadWord(model: ReportModel, meta: ReportMeta, paper: PaperId, fileName: string) {
  const p = PAPERS[paper];
  const kpis = `<table style="width:100%;border-collapse:collapse;margin:8pt 0;"><tr>${model.kpis
    .map((k) => `<td style="border:1px solid #e2e8f0;background:#f8fafc;padding:6px;"><div style="font-size:7pt;font-weight:bold;color:${k.color ?? '#64748b'};text-transform:uppercase;">${esc(k.label)}</div><div style="font-size:15pt;font-weight:bold;color:${k.color ?? '#0f172a'};">${esc(k.value)}</div>${k.sub ? `<div style="font-size:7pt;color:#64748b;">${esc(k.sub)}</div>` : ''}</td>`)
    .join('')}</tr></table>`;
  const sections = model.sections
    .map((s, i) => {
      const legend = s.pie
        ? `<p style="font-size:8pt;color:#475569;">${s.pie.data.map((d) => `<span style="color:${d.color};">■</span> ${esc(d.name)}: <b>${d.value}</b>`).join(' &nbsp; ')}</p>`
        : '';
      const gallery = s.gallery
        ? s.gallery
            .map(
              (g) =>
                `<table style="width:100%;border-collapse:collapse;margin:6pt 0;border:1px solid #cbd5e1;"><tr><td style="background:#0f172a;color:#fff;font-size:9pt;font-weight:bold;padding:4px 6px;">${esc(g.title)}${g.badge ? ` &nbsp; <span style="color:${g.badge.color};">● ${esc(g.badge.text)}</span>` : ''}</td></tr>` +
                (g.img ? `<tr><td style="padding:4px;text-align:center;"><img src="${g.img}" width="560" style="width:5.8in;"></td></tr>` : '') +
                `<tr><td style="font-size:8.5pt;padding:4px 6px;">${g.lines.map((l, j) => (j === 0 ? `<b>${esc(l)}</b>` : esc(l))).join('<br>')}</td></tr></table>`
            )
            .join('')
        : '';
      return `<h2 style="font-size:11pt;color:#0f172a;border-bottom:1px solid #cbd5e1;text-transform:uppercase;margin-top:14pt;">${i + 1}. ${esc(s.title)}</h2>${legend}${s.table ? wordTable(s.table) : ''}${gallery}`;
    })
    .join('');
  const html = `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head><meta charset="utf-8"><title>${esc(model.title)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>
${wordPageCss(`${p.w}in ${p.h}in`, p.w > p.h, '0.7in')}
body { font-family: Calibri, Arial, sans-serif; color: #1e293b; }
</style></head><body><div class="Section1">
<p style="font-size:8pt;font-weight:bold;color:#2563eb;letter-spacing:2px;text-transform:uppercase;margin:0;">${esc(model.kicker)}</p>
<h1 style="font-size:18pt;margin:2pt 0;">${esc(meta.projectName)}</h1>
<p style="font-size:11pt;font-weight:bold;margin:0;">${esc(model.title)}</p>
<p style="font-size:9pt;color:#64748b;margin:0 0 6pt;">${esc(model.subtitle)}</p>
<p style="font-size:8.5pt;color:#475569;border-bottom:2px solid #0f172a;padding-bottom:6pt;">Fecha: <b>${esc(meta.reportDate)}</b> · Coordinador: <b>${esc(meta.coordinatorName)}</b> · Organización: <b>${esc(meta.companyName)}</b>${model.metaExtra.map((m) => ` · ${esc(m.label)}: <b>${esc(m.value)}</b>`).join('')}</p>
${kpis}${sections}
</div>
${wordHeaderFooter(`${model.kicker} · ${meta.projectName}`, `${meta.reportDate} · ${meta.coordinatorName}`, `${meta.companyName} · ${model.title}`)}
</body></html>`;
  save(new Blob(['﻿', html], { type: 'application/msword' }), fileName.endsWith('.doc') ? fileName : `${fileName}.doc`);
}

// ---------------------------------------------------------------- Excel
export function downloadExcel(model: ReportModel, meta: ReportMeta, fileName: string) {
  const wb = XLSX.utils.book_new();
  const head: (string | number)[][] = [
    [model.kicker.toUpperCase()],
    [meta.projectName],
    [model.title, model.subtitle],
    ['Fecha', meta.reportDate, 'Coordinador', meta.coordinatorName, 'Organización', meta.companyName],
    ...model.metaExtra.map((m) => [m.label, m.value]),
    [],
    ['Indicador', 'Valor', 'Nota'],
    ...model.kpis.map((k) => [k.label, k.value, k.sub ?? '']),
  ];
  const resumen = XLSX.utils.aoa_to_sheet(head);
  resumen['!cols'] = [{ wch: 28 }, { wch: 22 }, { wch: 18 }, { wch: 22 }, { wch: 16 }, { wch: 28 }];
  XLSX.utils.book_append_sheet(wb, resumen, 'Resumen');
  const used = new Set<string>(['Resumen']);
  model.sections.forEach((s, i) => {
    if (!s.table) return;
    let name = `${i + 1} ${s.title}`.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    while (used.has(name)) name = name.slice(0, 28) + '_' + i;
    used.add(name);
    const aoa = [s.table.head, ...s.table.rows, ...(s.table.foot ? [s.table.foot] : [])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = s.table.head.map((h, j) => ({ wch: Math.min(48, Math.max(h.length + 2, ...aoa.map((r) => String(r[j] ?? '').length + 1))) }));
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: s.table.head.length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, name);
  });
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

// ---------------------------------------------------------------- CSV
export function downloadCsv(model: ReportModel, fileName: string) {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [model.csv.head, ...model.csv.rows].map((r) => r.map(q).join(','));
  save(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }), fileName.endsWith('.csv') ? fileName : `${fileName}.csv`);
}
