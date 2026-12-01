// «Guardar como…»: abre el explorador de Windows para elegir carpeta y nombre.
// Debe llamarse directo desde un clic (antes de cualquier espera larga).
export const savePickerSupported = () => typeof window !== 'undefined' && 'showSaveFilePicker' in window;

export async function pickSaveFile(suggestedName: string): Promise<any | null | 'cancel'> {
  if (!savePickerSupported()) return null;
  try {
    return await (window as any).showSaveFilePicker({
      id: 'bl-extraordinarios',
      suggestedName,
      startIn: 'documents',
      types: [{ description: 'Imagen PNG', accept: { 'image/png': ['.png'] } }],
    });
  } catch (e: any) {
    if (e?.name === 'AbortError') return 'cancel';
    return null;
  }
}

export async function writeToHandle(handle: any, data: Blob) {
  const w = await handle.createWritable();
  await w.write(data);
  await w.close();
}

export function downloadBlob(data: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** Elige carpeta y guarda; si el navegador no lo permite, descarga. Devuelve 'saved' | 'download' | 'cancel'. */
export async function saveBlobAs(name: string, getBlob: () => Promise<Blob>): Promise<'saved' | 'download' | 'cancel'> {
  const h = await pickSaveFile(name);
  if (h === 'cancel') return 'cancel';
  const b = await getBlob();
  if (h) {
    await writeToHandle(h, b);
    return 'saved';
  }
  downloadBlob(b, name);
  return 'download';
}
