import { ClashTest } from '../types';
import { wordHeaderFooter, wordPageCss } from './wordPaging';
import { computeGlobalProjectStats, GlobalProjectStats } from './pdfReportStats';

export interface WordReportOptions {
  projectName: string;
  coordinatorName: string;
  companyName: string;
  reportDate: string;
  tests: ClashTest[];
  statusColors?: Record<string, { hex: string; bg: string; text: string; label: string }>;
  /** tamaño de página CSS, p. ej. '8.5in 11in' (Carta, por defecto) */
  pageSize?: string;
}

/**
 * Generates and downloads an Executive Word Document (.doc / DOCX compatible)
 * with styled tables, KPI banners, Assignee breakdown, and Clash details.
 */
export function generateNavisworksWordReport(options: WordReportOptions): void {
  const {
    projectName,
    coordinatorName,
    companyName,
    reportDate,
    tests,
  } = options;

  const stats = computeGlobalProjectStats(tests);

  const htmlContent = `
<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
  <meta charset="utf-8">
  <title>${projectName || 'Reporte de Conflictos BIM Navisworks'}</title>
  <!--[if gte mso 9]>
  <xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>100</w:Zoom>
      <w:DoNotOptimizeForBrowser/>
    </w:WordDocument>
  </xml>
  <![endif]-->
  <style>
    ${wordPageCss(options.pageSize ?? '8.5in 11in', !!options.pageSize && parseFloat(options.pageSize) > parseFloat(options.pageSize.split(' ')[1] ?? '0'))}
    body {
      font-family: 'Calibri', 'Segoe UI', Arial, sans-serif;
      font-size: 11pt;
      color: #1e293b;
      line-height: 1.4;
      background-color: #ffffff;
    }
    h1 {
      font-size: 20pt;
      color: #1e3a8a;
      margin: 0 0 4pt 0;
      font-weight: bold;
    }
    h2 {
      font-size: 14pt;
      color: #1e40af;
      margin: 18pt 0 8pt 0;
      border-bottom: 2pt solid #2563eb;
      padding-bottom: 4pt;
      page-break-after: avoid;
    }
    h3 {
      font-size: 12pt;
      color: #334155;
      margin: 12pt 0 4pt 0;
      page-break-after: avoid;
    }
    .header-banner {
      background-color: #1e3a8a;
      color: #ffffff;
      padding: 14pt 16pt;
      border-radius: 4pt;
      margin-bottom: 16pt;
    }
    .header-banner h1 {
      color: #ffffff;
      margin: 0;
    }
    .meta-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8pt;
    }
    .meta-table td {
      color: #e2e8f0;
      font-size: 9.5pt;
      padding: 2pt 0;
    }
    .kpi-grid {
      width: 100%;
      border-collapse: separate;
      border-spacing: 6pt;
      margin: 12pt 0 16pt 0;
    }
    .kpi-card {
      background-color: #f8fafc;
      border: 1pt solid #cbd5e1;
      padding: 10pt;
      text-align: center;
      border-radius: 4pt;
    }
    .kpi-title {
      font-size: 8.5pt;
      color: #64748b;
      text-transform: uppercase;
      font-weight: bold;
    }
    .kpi-value {
      font-size: 18pt;
      font-weight: bold;
      color: #0f172a;
      margin-top: 2pt;
    }
    table.data-table {
      width: 100%;
      border-collapse: collapse;
      margin: 8pt 0 16pt 0;
      font-size: 9.5pt;
    }
    table.data-table th {
      background-color: #1e293b;
      color: #ffffff;
      font-weight: bold;
      padding: 6pt 8pt;
      border: 1pt solid #334155;
      text-align: left;
    }
    table.data-table td {
      padding: 5pt 8pt;
      border: 1pt solid #e2e8f0;
      color: #334155;
    }
    table.data-table tr:nth-child(even) td {
      background-color: #f8fafc;
    }
    .badge {
      display: inline-block;
      padding: 2pt 6pt;
      font-size: 8pt;
      font-weight: bold;
      border-radius: 3pt;
      color: #ffffff;
      text-transform: uppercase;
    }
    .badge-new { background-color: #ef4444; }
    .badge-active { background-color: #3b82f6; }
    .badge-reviewed { background-color: #f97316; }
    .badge-approved { background-color: #10b981; }
    .badge-resolved { background-color: #eab308; color: #000000; }
    .footer-note {
      font-size: 8.5pt;
      color: #94a3b8;
      margin-top: 24pt;
      border-top: 1pt solid #e2e8f0;
      padding-top: 6pt;
      text-align: center;
    }
  </style>
</head>
<body>
<div class="Section1">

  <!-- HEADER -->
  <div class="header-banner">
    <h1>REPORTE EJECUTIVO DE COORDINACIÓN BIM</h1>
    <div style="font-size: 13pt; font-weight: bold; color: #93c5fd; margin-top: 2pt;">
      ${projectName || 'PROYECTO DE COORDINACIÓN ESPACIAL'}
    </div>
    <table class="meta-table">
      <tr>
        <td style="width: 50%;"><strong>Coordinador BIM:</strong> ${coordinatorName || 'Coordinador General'}</td>
        <td style="width: 50%; text-align: right;"><strong>Fecha del Reporte:</strong> ${reportDate}</td>
      </tr>
      <tr>
        <td><strong>Organización:</strong> ${companyName || 'BIM Loading'}</td>
        <td style="text-align: right;"><strong>Suites / Tests Evaluados:</strong> ${stats.totalTests}</td>
      </tr>
    </table>
  </div>

  <!-- KPI SUMMARY BOXES -->
  <table class="kpi-grid">
    <tr>
      <td class="kpi-card" style="width: 25%;">
        <div class="kpi-title">Total Conflictos</div>
        <div class="kpi-value" style="color: #1e3a8a;">${stats.totalClashes}</div>
      </td>
      <td class="kpi-card" style="width: 25%;">
        <div class="kpi-title" style="color: #dc2626;">Nuevos + Activos</div>
        <div class="kpi-value" style="color: #dc2626;">${stats.totalNew + stats.totalActive}</div>
      </td>
      <td class="kpi-card" style="width: 25%;">
        <div class="kpi-title" style="color: #16a34a;">Aprobados + Resueltos</div>
        <div class="kpi-value" style="color: #16a34a;">${stats.totalApproved + stats.totalResolved}</div>
      </td>
      <td class="kpi-card" style="width: 25%;">
        <div class="kpi-title" style="color: #2563eb;">Tasa de Resolución</div>
        <div class="kpi-value" style="color: #2563eb;">${stats.resolutionRate}%</div>
      </td>
    </tr>
  </table>

  <!-- SECTION 1: RESUMEN POR TEST -->
  <h2>1. Total de Conflictos por Test (Clash Detective Suites)</h2>
  <table class="data-table">
    <thead>
      <tr>
        <th>Nombre del Test / Suite</th>
        <th style="text-align: center;">Tolerancia</th>
        <th style="text-align: center;">Total</th>
        <th style="text-align: center;">% Proyecto</th>
        <th style="text-align: center;">Resolución</th>
      </tr>
    </thead>
    <tbody>
      ${stats.testStats.map((t) => `
      <tr>
        <td><strong>${t.name}</strong></td>
        <td style="text-align: center;">${t.tolerance} ${t.units}</td>
        <td style="text-align: center; font-weight: bold;">${t.total}</td>
        <td style="text-align: center;">${t.projectSharePct}%</td>
        <td style="text-align: center; font-weight: bold; color: #16a34a;">${t.resolutionPct}%</td>
      </tr>
      `).join('')}
      <tr style="background-color: #f1f5f9; font-weight: bold;">
        <td>TOTAL PROYECTO</td>
        <td style="text-align: center;">-</td>
        <td style="text-align: center;">${stats.totalClashes}</td>
        <td style="text-align: center;">100%</td>
        <td style="text-align: center; color: #16a34a;">${stats.resolutionRate}%</td>
      </tr>
    </tbody>
  </table>

  <!-- SECTION 2: ESTATUS GLOBAL -->
  <h2>2. Estatus Consolidado del Proyecto</h2>
  <table class="data-table">
    <thead>
      <tr>
        <th>Estatus Navisworks</th>
        <th style="text-align: center;">Cantidad</th>
        <th style="text-align: center;">% del Total</th>
        <th>Descripción y Acciones Requeridas</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><span class="badge badge-new">NUEVO (NEW)</span></td>
        <td style="text-align: center; font-weight: bold;">${stats.totalNew}</td>
        <td style="text-align: center;">${stats.newPct}%</td>
        <td>Requiere primera revisión e inspección por el coordinador de disciplina.</td>
      </tr>
      <tr>
        <td><span class="badge badge-active">ACTIVO (ACTIVE)</span></td>
        <td style="text-align: center; font-weight: bold;">${stats.totalActive}</td>
        <td style="text-align: center;">${stats.activePct}%</td>
        <td>En proceso de modelado / modificación de trazo por proyectistas.</td>
      </tr>
      <tr>
        <td><span class="badge badge-reviewed">REVISADO (REVIEWED)</span></td>
        <td style="text-align: center; font-weight: bold;">${stats.totalReviewed}</td>
        <td style="text-align: center;">${stats.reviewedPct}%</td>
        <td>Propuesta de solución entregada, pendiente de visto bueno en sesión de coordinación.</td>
      </tr>
      <tr>
        <td><span class="badge badge-approved">APROBADO (APPROVED)</span></td>
        <td style="text-align: center; font-weight: bold;">${stats.totalApproved}</td>
        <td style="text-align: center;">${stats.approvedPct}%</td>
        <td>Validado como no-conflicto o tolerado por criterio de diseño.</td>
      </tr>
      <tr>
        <td><span class="badge badge-resolved">RESUELTO (RESOLVED)</span></td>
        <td style="text-align: center; font-weight: bold;">${stats.totalResolved}</td>
        <td style="text-align: center;">${stats.resolvedPct}%</td>
        <td>Solventado y verificado en la última actualización de modelos BIM.</td>
      </tr>
    </tbody>
  </table>

  <!-- SECTION 3: ASIGNACIONES -->
  <h2>3. Asignaciones por Responsable (ASSIGNED TO)</h2>
  <table class="data-table">
    <thead>
      <tr>
        <th>Responsable Asignado</th>
        <th style="text-align: center;">Total</th>
        <th style="text-align: center;">% Proyecto</th>
        <th style="text-align: center;">Nuevos</th>
        <th style="text-align: center;">Activos</th>
        <th style="text-align: center;">Revisados</th>
        <th style="text-align: center;">Resueltos</th>
        <th style="text-align: center;">% Resolución</th>
      </tr>
    </thead>
    <tbody>
      ${stats.assigneeStats.map((a) => `
      <tr>
        <td><strong>${a.name}</strong></td>
        <td style="text-align: center; font-weight: bold;">${a.total}</td>
        <td style="text-align: center;">${a.projectSharePct}%</td>
        <td style="text-align: center; color: #dc2626;">${a.newCount}</td>
        <td style="text-align: center; color: #2563eb;">${a.activeCount}</td>
        <td style="text-align: center; color: #ea580c;">${a.reviewedCount}</td>
        <td style="text-align: center; color: #16a34a; font-weight: bold;">${a.resolvedCount + a.approvedCount}</td>
        <td style="text-align: center; font-weight: bold; color: #16a34a;">${a.resolutionPct}%</td>
      </tr>
      `).join('')}
    </tbody>
  </table>

  <!-- SECTION 4: MATRIZ DETALLADA POR TEST -->
  <h2>4. Matriz Particular de Estatus por Cada Test</h2>
  <table class="data-table">
    <thead>
      <tr>
        <th>Suite / Test</th>
        <th style="text-align: center;">Total</th>
        <th style="text-align: center;">Nuevo</th>
        <th style="text-align: center;">Activo</th>
        <th style="text-align: center;">Revisado</th>
        <th style="text-align: center;">Aprobado</th>
        <th style="text-align: center;">Resuelto</th>
        <th style="text-align: center;">% Resuelto</th>
      </tr>
    </thead>
    <tbody>
      ${stats.testStats.map((t) => `
      <tr>
        <td><strong>${t.name}</strong></td>
        <td style="text-align: center; font-weight: bold;">${t.total}</td>
        <td style="text-align: center; color: #dc2626;">${t.newCount}</td>
        <td style="text-align: center; color: #2563eb;">${t.activeCount}</td>
        <td style="text-align: center; color: #ea580c;">${t.reviewedCount}</td>
        <td style="text-align: center; color: #16a34a;">${t.approvedCount}</td>
        <td style="text-align: center; color: #ca8a04;">${t.resolvedCount}</td>
        <td style="text-align: center; font-weight: bold; color: #16a34a;">${t.resolutionPct}%</td>
      </tr>
      `).join('')}
    </tbody>
  </table>

  <div class="footer-note">
    Reporte generado automáticamente por Navisworks Clash Detective Dashboard & Spatial BIM Inspector.<br>
    Documento compatible con Microsoft Word y Google Docs • Fecha de emisión: ${reportDate}
  </div>

</div>
${wordHeaderFooter(`REPORTE DE COORDINACIÓN ESPACIAL BIM · ${projectName}`, `${reportDate} · ${coordinatorName}`, `${companyName} · Reporte ejecutivo`)}
</body>
</html>
  `.trim();

  const blob = new Blob(['\ufeff', htmlContent], {
    type: 'application/msword;charset=utf-8',
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const cleanFileName = `Reporte_Conflictos_Navisworks_${reportDate || 'BIM'}.doc`;
  link.download = cleanFileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
