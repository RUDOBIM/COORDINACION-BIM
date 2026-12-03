// Lógica compartida de rondas — copia fiel de src/platform/clashKey.ts y de computeRoundStats (src/platform/api.ts).
// Si cambias la llave de seguimiento en la web, cámbiala también aquí (y viceversa).

export type ClashStatus = 'new' | 'active' | 'reviewed' | 'approved' | 'resolved';

export interface ClashItem {
  id?: string;
  guid?: string;
  elementId?: string;
  layer?: string;
  itemName?: string;
  itemType?: string;
  path?: string[];
  properties?: { name: string; value: string }[];
  discipline?: string;
  category?: string;
}

export interface ClashResult {
  id: string;
  guid: string;
  name: string;
  status: ClashStatus;
  distance: number;
  foundDate?: string;
  createdDate?: string;
  approvedBy?: string;
  approvedDate?: string;
  assignedTo?: string;
  description?: string;
  gridLocation?: string;
  clashPoint?: { x: number; y: number; z: number };
  clashGroup?: string;
  testName: string;
  item1: ClashItem;
  item2: ClashItem;
  comments: { id: string; author: string; date: string; body: string }[];
  imagePath?: string | null;
  [k: string]: unknown;
}

export interface ClashTest {
  name: string;
  units: string;
  testType: string;
  status?: string;
  tolerance?: number;
  summary?: Record<string, unknown>;
  results: ClashResult[];
}

export function clashMatchKey(clash: ClashResult): string {
  if (clash.guid && clash.guid.trim().length > 5) return `guid:${clash.guid.trim().toLowerCase()}`;
  const id1 = clash.item1?.guid || clash.item1?.id || clash.item1?.elementId || '';
  const id2 = clash.item2?.guid || clash.item2?.id || clash.item2?.elementId || '';
  if (id1 && id2) return `pair:${[id1, id2].sort().join('-')}`;
  return `name:${clash.name.trim().toLowerCase()}`;
}

export function guessDiscipline(item: ClashItem | undefined, known: string[]): string | null {
  if (!item) return null;
  if (item.discipline) return item.discipline;
  const hay = [item.path?.[0], item.path?.[1], item.layer, item.itemName].filter(Boolean).join(' ').toUpperCase();
  const aliases: Record<string, string[]> = {
    ARQ: ['ARQ', 'ARCH', 'ARQUITECT'],
    EST: ['EST', 'STR', 'ESTRUCT', 'STRUCT'],
    HVAC: ['HVAC', 'MEC', 'CLIMA', 'AIRE'],
    HID: ['HID', 'AGUA', 'PLOM', 'PLUMB', 'HIDRA'],
    SAN: ['SAN', 'SANIT', 'DREN', 'PLUV'],
    ELE: ['ELE', 'ELEC'],
    ESP: ['ESP', 'ESPECIAL', 'CCTV', 'VOZ', 'DATOS', 'TELECOM'],
    PCI: ['PCI', 'INCEND', 'FIRE', 'SPRINK', 'ROCIAD'],
  };
  for (const d of known) {
    const list = aliases[d] ?? [d];
    if (list.some((a) => new RegExp(`(^|[^A-Z])${a}`).test(hay))) return d;
  }
  return null;
}

const STATUSES: ClashStatus[] = ['new', 'active', 'reviewed', 'approved', 'resolved'];
export const normStatus = (s: unknown): ClashStatus => {
  const v = String(s ?? '').toLowerCase();
  return (STATUSES.find((x) => v.startsWith(x.slice(0, 3))) ?? 'new') as ClashStatus;
};

export function computeRoundStats(tests: ClashTest[]) {
  const s: Record<string, any> = { total: 0, new: 0, active: 0, reviewed: 0, approved: 0, resolved: 0, tests: tests.length, byTest: {} };
  tests.forEach((t) => {
    s.byTest[t.name] = t.results.length;
    t.results.forEach((r) => {
      s.total++;
      s[r.status]++;
    });
  });
  return s;
}

export function testSummary(t: ClashTest) {
  const c = (st: ClashStatus) => t.results.filter((r) => r.status === st).length;
  return {
    name: t.name,
    total: t.results.length,
    newCount: c('new'),
    activeCount: c('active'),
    reviewedCount: c('reviewed'),
    approvedCount: c('approved'),
    resolvedCount: c('resolved'),
    tolerance: t.tolerance,
    testType: t.testType,
    status: t.status,
    units: t.units,
  };
}
