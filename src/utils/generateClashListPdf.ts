import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ClashResult, ClashStatus } from '../types';
import { generateClashSnapshotSvg } from './imageMatcher';

export interface ClashListPdfOptions {
  projectName?: string;
  testName?: string;
  reportDate?: string;
  clashes: ClashResult[];
  assignedToFilter?: string;
  statusFilter?: string;
  includeImages?: boolean;
  includeComments?: boolean;
  statusColors?: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }>;
}

/**
 * Converts an SVG Data URL or Image URL to a clean PNG data URL via HTML Canvas
 * for embedding into jsPDF table cells.
 */
async function convertImageToPngDataUrl(url: string, width = 180, height = 110): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png', 0.85));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Generates a comprehensive, high-quality Clash Results List PDF
 * with embedded clash viewpoint images, assigned to details, and comments.
 */
export async function generateClashListPdf(options: ClashListPdfOptions): Promise<jsPDF> {
  const {
    projectName = 'PROYECTO COORDINACIÓN BIM',
    testName = 'Clash Test',
    reportDate = new Date().toISOString().split('T')[0],
    clashes,
    assignedToFilter = 'All',
    statusFilter = 'All',
    includeImages = true,
    includeComments = true,
  } = options;

  // Filter clashes if filter is active
  let targetClashes = [...clashes];
  if (assignedToFilter !== 'All') {
    targetClashes = targetClashes.filter((c) => {
      const a = c.assignedTo?.trim() || 'Sin Asignar';
      return a === assignedToFilter;
    });
  }
  if (statusFilter !== 'All') {
    targetClashes = targetClashes.filter((c) => c.status === statusFilter);
  }

  // Pre-render image thumbnails for each clash if requested
  const imageMap = new Map<string, string>();
  if (includeImages) {
    const promises = targetClashes.map(async (clash) => {
      const srcUrl = clash.imageUrl || generateClashSnapshotSvg(clash);
      const pngUrl = await convertImageToPngDataUrl(srcUrl, 160, 100);
      if (pngUrl) {
        imageMap.set(clash.id, pngUrl);
      }
    });
    await Promise.all(promises);
  }

  // Landscape Letter format: 11 x 8.5 inches = 792 x 612 pt
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'letter',
    putOnlyUsedFonts: true,
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();   // 792 pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 612 pt
  const margin = 28;
  const usableWidth = pageWidth - margin * 2; // 736 pt

  let currentY = margin;

  // Header Banner
  doc.setFillColor(15, 23, 42); // Slate 900
  doc.roundedRect(margin, currentY, usableWidth, 48, 4, 4, 'F');

  doc.setFillColor(37, 99, 235); // Blue 600
  doc.rect(margin, currentY, 6, 48, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text('LISTA DE RESULTADOS DE INTERFERENCIAS (CLASH RESULTS LIST)', margin + 14, currentY + 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184); // Slate 400
  doc.text(`Proyecto: ${projectName}  |  Test: ${testName}  |  Fecha: ${reportDate}`, margin + 14, currentY + 34);

  // Filter badges on the right
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  const filterLabel = `Filtro Responsable: ${assignedToFilter === 'All' ? 'TODOS' : assignedToFilter.toUpperCase()} | Total: ${targetClashes.length} item(s)`;
  doc.text(filterLabel, margin + usableWidth - 12, currentY + 28, { align: 'right' });

  currentY += 56;

  // Build table columns and rows
  const tableHead = [
    [
      includeImages ? 'Foto / Viewpoint' : '#',
      'Conflicto',
      'Estatus',
      'Fecha',
      'Asignado a',
      'Aprobado por',
      'Elementos en Conflicto (Item 1 & 2)',
      'Comentarios',
    ],
  ];

  const tableRows = targetClashes.map((c, idx) => {
    const item1Text = `Item 1: ${c.item1.itemName || 'Elemento 1'} (${c.item1.guid || c.item1.elementId || 'GUID N/A'})`;
    const item2Text = `Item 2: ${c.item2.itemName || 'Elemento 2'} (${c.item2.guid || c.item2.elementId || 'GUID N/A'})`;
    const elementsCombined = `${item1Text}\n${item2Text}`;

    const commentsText = c.comments && c.comments.length > 0
      ? c.comments.map((cm) => `[${cm.author || 'Usuario'} ${cm.date ? `(${cm.date.split('T')[0]})` : ''}]: ${cm.body}`).join('\n')
      : '—';

    return [
      includeImages ? '' : String(idx + 1), // Cell for image rendering
      `${c.name}\nDist: ${c.distance.toFixed(3)}m${c.gridLocation ? `\nGrid: ${c.gridLocation}` : ''}`,
      c.status.toUpperCase(),
      c.foundDate || '—',
      c.assignedTo || 'Sin Asignar',
      c.approvedBy || '—',
      elementsCombined,
      commentsText,
    ];
  });

  const rowHeight = includeImages ? 52 : 30;

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin, bottom: 30 },
    head: tableHead,
    body: tableRows,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 3.5,
      textColor: [30, 41, 59],
      font: 'helvetica',
      valign: 'middle',
      minCellHeight: rowHeight,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
      fontSize: 8,
    },
    columnStyles: {
      0: { cellWidth: includeImages ? 65 : 20, halign: 'center' }, // Image / Index
      1: { cellWidth: 90, fontStyle: 'bold' },                      // Clash Name & Dist
      2: { cellWidth: 55, halign: 'center', fontStyle: 'bold' },    // Status
      3: { cellWidth: 55, halign: 'center' },                       // Found Date
      4: { cellWidth: 80, fontStyle: 'bold' },                      // Assigned To
      5: { cellWidth: 65 },                                         // Approved By
      6: { cellWidth: 185 },                                        // Items Details
      7: { cellWidth: 146 },                                        // Comments
    },
    didDrawCell: (data) => {
      // Embed clash screenshot in column 0
      if (includeImages && data.section === 'body' && data.column.index === 0) {
        const clash = targetClashes[data.row.index];
        if (clash) {
          const imgData = imageMap.get(clash.id);
          if (imgData) {
            const imgW = 58;
            const imgH = 40;
            const imgX = data.cell.x + (data.cell.width - imgW) / 2;
            const imgY = data.cell.y + (data.cell.height - imgH) / 2;
            doc.addImage(imgData, 'PNG', imgX, imgY, imgW, imgH);
          }
        }
      }
    },
    didParseCell: (data) => {
      // Color-code status column
      if (data.section === 'body' && data.column.index === 2) {
        const statusVal = String(data.cell.raw).toLowerCase();
        if (statusVal.includes('new')) {
          data.cell.styles.textColor = [220, 38, 38];
        } else if (statusVal.includes('active')) {
          data.cell.styles.textColor = [37, 99, 235];
        } else if (statusVal.includes('reviewed')) {
          data.cell.styles.textColor = [234, 88, 12];
        } else if (statusVal.includes('approved')) {
          data.cell.styles.textColor = [16, 185, 129];
        } else if (statusVal.includes('resolved')) {
          data.cell.styles.textColor = [202, 138, 4];
        }
      }
    },
  });

  // Stamp Footers across all pages
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.line(margin, pageHeight - 20, margin + usableWidth, pageHeight - 20);
    doc.text(`Lista de Conflictos Navisworks • Test: ${testName} • Filtro: ${assignedToFilter}`, margin, pageHeight - 10);
    doc.text(`Página ${i} de ${totalPages}`, margin + usableWidth, pageHeight - 10, { align: 'right' });
  }

  return doc;
}
