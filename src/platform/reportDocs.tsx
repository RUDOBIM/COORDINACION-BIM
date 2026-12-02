import React from 'react';
import { PieChart, Pie, Cell } from 'recharts';
import type { ClashTest, ClashResult } from '../types';
import { computeGlobalProjectStats } from '../utils/pdfReportStats';
import { compareNavisworksVersions, type ClashDiffType } from '../utils/versionComparator';
import type { Round, Tracking, TrackingStatus } from './types';
import { PRIORITY_LABEL, TRACKING_COLOR, TRACKING_LABEL } from './types';
import type { RoundSeries } from './TrackingPanel';

// ---------------------------------------------------------------------------
// Papel
// ---------------------------------------------------------------------------
export type PaperId = 'carta' | 'tabloide' | 'doble_carta' | 'arch_c' | 'arch_d';
export const PAPERS: Record<PaperId, { label: string; w: number; h: number }> = {
  carta: { label: 'Carta (8.5 × 11 in)', w: 8.5, h: 11 },
  tabloide: { label: 'Tabloide (11 × 17 in)', w: 11, h: 17 },
  doble_carta: { label: 'Doble carta (17 × 11 in, horizontal)', w: 17, h: 11 },
  arch_c: { label: 'Arch C (18 × 24 in)', w: 18, h: 24 },
  arch_d: { label: 'Arch D (24 × 36 in)', w: 24, h: 36 },
};
/** ancho de la página en px CSS (96 ppp) */
export const paperPx = (p: PaperId) => Math.round(PAPERS[p].w * 96);
export const paperCss = (p: PaperId) => `${PAPERS[p].w}in ${PAPERS[p].h}in`;

// ---------------------------------------------------------------------------
// Modelo común de reporte (vista previa + Word + Excel + CSV)
// ---------------------------------------------------------------------------
export interface ReportMeta {
  projectName: string;
  coordinatorName: string;
  companyName: string;
  reportDate: string;
}
export interface ReportKpi {
  label: string;
  value: string | number;
  sub?: string;
  color?: string;
}
export interface ReportTable {
  head: string[];
  rows: (string | number)[][];
  /** fila final resaltada (totales) */
  foot?: (string | number)[];
}
export interface ReportSection {
  title: string;
  pie?: { title: string; data: { name: string; value: number; color: string }[] };
  /** gráficos de dona (los mismos de Asignaciones); en Word y Excel se exporta su tabla */
  donuts?: { title: string; data: { name: string; value: number; color: string }[] }[];
  table?: ReportTable;
  note?: string;
  /** fichas con imagen (p. ej. snapshots de Extraordinarios); en Excel/CSV va la tabla */
  gallery?: { img?: string; title: string; badge?: { text: string; color: string }; lines: string[] }[];
}
export interface ReportModel {
  kicker: string;
  title: string;
  subtitle: string;
  metaExtra: { label: string; value: string }[];
  kpis: ReportKpi[];
  sections: ReportSection[];
  /** hoja para CSV (la tabla de detalle) */
  csv: ReportTable;
}

const PIE_COLORS = ['#2563eb', '#8b5cf6', '#06b6d4', '#10b981', '#f59e0b', '#ec4899', '#6366f1', '#14b8a6', '#f97316', '#64748b'];
const chunk = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

