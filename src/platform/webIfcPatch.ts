/**
 * Revit y otros programas escriben el esquema IFC con nombres que web-ifc 0.0.39 no reconoce
 * (IFC4X3, IFC4X3_ADD2, IFC2X3_TC1, minúsculas…). Sin esquema, web-ifc falla al leer cualquier línea
 * ("Cannot read properties of undefined"). Este parche normaliza el nombre al abrir el modelo.
 * Se aplica una sola vez y afecta a todos los visores (plataforma y visor IFC original).
 */
import * as WEBIFC from 'web-ifc';

const W: any = WEBIFC;
const proto = W.IfcAPI?.prototype;

export function normalizeSchemaName(raw: string): string {
  const r = String(raw || '').toUpperCase().replace(/\s/g, '');
  if (r.startsWith('IFC4X3') || r.startsWith('IFC4_3')) return 'IFC4_3';
  if (r.startsWith('IFC4')) return 'IFC4';
  if (r.startsWith('IFC2X')) return 'IFC2X3';
  return 'IFC2X3';
}

if (proto && !proto.__blSchemaPatch) {
  const original = proto.OpenModel;
  proto.OpenModel = function (data: Uint8Array, settings?: unknown) {
    const id = original.call(this, data, settings);
    try {
      const idx = this.modelSchemaList?.[id];
      if (idx == null || idx < 0) {
        const raw = this.GetHeaderLine(id, W.FILE_SCHEMA)?.arguments?.[0]?.[0]?.value;
        const name = normalizeSchemaName(raw);
        this.modelSchemaList[id] = W.SchemaNames.indexOf(name);
        console.info(`[IFC] Esquema "${raw}" leído como ${name}`);
      }
    } catch (e) {
      console.warn('[IFC] No se pudo normalizar el esquema', e);
    }
    return id;
  };
  proto.__blSchemaPatch = true;
}
