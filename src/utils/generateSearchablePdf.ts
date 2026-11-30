import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ClashTest } from '../types';
import { computeGlobalProjectStats, GlobalProjectStats } from './pdfReportStats';

export interface PdfReportOptions {
  projectName: string;
  coordinatorName: string;
  companyName: string;
  reportDate: string;
  tests: ClashTest[];
  statusColors: Record<string, { hex: string; bg: string; text: string; label: string }>;
}

const TEST_PALETTE = [
  '#2563eb', // Royal Blue
  '#8b5cf6', // Violet
  '#06b6d4', // Cyan
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#ec4899', // Pink
  '#6366f1', // Indigo
  '#14b8a6', // Teal
  '#f97316', // Orange
  '#64748b', // Slate
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const bigint = parseInt(clean, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return [r, g, b];
}

/**
 * Generates an offscreen Canvas image of a crisp Pie Chart with legend
 * which is then embedded into the searchable PDF alongside native vector text.
 */
function createPieChartCanvas(
  slices: { label: string; value: number; color: string; pct: number }[],
  total: number,
  centerLabel: string
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 460;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const centerX = 120;
  const centerY = 120;
  const radius = 90;
  const innerRadius = 50;

  let currentAngle = -0.5 * Math.PI;

  slices.forEach((slice) => {
    if (slice.value <= 0) return;
    const sliceAngle = (slice.value / total) * 2 * Math.PI;

    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, currentAngle, currentAngle + sliceAngle);
    ctx.arc(centerX, centerY, innerRadius, currentAngle + sliceAngle, currentAngle, true);
    ctx.closePath();

    ctx.fillStyle = slice.color;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    currentAngle += sliceAngle;
  });

  // Center donut hole text
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(centerLabel, centerX, centerY - 10);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(String(total), centerX, centerY + 12);

  // Draw Legend on the right side
  let legendY = 30;
  const legendX = 250;

  slices.forEach((slice) => {
    // Bullet color
    ctx.fillStyle = slice.color;
    ctx.beginPath();
    ctx.arc(legendX, legendY, 5, 0, 2 * Math.PI);
    ctx.fill();

    // Label
    ctx.fillStyle = '#1e293b';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    
    // truncate label if too long
    const displayLabel = slice.label.length > 18 ? slice.label.substring(0, 16) + '...' : slice.label;
    ctx.fillText(displayLabel, legendX + 12, legendY);

    // Value & Pct
    ctx.fillStyle = '#64748b';
    ctx.font = '11px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(`${slice.value} (${slice.pct}%)`, canvas.width - 20, legendY);

    legendY += 28;
  });

  return canvas.toDataURL('image/png', 1.0);
}

/**
 * Generates a Searchable, Letter-sized, Portrait PDF at 72 DPI coordinate space (100% scale)
 */
