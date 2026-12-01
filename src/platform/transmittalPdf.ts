import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { fmtSize, publicLink, tCode, type TEvent, type Transmittal } from './transmittals';

/** PDF formal del Transmittal (carta vertical): datos generales, destinatarios con su estado, archivos y acuse. */
export function downloadTransmittalPdf(t: Transmittal, o: { projectName: string; projectCode?: string | null; roundLabel?: string; events: TEvent[] }) {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const M = 15;
  const navy: [number, number, number] = [15, 23, 42];
  const blue: [number, number, number] = [37, 99, 235];
  const fdate = (d: string | number) => new Date(d).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

  // encabezado
  doc.setFillColor(...navy);
  doc.rect(0, 0, W, 24, 'F');
  doc.setFillColor(...blue);
  doc.rect(0, 24, W, 1.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('TRANSMITTAL', M, 11);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`${o.projectName}${o.projectCode ? ` · ${o.projectCode}` : ''}`, M, 18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(tCode(t.number), W - M, 13, { align: 'right' });
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text(t.status === 'anulado' ? 'ANULADO' : 'ENVIADO', W - M, 19, { align: 'right' });

  // datos generales
  doc.setTextColor(...navy);
  autoTable(doc, {
    startY: 31,
    margin: { left: M, right: M },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2, lineColor: [226, 232, 240], textColor: [30, 41, 59] },
    columnStyles: { 0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 38 }, 2: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 32 } },
    body: [
      ['Título', { content: t.title, colSpan: 3, styles: { fontStyle: 'bold' } }],
      ['Fecha de envío', fdate(t.created_at), 'Ronda', o.roundLabel || '—'],
      ['Enviado por', `${t.sender_name ?? ''}${t.sender_email ? `\n${t.sender_email}` : ''}`, 'Empresa remitente', t.sender_company || '—'],
      ['Archivos', `${t.files.length} · ${fmtSize(t.files.reduce((a, f) => a + f.size, 0))}`, 'Destinatarios', String(t.recipients.length)],
    ],
  });

  let y = (doc as any).lastAutoTable.finalY + 6;
  if (t.message) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text('Mensaje', M, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const lines = doc.splitTextToSize(t.message, W - 2 * M - 6);
    const h = lines.length * 4 + 5;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(M, y + 2, W - 2 * M, h, 1.5, 1.5, 'FD');
    doc.text(lines, M + 3, y + 7);
    y += h + 8;
  }

  // destinatarios
  const last = (email: string, kind: TEvent['kind']) => {
    const e = o.events.filter((x) => x.email === email.toLowerCase() && x.kind === kind);
    return e.length ? fdate(e[e.length - 1].created_at) : '—';
  };
  autoTable(doc, {
    startY: y,
    margin: { left: M, right: M },
    head: [['Destinatario', 'Correo', 'Empresa', 'Visto', 'Descargado']],
    body: t.recipients.map((r) => [r.name, r.email, r.company || '—', last(r.email, 'view'), last(r.email, 'download')]),
    theme: 'striped',
    headStyles: { fillColor: navy, fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 1.8 },
    columnStyles: { 3: { cellWidth: 26 }, 4: { cellWidth: 26 } },
  });

  // archivos
  autoTable(doc, {
    startY: (doc as any).lastAutoTable.finalY + 6,
    margin: { left: M, right: M },
    head: [['#', 'Archivo', 'Ruta', 'Tamaño', 'Modificado']],
    body: t.files.map((f, i) => [String(i + 1), f.name, f.path.split('/').slice(0, -1).join('/'), fmtSize(f.size), f.modified ? new Date(f.modified).toLocaleDateString('es-MX') : '—']),
    theme: 'striped',
    headStyles: { fillColor: navy, fontSize: 8.5 },
    styles: { fontSize: 7.5, cellPadding: 1.6, overflow: 'linebreak' },
    columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 52, fontStyle: 'bold' }, 3: { cellWidth: 18 }, 4: { cellWidth: 20 } },
  });

  // enlace y acuse de recibo
  y = (doc as any).lastAutoTable.finalY + 8;
  const H = doc.internal.pageSize.getHeight();
  if (y > H - 55) {
    doc.addPage();
    y = 20;
  }
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Descarga de archivos (se pide confirmar el correo del destinatario):', M, y);
  doc.setTextColor(...blue);
  doc.textWithLink(publicLink(t), M, y + 4.5, { url: publicLink(t) });
  y += 14;
  doc.setTextColor(...navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Acuse de recibo', M, y);
  doc.setFont('helvetica', 'normal');
  doc.setDrawColor(148, 163, 184);
  const colW = (W - 2 * M - 10) / 3;
  ['Nombre', 'Firma', 'Fecha'].forEach((l, i) => {
    const x = M + i * (colW + 5);
    doc.line(x, y + 16, x + colW, y + 16);
    doc.setFontSize(7.5);
    doc.text(l, x, y + 20);
  });

  // pie con número de página
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(`BIM Loading · ${tCode(t.number)} · ${o.projectName}`, M, H - 8);
    doc.text(`Página ${i} de ${n}`, W - M, H - 8, { align: 'right' });
  }
  doc.save(`${tCode(t.number)}_${t.title.replace(/[^\w.-]+/g, '_').slice(0, 60)}.pdf`);
}
