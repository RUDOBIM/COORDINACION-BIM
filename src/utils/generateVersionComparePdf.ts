import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { GlobalVersionComparison } from './versionComparator';

export function generateSearchableVersionComparePdf(comparison: GlobalVersionComparison): jsPDF {
  const {
    version1Meta,
    version2Meta,
    v1GlobalStats,
    v2GlobalStats,
    deltaTotal,
    deltaTotalPct,
    deltaResolutionRate,
    totalResolvedInV2,
    totalNewInV2,
    totalStatusChanged,
    testComparisons,
    allClashesDiff,
  } = comparison;

  // Letter Size: 8.5 x 11 in = 612 x 792 pt (72 DPI coordinates, 100% scale)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
    putOnlyUsedFonts: true,
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  const usableWidth = pageWidth - margin * 2;

  let currentY = margin;

  const addHeader = (titleSuffix = '') => {
    // Top Bar
    doc.setFillColor(37, 99, 235); // Blue 600
    doc.rect(margin, currentY, usableWidth, 4, 'F');
    currentY += 12;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(37, 99, 235);
    doc.text('REPORTE COMPARATIVO DE EVOLUCIÓN BIM ENTRE VERSIONES', margin, currentY);
    currentY += 14;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(`Comparativa: ${version1Meta.versionTag} vs ${version2Meta.versionTag} ${titleSuffix}`, margin, currentY);
    currentY += 14;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`Base: ${version1Meta.name} (${version1Meta.date}) | Revisión: ${version2Meta.name} (${version2Meta.date})`, margin, currentY);
    doc.text(`Emisión: ${new Date().toLocaleDateString()} | Autor: ${version2Meta.author || 'Coordinación BIM'}`, margin + usableWidth, currentY, { align: 'right' });
    currentY += 10;

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(1);
    doc.line(margin, currentY, margin + usableWidth, currentY);
    currentY += 14;
  };

  const addFooter = (pageNum: number, totalPages: number) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.line(margin, pageHeight - 30, margin + usableWidth, pageHeight - 30);
    doc.text('Generado con Navisworks Clash Detective - Módulo Comparador de Versiones BIM', margin, pageHeight - 18);
    doc.text(`Página ${pageNum} de ${totalPages}`, margin + usableWidth, pageHeight - 18, { align: 'right' });
  };

  // PAGE 1: Header + Global Evolution KPI Matrix + Suite Table
  addHeader();

  // Evolution Metric Cards Strip
  const boxHeight = 46;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, currentY, usableWidth, boxHeight, 4, 4, 'FD');

  const colWidth = usableWidth / 4;

  // Box 1: Total Clashes Delta
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('TOTAL CONFLICTOS', margin + 10, currentY + 14);
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(`${v1GlobalStats.total} → ${v2GlobalStats.total}`, margin + 10, currentY + 33);
  doc.setFontSize(8.5);
  doc.setTextColor(deltaTotal <= 0 ? 16 : 220, deltaTotal <= 0 ? 185 : 38, deltaTotal <= 0 ? 129 : 38);
  doc.text(`(${deltaTotal > 0 ? '+' : ''}${deltaTotal} | ${deltaTotalPct}%)`, margin + 10, currentY + 44);

  // Box 2: Resolved in V2
  doc.setFontSize(7.5);
  doc.setTextColor(16, 185, 129);
  doc.text('SOLVENTADOS EN V2', margin + colWidth + 10, currentY + 14);
  doc.setFontSize(14);
  doc.text(`+${totalResolvedInV2}`, margin + colWidth + 10, currentY + 34);

  // Box 3: New in V2
  doc.setFontSize(7.5);
  doc.setTextColor(220, 38, 38);
  doc.text('NUEVOS EN V2', margin + colWidth * 2 + 10, currentY + 14);
  doc.setFontSize(14);
  doc.text(`+${totalNewInV2}`, margin + colWidth * 2 + 10, currentY + 34);

  // Box 4: Tasa de Resolución Delta
  doc.setFontSize(7.5);
  doc.setTextColor(37, 99, 235);
  doc.text('TASA DE RESOLUCIÓN', margin + colWidth * 3 + 10, currentY + 14);
  doc.setFontSize(13);
  doc.text(`${v1GlobalStats.resolutionRate}% → ${v2GlobalStats.resolutionRate}%`, margin + colWidth * 3 + 10, currentY + 33);
  doc.setFontSize(8.5);
  doc.setTextColor(16, 185, 129);
  doc.text(`(+${deltaResolutionRate}%)`, margin + colWidth * 3 + 10, currentY + 44);

  currentY += boxHeight + 16;

  // SECTION 1: Matriz Comparativa por Suite / Test
  doc.setFillColor(37, 99, 235);
  doc.rect(margin, currentY, 14, 14, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('1', margin + 4.5, currentY + 10.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('1. Comparativa de Suites de Detección (V1 Base vs V2 Revisión)', margin + 20, currentY + 11);
  currentY += 18;

  const testHeaders = [
    'Suite / Test Name',
    'Total V1',
    'Total V2',
    'Delta',
    'Solventados',
    'Nuevos',
    'Resol. V1',
    'Resol. V2',
    'Mejora',
  ];

  const testRows = testComparisons.map((t) => [
    t.testName,
    String(t.v1Stats.total),
    String(t.v2Stats.total),
    `${t.deltaTotal > 0 ? '+' : ''}${t.deltaTotal} (${t.deltaTotalPct}%)`,
    `+${t.resolvedCount}`,
    `+${t.newCount}`,
    `${t.v1Stats.resolutionRate}%`,
    `${t.v2Stats.resolutionRate}%`,
    `${t.deltaResolutionRate > 0 ? '+' : ''}${t.deltaResolutionRate}%`,
  ]);

  testRows.push([
    'TOTAL PROYECTO',
    String(v1GlobalStats.total),
    String(v2GlobalStats.total),
    `${deltaTotal > 0 ? '+' : ''}${deltaTotal} (${deltaTotalPct}%)`,
    `+${totalResolvedInV2}`,
    `+${totalNewInV2}`,
    `${v1GlobalStats.resolutionRate}%`,
    `${v2GlobalStats.resolutionRate}%`,
    `${deltaResolutionRate > 0 ? '+' : ''}${deltaResolutionRate}%`,
  ]);

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin },
    head: [testHeaders],
    body: testRows,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 4,
      textColor: [30, 41, 59],
      font: 'helvetica',
      halign: 'center',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { halign: 'left', fontStyle: 'bold', cellWidth: 150 },
      1: { halign: 'center', cellWidth: 42 },
      2: { halign: 'center', fontStyle: 'bold', cellWidth: 42 },
      3: { halign: 'center', fontStyle: 'bold', cellWidth: 62 },
      4: { halign: 'center', textColor: [16, 185, 129], cellWidth: 55 },
      5: { halign: 'center', textColor: [220, 38, 38], cellWidth: 45 },
      6: { halign: 'center', cellWidth: 45 },
      7: { halign: 'center', fontStyle: 'bold', cellWidth: 45 },
      8: { halign: 'center', fontStyle: 'bold', textColor: [16, 185, 129], cellWidth: 54 },
    },
    didParseCell: (data) => {
      if (data.row.index === testRows.length - 1) {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 20;

  // SECTION 2: Resumen Comparativo de Estatus Navisworks
  doc.setFillColor(37, 99, 235);
  doc.rect(margin, currentY, 14, 14, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('2', margin + 4.5, currentY + 10.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('2. Evolución Consolidada por Estatus Navisworks', margin + 20, currentY + 11);
  currentY += 18;

  const statusRows = [
    [
      'Nuevo (New)',
      String(v1GlobalStats.newCount),
      String(v2GlobalStats.newCount),
      `${v2GlobalStats.newCount - v1GlobalStats.newCount > 0 ? '+' : ''}${v2GlobalStats.newCount - v1GlobalStats.newCount}`,
      'Nuevas interferencias detectadas en la revisión',
    ],
    [
      'Activo (Active)',
      String(v1GlobalStats.activeCount),
      String(v2GlobalStats.activeCount),
      `${v2GlobalStats.activeCount - v1GlobalStats.activeCount > 0 ? '+' : ''}${v2GlobalStats.activeCount - v1GlobalStats.activeCount}`,
      'Conflictos pendientes de resolución',
    ],
    [
      'Revisado (Reviewed)',
      String(v1GlobalStats.reviewedCount),
      String(v2GlobalStats.reviewedCount),
      `${v2GlobalStats.reviewedCount - v1GlobalStats.reviewedCount > 0 ? '+' : ''}${v2GlobalStats.reviewedCount - v1GlobalStats.reviewedCount}`,
      'Conflictos con propuesta de solución',
    ],
    [
      'Aprobado (Approved)',
      String(v1GlobalStats.approvedCount),
      String(v2GlobalStats.approvedCount),
      `${v2GlobalStats.approvedCount - v1GlobalStats.approvedCount > 0 ? '+' : ''}${v2GlobalStats.approvedCount - v1GlobalStats.approvedCount}`,
      'Interferencias toleradas o aprobadas',
    ],
    [
      'Resuelto (Resolved)',
      String(v1GlobalStats.resolvedCount),
      String(v2GlobalStats.resolvedCount),
      `+${v2GlobalStats.resolvedCount - v1GlobalStats.resolvedCount}`,
      'Interferencias solventadas y verificadas',
    ],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin },
    head: [['Estatus', 'Cantidad V1', 'Cantidad V2', 'Delta', 'Interpretación Técnica']],
    body: statusRows,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 4,
      textColor: [30, 41, 59],
      font: 'helvetica',
    },
    headStyles: {
      fillColor: [37, 99, 235],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { halign: 'left', fontStyle: 'bold', cellWidth: 100 },
      1: { halign: 'center', cellWidth: 60 },
      2: { halign: 'center', fontStyle: 'bold', cellWidth: 60 },
      3: { halign: 'center', fontStyle: 'bold', cellWidth: 50 },
      4: { halign: 'left', cellWidth: 270 },
    },
  });

  // PAGE 2: Detailed Clashes Differences (Nuevos, Solventados, Cambios de Estado)
  doc.addPage('letter', 'portrait');
  currentY = margin;

  addHeader(' - Registro Detallado de Conflictos');

  // SECTION 3: Registro de Discrepancias / Cambios
  doc.setFillColor(16, 185, 129);
  doc.rect(margin, currentY, 14, 14, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('3', margin + 4.5, currentY + 10.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('3. Registro Detallado de Conflictos (Nuevos, Solventados y Cambios de Estatus)', margin + 20, currentY + 11);
  currentY += 18;

  // Filter most significant changes (New, Resolved, Status Changed)
  const significantChanges = allClashesDiff.filter(
    (c) => c.diffType === 'resolved_in_v2' || c.diffType === 'new_in_v2' || c.diffType === 'status_changed'
  );

  const clashDiffHeaders = [
    'Conflicto / Nombre',
    'Suite',
    'Tipo de Cambio',
    'Estatus V1',
    'Estatus V2',
    'Ubicación / Grilla',
    'Elemento 1 vs Elemento 2',
  ];

  const clashDiffRows = (significantChanges.length > 0 ? significantChanges : allClashesDiff).map((c) => {
    let typeLabel = 'Persistente';
    if (c.diffType === 'resolved_in_v2') typeLabel = 'SOLVENTADO';
    if (c.diffType === 'new_in_v2') typeLabel = 'NUEVO';
    if (c.diffType === 'status_changed') typeLabel = 'CAMBIO ESTATUS';

    return [
      c.name,
      c.testName.length > 22 ? c.testName.substring(0, 20) + '...' : c.testName,
      typeLabel,
      (c.v1Status || '-').toUpperCase(),
      (c.v2Status || '-').toUpperCase(),
      c.gridLocation || '-',
      `${c.item1Name} [${c.item1Id}] vs ${c.item2Name} [${c.item2Id}]`,
    ];
  });

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin },
    head: [clashDiffHeaders],
    body: clashDiffRows,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 3,
      textColor: [30, 41, 59],
      font: 'helvetica',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { halign: 'left', fontStyle: 'bold', cellWidth: 70 },
      1: { halign: 'left', cellWidth: 80 },
      2: { halign: 'center', fontStyle: 'bold', cellWidth: 70 },
      3: { halign: 'center', cellWidth: 50 },
      4: { halign: 'center', fontStyle: 'bold', cellWidth: 50 },
      5: { halign: 'left', cellWidth: 75 },
      6: { halign: 'left', cellWidth: 145 },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const val = String(data.cell.raw);
        if (val === 'SOLVENTADO') {
          data.cell.styles.textColor = [16, 185, 129];
        } else if (val === 'NUEVO') {
          data.cell.styles.textColor = [220, 38, 38];
        } else if (val === 'CAMBIO ESTATUS') {
          data.cell.styles.textColor = [234, 88, 12];
        }
      }
    },
  });

  // Number all pages
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    addFooter(i, totalPages);
  }

  return doc;
}