// ---------------------------------------------------------------------------
// 1. Ejecutivo (para Excel / CSV; la vista previa usa ExecutiveReportDocument)
// ---------------------------------------------------------------------------
export function buildExecutiveModel(tests: ClashTest[], round?: Round): ReportModel {
  const g = computeGlobalProjectStats(tests);
  const all = tests.flatMap((t) => t.results.map((r) => ({ t, r })));
  return {
    kicker: 'Reporte de coordinación espacial BIM',
    title: 'Reporte ejecutivo',
    subtitle: 'Detección de interferencias Navisworks Clash Detective',
    metaExtra: [{ label: 'Ronda', value: round ? `R${round.number} · ${round.name}` : '' }],
    kpis: [
      { label: 'Total conflictos', value: g.totalClashes, sub: `En ${g.totalTests} tests` },
      { label: 'Nuevos + activos', value: g.totalNew + g.totalActive, color: '#dc2626' },
      { label: 'Aprobados / resueltos', value: g.totalApproved + g.totalResolved, color: '#059669' },
      { label: 'Tasa de resolución', value: `${g.resolutionRate}%`, color: '#2563eb' },
    ],
    sections: [
      {
        title: 'Total de conflictos por test',
        table: {
          head: ['Test', 'Tolerancia', 'Conflictos', '% Proyecto', 'Nuevos', 'Activos', 'Revisados', 'Aprobados', 'Resueltos', 'Resolución %'],
          rows: g.testStats.map((t) => [t.name, `${t.tolerance} ${t.units}`, t.total, t.projectSharePct, t.newCount, t.activeCount, t.reviewedCount, t.approvedCount, t.resolvedCount, t.resolutionPct]),
          foot: ['TOTAL', '', g.totalClashes, 100, g.totalNew, g.totalActive, g.totalReviewed, g.totalApproved, g.totalResolved, g.resolutionRate],
        },
      },
      {
        title: 'Asignaciones (Navisworks)',
        table: {
          head: ['Asignado a', 'Total', '% Proyecto'],
          rows: (g.assigneeStats ?? []).map((a) => [a.name, a.total, a.projectSharePct]),
        },
      },
    ],
    // CSV con el formato original del Clash Detective
    csv: {
      head: ['Test Name', 'Clash Name', 'Status', 'Found Date', 'Approved By', 'Approved Date', 'Assigned To', 'Distance (m)', 'Grid Location', 'Image Name', 'Item 1 GUID', 'Item 1 Name', 'Item 1 Layer', 'Item 2 GUID', 'Item 2 Name', 'Item 2 Layer'],
      rows: all.map(({ r }) => [
        r.testName, r.name, r.status, r.foundDate ?? '', r.approvedBy ?? '', r.approvedDate ?? '', r.assignedTo ?? '', r.distance?.toFixed(3) ?? '', r.gridLocation ?? '', r.imageName ?? '',
        r.item1?.guid || r.item1?.id || '', r.item1?.itemName ?? '', r.item1?.layer ?? '', r.item2?.guid || r.item2?.id || '', r.item2?.itemName ?? '', r.item2?.layer ?? '',
      ]),
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Comparativa de versiones (dos rondas)
// ---------------------------------------------------------------------------
const DIFF_LABEL: Record<ClashDiffType, string> = {
  new_in_v2: 'Nueva',
  resolved_in_v2: 'Solventada',
  status_changed: 'Cambio de estatus',
  persistent: 'Persistente',
  removed_in_v2: 'Eliminada',
};
const DIFF_COLOR: Record<ClashDiffType, string> = {
  new_in_v2: '#ef4444',
  resolved_in_v2: '#10b981',
  status_changed: '#f59e0b',
  persistent: '#64748b',
  removed_in_v2: '#94a3b8',
};

export function buildComparisonModel(v1: { round: Round; tests: ClashTest[] }, v2: { round: Round; tests: ClashTest[] }): ReportModel {
  const meta = (r: Round, id: string) => ({ id, name: `R${r.number} · ${r.name}`, versionTag: `R${r.number}`, date: r.issued_at, author: '' });
  const c = compareNavisworksVersions(v1.tests, v2.tests, meta(v1.round, 'v1'), meta(v2.round, 'v2'));
  const byType = (Object.keys(DIFF_LABEL) as ClashDiffType[]).map((k) => ({ k, n: c.allClashesDiff.filter((d) => d.diffType === k).length }));
  const multiTest = new Set(c.allClashesDiff.map((d) => d.testName.toLowerCase())).size > 1;
  const csvHead = ['Interferencia', 'Test', 'Cambio', `Estatus R${v1.round.number}`, `Estatus R${v2.round.number}`, 'Elemento 1', 'Elemento 2', 'Ubicación'];
  const csvRows = c.allClashesDiff.map((d) => [d.name, d.testName, DIFF_LABEL[d.diffType], d.v1Status ?? '—', d.v2Status ?? '—', d.item1Name, d.item2Name, d.gridLocation]);
  const detailHead = multiTest ? csvHead : csvHead.filter((_, i) => i !== 1);
  const detailRows = multiTest ? csvRows : csvRows.map((r) => r.filter((_, i) => i !== 1));
  return {
    kicker: 'Reporte de comparativa de versiones',
    title: `R${v1.round.number} vs R${v2.round.number}`,
    subtitle: `${v1.round.name}  →  ${v2.round.name}`,
    metaExtra: [
      { label: 'Versión 1', value: `R${v1.round.number} (${v1.round.issued_at})` },
      { label: 'Versión 2', value: `R${v2.round.number} (${v2.round.issued_at})` },
    ],
    kpis: [
      { label: `Total R${v1.round.number} → R${v2.round.number}`, value: `${c.v1GlobalStats.total} → ${c.v2GlobalStats.total}`, sub: `Variación ${c.deltaTotal >= 0 ? '+' : ''}${c.deltaTotal}` },
      { label: 'Solventadas', value: c.totalResolvedInV2, color: '#059669' },
      { label: 'Nuevas', value: c.totalNewInV2, color: '#dc2626' },
      { label: 'Cambio de estatus', value: c.totalStatusChanged, color: '#d97706' },
      { label: 'Persistentes', value: c.totalPersistent, color: '#475569' },
      { label: 'Resolución', value: `${c.v1GlobalStats.resolutionRate}% → ${c.v2GlobalStats.resolutionRate}%`, color: '#2563eb' },
    ],
    sections: [
      {
        title: 'Resumen por test',
        pie: { title: 'Interferencias por tipo de cambio', data: byType.filter((x) => x.n).map((x) => ({ name: DIFF_LABEL[x.k], value: x.n, color: DIFF_COLOR[x.k] })) },
        table: {
          head: ['Test', `R${v1.round.number}`, `R${v2.round.number}`, 'Variación', 'Nuevas', 'Solventadas', 'Cambio estatus', 'Persistentes'],
          rows: c.testComparisons.map((t) => [t.testName, t.v1Stats.total, t.v2Stats.total, `${t.deltaTotal >= 0 ? '+' : ''}${t.deltaTotal}`, t.newCount, t.resolvedCount, t.statusChangedCount, t.persistentCount]),
          foot: ['TOTAL', c.v1GlobalStats.total, c.v2GlobalStats.total, `${c.deltaTotal >= 0 ? '+' : ''}${c.deltaTotal}`, c.totalNewInV2, c.totalResolvedInV2, c.totalStatusChanged, c.totalPersistent],
        },
      },
      { title: 'Detalle de interferencias', table: { head: detailHead, rows: detailRows } },
    ],
    csv: { head: csvHead, rows: csvRows },
  };
}

// ---------------------------------------------------------------------------
// 3. Asignaciones
// ---------------------------------------------------------------------------
export interface AssignRow {
  clash_key: string;
  test_name: string;
  name: string;
  status: string;
  discipline1: string | null;
  discipline2: string | null;
  grid_location: string | null;
  item1: string | null;
  item2: string | null;
  t?: Tracking;
}

export function buildAssignmentsModel(round: Round, rows: AssignRow[], memberName: (e?: string | null) => string): ReportModel {
  const today = new Date().toISOString().slice(0, 10);
  const st = (r: AssignRow): TrackingStatus => r.t?.tracking_status ?? 'abierta';
  const pending = (r: AssignRow) => st(r) === 'abierta' || st(r) === 'en_proceso';
  const late = (r: AssignRow) => !!(r.t?.due_date && r.t.due_date < today && pending(r));
  const who = (r: AssignRow) => memberName(r.t?.responsible_email) || (r.t?.responsible_discipline ? `(${r.t.responsible_discipline})` : 'Sin responsable');
  const groups = new Map<string, AssignRow[]>();
  rows.forEach((r) => groups.set(who(r), [...(groups.get(who(r)) ?? []), r]));
  const resp = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const count = (l: AssignRow[], s: TrackingStatus) => l.filter((r) => st(r) === s).length;
  const assigned = rows.filter((r) => r.t?.responsible_email || r.t?.responsible_discipline).length;
  const multiTest = new Set(rows.map((r) => r.test_name)).size > 1;
  const detailHead = ['Interferencia', 'Seguimiento', 'Prioridad', 'Responsable', 'Disciplina resp.', 'Fecha compromiso', 'Elemento 1', 'Elemento 2', 'Ubicación', ...(multiTest ? ['Test'] : [])];
  const detailRows = rows.map((r) => [r.name, TRACKING_LABEL[st(r)], PRIORITY_LABEL[r.t?.priority ?? 'media'], memberName(r.t?.responsible_email) || '—', r.t?.responsible_discipline ?? '—', (r.t?.due_date ?? '—') + (late(r) ? ' (vencida)' : ''), r.item1 ?? '', r.item2 ?? '', r.grid_location ?? '', ...(multiTest ? [r.test_name] : [])]);
  // gráficos de dona (mismas categorías y colores que la pestaña Asignaciones)
  const in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const comp = (r: AssignRow) => (!pending(r) ? 'cerrada' : !r.t?.due_date ? 'sin_fecha' : r.t.due_date < today ? 'vencida' : r.t.due_date <= in7 ? 'semana' : 'posterior');
  const byResp = new Map<string, number>();
  rows.forEach((r) => {
    const k = memberName(r.t?.responsible_email) || 'Sin responsable';
    byResp.set(k, (byResp.get(k) ?? 0) + 1);
  });
  const respSorted = [...byResp.entries()].filter(([k]) => k !== 'Sin responsable').sort((a, b) => b[1] - a[1]);
  const RESP_COLORS = ['#2563eb', '#7c3aed', '#0891b2', '#db2777', '#ea580c', '#65a30d', '#0d9488', '#9333ea'];
  const charts = [
    { title: 'Seguimiento', data: (Object.keys(TRACKING_LABEL) as TrackingStatus[]).map((k) => ({ name: TRACKING_LABEL[k], value: count(rows, k), color: TRACKING_COLOR[k] })) },
    {
      title: 'Prioridad',
      data: [
        { name: 'Alta', value: rows.filter((r) => r.t?.priority === 'alta').length, color: '#dc2626' },
        { name: 'Media', value: rows.filter((r) => (r.t?.priority ?? 'media') === 'media').length, color: '#f59e0b' },
        { name: 'Baja', value: rows.filter((r) => r.t?.priority === 'baja').length, color: '#22c55e' },
      ],
    },
    {
      title: 'Responsable',
      data: [...respSorted.map(([n, v], i) => ({ name: n, value: v, color: RESP_COLORS[i % RESP_COLORS.length] })), { name: 'Sin responsable', value: byResp.get('Sin responsable') ?? 0, color: '#cbd5e1' }],
    },
    {
      title: 'Compromiso',
      data: [
        { name: 'Vencida', value: rows.filter((r) => comp(r) === 'vencida').length, color: '#dc2626' },
        { name: 'Próximos 7 días', value: rows.filter((r) => comp(r) === 'semana').length, color: '#f59e0b' },
        { name: 'En plazo', value: rows.filter((r) => comp(r) === 'posterior').length, color: '#16a34a' },
        { name: 'Sin fecha', value: rows.filter((r) => comp(r) === 'sin_fecha').length, color: '#94a3b8' },
        { name: 'Cerrada', value: rows.filter((r) => comp(r) === 'cerrada').length, color: '#0ea5e9' },
      ],
    },
  ];
  const csvHead = ['Test', 'Interferencia', 'Seguimiento', 'Prioridad', 'Responsable', 'Disciplina resp.', 'Fecha compromiso', 'Elemento 1', 'Elemento 2', 'Ubicación'];
  const csvRows = rows.map((r) => [r.test_name, r.name, TRACKING_LABEL[st(r)], PRIORITY_LABEL[r.t?.priority ?? 'media'], memberName(r.t?.responsible_email) || '', r.t?.responsible_discipline ?? '', r.t?.due_date ?? '', r.item1 ?? '', r.item2 ?? '', r.grid_location ?? '']);
  return {
    kicker: 'Reporte de asignaciones',
    title: `Asignaciones · R${round.number}`,
    subtitle: round.name,
    metaExtra: [{ label: 'Ronda', value: `R${round.number} (${round.issued_at})` }],
    kpis: [
      { label: 'Interferencias', value: rows.length },
      { label: 'Asignadas', value: assigned, sub: `${pct(assigned, rows.length)}%`, color: '#2563eb' },
      { label: 'Sin responsable', value: rows.length - assigned, color: '#64748b' },
      { label: 'Pendientes', value: rows.filter(pending).length, color: '#dc2626' },
      { label: 'Vencidas', value: rows.filter(late).length, color: '#b91c1c' },
      { label: 'Prioridad alta', value: rows.filter((r) => r.t?.priority === 'alta').length, color: '#d97706' },
    ],
    sections: [
      {
        title: 'Resumen gráfico',
        donuts: charts,
        table: {
          head: ['Gráfico', 'Categoría', 'Cantidad', '%'],
          rows: charts.flatMap((c) => c.data.map((d) => [c.title, d.name, d.value, pct(d.value, rows.length)])),
        },
      },
      {
        title: 'Interferencias por responsable',
        pie: { title: 'Distribución por responsable', data: resp.map(([n, l], i) => ({ name: n, value: l.length, color: n === 'Sin responsable' ? '#94a3b8' : PIE_COLORS[i % PIE_COLORS.length] })) },
        table: {
          head: ['Responsable', 'Total', 'Abiertas', 'En proceso', 'Resueltas', 'Validadas', 'Vencidas', '% Ronda'],
          rows: resp.map(([n, l]) => [n, l.length, count(l, 'abierta'), count(l, 'en_proceso'), count(l, 'resuelta'), count(l, 'validada'), l.filter(late).length, pct(l.length, rows.length)]),
          foot: ['TOTAL', rows.length, count(rows, 'abierta'), count(rows, 'en_proceso'), count(rows, 'resuelta'), count(rows, 'validada'), rows.filter(late).length, 100],
        },
      },
      { title: 'Detalle de asignaciones', table: { head: detailHead, rows: detailRows } },
    ],
    csv: { head: csvHead, rows: csvRows },
  };
}

// ---------------------------------------------------------------------------
// 3b. Extraordinarios (mismo esquema que Asignaciones + fichas con el snapshot anotado)
// ---------------------------------------------------------------------------
export interface ExtraRow {
  code: string;
  number: number;
  round_number: number | null;
  clash_name: string | null;
  test_name: string | null;
  img?: string;
  status?: string;
  grid?: string;
  distance?: number;
  e1?: string;
  n1?: string;
  e2?: string;
  n2?: string;
  annotations: { n: number; status: string; comment: string; author: string }[];
  tracking_status: TrackingStatus;
  priority: 'alta' | 'media' | 'baja';
  responsible_email: string | null;
  responsible_discipline: string | null;
  due_date: string | null;
  created_by_name: string | null;
  created_at: string;
}
const ANN_LABEL: Record<string, string> = { corregir: 'Corregir', aclarar: 'Aclarar', aprobado: 'Aprobado', comentario: 'Comentario' };

export function buildExtraordinariosModel(scope: string, rows: ExtraRow[], memberName: (e?: string | null) => string, withImages = true): ReportModel {
  const today = new Date().toISOString().slice(0, 10);
  const st = (r: ExtraRow) => r.tracking_status ?? 'abierta';
  const pending = (r: ExtraRow) => st(r) === 'abierta' || st(r) === 'en_proceso';
  const late = (r: ExtraRow) => !!(r.due_date && r.due_date < today && pending(r));
  const who = (r: ExtraRow) => memberName(r.responsible_email) || (r.responsible_discipline ? `(${r.responsible_discipline})` : 'Sin responsable');
  const groups = new Map<string, ExtraRow[]>();
  rows.forEach((r) => groups.set(who(r), [...(groups.get(who(r)) ?? []), r]));
  const resp = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const count = (l: ExtraRow[], s: TrackingStatus) => l.filter((r) => st(r) === s).length;
  const assigned = rows.filter((r) => r.responsible_email || r.responsible_discipline).length;
  const in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const comp = (r: ExtraRow) => (!pending(r) ? 'cerrada' : !r.due_date ? 'sin_fecha' : r.due_date < today ? 'vencida' : r.due_date <= in7 ? 'semana' : 'posterior');
  const byResp = new Map<string, number>();
  rows.forEach((r) => {
    const k = memberName(r.responsible_email) || 'Sin responsable';
    byResp.set(k, (byResp.get(k) ?? 0) + 1);
  });
  const respSorted = [...byResp.entries()].filter(([k]) => k !== 'Sin responsable').sort((a, b) => b[1] - a[1]);
  const RESP_COLORS = ['#2563eb', '#7c3aed', '#0891b2', '#db2777', '#ea580c', '#65a30d', '#0d9488', '#9333ea'];
  const charts = [
    { title: 'Seguimiento', data: (Object.keys(TRACKING_LABEL) as TrackingStatus[]).map((k) => ({ name: TRACKING_LABEL[k], value: count(rows, k), color: TRACKING_COLOR[k] })) },
    {
      title: 'Prioridad',
      data: [
        { name: 'Alta', value: rows.filter((r) => r.priority === 'alta').length, color: '#dc2626' },
        { name: 'Media', value: rows.filter((r) => (r.priority ?? 'media') === 'media').length, color: '#f59e0b' },
        { name: 'Baja', value: rows.filter((r) => r.priority === 'baja').length, color: '#22c55e' },
      ],
    },
    {
      title: 'Responsable',
      data: [...respSorted.map(([n, v], i) => ({ name: n, value: v, color: RESP_COLORS[i % RESP_COLORS.length] })), { name: 'Sin responsable', value: byResp.get('Sin responsable') ?? 0, color: '#cbd5e1' }],
    },
    {
      title: 'Compromiso',
      data: [
        { name: 'Vencida', value: rows.filter((r) => comp(r) === 'vencida').length, color: '#dc2626' },
        { name: 'Próximos 7 días', value: rows.filter((r) => comp(r) === 'semana').length, color: '#f59e0b' },
        { name: 'En plazo', value: rows.filter((r) => comp(r) === 'posterior').length, color: '#16a34a' },
        { name: 'Sin fecha', value: rows.filter((r) => comp(r) === 'sin_fecha').length, color: '#94a3b8' },
        { name: 'Cerrada', value: rows.filter((r) => comp(r) === 'cerrada').length, color: '#0ea5e9' },
      ],
    },
  ];
  const annText = (r: ExtraRow) => r.annotations.map((a) => `${a.n}. [${ANN_LABEL[a.status] ?? a.status}] ${a.comment}`).join(' · ');
  const fmtD = (d: string) => new Date(d).toLocaleDateString('es-MX');
  const detailHead = ['ID', 'Ronda', 'Interferencia', 'Element ID 1', 'Element ID 2', 'Seguimiento', 'Prioridad', 'Responsable', 'Compromiso', 'Anotaciones', 'Creado'];
  const detailRows = rows.map((r) => [
    r.code,
    r.round_number ? `R${r.round_number}` : '—',
    r.clash_name ?? '',
    r.e1 ?? '—',
    r.e2 ?? '—',
    TRACKING_LABEL[st(r)],
    PRIORITY_LABEL[r.priority ?? 'media'],
    who(r),
    (r.due_date ?? '—') + (late(r) ? ' (vencida)' : ''),
    r.annotations.length,
    `${r.created_by_name ?? ''} ${fmtD(r.created_at)}`.trim(),
  ]);
  const csvHead = ['ID', 'Ronda', 'Test', 'Interferencia', 'Element ID 1', 'Elemento 1', 'Element ID 2', 'Elemento 2', 'Ubicación', 'Distancia (m)', 'Estatus Navisworks', 'Seguimiento', 'Prioridad', 'Responsable', 'Disciplina resp.', 'Fecha compromiso', 'Anotaciones', 'Creado por', 'Creado el'];
  const csvRows = rows.map((r) => [
    r.code, r.round_number ? `R${r.round_number}` : '', r.test_name ?? '', r.clash_name ?? '', r.e1 ?? '', r.n1 ?? '', r.e2 ?? '', r.n2 ?? '', r.grid ?? '',
    r.distance != null ? r.distance : '', r.status ?? '', TRACKING_LABEL[st(r)], PRIORITY_LABEL[r.priority ?? 'media'], memberName(r.responsible_email) || '', r.responsible_discipline ?? '',
    r.due_date ?? '', annText(r), r.created_by_name ?? '', r.created_at.slice(0, 10),
  ]);
  const gallery = rows.map((r) => ({
    img: withImages ? r.img : undefined,
    title: `${r.code} · ${r.clash_name ?? ''}${r.round_number ? ` · R${r.round_number}` : ''}`,
    badge: { text: TRACKING_LABEL[st(r)], color: TRACKING_COLOR[st(r)] },
    lines: [
      `${r.test_name ?? ''}${r.grid ? ' · ' + r.grid : ''}${r.distance != null ? ` · ${r.distance.toFixed(3)} m` : ''}`,
      `● ${r.e1 ?? '—'} ${r.n1 ?? ''}`,
      `● ${r.e2 ?? '—'} ${r.n2 ?? ''}`,
      `Prioridad ${PRIORITY_LABEL[r.priority ?? 'media']} · ${who(r)} · Compromiso ${r.due_date ?? '—'}${late(r) ? ' (vencida)' : ''}`,
      ...r.annotations.map((a) => `${a.n}. [${ANN_LABEL[a.status] ?? a.status}] ${a.comment}${a.author ? ` — ${a.author}` : ''}`),
    ],
  }));
  return {
    kicker: 'Reporte de extraordinarios',
    title: `Extraordinarios · ${scope}`,
    subtitle: 'Snapshots anotados en «Intersección 3D» con su seguimiento',
    metaExtra: [{ label: 'Alcance', value: scope }],
    kpis: [
      { label: 'Extraordinarios', value: rows.length },
      { label: 'Asignados', value: assigned, sub: `${pct(assigned, rows.length)}%`, color: '#2563eb' },
      { label: 'Sin responsable', value: rows.length - assigned, color: '#64748b' },
      { label: 'Pendientes', value: rows.filter(pending).length, color: '#dc2626' },
      { label: 'Vencidos', value: rows.filter(late).length, color: '#b91c1c' },
      { label: 'Prioridad alta', value: rows.filter((r) => r.priority === 'alta').length, color: '#d97706' },
    ],
    sections: [
      {
        title: 'Resumen gráfico',
        donuts: charts,
        table: { head: ['Gráfico', 'Categoría', 'Cantidad', '%'], rows: charts.flatMap((c) => c.data.map((d) => [c.title, d.name, d.value, pct(d.value, rows.length)])) },
      },
      {
        title: 'Extraordinarios por responsable',
        pie: { title: 'Distribución por responsable', data: resp.map(([n, l], i) => ({ name: n, value: l.length, color: n === 'Sin responsable' ? '#94a3b8' : PIE_COLORS[i % PIE_COLORS.length] })) },
        table: {
          head: ['Responsable', 'Total', 'Abiertos', 'En proceso', 'Resueltos', 'Validados', 'Vencidos', '%'],
          rows: resp.map(([n, l]) => [n, l.length, count(l, 'abierta'), count(l, 'en_proceso'), count(l, 'resuelta'), count(l, 'validada'), l.filter(late).length, pct(l.length, rows.length)]),
          foot: ['TOTAL', rows.length, count(rows, 'abierta'), count(rows, 'en_proceso'), count(rows, 'resuelta'), count(rows, 'validada'), rows.filter(late).length, 100],
        },
      },
      { title: 'Detalle de extraordinarios', table: { head: detailHead, rows: detailRows } },
      ...(rows.length && withImages ? [{ title: 'Fichas con snapshot', gallery }] : []),
    ],
    csv: { head: csvHead, rows: csvRows },
  };
}

// ---------------------------------------------------------------------------
// 4. Seguimiento (histórico hasta la ronda elegida)
// ---------------------------------------------------------------------------
export function buildTrackingModel(round: Round, rounds: Round[], series: RoundSeries[], keys: string[], tracking: Tracking[]): ReportModel {
  const today = new Date().toISOString().slice(0, 10);
  const tm = new Map(tracking.map((t) => [t.clash_key, t]));
  const counts: Record<TrackingStatus, number> = { abierta: 0, en_proceso: 0, resuelta: 0, validada: 0, no_aplica: 0 };
  keys.forEach((k) => counts[tm.get(k)?.tracking_status ?? 'abierta']++);
  const overdue = keys.filter((k) => {
    const t = tm.get(k);
    return t?.due_date && t.due_date < today && (t.tracking_status === 'abierta' || t.tracking_status === 'en_proceso');
  }).length;
  const unassigned = keys.filter((k) => !tm.get(k)?.responsible_email && !tm.get(k)?.responsible_discipline).length;
  const upto = rounds.filter((r) => r.number <= round.number);
  const evoHead = ['Ronda', 'Fecha', 'Total', 'Nuevas', 'Persistentes', 'Resueltas vs. anterior', 'New', 'Active', 'Reviewed', 'Approved', 'Resolved'];
  const evoRows = upto.map((r) => {
    const s = series.find((x) => x.number === r.number);
    return [`R${r.number} · ${r.name}`, r.issued_at, r.stats.total, s?.nuevas ?? 0, s?.persistentes ?? 0, s?.resueltas ?? 0, r.stats.new, r.stats.active, r.stats.reviewed, r.stats.approved, r.stats.resolved];
  });
  const testNames = [...new Set(upto.flatMap((r) => Object.keys(r.stats.byTest ?? {})))];
  const total = keys.length;
  return {
    kicker: 'Reporte de seguimiento',
    title: `Seguimiento hasta R${round.number}`,
    subtitle: round.name,
    metaExtra: [{ label: 'Rondas', value: `R${upto[0]?.number ?? 1} – R${round.number}` }],
    kpis: [
      { label: `Interferencias R${round.number}`, value: total },
      { label: 'Abiertas', value: counts.abierta, color: TRACKING_COLOR.abierta },
      { label: 'En proceso', value: counts.en_proceso, color: TRACKING_COLOR.en_proceso },
      { label: 'Resueltas + validadas', value: counts.resuelta + counts.validada, sub: `${pct(counts.resuelta + counts.validada, total)}%`, color: TRACKING_COLOR.validada },
      { label: 'Vencidas', value: overdue, color: '#b91c1c' },
      { label: 'Sin responsable', value: unassigned, color: '#64748b' },
    ],
    sections: [
      { title: 'Evolución por ronda', table: { head: evoHead, rows: evoRows } },
      {
        title: `Estado de seguimiento · R${round.number}`,
        pie: {
          title: 'Distribución por estado',
          data: (Object.keys(counts) as TrackingStatus[]).filter((k) => counts[k]).map((k) => ({ name: TRACKING_LABEL[k], value: counts[k], color: TRACKING_COLOR[k] })),
        },
        table: {
          head: ['Estado', 'Interferencias', '%'],
          rows: (Object.keys(counts) as TrackingStatus[]).map((k) => [TRACKING_LABEL[k], counts[k], pct(counts[k], total)]),
          foot: ['TOTAL', total, 100],
        },
      },
      {
        title: 'Interferencias por test en cada ronda',
        table: {
          head: ['Test', ...upto.map((r) => `R${r.number}`)],
          rows: testNames.map((n) => [n, ...upto.map((r) => r.stats.byTest?.[n] ?? 0)]),
        },
      },
    ],
    csv: { head: evoHead, rows: evoRows },
  };
}

// ---------------------------------------------------------------------------
// Documento (mismo estilo visual del reporte ejecutivo)
// ---------------------------------------------------------------------------
function SectionHead({ n, title }: { n: number; title: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-slate-300 pb-1.5">
      <div className="w-5 h-5 rounded bg-indigo-600 text-white flex items-center justify-center text-xs font-bold">{n}</div>
      <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
        {n}. {title}
      </h2>
    </div>
  );
}

function DocTable({ t }: { t: ReportTable }) {
  return (
    <table className={`w-full text-left border border-slate-200 ${t.head.length > 7 ? 'text-[10px]' : 'text-xs'}`}>
      <thead>
        <tr className="bg-slate-800 text-white text-[9px] uppercase font-bold leading-tight">
          {t.head.map((h, i) => (
            <th key={i} className={`py-2 px-1.5 ${i ? 'text-center' : ''}`}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {t.rows.map((r, i) => (
          <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-slate-50'} style={{ breakInside: 'avoid' }}>
            {r.map((c, j) => (
              <td key={j} className={`py-1.5 px-1.5 ${j ? 'text-center text-slate-600' : 'font-semibold text-slate-900'}`}>{c}</td>
            ))}
          </tr>
        ))}
        {t.foot && (
          <tr className="bg-slate-100 font-bold border-t-2 border-slate-300">
            {t.foot.map((c, j) => (
              <td key={j} className={`py-2 px-2 ${j ? 'text-center' : ''} text-slate-900`}>{c}</td>
            ))}
          </tr>
        )}
      </tbody>
    </table>
  );
}

export function DocHeader({ model, meta }: { model: Pick<ReportModel, 'kicker' | 'title' | 'subtitle' | 'metaExtra'>; meta: ReportMeta }) {
  return (
      <div className="border-b-2 border-slate-900 pb-4 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-blue-600 rounded flex items-center justify-center font-bold text-white text-sm">B</div>
            <span className="text-xs font-bold uppercase tracking-widest text-blue-600">{model.kicker}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">{meta.projectName}</h1>
          <p className="text-sm font-bold text-slate-700">{model.title}</p>
          <p className="text-xs text-slate-500">{model.subtitle}</p>
        </div>
        <div className="text-right text-xs space-y-0.5 border-l-2 border-slate-200 pl-3">
          <p className="text-slate-500 font-medium">Fecha: <strong className="text-slate-800">{meta.reportDate}</strong></p>
          <p className="text-slate-500 font-medium">Coordinador: <strong className="text-slate-800">{meta.coordinatorName}</strong></p>
          <p className="text-slate-500 font-medium">Organización: <strong className="text-slate-800">{meta.companyName}</strong></p>
          {model.metaExtra.map((m) => (
            <p key={m.label} className="text-slate-500 font-medium">{m.label}: <strong className="text-blue-600">{m.value}</strong></p>
          ))}
        </div>
      </div>
  );
}

export function ReportDocument({ model, meta, pageWidth }: { model: ReportModel; meta: ReportMeta; pageWidth: number }) {
  // en hojas angostas (Carta) la gráfica va arriba y la tabla abajo, a todo lo ancho
  const wide = pageWidth >= 1000;
  return (
    <div data-report-page style={{ width: pageWidth }} className="bg-white shadow-lg rounded-sm border border-slate-300 p-8 sm:p-10 flex flex-col gap-6 text-slate-800 font-sans">
      <DocHeader model={model} meta={meta} />

      <div className="grid gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200" style={{ gridTemplateColumns: `repeat(${Math.min(model.kpis.length, 6)}, minmax(0, 1fr))` }}>
        {model.kpis.map((k, i) => (
          <div key={k.label} className={`${i ? 'border-l border-slate-200 pl-2' : ''}`}>
            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: k.color ?? '#94a3b8' }}>{k.label}</span>
            <p className="text-xl font-black font-mono" style={{ color: k.color ?? '#0f172a' }}>{k.value}</p>
            {k.sub && <span className="text-[10px] text-slate-500">{k.sub}</span>}
          </div>
        ))}
      </div>

      {model.sections.map((s, i) => (
        <section key={s.title} className="flex flex-col gap-3">
          <SectionHead n={i + 1} title={s.title} />
          {s.donuts ? (
            <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${wide ? 4 : 2}, minmax(0, 1fr))` }}>
              {s.donuts.map((c) => {
                const total = c.data.reduce((a, d) => a + d.value, 0);
                const shown = c.data.filter((d) => d.value > 0);
                return (
                  <div key={c.title} className="bg-white p-3 rounded-lg border border-slate-300 flex flex-col" style={{ breakInside: 'avoid' }}>
                    <span className="text-[11px] uppercase font-bold text-slate-700 tracking-wide">{c.title}</span>
                    <div className="flex items-center gap-2 mt-1">
                      <div className="relative shrink-0" style={{ width: 104, height: 104 }}>
                        <PieChart width={104} height={104}>
                          <Pie data={shown.length ? shown : [{ name: '-', value: 1, color: '#e2e8f0' }]} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={32} outerRadius={50} paddingAngle={shown.length > 1 ? 2 : 0} stroke="none" isAnimationActive={false}>
                            {(shown.length ? shown : [{ color: '#e2e8f0' }]).map((d, j) => <Cell key={j} fill={d.color} />)}
                          </Pie>
                        </PieChart>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-base font-black text-slate-800 leading-none">{total}</span>
                          <span className="text-[8px] text-slate-500">total</span>
                        </div>
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                        {c.data.map((d) => (
                          <div key={d.name} className={`flex items-center gap-1.5 text-[10px] ${d.value ? 'text-slate-700' : 'text-slate-300'}`}>
                            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: d.color, opacity: d.value ? 1 : 0.4 }} />
                            <span className="truncate flex-1">{d.name}</span>
                            <b className="tabular-nums">{d.value}</b>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
          <div className={s.pie ? (wide ? 'grid grid-cols-12 gap-4 items-start' : 'flex flex-col gap-3') : ''}>
            {s.pie && (
              <div className={`${wide ? 'col-span-4' : 'self-center w-[320px]'} bg-slate-50 p-3 rounded-lg border border-slate-200 flex flex-col items-center`} style={{ breakInside: 'avoid' }}>
                <span className="text-[10px] uppercase font-bold text-slate-500 mb-1">{s.pie.title}</span>
                <PieChart width={200} height={170}>
                  <Pie data={s.pie.data} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={36} outerRadius={64} paddingAngle={s.pie.data.length > 1 ? 2 : 0} isAnimationActive={false}>
                    {s.pie.data.map((d, j) => (
                      <Cell key={j} fill={d.color} stroke="#fff" strokeWidth={1.5} />
                    ))}
                  </Pie>
                </PieChart>
                <div className="w-full flex flex-col gap-0.5 mt-1">
                  {s.pie.data.map((d) => (
                    <div key={d.name} className="flex items-center gap-1.5 text-[10px] text-slate-600">
                      <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: d.color }} />
                      <span className="truncate flex-1">{d.name}</span>
                      <b>{d.value}</b>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {s.table && (
              <div className={s.pie && wide ? 'col-span-8' : ''}>
                <DocTable t={s.table} />
              </div>
            )}
          </div>
          )}
          {s.gallery && (
            // filas apiladas (de 2 fichas en hoja horizontal) para que la paginación las reparta entre hojas
            <div className="flex flex-col gap-3">
              {chunk(s.gallery, wide ? 2 : 1).map((row, ri) => (
                <div key={ri} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${wide ? 2 : 1}, minmax(0, 1fr))` }}>
                  {row.map((g) => (
                    <div key={g.title} className="bg-white rounded-lg border border-slate-300 overflow-hidden flex flex-col" style={{ breakInside: 'avoid' }}>
                      <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-900 text-white">
                        <b className="text-[11px] font-mono">{g.title}</b>
                        {g.badge && <span className="ml-auto text-[9px] font-bold px-2 py-0.5 rounded-full" style={{ background: g.badge.color }}>{g.badge.text}</span>}
                      </div>
                      {g.img ? (
                        <img src={g.img} alt="" className="w-full object-contain bg-slate-100" style={{ aspectRatio: '16 / 10' }} />
                      ) : (
                        <div className="w-full bg-slate-100 flex items-center justify-center text-[10px] text-slate-400" style={{ aspectRatio: wide ? '16 / 10' : '16 / 3' }}>Sin imagen</div>
                      )}
                      <div className="px-3 py-2 flex flex-col gap-0.5">
                        {g.lines.map((l, j) => (
                          <span key={j} className={`text-[10px] ${j === 0 ? 'font-bold text-slate-800' : 'text-slate-600'}`}>{l}</span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {s.note && <p className="text-xs text-slate-500">{s.note}</p>}
        </section>
      ))}

      <div className="border-t border-slate-300 pt-3 flex flex-wrap items-center justify-between text-[10px] text-slate-400 gap-2">
        <span>Generado con BIM Loading · Coordinación e Interferencias</span>
        <span>Documento oficial de coordinación</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Lista de Reporte (lista de interferencias con capturas; mismo formato que su PDF)
// ---------------------------------------------------------------------------
export interface ListConfig {
  assignee: string; // 'All' | nombre | 'Sin Asignar'
  status: string; // 'All' | new | active | reviewed | approved | resolved
  images: boolean;
  comments: boolean;
}
const LIST_STATUS_COLOR: Record<string, string> = { new: '#dc2626', active: '#2563eb', reviewed: '#ea580c', approved: '#10b981', resolved: '#ca8a04' };

export function filterList(clashes: ClashResult[], cfg: ListConfig) {
  return clashes.filter((c) => {
    if (cfg.assignee !== 'All' && (c.assignedTo?.trim() || 'Sin Asignar') !== cfg.assignee) return false;
    if (cfg.status !== 'All' && c.status !== cfg.status) return false;
    return true;
  });
}
const commentsText = (c: ClashResult) =>
  c.comments && c.comments.length ? c.comments.map((cm) => `[${cm.author || 'Usuario'}${cm.date ? ` (${cm.date.split('T')[0]})` : ''}]: ${cm.body}`).join('\n') : '—';
const itemsText = (c: ClashResult) =>
  `Item 1: ${c.item1?.itemName || 'Elemento 1'} (${c.item1?.guid || (c.item1 as any)?.elementId || 'GUID N/A'})\nItem 2: ${c.item2?.itemName || 'Elemento 2'} (${c.item2?.guid || (c.item2 as any)?.elementId || 'GUID N/A'})`;

export function buildListModel(round: Round, testsLabel: string, list: ClashResult[], cfg: ListConfig): ReportModel {
  const head = ['#', 'Conflicto', 'Distancia (m)', 'Ubicación', 'Estatus', 'Fecha', 'Asignado a', 'Aprobado por', 'Elementos en conflicto', ...(cfg.comments ? ['Comentarios'] : [])];
  const rows = list.map((c, i) => [i + 1, c.name, c.distance?.toFixed(3) ?? '', c.gridLocation ?? '', c.status.toUpperCase(), c.foundDate || '—', c.assignedTo || 'Sin Asignar', c.approvedBy || '—', itemsText(c).replace('\n', ' · '), ...(cfg.comments ? [commentsText(c).replace(/\n/g, ' · ')] : [])]);
  const by = (s: string) => list.filter((c) => c.status === s).length;
  return {
    kicker: 'Lista de resultados de interferencias',
    title: `Lista de Reporte · R${round.number}`,
    subtitle: `Test: ${testsLabel}`,
    metaExtra: [
      { label: 'Responsable', value: cfg.assignee === 'All' ? 'Todos' : cfg.assignee },
      { label: 'Estatus', value: cfg.status === 'All' ? 'Todos' : cfg.status.toUpperCase() },
    ],
    kpis: [
      { label: 'Conflictos en la lista', value: list.length },
      { label: 'New', value: by('new'), color: LIST_STATUS_COLOR.new },
      { label: 'Active', value: by('active'), color: LIST_STATUS_COLOR.active },
      { label: 'Reviewed', value: by('reviewed'), color: LIST_STATUS_COLOR.reviewed },
      { label: 'Approved', value: by('approved'), color: LIST_STATUS_COLOR.approved },
      { label: 'Resolved', value: by('resolved'), color: LIST_STATUS_COLOR.resolved },
    ],
    sections: [{ title: 'Lista de conflictos', table: { head, rows } }],
    csv: { head, rows },
  };
}

export function ListReportDocument({
  model,
  meta,
  pageWidth,
  list,
  cfg,
  imgOf,
}: {
  model: ReportModel;
  meta: ReportMeta;
  pageWidth: number;
  list: ClashResult[];
  cfg: ListConfig;
  imgOf: (c: ClashResult) => string;
}) {
  const th = 'py-2 px-1.5 text-center';
  return (
    <div data-report-page style={{ width: pageWidth }} className="bg-white shadow-lg rounded-sm border border-slate-300 p-8 sm:p-10 flex flex-col gap-6 text-slate-800 font-sans">
      <DocHeader model={model} meta={meta} />
      <div className="grid gap-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200" style={{ gridTemplateColumns: `repeat(${model.kpis.length}, minmax(0, 1fr))` }}>
        {model.kpis.map((k, i) => (
          <div key={k.label} className={i ? 'border-l border-slate-200 pl-2' : ''}>
            <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: k.color ?? '#94a3b8' }}>{k.label}</span>
            <p className="text-xl font-black font-mono" style={{ color: k.color ?? '#0f172a' }}>{k.value}</p>
          </div>
        ))}
      </div>
      <table className="w-full text-[10px] border border-slate-300 border-collapse" style={{ tableLayout: 'fixed' }}>
        <colgroup>
          <col style={{ width: cfg.images ? 128 : 30 }} />
          <col style={{ width: '13%' }} />
          <col style={{ width: '8%' }} />
          <col style={{ width: '8%' }} />
          <col style={{ width: '10%' }} />
          <col style={{ width: '8%' }} />
          <col />
          {cfg.comments && <col style={{ width: '18%' }} />}
        </colgroup>
        <thead>
          <tr className="bg-slate-900 text-white text-[9px] uppercase font-bold leading-tight">
            <th className={th}>{cfg.images ? 'Foto / Viewpoint' : '#'}</th>
            <th className={th}>Conflicto</th>
            <th className={th}>Estatus</th>
            <th className={th}>Fecha</th>
            <th className={th}>Asignado a</th>
            <th className={th}>Aprobado por</th>
            <th className={th}>Elementos en conflicto (Item 1 &amp; 2)</th>
            {cfg.comments && <th className={th}>Comentarios</th>}
          </tr>
        </thead>
        <tbody>
          {list.map((c, i) => (
            <tr key={c.id + i} className="border-t border-slate-300 align-middle">
              <td className="p-1 text-center border-r border-slate-200">
                {cfg.images ? <img src={imgOf(c)} alt="" style={{ width: 120, height: 80, objectFit: 'cover' }} className="mx-auto rounded-sm border border-slate-200" /> : i + 1}
              </td>
              <td className="p-1.5 font-bold border-r border-slate-200 whitespace-pre-line">{`${c.name}\nDist: ${c.distance?.toFixed(3)}m${c.gridLocation ? `\nGrid: ${c.gridLocation}` : ''}`}</td>
              <td className="p-1.5 text-center font-bold border-r border-slate-200" style={{ color: LIST_STATUS_COLOR[c.status] ?? '#1e293b' }}>{c.status.toUpperCase()}</td>
              <td className="p-1.5 text-center border-r border-slate-200">{c.foundDate || '—'}</td>
              <td className="p-1.5 font-bold border-r border-slate-200">{c.assignedTo || 'Sin Asignar'}</td>
              <td className="p-1.5 border-r border-slate-200">{c.approvedBy || '—'}</td>
              <td className="p-1.5 border-r border-slate-200 whitespace-pre-line break-all">{itemsText(c)}</td>
              {cfg.comments && <td className="p-1.5 whitespace-pre-line">{commentsText(c)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="border-t border-slate-300 pt-3 text-[10px] text-slate-400">Lista de Reporte</div>
    </div>
  );
}