export function generateSearchableNavisworksPdf(options: PdfReportOptions): jsPDF {
  const {
    projectName,
    coordinatorName,
    companyName,
    reportDate,
    tests,
    statusColors,
  } = options;

  const stats = computeGlobalProjectStats(tests);

  // Letter Size: 8.5 x 11 inches = 612 x 792 pt (72 DPI coordinates, 100% scale)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
    putOnlyUsedFonts: true,
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();   // 612 pt
  const pageHeight = doc.internal.pageSize.getHeight(); // 792 pt
  const margin = 36; // 0.5 inch margins = 36 pt (leaves 540 pt usable width)
  const usableWidth = pageWidth - margin * 2;

  let currentY = margin;

  const addHeader = () => {
    // Top Brand Accent Bar
    doc.setFillColor(37, 99, 235); // Blue 600
    doc.rect(margin, currentY, usableWidth, 4, 'F');
    currentY += 12;

    // Header Title & Meta
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(37, 99, 235);
    doc.text('REPORTE EJECUTIVO DE COORDINACIÓN ESPACIAL BIM (NAVISWORKS)', margin, currentY);
    currentY += 14;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(15, 23, 42); // Slate 900
    const cleanProjectName = projectName || 'PROYECTO BIM';
    doc.text(cleanProjectName, margin, currentY);
    currentY += 14;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139); // Slate 500
    doc.text(`Detección de Interferencias | Fecha: ${reportDate} | Coordinador: ${coordinatorName || 'Coordinador BIM'}`, margin, currentY);
    doc.text(`Organización: ${companyName || 'BIM Loading'} | Suites Analizadas: ${stats.totalTests}`, margin + usableWidth, currentY, { align: 'right' });
    currentY += 10;

    // Divider
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(1);
    doc.line(margin, currentY, margin + usableWidth, currentY);
    currentY += 14;
  };

  const addFooter = (pageNum: number, totalPages: number) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184); // Slate 400
    doc.line(margin, pageHeight - 30, margin + usableWidth, pageHeight - 30);
    doc.text('Generado con Navisworks Clash Detective Dashboard & Spatial BIM Inspector', margin, pageHeight - 18);
    doc.text(`Página ${pageNum} de ${totalPages}`, margin + usableWidth, pageHeight - 18, { align: 'right' });
  };

  // ==========================================
  // PAGE 1: Header + Executive Summary + Section 1 & 2
  // ==========================================
  addHeader();

  // Executive Metric Strip Box
  const boxHeight = 44;
  doc.setFillColor(248, 250, 252); // Slate 50
  doc.setDrawColor(226, 232, 240); // Slate 200
  doc.roundedRect(margin, currentY, usableWidth, boxHeight, 4, 4, 'FD');

  const colWidth = usableWidth / 4;

  // Box 1: Total Clashes
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('TOTAL CONFLICTOS', margin + 12, currentY + 14);
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(String(stats.totalClashes), margin + 12, currentY + 34);

  // Box 2: Nuevos + Activos (Critical)
  doc.setFontSize(7.5);
  doc.setTextColor(220, 38, 38); // Red 600
  doc.text('NUEVOS + ACTIVOS', margin + colWidth + 12, currentY + 14);
  doc.setFontSize(15);
  doc.text(String(stats.totalNew + stats.totalActive), margin + colWidth + 12, currentY + 34);

  // Box 3: Resueltos + Aprobados
  doc.setFontSize(7.5);
  doc.setTextColor(16, 185, 129); // Emerald 600
  doc.text('APROBADOS + RESUELTOS', margin + colWidth * 2 + 12, currentY + 14);
  doc.setFontSize(15);
  doc.text(String(stats.totalApproved + stats.totalResolved), margin + colWidth * 2 + 12, currentY + 34);

  // Box 4: Tasa de Resolución
  doc.setFontSize(7.5);
  doc.setTextColor(37, 99, 235); // Blue 600
  doc.text('TASA DE RESOLUCIÓN', margin + colWidth * 3 + 12, currentY + 14);
  doc.setFontSize(15);
  doc.text(`${stats.resolutionRate}%`, margin + colWidth * 3 + 12, currentY + 34);

  currentY += boxHeight + 16;

  // -------------------------------------------------------------
  // SECCIÓN 1: Total de Conflictos por Test en Formato de Tabla y Pie
  // -------------------------------------------------------------
  doc.setFillColor(37, 99, 235);
  doc.rect(margin, currentY, 14, 14, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('1', margin + 4.5, currentY + 10.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('1. Total de Conflictos por Test (Tabla y Gráfica Circular)', margin + 20, currentY + 11);
  currentY += 18;

  // Generate Pie Chart Image for Tests
  const testSlices = stats.testStats.map((t, i) => ({
    label: t.name,
    value: t.total,
    color: TEST_PALETTE[i % TEST_PALETTE.length],
    pct: t.projectSharePct,
  }));
  const testChartImg = createPieChartCanvas(testSlices, stats.totalClashes, 'CONFLICTOS');

  if (testChartImg) {
    doc.addImage(testChartImg, 'PNG', margin, currentY, 230, 120);
  }

  // Searchable AutoTable for Section 1 (Positioned to the right of the pie chart)
  const testTableRows = stats.testStats.map((t) => [
    t.name,
    `${t.tolerance} ${t.units}`,
    String(t.total),
    `${t.projectSharePct}%`,
    `${t.resolutionPct}%`,
  ]);
  testTableRows.push([
    'TOTAL PROYECTO',
    '-',
    String(stats.totalClashes),
    '100%',
    `${stats.resolutionRate}%`,
  ]);

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin + 240, right: margin },
    head: [['Nombre del Test', 'Tol.', 'Total', '% Proy.', 'Resolución']],
    body: testTableRows,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 3,
      textColor: [30, 41, 59],
      font: 'helvetica',
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { halign: 'left', fontStyle: 'bold', cellWidth: 110 },
      1: { halign: 'center', cellWidth: 40 },
      2: { halign: 'center', fontStyle: 'bold', cellWidth: 35 },
      3: { halign: 'center', cellWidth: 45 },
      4: { halign: 'center', fontStyle: 'bold', textColor: [16, 185, 129], cellWidth: 50 },
    },
    didParseCell: (data) => {
      // Highlight total summary row
      if (data.row.index === testTableRows.length - 1) {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  currentY = Math.max(currentY + 130, (doc as any).lastAutoTable.finalY + 16);

  // -------------------------------------------------------------
  // SECCIÓN 2: Estatus del Total de Conflictos (Consolidado Global)
  // -------------------------------------------------------------
  doc.setFillColor(37, 99, 235);
  doc.rect(margin, currentY, 14, 14, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('2', margin + 4.5, currentY + 10.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('2. Estatus del Total de Conflictos (Consolidado Global)', margin + 20, currentY + 11);
  currentY += 18;

  // Global Status Slices
  const globalStatusSlices = [
    { label: 'Nuevo (New)', value: stats.totalNew, color: statusColors.new?.hex || '#ef4444', pct: stats.newPct },
    { label: 'Activo (Active)', value: stats.totalActive, color: statusColors.active?.hex || '#3b82f6', pct: stats.activePct },
    { label: 'Revisado (Reviewed)', value: stats.totalReviewed, color: statusColors.reviewed?.hex || '#f97316', pct: stats.reviewedPct },
    { label: 'Aprobado (Approved)', value: stats.totalApproved, color: statusColors.approved?.hex || '#10b981', pct: stats.approvedPct },
    { label: 'Resuelto (Resolved)', value: stats.totalResolved, color: statusColors.resolved?.hex || '#eab308', pct: stats.resolvedPct },
  ].filter((s) => s.value > 0);

  const globalStatusChartImg = createPieChartCanvas(globalStatusSlices, stats.totalClashes, 'ESTATUS');

  if (globalStatusChartImg) {
    doc.addImage(globalStatusChartImg, 'PNG', margin, currentY, 230, 120);
  }

  // Global Status Table
  const statusTableRows = [
    ['Nuevo (New)', String(stats.totalNew), `${stats.newPct}%`, 'Requiere primera revisión y asignación'],
    ['Activo (Active)', String(stats.totalActive), `${stats.activePct}%`, 'En proceso de solución por proyectistas'],
    ['Revisado (Reviewed)', String(stats.totalReviewed), `${stats.reviewedPct}%`, 'Propuesta cargada pendiente de VoBo'],
    ['Aprobado (Approved)', String(stats.totalApproved), `${stats.approvedPct}%`, 'Aprobado como no-conflicto o tolerado'],
    ['Resuelto (Resolved)', String(stats.totalResolved), `${stats.resolvedPct}%`, 'Interferencia resuelta y solventada'],
    ['TOTAL GLOBAL', String(stats.totalClashes), '100%', `Tasa global de resolución: ${stats.resolutionRate}%`],
  ];

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin + 240, right: margin },
    head: [['Estatus BIM', 'Cantidad', '% Proy.', 'Descripción / Impacto']],
    body: statusTableRows,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 3,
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
      0: { halign: 'left', fontStyle: 'bold', cellWidth: 90 },
      1: { halign: 'center', fontStyle: 'bold', cellWidth: 35 },
      2: { halign: 'center', cellWidth: 40 },
      3: { halign: 'left', cellWidth: 115 },
    },
    didParseCell: (data) => {
      if (data.row.index === statusTableRows.length - 1) {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  currentY = Math.max(currentY + 130, (doc as any).lastAutoTable.finalY + 20);

  // ==========================================
  // PAGE 2: SECCIÓN 3: ASIGNACIONES (Distribución por Responsable)
  // ==========================================
  doc.addPage('letter', 'portrait');
  currentY = margin;

  // Header Page 2
  doc.setFillColor(37, 99, 235);
  doc.rect(margin, currentY, usableWidth, 3, 'F');
  currentY += 10;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(37, 99, 235);
  doc.text('REPORTE EJECUTIVO DE COORDINACIÓN ESPACIAL BIM - ASIGNACIONES Y DETALLE POR TEST', margin, currentY);
  currentY += 12;

  // Section 3: ASIGNACIONES (Pie Chart + Table)
  doc.setFillColor(124, 58, 237); // Purple 600
  doc.rect(margin, currentY, 14, 14, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('3', margin + 4.5, currentY + 10.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('3. Distribución de Conflictos por Responsable (ASIGNACIONES)', margin + 20, currentY + 11);
  currentY += 18;

  const ASSIGNEE_PALETTE = ['#2563eb', '#0d9488', '#7c3aed', '#ea580c', '#059669', '#d97706', '#db2777', '#4f46e5', '#0284c7', '#64748b'];

  // Generate Pie Chart for Assignees
  const assigneeSlices = (stats.assigneeStats || []).map((a, i) => ({
    label: a.name,
    value: a.total,
    color: a.name === 'Sin Asignar' ? '#94a3b8' : ASSIGNEE_PALETTE[i % ASSIGNEE_PALETTE.length],
    pct: a.projectSharePct,
  })).filter((s) => s.value > 0);

  const assigneeChartImg = createPieChartCanvas(assigneeSlices, stats.totalClashes, 'ASIGNACIONES');
  if (assigneeChartImg) {
    doc.addImage(assigneeChartImg, 'PNG', margin, currentY, 230, 120);
  }

  // Assignee AutoTable
  const assigneeTableRows = (stats.assigneeStats || []).map((a) => [
    a.name,
    String(a.total),
    `${a.projectSharePct}%`,
    String(a.newCount),
    String(a.activeCount),
    String(a.reviewedCount),
    String(a.resolvedCount + a.approvedCount),
    `${a.resolutionPct}%`,
  ]);

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin + 240, right: margin },
    head: [['Responsable (ASSIGNED TO)', 'Total', '% Proy.', 'Nuevos', 'Activos', 'Revis.', 'Resuel.', '% Resol.']],
    body: assigneeTableRows,
    theme: 'grid',
    styles: {
      fontSize: 7.5,
      cellPadding: 2.5,
      textColor: [30, 41, 59],
      font: 'helvetica',
    },
    headStyles: {
      fillColor: [124, 58, 237],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { halign: 'left', fontStyle: 'bold', cellWidth: 80 },
      1: { halign: 'center', fontStyle: 'bold', cellWidth: 26 },
      2: { halign: 'center', cellWidth: 32 },
      3: { halign: 'center', textColor: [220, 38, 38], cellWidth: 24 },
      4: { halign: 'center', textColor: [37, 99, 235], cellWidth: 24 },
      5: { halign: 'center', textColor: [234, 88, 12], cellWidth: 24 },
      6: { halign: 'center', textColor: [16, 185, 129], fontStyle: 'bold', cellWidth: 26 },
      7: { halign: 'center', fontStyle: 'bold', textColor: [16, 185, 129], cellWidth: 34 },
    },
  });

  currentY = Math.max(currentY + 130, (doc as any).lastAutoTable.finalY + 16);

  // -------------------------------------------------------------
  // SECCIÓN 4: Estatus Particular por Cada Test
  // -------------------------------------------------------------
  doc.setFillColor(16, 185, 129); // Emerald 600
  doc.rect(margin, currentY, 14, 14, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('4', margin + 4.5, currentY + 10.5);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('4. Estatus Particular por Cada Test (Matriz Detallada)', margin + 20, currentY + 11);
  currentY += 16;

  // Build Comprehensive Particular Test Table
  const particularTestHeaders = [
    'Suite / Nombre del Test',
    'Tolerancia',
    'Total',
    'Nuevo',
    'Activo',
    'Revisado',
    'Aprobado',
    'Resuelto',
    '% Resuelto',
  ];

  const particularTestRows = stats.testStats.map((t) => [
    t.name,
    `${t.tolerance} ${t.units}`,
    String(t.total),
    `${t.newCount} (${t.total > 0 ? ((t.newCount / t.total) * 100).toFixed(0) : 0}%)`,
    `${t.activeCount} (${t.total > 0 ? ((t.activeCount / t.total) * 100).toFixed(0) : 0}%)`,
    `${t.reviewedCount} (${t.total > 0 ? ((t.reviewedCount / t.total) * 100).toFixed(0) : 0}%)`,
    `${t.approvedCount} (${t.total > 0 ? ((t.approvedCount / t.total) * 100).toFixed(0) : 0}%)`,
    `${t.resolvedCount} (${t.total > 0 ? ((t.resolvedCount / t.total) * 100).toFixed(0) : 0}%)`,
    `${t.resolutionPct}%`,
  ]);

  // Add Summary Total Row
  particularTestRows.push([
    'TOTAL PROYECTO',
    '-',
    String(stats.totalClashes),
    `${stats.totalNew} (${stats.newPct}%)`,
    `${stats.totalActive} (${stats.activePct}%)`,
    `${stats.totalReviewed} (${stats.reviewedPct}%)`,
    `${stats.totalApproved} (${stats.approvedPct}%)`,
    `${stats.totalResolved} (${stats.resolvedPct}%)`,
    `${stats.resolutionRate}%`,
  ]);

  autoTable(doc, {
    startY: currentY,
    margin: { left: margin, right: margin },
    head: [particularTestHeaders],
    body: particularTestRows,
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 4,
      textColor: [30, 41, 59],
      font: 'helvetica',
      halign: 'center',
    },
    headStyles: {
      fillColor: [15, 23, 42], // Slate 900
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    columnStyles: {
      0: { halign: 'left', fontStyle: 'bold', cellWidth: 150 },
      1: { halign: 'center', cellWidth: 46 },
      2: { halign: 'center', fontStyle: 'bold', cellWidth: 36 },
      3: { halign: 'center', textColor: [220, 38, 38], cellWidth: 48 },   // Red
      4: { halign: 'center', textColor: [37, 99, 235], cellWidth: 48 },   // Blue
      5: { halign: 'center', textColor: [234, 88, 12], cellWidth: 48 },   // Orange
      6: { halign: 'center', textColor: [16, 185, 129], cellWidth: 48 },  // Emerald
      7: { halign: 'center', textColor: [202, 138, 4], cellWidth: 48 },   // Amber
      8: { halign: 'center', fontStyle: 'bold', textColor: [16, 185, 129], cellWidth: 50 }, // Resolution %
    },
    didParseCell: (data) => {
      if (data.row.index === particularTestRows.length - 1) {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  currentY = (doc as any).lastAutoTable.finalY + 20;

  // Individual Test Cards Breakdown with Visual Progress Bars
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text('Distribución de Estatus Individual por Suite', margin, currentY);
  currentY += 12;

  stats.testStats.forEach((t, idx) => {
    // If running out of room on page 2, add new page
    if (currentY + 50 > pageHeight - 40) {
      doc.addPage('letter', 'portrait');
      currentY = margin;
    }

    const cardHeight = 42;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, currentY, usableWidth, cardHeight, 4, 4, 'FD');

    // Color bullet
    const [r, g, b] = hexToRgb(TEST_PALETTE[idx % TEST_PALETTE.length]);
    doc.setFillColor(r, g, b);
    doc.circle(margin + 12, currentY + 12, 4, 'F');

    // Title
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(t.name, margin + 22, currentY + 14);

    // Meta
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Tol: ${t.tolerance} ${t.units}  |  Total: ${t.total} conflictos (${t.projectSharePct}% del proyecto)`, margin + usableWidth - 10, currentY + 14, { align: 'right' });

    // Status mini breakdown line
    const statusTextY = currentY + 25;
    doc.setFontSize(7.5);
    doc.setTextColor(220, 38, 38);
    doc.text(`Nuevo: ${t.newCount}`, margin + 22, statusTextY);

    doc.setTextColor(37, 99, 235);
    doc.text(`Activo: ${t.activeCount}`, margin + 95, statusTextY);

    doc.setTextColor(234, 88, 12);
    doc.text(`Revisado: ${t.reviewedCount}`, margin + 170, statusTextY);

    doc.setTextColor(16, 185, 129);
    doc.text(`Aprobado: ${t.approvedCount}`, margin + 260, statusTextY);

    doc.setTextColor(202, 138, 4);
    doc.text(`Resuelto: ${t.resolvedCount}`, margin + 350, statusTextY);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 185, 129);
    doc.text(`Resolución: ${t.resolutionPct}%`, margin + usableWidth - 10, statusTextY, { align: 'right' });

    // Mini Progress Bar
    const barY = currentY + 31;
    const barWidth = usableWidth - 32;
    const barHeight = 4;
    doc.setFillColor(226, 232, 240);
    doc.roundedRect(margin + 16, barY, barWidth, barHeight, 2, 2, 'F');

    let currentBarX = margin + 16;
    if (t.total > 0) {
      if (t.newCount > 0) {
        const segW = (t.newCount / t.total) * barWidth;
        doc.setFillColor(239, 68, 68);
        doc.rect(currentBarX, barY, segW, barHeight, 'F');
        currentBarX += segW;
      }
      if (t.activeCount > 0) {
        const segW = (t.activeCount / t.total) * barWidth;
        doc.setFillColor(59, 130, 246);
        doc.rect(currentBarX, barY, segW, barHeight, 'F');
        currentBarX += segW;
      }
      if (t.reviewedCount > 0) {
        const segW = (t.reviewedCount / t.total) * barWidth;
        doc.setFillColor(249, 115, 22);
        doc.rect(currentBarX, barY, segW, barHeight, 'F');
        currentBarX += segW;
      }
      if (t.approvedCount > 0) {
        const segW = (t.approvedCount / t.total) * barWidth;
        doc.setFillColor(16, 185, 129);
        doc.rect(currentBarX, barY, segW, barHeight, 'F');
        currentBarX += segW;
      }
      if (t.resolvedCount > 0) {
        const segW = (t.resolvedCount / t.total) * barWidth;
        doc.setFillColor(234, 179, 8);
        doc.rect(currentBarX, barY, segW, barHeight, 'F');
      }
    }

    currentY += cardHeight + 8;
  });

  // Stamp total page count and footers across all generated pages
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    addFooter(i, totalPages);
  }

  return doc;
}
