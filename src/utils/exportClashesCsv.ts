import type { ClashResult } from '../types';

/** Exportación CSV original del Clash Detective (mismas columnas y formato). */
export function exportClashesCsv(clashes: ClashResult[], fileName: string) {
  if (clashes.length === 0) return;
  const headers = [
    'Test Name',
    'Clash Name',
    'Status',
    'Found Date',
    'Approved By',
    'Approved Date',
    'Assigned To',
    'Distance (m)',
    'Grid Location',
    'Image Name',
    'Item 1 GUID',
    'Item 1 Name',
    'Item 1 Layer',
    'Item 2 GUID',
    'Item 2 Name',
    'Item 2 Layer',
  ];
  const rows = clashes.map((c) => [
    `"${c.testName}"`,
    `"${c.name}"`,
    `"${c.status}"`,
    `"${c.foundDate}"`,
    `"${c.approvedBy || ''}"`,
    `"${c.approvedDate || ''}"`,
    `"${c.assignedTo || ''}"`,
    c.distance.toFixed(3),
    `"${c.gridLocation || ''}"`,
    `"${c.imageName || ''}"`,
    `"${c.item1.guid || c.item1.id || ''}"`,
    `"${c.item1.itemName || ''}"`,
    `"${c.item1.layer || ''}"`,
    `"${c.item2.guid || c.item2.id || ''}"`,
    `"${c.item2.itemName || ''}"`,
    `"${c.item2.layer || ''}"`,
  ]);
  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
