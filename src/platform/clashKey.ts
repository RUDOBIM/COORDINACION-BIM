import type { ClashResult } from '../types';

/** Llave estable para seguir una interferencia entre rondas (misma lógica que el comparador de versiones). */
export function clashMatchKey(clash: ClashResult): string {
  if (clash.guid && clash.guid.trim().length > 5) return `guid:${clash.guid.trim().toLowerCase()}`;
  const id1 = clash.item1?.guid || clash.item1?.id || clash.item1?.elementId || '';
  const id2 = clash.item2?.guid || clash.item2?.id || clash.item2?.elementId || '';
  if (id1 && id2) return `pair:${[id1, id2].sort().join('-')}`;
  return `name:${clash.name.trim().toLowerCase()}`;
}

/** Disciplina de un elemento: campo explícito, o deducida de capa/ruta/nombre de archivo. */
export function guessDiscipline(item: ClashResult['item1'] | undefined, known: string[]): string | null {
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
